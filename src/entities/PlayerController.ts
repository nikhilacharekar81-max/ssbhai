import * as THREE from 'three';
import { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { EventBus } from '../core/EventBus';
import { InputManager, MotorAction } from '../core/InputManager';
import { GameTuning } from '../game/tuning';
import { getOutfitById } from '../game/retention';
import { isMinorStumbleProp, isTrainKind } from '../game/ChunkCatalog';
import { ActiveChunk, ActiveObstacle } from '../game/ChunkPool';
import { LuxuryTextures } from '../world/LuxuryTextures';
import {
  COYOTE_MIN_VY,
  COYOTE_WINDOW_SEC,
  FORGIVING_JUMP_WINDOW_SEC,
  HOVERBOARD_DOUBLE_JUMP_SPIN_SEC,
  JUMP_LAUNCH_CLIP_MAX_SEC,
  MAX_BELL_LEAN_RAD,
  RAMP_EDGE_DROP_THRESHOLD_M,
  RAMP_LENGTH_M,
  STUMBLE_RECOIL_DURATION_SEC,
  CriticalHitType,
  classifyCriticalHitType,
  computeAirborneStage,
  computeBarricadeHopSpeed,
  computeDirectionalRecoilRad,
  computeFastDropVelocity,
  computeHoverboardDoubleJumpSpinRad,
  computeImpactLandingResponse,
  computeJumpVelocity,
  computeLaneBellLeanRad,
  computeScaledLateralSpanDurationSec,
  computeTargetRampPitchRad,
  getCriticalHitMessage,
  isFrontCornerSkim,
  isNearCrestLipClip,
  isOverheadCeilingClip,
  shouldHoldSlideForOverhead,
  shouldLatchLandingJump,
  shouldTriggerForgivingJump,
} from '../game/runnerPhysics';
import {
  CHARACTER_SCALE,
  getPlayerCollisionBox,
  HOVERBOARD_SCALE,
  PLAYER_HALF_DEPTH_M,
  PLAYER_HALF_WIDTH_M,
  PLAYER_HOVERBOARD_OFFSET_Y,
  PLAYER_SHADOW_SIZE_M,
} from './characterMetrics';

export type PlayerState = 'idle' | 'run' | 'jump' | 'slide' | 'stumble' | 'crash';

export class PlayerController {
  readonly root = new THREE.Group();
  private model: THREE.Group;
  private mixer: THREE.AnimationMixer;
  private actions = new Map<string, THREE.AnimationAction>();
  private currentClipName = '';
  private shadowBlob: THREE.Mesh;

  private spineBone: THREE.Object3D | null = null;
  private headBone: THREE.Object3D | null = null;
  private baseSpineRotZ = 0;

  private tuning: GameTuning;
  private events: EventBus;
  private input: InputManager;

  // Lane & Movement state
  private targetLane = 0;
  private lastSafeLane = 0;
  private laneStartX = 0;
  private laneEndX = 0;
  private laneTimer = 1;
  private laneDir: -1 | 1 = 1;
  private laneDuration = 0.185;
  private lastSpeed = 12.8;

  // Vertical & Jump/Slide state
  private x = 0;
  private prevX = 0;
  private y = 0;
  private vy = 0;
  private grounded = true;
  private coyoteTimer = 0;
  private forgivingJumpTimer = 0;
  private lastSupportY = 0;
  private pendingLandingJump = false;
  private pendingLandingSlide = false;
  private jumpedThisAirtime = false;
  private fastFalling = false;
  private slideTimer = 0;
  private stumbleTimer = 0;
  private invulnTimer = 0;
  private state: PlayerState = 'idle';

  private lastFootstepPhase = 0;
  private elapsed = 0;
  private bankAngle = 0;
  private dodgeYaw = 0;
  private squashY = 1;
  private airtimeElapsed = 0;
  private landingDipTimer = 0;
  private landingDipMax = 0.16;
  private hoverSpinTimer = 0;
  private stumbleRecoilTimer = 0;
  private stumbleRecoilSide: -1 | 1 = 1;
  private stumbleTripTimer = 0;
  private edgeBounceTimer = 0;
  private edgeBounceDir: -1 | 1 = 1;
  private tutorialSafeMode = false;
  private slideBlendStarted = false;
  private archTuckHoldElapsed = 0;
  private slideTrailTimer = 0;
  private currentSurface: 'road' | 'roof' = 'road';
  private hoverboardActive = false;
  private hoverDoubleJumpAvailable = false;
  private jetpackActive = false;
  private sneakersActive = false;
  private hoverboardMesh: THREE.Group;
  private jetpackMesh: THREE.Group;
  private sneakersMeshes: THREE.Mesh[] = [];
  private cachedMaterials: Array<{
    mat: THREE.MeshStandardMaterial;
    baseColor: THREE.Color;
    baseEmissive: THREE.Color;
    baseEmissiveIntensity: number;
    baseMetalness: number;
    baseRoughness: number;
    isAccent: boolean;
  }> = [];
  private currentOutfitId = 'juhu_gold';

  constructor(
    gltf: GLTF,
    scene: THREE.Scene,
    tex: LuxuryTextures,
    tuning: GameTuning,
    events: EventBus,
    input: InputManager,
  ) {
    this.tuning = tuning;
    this.events = events;
    this.input = input;

    this.model = gltf.scene;
    this.model.scale.setScalar(CHARACTER_SCALE);
    // Blender Mixamo faces -Y -> +Z in glTF, so rotate PI to face down -Z toward the track!
    this.model.rotation.y = Math.PI;
    this.model.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.castShadow = true;
        m.receiveShadow = true;
        m.frustumCulled = false;
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        const cloned = mats.map((rawMat) => {
          if (rawMat instanceof THREE.MeshStandardMaterial) {
            const c = rawMat.clone();
            const isAccent =
              /gold|chain|shades|glass|trim|accent|metal|watch|buckle/i.test(c.name || m.name);
            this.cachedMaterials.push({
              mat: c,
              baseColor: c.color.clone(),
              baseEmissive: c.emissive.clone(),
              baseEmissiveIntensity: c.emissiveIntensity,
              baseMetalness: c.metalness,
              baseRoughness: c.roughness,
              isAccent,
            });
            return c;
          }
          return rawMat;
        });
        m.material = Array.isArray(m.material) ? cloned : cloned[0];
      }
      if (obj.name.includes('Spine1') && !this.spineBone) {
        this.spineBone = obj;
        this.baseSpineRotZ = obj.rotation.z;
      }
      if (obj.name.includes('Head') && !obj.name.includes('End') && !this.headBone) {
        this.headBone = obj;
      }
    });
    this.root.add(this.model);

    // 24K Gold Hoverboard attached under Sheru's feet
    this.hoverboardMesh = new THREE.Group();
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.07, 1.38),
      new THREE.MeshStandardMaterial({
        color: '#ffd24c',
        emissive: '#c47b00',
        emissiveIntensity: 0.45,
        metalness: 0.88,
        roughness: 0.16,
      }),
    );
    const rim = new THREE.Mesh(
      new THREE.BoxGeometry(0.52, 0.04, 1.44),
      new THREE.MeshBasicMaterial({ color: '#8cf2ff' }),
    );
    rim.position.y = -0.02;
    this.hoverboardMesh.add(deck, rim);
    this.hoverboardMesh.scale.setScalar(HOVERBOARD_SCALE);
    this.hoverboardMesh.position.set(0, 0.07, 0);
    this.hoverboardMesh.visible = false;
    this.root.add(this.hoverboardMesh);

    // 24K Gold Twin-Thruster Jetpack mounted behind Sheru's shoulders
    this.jetpackMesh = new THREE.Group();
    const jpPack = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.56, 0.24),
      new THREE.MeshStandardMaterial({ color: '#141020', metalness: 0.4, roughness: 0.35 }),
    );
    const jpTankGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.66, 10);
    const jpGoldMat = new THREE.MeshStandardMaterial({ color: '#ffd24c', metalness: 0.88, roughness: 0.18 });
    const jpNozMat = new THREE.MeshBasicMaterial({ color: '#8cf2ff' });
    const jpNozGeo = new THREE.ConeGeometry(0.12, 0.22, 8);
    for (const sx of [-0.18, 0.18]) {
      const tank = new THREE.Mesh(jpTankGeo, jpGoldMat);
      tank.position.set(sx, 0, -0.04);
      const noz = new THREE.Mesh(jpNozGeo, jpNozMat);
      noz.position.set(sx, -0.38, -0.04);
      this.jetpackMesh.add(tank, noz);
    }
    this.jetpackMesh.add(jpPack);
    this.jetpackMesh.scale.setScalar(0.8);
    this.jetpackMesh.position.set(0, 0.88, 0.14);
    this.jetpackMesh.rotation.x = -0.22;
    this.jetpackMesh.visible = false;
    this.root.add(this.jetpackMesh);

    // Gold Super Sneakers glowing sole trims near feet
    const snkMat = new THREE.MeshBasicMaterial({ color: '#ffd561' });
    const snkGeo = new THREE.BoxGeometry(0.18, 0.08, 0.36);
    for (const sx of [-0.16, 0.16]) {
      const sole = new THREE.Mesh(snkGeo, snkMat);
      sole.position.set(sx, 0.12, 0);
      sole.visible = false;
      this.root.add(sole);
      this.sneakersMeshes.push(sole);
    }

    scene.add(this.root);

    // Crisp grounded shadow disc beneath Sheru (tracks surface y cleanly during jumps!)
    const shadowMat = new THREE.MeshBasicMaterial({
      map: tex.getShadowBlobTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.85,
    });
    this.shadowBlob = new THREE.Mesh(
      new THREE.PlaneGeometry(PLAYER_SHADOW_SIZE_M, PLAYER_SHADOW_SIZE_M),
      shadowMat,
    );
    this.shadowBlob.rotation.x = -Math.PI / 2;
    this.shadowBlob.position.y = 0.03;
    scene.add(this.shadowBlob);

    this.mixer = new THREE.AnimationMixer(this.model);
    let hipsPosTrackInfo: { name: string; values: number[] } | null = null;
    for (const clip of gltf.animations) {
      if (clip.name === 'Jump') {
        hipsPosTrackInfo = this.buildHumanJumpClip(clip);
      }
      const act = this.mixer.clipAction(clip);
      this.actions.set(clip.name, act);
    }
    this.buildHangtimeAndJetpackClips(hipsPosTrackInfo);

    this.playClip('Idle', 0.1, true);
  }

  /**
   * Builds a natural athletic running-stride jump on the Jump clip:
   * - Uses sanitized Three.js Mixamo node names (`mixamorigHips`, `mixamorigLeftUpLeg`, etc.)
   *   so custom tracks actually replace the crooked raw GLB Jump tracks (zero PropertyBinding warnings).
   * - Preserves Hips Z-offset (-0.86 in +90° X-rotated SheruRig space) so Sheru's hips never sink into the floor.
   * - Animates a clean human hurdle/running leap (lead leg forward with relaxed knee, trail leg extended back,
   *   opposite arm forward, facing dead-straight ahead).
   */
  private buildHumanJumpClip(clip: THREE.AnimationClip): { name: string; values: number[] } | null {
    const dur = Math.max(0.5, clip.duration || 0.65);
    const times = [0, 0.22 * dur, 0.50 * dur, 0.78 * dur, dur];
    const deg = THREE.MathUtils.degToRad;

    const restQuat = (boneName: string, fallback: THREE.Quaternion): THREE.Quaternion => {
      const node = this.model.getObjectByName(boneName);
      return node ? node.quaternion.clone() : fallback.clone();
    };

    const poseKeys: Record<string, Array<[number, number, number]>> = {
      mixamorigHips: [
        [8, 0, 0],
        [6, 0, 0],
        [8, 0, 0],
        [10, 0, 0],
        [9, 0, 0],
      ],
      mixamorigSpine: [
        [8, 0, 0],
        [4, 0, 0],
        [6, 0, 0],
        [8, 0, 0],
        [8, 0, 0],
      ],
      mixamorigSpine1: [
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
      ],
      mixamorigSpine2: [
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
      ],
      // Lead leg: natural forward stride without frog-tucking knees to chest
      mixamorigLeftUpLeg: [
        [18, 0, 0],
        [34, 0, 0],
        [38, 0, 0],
        [22, 0, 0],
        [14, 0, 0],
      ],
      mixamorigLeftLeg: [
        [-26, 0, 0],
        [-36, 0, 0],
        [-38, 0, 0],
        [-22, 0, 0],
        [-16, 0, 0],
      ],
      mixamorigLeftFoot: [
        [0, 0, 0],
        [-8, 0, 0],
        [-6, 0, 0],
        [4, 0, 0],
        [6, 0, 0],
      ],
      // Trail leg: smooth push-off extension behind body, swinging forward to land
      mixamorigRightUpLeg: [
        [-16, 0, 0],
        [-18, 0, 0],
        [-10, 0, 0],
        [6, 0, 0],
        [12, 0, 0],
      ],
      mixamorigRightLeg: [
        [-14, 0, 0],
        [-28, 0, 0],
        [-34, 0, 0],
        [-20, 0, 0],
        [-14, 0, 0],
      ],
      mixamorigRightFoot: [
        [-14, 0, 0],
        [-12, 0, 0],
        [-6, 0, 0],
        [4, 0, 0],
        [6, 0, 0],
      ],
      // Natural opposite-arm sprint counterbalance
      mixamorigLeftArm: [
        [22, 10, -28],
        [24, 12, -34],
        [22, 10, -30],
        [18, 8, -22],
        [16, 6, -18],
      ],
      mixamorigRightArm: [
        [16, -6, -16],
        [14, -10, -24],
        [14, -10, -22],
        [16, -6, -14],
        [18, -4, -10],
      ],
      mixamorigLeftForeArm: [
        [2, 0, 68],
        [2, 0, 74],
        [2, 0, 72],
        [2, 0, 68],
        [2, 0, 64],
      ],
      mixamorigRightForeArm: [
        [2, 0, -72],
        [2, 0, -78],
        [2, 0, -76],
        [2, 0, -70],
        [2, 0, -66],
      ],
    };

    const euler = new THREE.Euler(0, 0, 0, 'YXZ');
    const qDelta = new THREE.Quaternion();
    const qFinal = new THREE.Quaternion();
    const fallbackId = new THREE.Quaternion();

    let capturedHipsPos: { name: string; values: number[] } | null = null;
    const keptTracks: THREE.KeyframeTrack[] = [];
    for (const track of clip.tracks) {
      const boneName = THREE.PropertyBinding.sanitizeNodeName(track.name.split('.')[0]);
      if (track.name.includes('Hips.position') && track instanceof THREE.VectorKeyframeTrack) {
        // SheruRig has +90° X rotation, so Hips local Z (-0.86) is vertical world height above ground!
        const vals = Float32Array.from(track.values);
        for (let i = 0; i < vals.length; i += 3) {
          vals[i] = 0;
          vals[i + 1] = 0.209;
          vals[i + 2] = -0.86;
        }
        const valArr = Array.from(vals);
        capturedHipsPos = { name: track.name, values: valArr.slice(0, 3) };
        keptTracks.push(new THREE.VectorKeyframeTrack(track.name, Array.from(track.times), valArr));
        continue;
      }
      if (track instanceof THREE.QuaternionKeyframeTrack && poseKeys[boneName]) {
        continue;
      }
      keptTracks.push(track);
    }

    for (const [boneName, frames] of Object.entries(poseKeys)) {
      const base = restQuat(boneName, fallbackId);
      const qVals: number[] = [];
      for (const [rx, ry, rz] of frames) {
        euler.set(deg(rx), deg(ry), deg(rz), 'YXZ');
        qDelta.setFromEuler(euler);
        qFinal.copy(base).multiply(qDelta).normalize();
        qVals.push(qFinal.x, qFinal.y, qFinal.z, qFinal.w);
      }
      keptTracks.push(new THREE.QuaternionKeyframeTrack(`${boneName}.quaternion`, times, qVals));
    }

    clip.tracks = keptTracks;
    clip.resetDuration();
    return capturedHipsPos;
  }

  private buildCustomPoseClip(
    name: string,
    times: number[],
    poseKeys: Record<string, Array<[number, number, number]>>,
    hipsPos: { name: string; values: number[] } | null,
  ): THREE.AnimationClip {
    const deg = THREE.MathUtils.degToRad;
    const euler = new THREE.Euler(0, 0, 0, 'YXZ');
    const qDelta = new THREE.Quaternion();
    const qFinal = new THREE.Quaternion();
    const fallbackId = new THREE.Quaternion();
    const tracks: THREE.KeyframeTrack[] = [];

    if (hipsPos) {
      const hVals: number[] = [];
      for (let i = 0; i < times.length; i++) {
        hVals.push(hipsPos.values[0], hipsPos.values[1], hipsPos.values[2]);
      }
      tracks.push(new THREE.VectorKeyframeTrack(hipsPos.name, times, hVals));
    }

    for (const [boneName, frames] of Object.entries(poseKeys)) {
      const node = this.model.getObjectByName(boneName);
      const base = node ? node.quaternion.clone() : fallbackId.clone();
      const qVals: number[] = [];
      for (const [rx, ry, rz] of frames) {
        euler.set(deg(rx), deg(ry), deg(rz), 'YXZ');
        qDelta.setFromEuler(euler);
        qFinal.copy(base).multiply(qDelta).normalize();
        qVals.push(qFinal.x, qFinal.y, qFinal.z, qFinal.w);
      }
      tracks.push(new THREE.QuaternionKeyframeTrack(`${boneName}.quaternion`, times, qVals));
    }

    const customClip = new THREE.AnimationClip(name, times[times.length - 1], tracks);
    customClip.resetDuration();
    return customClip;
  }

  private buildHangtimeAndJetpackClips(hipsPos: { name: string; values: number[] } | null): void {
    const hangtimeClip = this.buildCustomPoseClip(
      'Hangtime',
      [0, 0.4, 0.8],
      {
        mixamorigHips: [[8, 0, 0], [10, 0, 0], [8, 0, 0]],
        mixamorigSpine: [[6, 0, 0], [8, 0, 0], [6, 0, 0]],
        mixamorigSpine1: [[0, 0, 0], [2, 0, 0], [0, 0, 0]],
        mixamorigLeftUpLeg: [[28, 0, 0], [22, 0, 0], [28, 0, 0]],
        mixamorigLeftLeg: [[-36, 0, 0], [-42, 0, 0], [-36, 0, 0]],
        mixamorigLeftFoot: [[-4, 0, 0], [-2, 0, 0], [-4, 0, 0]],
        mixamorigRightUpLeg: [[-4, 0, 0], [-9, 0, 0], [-4, 0, 0]],
        mixamorigRightLeg: [[-40, 0, 0], [-46, 0, 0], [-40, 0, 0]],
        mixamorigRightFoot: [[-6, 0, 0], [-4, 0, 0], [-6, 0, 0]],
        mixamorigLeftArm: [[20, 10, -32], [22, 12, -36], [20, 10, -32]],
        mixamorigRightArm: [[14, -10, -24], [16, -12, -28], [14, -10, -24]],
        mixamorigLeftForeArm: [[2, 0, 68], [2, 0, 72], [2, 0, 68]],
        mixamorigRightForeArm: [[2, 0, -72], [2, 0, -76], [2, 0, -72]],
      },
      hipsPos,
    );
    this.actions.set('Hangtime', this.mixer.clipAction(hangtimeClip));

    const jetpackClip = this.buildCustomPoseClip(
      'Jetpack',
      [0, 0.45, 0.9],
      {
        mixamorigHips: [[14, 0, 0], [16, 0, 0], [14, 0, 0]],
        mixamorigSpine: [[10, 0, 0], [12, 0, 0], [10, 0, 0]],
        mixamorigSpine1: [[6, 0, 0], [8, 0, 0], [6, 0, 0]],
        mixamorigLeftUpLeg: [[-8, 0, 0], [-12, 0, 0], [-8, 0, 0]],
        mixamorigLeftLeg: [[-26, 0, 0], [-30, 0, 0], [-26, 0, 0]],
        mixamorigLeftFoot: [[-10, 0, 0], [-12, 0, 0], [-10, 0, 0]],
        mixamorigRightUpLeg: [[-14, 0, 0], [-10, 0, 0], [-14, 0, 0]],
        mixamorigRightLeg: [[-34, 0, 0], [-28, 0, 0], [-34, 0, 0]],
        mixamorigRightFoot: [[-12, 0, 0], [-10, 0, 0], [-12, 0, 0]],
        mixamorigLeftArm: [[-8, 10, -18], [-12, 12, -22], [-8, 10, -18]],
        mixamorigRightArm: [[-8, -10, -12], [-12, -12, -14], [-8, -10, -12]],
        mixamorigLeftForeArm: [[2, 0, 32], [2, 0, 36], [2, 0, 32]],
        mixamorigRightForeArm: [[2, 0, -34], [2, 0, -38], [2, 0, -34]],
      },
      hipsPos,
    );
    this.actions.set('Jetpack', this.mixer.clipAction(jetpackClip));
  }

  resetToIntro(): void {
    this.targetLane = 0;
    this.lastSafeLane = 0;
    this.laneStartX = 0;
    this.laneEndX = 0;
    this.laneTimer = 1;
    this.laneDir = 1;
    this.lastSpeed = this.tuning.minSpeed;
    this.laneDuration = computeScaledLateralSpanDurationSec(
      this.tuning.laneWidth,
      this.tuning.laneWidth,
      this.lastSpeed,
    );
    this.x = 0;
    this.prevX = 0;
    this.y = 0;
    this.vy = 0;
    this.grounded = true;
    this.coyoteTimer = 0;
    this.jumpedThisAirtime = false;
    this.fastFalling = false;
    this.slideTimer = 0;
    this.stumbleTimer = 0;
    this.invulnTimer = 0;
    this.bankAngle = 0;
    this.dodgeYaw = 0;
    this.squashY = 1;
    this.airtimeElapsed = 0;
    this.landingDipTimer = 0;
    this.hoverSpinTimer = 0;
    this.stumbleRecoilTimer = 0;
    this.stumbleTripTimer = 0;
    this.slideBlendStarted = false;
    this.archTuckHoldElapsed = 0;
    this.slideTrailTimer = 0;
    this.currentSurface = 'road';
    this.hoverboardActive = false;
    this.hoverDoubleJumpAvailable = false;
    this.jetpackActive = false;
    this.sneakersActive = false;
    this.coyoteTimer = 0;
    this.forgivingJumpTimer = 0;
    this.lastSupportY = 0;
    this.pendingLandingJump = false;
    this.hoverboardMesh.visible = false;
    this.jetpackMesh.visible = false;
    for (const m of this.sneakersMeshes) m.visible = false;
    this.model.position.y = 0;
    this.state = 'idle';
    this.root.position.set(0, 0, 0);
    this.root.rotation.set(0, 0, 0);
    this.root.scale.set(1, 1, 1);
    this.playClip('Idle', 0.12, true);
  }

  setHoverboardActive(active: boolean): void {
    this.hoverboardActive = active;
    this.hoverDoubleJumpAvailable = active;
    this.hoverboardMesh.visible = active;
    this.model.position.y = active ? PLAYER_HOVERBOARD_OFFSET_Y : 0;
  }

  setJetpackActive(active: boolean): void {
    this.jetpackActive = active;
    this.jetpackMesh.visible = active;
    if (active) {
      this.grounded = false;
      this.coyoteTimer = 0;
      this.forgivingJumpTimer = 0;
      this.pendingLandingJump = false;
      this.jumpedThisAirtime = true;
      this.fastFalling = false;
      this.slideTimer = 0;
      this.slideBlendStarted = false;
      this.archTuckHoldElapsed = 0;
      this.airtimeElapsed = 0;
      this.hoverSpinTimer = 0;
      this.vy = 0;
      this.state = 'jump';
      this.invulnTimer = Math.max(this.invulnTimer, 0.5);
      this.playClip('Jetpack', 0.14, true);
    } else {
      // Smooth safe descent grace when jetpack fuel expires
      this.invulnTimer = Math.max(this.invulnTimer, 1.35);
      this.vy = Math.min(this.vy, -2.2);
      this.airtimeElapsed = 0;
      this.playClip('Hangtime', 0.14, true);
    }
  }

  setSneakersActive(active: boolean): void {
    this.sneakersActive = active;
    for (const m of this.sneakersMeshes) m.visible = active;
  }

  setTutorialSafeMode(enabled: boolean): void {
    this.tutorialSafeMode = enabled;
  }

  revive(): void {
    const wasStumbling = this.state === 'stumble';
    this.slideTimer = 0;
    this.slideBlendStarted = false;
    this.archTuckHoldElapsed = 0;
    this.stumbleTimer = 0;
    this.fastFalling = false;
    this.airtimeElapsed = 0;
    this.landingDipTimer = 0;
    this.hoverSpinTimer = 0;
    this.stumbleRecoilTimer = 0;
    this.stumbleTripTimer = 0;
    this.hoverDoubleJumpAvailable = false;
    this.hoverboardActive = false;
    this.hoverboardMesh.visible = false;
    this.model.position.y = 0;
    this.sneakersActive = false;
    for (const m of this.sneakersMeshes) m.visible = false;
    this.jetpackActive = false;
    this.jetpackMesh.visible = false;
    this.x = this.targetLane * this.tuning.laneWidth;
    this.prevX = this.x;
    this.laneStartX = this.x;
    this.laneEndX = this.x;
    this.laneTimer = 1;
    this.laneDuration = 0.16;
    this.bankAngle = 0;
    this.dodgeYaw = 0;
    this.squashY = 1;
    this.root.rotation.set(0, 0, 0);
    this.root.position.set(this.x, 0, 0);
    this.vy = 0;
    this.y = 0;
    this.grounded = true;
    this.coyoteTimer = 0;
    this.forgivingJumpTimer = 0;
    this.lastSupportY = 0;
    this.pendingLandingJump = false;
    this.pendingLandingSlide = false;
    this.jumpedThisAirtime = false;
    this.invulnTimer = 2.5;
    this.edgeBounceTimer = 0;
    this.state = 'run';
    this.input.clearBuffer();
    if (wasStumbling) {
      this.events.emit('StumbleRecovered', {});
    }
    this.playClip('Run', 0.12, true);
  }
  startRun(): void {
    this.slideTimer = 0;
    this.slideBlendStarted = false;
    this.archTuckHoldElapsed = 0;
    this.pendingLandingSlide = false;
    this.state = 'run';
    this.playClip('Run', 0.14, true);
  }

  handleAction(action: MotorAction, nowSec: number): void {
    if (this.state === 'idle' || this.state === 'crash') return;

    if (!this.tryExecuteAction(action)) {
      // Buffer in 0.45s window so early swipes execute immediately upon landing!
      this.input.queueAction(action, nowSec);
    }
  }

  private tryExecuteAction(action: MotorAction): boolean {
    if (this.state === 'crash') return false;

    if (action === 'left' || action === 'right') {
      const dir: -1 | 1 = action === 'left' ? -1 : 1;
      const nextLane = Math.max(-1, Math.min(1, this.targetLane + dir));
      if (nextLane === this.targetLane) {
        // Forgiving wall-scrape bounce at road edge (visual/audio juice only — never a stumble)
        this.edgeBounceTimer = 0.16;
        this.edgeBounceDir = dir;
        this.events.emit('EdgeBounce', { side: dir });
        return true;
      }
      this.lastSafeLane = this.targetLane;
      this.targetLane = nextLane;
      this.laneStartX = this.x;
      this.laneEndX = nextLane * this.tuning.laneWidth;
      this.laneDir = this.laneEndX >= this.laneStartX ? 1 : -1;
      this.laneDuration = computeScaledLateralSpanDurationSec(
        this.laneEndX - this.laneStartX,
        this.tuning.laneWidth,
        this.lastSpeed,
      );
      this.laneTimer = 0;
      this.events.emit('LaneChangeStarted', { fromLane: this.lastSafeLane, toLane: nextLane, dir });
      return true;
    }

    if (action === 'jump') {
      if (this.jetpackActive) return true;
      const targetJumpHeight = this.sneakersActive
        ? Math.max(2.55, this.tuning.jumpHeight * 1.68)
        : this.tuning.jumpHeight;

      if (
        this.grounded ||
        this.coyoteTimer > 0 ||
        shouldTriggerForgivingJump(this.forgivingJumpTimer, this.grounded, this.jumpedThisAirtime)
      ) {
        const wasSliding = this.state === 'slide';
        this.slideTimer = 0;
        this.slideBlendStarted = false;
        this.archTuckHoldElapsed = 0;
        this.grounded = false;
        this.coyoteTimer = 0;
        this.forgivingJumpTimer = 0;
        this.pendingLandingJump = false;
        this.pendingLandingSlide = false;
        this.jumpedThisAirtime = true;
        this.fastFalling = false;
        this.hoverDoubleJumpAvailable = this.hoverboardActive;
        this.airtimeElapsed = 0;
        this.hoverSpinTimer = 0;
        this.landingDipTimer = 0;
        this.squashY = 1.11;
        const gNorm = 9.81 * this.tuning.jumpGravityMultNormal;
        this.vy = computeJumpVelocity(targetJumpHeight, this.tuning.jumpGravityMultNormal);
        this.state = 'jump';
        const expectedAirtime = (2 * this.vy) / gNorm;
        this.playClip('Jump', 0.06, false, Math.min(JUMP_LAUNCH_CLIP_MAX_SEC, expectedAirtime));
        this.events.emit('JumpStarted', { fastFromSlide: wasSliding || this.sneakersActive });
        return true;
      }
      // Active 24K Hoverboard grants one crisp mid-air boost jump with a 360° kick-spin
      if (this.hoverboardActive && this.hoverDoubleJumpAvailable) {
        this.hoverDoubleJumpAvailable = false;
        this.fastFalling = false;
        this.pendingLandingJump = false;
        this.slideTimer = 0;
        this.slideBlendStarted = false;
        this.archTuckHoldElapsed = 0;
        this.jumpedThisAirtime = true;
        this.airtimeElapsed = 0;
        this.hoverSpinTimer = HOVERBOARD_DOUBLE_JUMP_SPIN_SEC;
        this.squashY = 1.12;
        const gNorm = 9.81 * this.tuning.jumpGravityMultNormal;
        const doubleJumpH = this.sneakersActive
          ? Math.min(1.65, targetJumpHeight * 0.62)
          : targetJumpHeight * 0.88;
        this.vy = computeJumpVelocity(doubleJumpH, this.tuning.jumpGravityMultNormal);
        this.state = 'jump';
        const expectedAirtime = (2 * this.vy) / gNorm;
        this.playClip('Jump', 0.05, false, Math.min(JUMP_LAUNCH_CLIP_MAX_SEC, expectedAirtime));
        this.events.emit('JumpStarted', { fastFromSlide: true });
        return true;
      }
      // Latch descending jump presses so tall Super Sneakers drops re-jump cleanly on landing
      if (shouldLatchLandingJump(this.grounded, this.vy, this.jetpackActive)) {
        this.pendingLandingJump = true;
      }
      return false; // Queue in 0.45s buffer while mid-air!
    }

    if (action === 'slide') {
      if (this.jetpackActive) return true;
      this.pendingLandingJump = false;
      if (!this.grounded) {
        // Fast-fall slam (altitude-aware downward snap + 4.10x gravity) + latched auto-slide upon landing!
        if (!this.fastFalling) {
          this.fastFalling = true;
          this.vy = computeFastDropVelocity(this.vy, this.y);
          this.events.emit('FastFallStarted', {});
        }
        this.pendingLandingSlide = true;
        return true;
      }
      this.pendingLandingSlide = false;
      if (this.state === 'stumble') {
        this.stumbleTimer = 0;
        this.events.emit('StumbleRecovered', {});
      }
      if (this.state !== 'slide') {
        this.state = 'slide';
        this.slideTimer = this.tuning.slideDuration;
        this.slideBlendStarted = false;
        this.archTuckHoldElapsed = 0;
        this.playClip('Slide', 0.05, false, this.tuning.slideDuration * 0.85, 0.08);
        this.events.emit('SlideStarted', { inAir: false });
      } else if (this.slideTimer < this.tuning.slideDuration * 0.6) {
        // Restart Slide clip if re-swiped mid-roll so Sheru never freezes on clamped tail frame
        this.slideTimer = this.tuning.slideDuration;
        this.slideBlendStarted = false;
        this.archTuckHoldElapsed = 0;
        this.playClip('Slide', 0.05, false, this.tuning.slideDuration * 0.85, 0.08);
      }
      return true;
    }

    return false;
  }

  update(
    dt: number,
    nowSec: number,
    speedNorm: number,
    chunks: readonly ActiveChunk[],
    inspectorDangerActive: boolean,
    currentSpeed = this.tuning.minSpeed,
  ): void {
    this.elapsed += dt;
    this.lastSpeed = currentSpeed;

    if (this.state === 'idle') {
      this.mixer.update(dt);
      this.updateShadowDisc(0);
      return;
    }

    if (this.state === 'crash') {
      this.mixer.update(dt);
      const supportY = this.sampleSupportInfo(chunks).height;
      const floorY = this.y >= supportY - 0.1 ? supportY : 0;
      this.y = Math.max(floorY, this.y - 9.8 * dt);
      this.root.position.set(this.x, this.y, 0);
      this.updateShadowDisc(floorY);
      return;
    }

    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    if (this.stumbleTimer > 0) {
      this.stumbleTimer = Math.max(0, this.stumbleTimer - dt);
      if (this.stumbleTimer === 0 && this.state === 'stumble') {
        this.state = this.grounded ? 'run' : 'jump';
        this.events.emit('StumbleRecovered', {});
        this.playClip(this.grounded ? (speedNorm > 0.62 ? 'FastRun' : 'Run') : 'Hangtime', 0.14, true);
      }
    }

    // Consume 0.45s queued action as soon as conditions allow
    if (this.coyoteTimer > 0) {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }
    if (this.forgivingJumpTimer > 0) {
      this.forgivingJumpTimer = Math.max(0, this.forgivingJumpTimer - dt);
    }
    const buffered = this.input.consumeBuffer(nowSec, (act) => {
      if (act === 'jump') {
        return (
          this.grounded ||
          this.coyoteTimer > 0 ||
          shouldTriggerForgivingJump(this.forgivingJumpTimer, this.grounded, this.jumpedThisAirtime)
        );
      }
      if (act === 'slide') return this.grounded;
      return true;
    });
    if (buffered) {
      this.tryExecuteAction(buffered);
    }

    // Speed-scaled Lane X OutCubic interpolation (0.185s opening -> 0.105s top speed)
    this.prevX = this.x;
    if (this.laneTimer < 1) {
      this.laneTimer = Math.min(1, this.laneTimer + dt / Math.max(0.05, this.laneDuration));
      const ease = 1 - Math.pow(1 - this.laneTimer, 3);
      this.x = this.laneStartX + (this.laneEndX - this.laneStartX) * ease;
    } else {
      this.x = this.targetLane * this.tuning.laneWidth;
    }

    // Sample surface height underneath Sheru (ground 0m, ramp slope, or vehicle rooftop!)
    const support = this.sampleSupportInfo(chunks);
    const supportY = support.height;
    if (
      this.grounded &&
      !this.jumpedThisAirtime &&
      this.lastSupportY - supportY >= RAMP_EDGE_DROP_THRESHOLD_M
    ) {
      this.forgivingJumpTimer = FORGIVING_JUMP_WINDOW_SEC;
    }
    this.lastSupportY = supportY;
    this.currentSurface = supportY >= 1.85 ? 'roof' : 'road';

    // Apply Slide timer, hold tucked beneath low arches until overhead clearance opens, and crossfade smoothly
    if (this.state === 'slide') {
      this.slideTimer = Math.max(0, this.slideTimer - dt);
      if (this.grounded) {
        this.slideTrailTimer -= dt;
        if (this.slideTrailTimer <= 0) {
          this.slideTrailTimer = 0.20;
          this.events.emit('SlideTrail', { surface: this.currentSurface });
        }
      }
      const overheadBlocked = this.hasLowOverheadObstacle(chunks);
      if (this.slideTimer <= 0.12 && !this.slideBlendStarted && this.grounded && !overheadBlocked) {
        this.slideBlendStarted = true;
        this.playClip(speedNorm > 0.62 ? 'FastRun' : 'Run', 0.12, true);
      }
      if (this.slideTimer <= 0) {
        if (shouldHoldSlideForOverhead(this.slideTimer, this.archTuckHoldElapsed, overheadBlocked)) {
          this.archTuckHoldElapsed += dt;
          this.slideBlendStarted = false;
        } else {
          this.archTuckHoldElapsed = 0;
          this.slideBlendStarted = false;
          this.state = this.grounded ? 'run' : 'jump';
          this.playClip(
            this.grounded ? (speedNorm > 0.62 ? 'FastRun' : 'Run') : 'Hangtime',
            0.10,
            true,
          );
        }
      }
    } else {
      this.archTuckHoldElapsed = 0;
      this.slideTrailTimer = 0;
    }

    if (this.jetpackActive) {
      // Jetpack Flight altitude (7.6m sky cruise) + dedicated Jetpack clip
      this.grounded = false;
      this.coyoteTimer = 0;
      this.fastFalling = false;
      this.airtimeElapsed = 0;
      this.vy = 0;
      this.y += (7.6 - this.y) * Math.min(1, dt * 6.5);
      this.state = 'jump';
      if (this.currentClipName !== 'Jetpack') {
        this.playClip('Jetpack', 0.14, true);
      }
    } else {
      // Vertical physics (2.40x normal / 4.10x fast-fall / 2.45x slide gravity)
      const gravMult = this.fastFalling
        ? this.tuning.jumpGravityMultFastFall
        : this.state === 'slide'
          ? this.tuning.slideGravityMult
          : this.tuning.jumpGravityMultNormal;

      if (!this.grounded || this.y > supportY + 0.02) {
        if (this.grounded && !this.jumpedThisAirtime) {
          if (this.vy >= COYOTE_MIN_VY) {
            this.coyoteTimer = COYOTE_WINDOW_SEC;
          }
          if (this.hoverboardActive) {
            this.hoverDoubleJumpAvailable = true;
          }
        }
        this.airtimeElapsed += dt;
        this.vy -= 9.81 * gravMult * dt;
        this.y += this.vy * dt;
        if (this.y <= supportY) {
          this.y = supportY;
          const wasFast = this.fastFalling;
          const impactVy = this.vy;
          const landingMetrics = computeImpactLandingResponse(impactVy, wasFast);
          this.vy = 0;
          this.grounded = true;
          this.coyoteTimer = 0;
          this.jumpedThisAirtime = false;
          this.fastFalling = false;
          this.airtimeElapsed = 0;
          this.hoverSpinTimer = 0;
          this.hoverDoubleJumpAvailable = false;
          this.squashY = landingMetrics.squashScaleY;
          this.landingDipMax = landingMetrics.dipDurationSec;
          this.landingDipTimer = this.landingDipMax;
          this.currentSurface = supportY >= 1.85 ? 'roof' : 'road';
          this.events.emit('Landed', {
            fromFastFall: wasFast,
            ySurface: supportY,
            surface: this.currentSurface,
            impactDipM: landingMetrics.cameraDipM,
            tier: landingMetrics.tier,
            dustCount: landingMetrics.dustCount,
            thudVolume: landingMetrics.thudVolume,
          });

          // Execute queued slide/jump or latched descending slide/jump immediately upon touch down!
          const nextBuf = this.input.consumeBuffer(nowSec, () => true);
          if (nextBuf) {
            this.pendingLandingJump = false;
            this.pendingLandingSlide = false;
            this.tryExecuteAction(nextBuf);
          } else if (this.pendingLandingSlide) {
            this.pendingLandingSlide = false;
            this.pendingLandingJump = false;
            this.tryExecuteAction('slide');
          } else if (this.pendingLandingJump) {
            this.pendingLandingJump = false;
            this.tryExecuteAction('jump');
          } else if (this.state !== 'stumble' && this.state !== 'slide') {
            this.state = 'run';
            this.playClip(speedNorm > 0.62 ? 'FastRun' : 'Run', 0.10, true);
          }
        } else {
          this.grounded = false;
          if (this.vy < COYOTE_MIN_VY) {
            this.coyoteTimer = 0;
          }
          if (this.state === 'jump') {
            const stage = computeAirborneStage(this.airtimeElapsed, this.vy, false);
            if (stage === 'hangtime' && this.currentClipName !== 'Hangtime') {
              this.playClip('Hangtime', 0.12, true);
            }
          }
        }
      } else {
        // Smoothly glue to ascending ramp / flat surface with framerate-independent damping
        this.coyoteTimer = 0;
        this.jumpedThisAirtime = false;
        this.airtimeElapsed = 0;
        this.y += (supportY - this.y) * (1 - Math.exp(-dt * 28));
      }
    }

    // Ensure Run <-> FastRun is ALWAYS active when running on ground (never stuck skating on Slide/Idle)
    if (this.state === 'run' && this.grounded && !this.jetpackActive) {
      const want = speedNorm > 0.62 ? 'FastRun' : 'Run';
      const curAct = this.actions.get(want);
      if (this.currentClipName !== want || !curAct || !curAct.isRunning()) {
        this.playClip(want, 0.18, true);
      }
    }

    if (this.hoverSpinTimer > 0) {
      this.hoverSpinTimer = Math.max(0, this.hoverSpinTimer - dt);
    }
    if (this.landingDipTimer > 0) {
      this.landingDipTimer = Math.max(0, this.landingDipTimer - dt);
    }
    if (this.stumbleRecoilTimer > 0) {
      this.stumbleRecoilTimer = Math.max(0, this.stumbleRecoilTimer - dt);
    }
    if (this.stumbleTripTimer > 0) {
      this.stumbleTripTimer = Math.max(0, this.stumbleTripTimer - dt);
    }

    if (this.edgeBounceTimer > 0) {
      this.edgeBounceTimer = Math.max(0, this.edgeBounceTimer - dt);
    }

    const rampPitchRad = computeTargetRampPitchRad(
      support.onRamp,
      this.grounded,
      this.jetpackActive,
      this.state === 'slide',
    );
    if (this.hoverboardActive) {
      this.hoverboardMesh.position.y = 0.07 + Math.sin(this.elapsed * 9) * 0.02;
      this.hoverboardMesh.rotation.z = this.bankAngle * 0.65;
      const targetBoardPitch = !this.grounded
        ? Math.max(-0.18, Math.min(0.24, this.vy * 0.022))
        : rampPitchRad;
      this.hoverboardMesh.rotation.x +=
        (targetBoardPitch - this.hoverboardMesh.rotation.x) * (1 - Math.exp(-dt * 18));
    }

    const edgePhase = this.edgeBounceTimer > 0 ? Math.sin(Math.PI * (this.edgeBounceTimer / 0.16)) : 0;
    const edgeNudge = this.edgeBounceDir * 0.14 * edgePhase;
    const edgeLean = this.edgeBounceDir * -0.18 * edgePhase;

    // Update position & AnimationMixer (playback speed gently scales with game speed!)
    this.root.position.set(this.x + edgeNudge, this.y, 0);
    const holdingSlideTuck = this.state === 'slide' && this.archTuckHoldElapsed > 0;
    if (holdingSlideTuck) {
      const slideAct = this.actions.get('Slide');
      if (slideAct) {
        slideAct.time = Math.min(slideAct.time, slideAct.getClip().duration * 0.72);
      }
    }
    const mixerSpeed = holdingSlideTuck
      ? 0
      : this.jetpackActive
        ? 1.0
        : this.state === 'run'
          ? 0.92 + speedNorm * 0.34
          : 1.0;
    this.mixer.update(dt * mixerSpeed);

    // Layer bell-curve dodge lean, directional stumble recoil, double-jump spin, landing dip, & squash-stretch
    if (this.laneTimer < 1) {
      const targetBank = computeLaneBellLeanRad(this.laneTimer, this.laneDir, MAX_BELL_LEAN_RAD);
      const targetYaw = this.laneDir * -0.28 * Math.sin(Math.PI * this.laneTimer);
      const leanAlpha = 1 - Math.exp(-dt * 34);
      this.bankAngle += (targetBank - this.bankAngle) * leanAlpha;
      this.dodgeYaw += (targetYaw - this.dodgeYaw) * leanAlpha;
    } else {
      const damp = Math.exp(-dt * 16);
      this.bankAngle *= damp;
      this.dodgeYaw *= damp;
    }
    this.squashY += (1 - this.squashY) * (1 - Math.exp(-dt * 16));
    const xzScale = 1 / Math.sqrt(Math.max(0.75, this.squashY));
    this.root.scale.set(xzScale, this.squashY, xzScale);

    const recoilLean = computeDirectionalRecoilRad(
      this.stumbleRecoilTimer,
      STUMBLE_RECOIL_DURATION_SEC,
      this.stumbleRecoilSide,
      0.42,
    );
    const spinYaw = computeHoverboardDoubleJumpSpinRad(this.hoverSpinTimer, HOVERBOARD_DOUBLE_JUMP_SPIN_SEC);
    const landingDip =
      this.landingDipTimer > 0 && this.landingDipMax > 0
        ? -0.18 * Math.sin(Math.PI * (this.landingDipTimer / this.landingDipMax))
        : 0;
    const tripPitch =
      this.stumbleTripTimer > 0 ? -0.24 * Math.sin(Math.PI * (this.stumbleTripTimer / 0.28)) : 0;

    if (this.spineBone) {
      this.spineBone.rotation.z = this.baseSpineRotZ + this.bankAngle + recoilLean * 0.85 + edgeLean * 0.8;
    }
    this.root.rotation.z = this.bankAngle * 0.45 + recoilLean * 0.55 + edgeLean * 0.6;
    this.root.rotation.y = this.dodgeYaw - recoilLean * 0.45 + spinYaw;
    const rampBodyLean = this.hoverboardActive ? rampPitchRad * 0.28 : rampPitchRad * 0.42;
    const targetPitchX = (this.jetpackActive ? -0.24 : 0) + rampBodyLean + landingDip + tripPitch;
    this.root.rotation.x += (targetPitchX - this.root.rotation.x) * (1 - Math.exp(-dt * 16));
    if (this.headBone) {
      this.headBone.rotation.z = -(this.bankAngle + recoilLean * 0.4) * 0.35;
    }

    // Stride-synced footstep hook (AnimationEvent equivalent)
    if (this.grounded && !this.jetpackActive && (this.state === 'run' || this.state === 'stumble')) {
      const runAct = this.actions.get(this.currentClipName);
      if (runAct) {
        const dur = Math.max(0.2, runAct.getClip().duration);
        const phase = (runAct.time % dur) / dur;
        if ((this.lastFootstepPhase < 0.22 && phase >= 0.22) || (this.lastFootstepPhase < 0.72 && phase >= 0.72)) {
          this.events.emit('Footstep', { side: phase < 0.5 ? 'left' : 'right', surface: this.currentSurface });
        }
        this.lastFootstepPhase = phase;
      }
    }

    // Update ground blob shadow onto current surface
    this.updateShadowDisc(supportY);

    // Check Obstacle Collisions first (disabled while flying high on Jetpack!)
    if (!this.jetpackActive && this.invulnTimer <= 0) {
      this.checkObstacleCollisions(chunks, inspectorDangerActive);
    }

    // Keep buses physically solid along their sides EVEN during stumble/invuln so Sheru never passes through a bus
    if (!this.jetpackActive) {
      this.enforceSolidVehicleWalls(chunks);
    }
  }

  private isSolidVehicle(kind: ActiveObstacle['kind']): boolean {
    return (
      kind === 'vip_double_bus' ||
      kind === 'moving_double_bus' ||
      kind === 'vault_coach' ||
      kind === 'jet_shuttle' ||
      kind === 'moving_jet_shuttle' ||
      kind === 'ramp_coach' ||
      kind === 'train_ramp' ||
      isTrainKind(kind)
    );
  }

  private enforceSolidVehicleWalls(chunks: readonly ActiveChunk[]): void {
    const playerHalfW = PLAYER_HALF_WIDTH_M;
    const playerZHalf = PLAYER_HALF_DEPTH_M;
    let pushed = false;

    for (const chunk of chunks) {
      const cz = chunk.group.position.z;
      for (const obs of chunk.obstacles) {
        if (!obs.mesh.visible || !this.isSolidVehicle(obs.kind)) continue;
        const worldFront = cz + obs.zFrontLocal + obs.dynamicOffsetZ;
        const worldBack = cz + obs.zBackLocal + obs.dynamicOffsetZ;

        // Only push laterally when beside the solid body (matching alongsideBody check), not in front of nose
        if (worldFront <= playerZHalf + 0.35 || worldBack >= playerZHalf) continue;
        if ((obs.kind === 'ramp_coach' || obs.kind === 'train_ramp') && 0 >= worldFront - RAMP_LENGTH_M - 0.25) {
          const frac = Math.max(0, Math.min(1, (worldFront - 0) / RAMP_LENGTH_M));
          const slopeH = frac * obs.heightTop;
          if (this.y >= slopeH - this.tuning.ankleStepUpTolerance) continue;
        }
        if (this.y >= obs.heightTop - this.tuning.ankleStepUpTolerance) continue;

        const obsHalfW = obs.width * 0.5;
        const totalHalf = playerHalfW + obsHalfW;
        const dx = Math.abs(this.x - obs.x);
        if (dx >= totalHalf) continue;

        const sideDir: -1 | 1 =
          this.lastSafeLane < obs.lane
            ? -1
            : this.lastSafeLane > obs.lane
              ? 1
              : this.prevX <= obs.x
                ? -1
                : 1;

        this.x = obs.x + sideDir * (totalHalf + 0.04);
        const safeAdjacent = Math.max(-1, Math.min(1, obs.lane + sideDir));
        if (this.targetLane === obs.lane) {
          this.laneStartX = this.x;
          this.targetLane = safeAdjacent;
          this.lastSafeLane = safeAdjacent;
          this.laneEndX = safeAdjacent * this.tuning.laneWidth;
          this.laneDir = this.laneEndX >= this.laneStartX ? 1 : -1;
          this.laneDuration = computeScaledLateralSpanDurationSec(
            this.laneEndX - this.laneStartX,
            this.tuning.laneWidth,
            this.lastSpeed,
          );
          this.laneTimer = 0;
        }
        pushed = true;
      }
    }

    if (pushed) {
      this.root.position.x = this.x;
      this.shadowBlob.position.x = this.x;
    }
  }

  private sampleSupportInfo(chunks: readonly ActiveChunk[]): { height: number; onRamp: boolean } {
    let bestH = 0;
    let onRamp = false;
    for (const chunk of chunks) {
      const cz = chunk.group.position.z;
      for (const obs of chunk.obstacles) {
        if (!obs.mesh.visible) continue;
        const obsHalfW = obs.width * 0.5;
        const worldFront = cz + obs.zFrontLocal + obs.dynamicOffsetZ;
        const worldBack = cz + obs.zBackLocal + obs.dynamicOffsetZ;
        if (0 <= worldFront + 0.15 && 0 >= worldBack - 0.15 && Math.abs(this.x - obs.x) <= obsHalfW) {
          if (obs.kind === 'ramp_coach' || obs.kind === 'train_ramp') {
            const rampEndZ = worldFront - RAMP_LENGTH_M;
            if (0 >= rampEndZ) {
              const frac = Math.max(0, Math.min(1, (worldFront - 0) / RAMP_LENGTH_M));
              const slopeH = frac * obs.heightTop;
              const enteredFromFront =
                Math.abs(this.prevX - obs.x) <= obsHalfW + 0.15 && this.y >= slopeH - 0.55;
              if (
                (this.y >= slopeH - this.tuning.ankleStepUpTolerance || enteredFromFront) &&
                slopeH >= bestH
              ) {
                bestH = slopeH;
                onRamp = frac > 0.02 && frac < 0.98;
              }
            } else if (this.y >= obs.heightTop - this.tuning.ankleStepUpTolerance) {
              if (obs.heightTop >= bestH) {
                bestH = obs.heightTop;
                onRamp = false;
              }
            }
          } else if (
            obs.kind === 'vault_coach' ||
            obs.kind === 'jet_shuttle' ||
            obs.kind === 'vip_double_bus' ||
            obs.kind === 'moving_double_bus' ||
            obs.kind === 'moving_jet_shuttle' ||
            isTrainKind(obs.kind)
          ) {
            if (this.y >= obs.heightTop - this.tuning.ankleStepUpTolerance) {
              if (obs.heightTop >= bestH) {
                bestH = obs.heightTop;
                onRamp = false;
              }
            }
          }
        }
      }
    }
    return { height: bestH, onRamp };
  }

  private hasLowOverheadObstacle(chunks: readonly ActiveChunk[]): boolean {
    const standing = getPlayerCollisionBox(false);
    const slideHeight = getPlayerCollisionBox(true).height;
    const standTop = this.y + standing.height;
    const minBeamBottom = this.y + slideHeight * 0.5;
    for (const chunk of chunks) {
      const cz = chunk.group.position.z;
      for (const obs of chunk.obstacles) {
        if (!obs.mesh.visible) continue;
        if (obs.heightBottom <= minBeamBottom || obs.heightBottom >= standTop + 0.08) continue;
        const worldFront = cz + obs.zFrontLocal + obs.dynamicOffsetZ;
        const worldBack = cz + obs.zBackLocal + obs.dynamicOffsetZ;
        if (worldFront < -standing.halfDepth - 0.14 || worldBack > standing.halfDepth + 0.14) continue;
        if (Math.abs(this.x - obs.x) < obs.width * 0.5 + standing.halfWidth) {
          return true;
        }
      }
    }
    return false;
  }

  private checkObstacleCollisions(chunks: readonly ActiveChunk[], inspectorDangerActive: boolean): void {
    const box = getPlayerCollisionBox(this.state === 'slide');
    const playerHalfW = box.halfWidth;
    const playerHeight = box.height;
    const playerBottom = this.y;
    const playerTop = this.y + playerHeight;
    const playerZHalf = box.halfDepth;

    for (const chunk of chunks) {
      const cz = chunk.group.position.z;
      for (const obs of chunk.obstacles) {
        if (obs.stumbledAlready || !obs.mesh.visible) continue;
        const worldFront = cz + obs.zFrontLocal + obs.dynamicOffsetZ;
        const worldBack = cz + obs.zBackLocal + obs.dynamicOffsetZ;
        if (playerZHalf < worldBack || -playerZHalf > worldFront) continue;

        const obsHalfW = obs.width * 0.5;
        const dx = Math.abs(this.x - obs.x);
        const totalHalf = playerHalfW + obsHalfW;
        if (dx >= totalHalf) continue;

        // Ramp front slopes safely onto rooftop — skip collision if walking onto slope or above slope height!
        if (obs.kind === 'ramp_coach' || obs.kind === 'train_ramp') {
          const rampEndZ = worldFront - RAMP_LENGTH_M;
          if (0 >= rampEndZ - 0.25) {
            const frac = Math.max(0, Math.min(1, (worldFront - 0) / RAMP_LENGTH_M));
            const slopeH = frac * obs.heightTop;
            const onFrontRamp = Math.abs(this.prevX - obs.x) <= obsHalfW + 0.15 && this.y >= slopeH - 0.55;
            if (this.y >= slopeH - this.tuning.ankleStepUpTolerance || onFrontRamp) {
              continue;
            }
          }
        }

        // Height overlap check with ankle step-up grace!
        if (playerBottom >= obs.heightTop - this.tuning.ankleStepUpTolerance) {
          continue; // Cleared cleanly over top!
        }
        if (playerTop <= obs.heightBottom + 0.08) {
          continue; // Slid cleanly under arch!
        }

        // Overlap ratio & contact geometry determine Side-Swipe Stumble vs Fatal Crash
        const overlapX = totalHalf - dx;
        const overlapFraction = overlapX / (playerHalfW * 2);
        const isVehicle = this.isSolidVehicle(obs.kind);
        const alongsideBody = worldFront > playerZHalf + 0.35;
        const frontPenetration = worldFront + playerZHalf;
        const cornerSkim = isFrontCornerSkim(
          frontPenetration,
          overlapFraction,
          this.laneTimer < 1,
          Math.abs(this.prevX - obs.x) >= obsHalfW * 0.70,
        );
        const isVehicleSideSwipe = isVehicle && (alongsideBody || cornerSkim);

        const isHardColumn =
          obs.kind === 'pillar' ||
          obs.kind === 'jump_high_barrier';
        const isHeadOn = isVehicle
          ? !isVehicleSideSwipe
          : isHardColumn
            ? overlapFraction >= this.tuning.fatalCollisionFraction && Math.abs(this.x - obs.x) < obsHalfW * 0.78
            : overlapFraction >= this.tuning.sideSwipeCollisionFraction && Math.abs(this.x - obs.x) < obsHalfW * 0.78;
        const nearCrestLip =
          isHeadOn && isNearCrestLipClip(playerBottom, obs.heightTop, obs.heightBottom, isVehicle);

        const isMinorProp = isMinorStumbleProp(obs.kind);
        // Overhead arch, low barricade, minor roadside prop, or near-crest lip clip gives a forgiving first-hit stumble
        // instead of an instant crash, whereas hitting a bus/wall face dead-on OR any second hit during danger window = Crash!
        const grazable = isVehicle
          ? isVehicleSideSwipe || nearCrestLip
          : isMinorProp ||
            !isHeadOn ||
            nearCrestLip ||
            obs.kind === 'jump_barricade' ||
            obs.kind === 'slide_arch' ||
            obs.kind === 'split_gate';

        if (this.hoverboardActive) {
          const wasStumbling = this.state === 'stumble';
          this.hoverboardActive = false;
          this.hoverboardMesh.visible = false;
          this.model.position.y = 0;
          this.invulnTimer = 2.2;
          this.slideTimer = 0;
          this.stumbleTimer = 0;
          this.state = this.grounded ? 'run' : 'jump';
          if (wasStumbling) {
            this.events.emit('StumbleRecovered', {});
          }
          this.events.emit('HoverboardShieldUsed', { reason: `Shielded ${obs.kind.replace('_', ' ')}` });
          return;
        }

        if (this.tutorialSafeMode) {
          obs.stumbledAlready = true;
          this.invulnTimer = 0.7;
          if (obs.kind === 'jump_barricade' && this.y < 0.35) {
            this.vy = Math.max(this.vy, computeBarricadeHopSpeed(this.tuning.jumpGravityMultNormal));
            this.grounded = false;
            this.airtimeElapsed = 0;
          }
          this.stumbleRecoilSide = this.x <= obs.x ? -1 : 1;
          this.stumbleRecoilTimer = STUMBLE_RECOIL_DURATION_SEC * 0.75;
          this.stumbleTripTimer = 0.2;
          this.playClip(obs.kind === 'slide_arch' ? 'StumbleHead' : 'Stumble', 0.06, false);
          this.state = 'stumble';
          this.stumbleTimer = Math.min(0.45, this.tuning.stumbleRecoveryWindow);
          this.events.emit('StumbleTriggered', { reason: 'graze', pushLane: this.targetLane, impactSide: 0 });
          return;
        }

        if (!inspectorDangerActive && grazable) {
          obs.stumbledAlready = true;
          if (nearCrestLip) {
            this.y = Math.max(this.y, obs.heightTop + 0.04);
            this.vy = Math.max(this.vy, computeBarricadeHopSpeed(this.tuning.jumpGravityMultNormal) * 0.82);
            this.grounded = false;
            this.airtimeElapsed = 0;
            this.triggerStumble(obs);
          } else if (isOverheadCeilingClip(obs.heightBottom, obs.heightTop, playerBottom, playerTop, this.vy)) {
            this.triggerOverheadStumble();
          } else {
            this.triggerStumble(obs);
          }
          return;
        } else {
          const hitType = classifyCriticalHitType(obs.kind);
          const reason = getCriticalHitMessage(hitType, obs.kind, inspectorDangerActive);
          this.triggerCrash(inspectorDangerActive, reason, hitType);
          return;
        }
      }
    }
  }

  private triggerStumble(obs: ActiveObstacle): void {
    this.state = 'stumble';
    this.slideTimer = 0;
    this.slideBlendStarted = false;
    this.archTuckHoldElapsed = 0;
    this.stumbleTimer = this.tuning.stumbleRecoveryWindow;
    this.invulnTimer = this.isSolidVehicle(obs.kind)
      ? this.tuning.stumbleRecoveryWindow
      : this.tuning.invincibilityFrames;

    // Push Sheru smoothly & solidly outside the obstacle wall toward safe lane
    const pushDir: -1 | 1 =
      this.lastSafeLane < obs.lane
        ? -1
        : this.lastSafeLane > obs.lane
          ? 1
          : this.prevX <= obs.x
            ? -1
            : 1;
    const bounceLane =
      this.targetLane !== this.lastSafeLane
        ? this.lastSafeLane
        : Math.max(-1, Math.min(1, obs.lane + pushDir));

    if (this.isSolidVehicle(obs.kind)) {
      const totalHalf = PLAYER_HALF_WIDTH_M + obs.width * 0.5;
      this.x = obs.x + pushDir * (totalHalf + 0.06);
      this.root.position.x = this.x;
      this.shadowBlob.position.x = this.x;
    }

    if (bounceLane !== this.targetLane) {
      this.laneStartX = this.x;
      this.targetLane = bounceLane;
      this.laneEndX = bounceLane * this.tuning.laneWidth;
      this.laneDir = this.laneEndX >= this.laneStartX ? 1 : -1;
      this.laneDuration = computeScaledLateralSpanDurationSec(
        this.laneEndX - this.laneStartX,
        this.tuning.laneWidth,
        this.lastSpeed,
      );
      this.laneTimer = 0;
    }

    // Lift feet cleanly over a clipped ground hurdle or minor prop instead of passing through it
    const isMinorProp = isMinorStumbleProp(obs.kind);
    if ((obs.kind === 'jump_barricade' || isMinorProp) && this.y < 0.32) {
      this.vy = Math.max(this.vy, computeBarricadeHopSpeed(this.tuning.jumpGravityMultNormal) * (isMinorProp ? 0.85 : 1));
      this.grounded = false;
      this.airtimeElapsed = 0;
    }

    const burstKind: 'diamond' | 'paper' =
      obs.kind === 'luggage_cart' ? 'paper' : 'diamond';
    this.stumbleRecoilSide = pushDir;
    this.stumbleRecoilTimer = STUMBLE_RECOIL_DURATION_SEC;
    this.stumbleTripTimer =
      obs.kind === 'jump_barricade' || obs.kind === 'split_gate' || isMinorProp ? 0.28 : 0;
    this.playClip(obs.kind === 'slide_arch' ? 'StumbleHead' : 'Stumble', 0.06, false);
    this.events.emit('StumbleTriggered', {
      reason: isMinorProp ? 'graze' : 'sideswipe',
      pushLane: bounceLane,
      impactSide: pushDir,
      burstKind,
    });
  }

  private triggerOverheadStumble(): void {
    this.state = 'stumble';
    this.slideTimer = 0;
    this.slideBlendStarted = false;
    this.archTuckHoldElapsed = 0;
    this.stumbleTimer = this.tuning.stumbleRecoveryWindow;
    this.invulnTimer = this.tuning.invincibilityFrames;
    this.vy = Math.min(this.vy, -1.8);
    this.stumbleRecoilTimer = 0;
    this.stumbleTripTimer = 0.22;
    this.playClip('StumbleHead', 0.06, false);
    this.events.emit('StumbleTriggered', { reason: 'graze', pushLane: this.targetLane, impactSide: 0 });
  }

  forceCrash(reason: string, hitType: CriticalHitType = 'barrier'): void {
    if (this.state === 'crash' || this.state === 'idle') return;
    this.triggerCrash(false, reason, hitType);
  }

  private triggerCrash(caughtByInspector: boolean, reason: string, hitType: CriticalHitType): void {
    this.state = 'crash';
    this.slideTimer = 0;
    this.slideBlendStarted = false;
    this.archTuckHoldElapsed = 0;
    this.pendingLandingJump = false;
    this.pendingLandingSlide = false;
    this.forgivingJumpTimer = 0;
    this.edgeBounceTimer = 0;
    this.hoverboardActive = false;
    this.hoverboardMesh.visible = false;
    this.model.position.y = 0;
    this.sneakersActive = false;
    for (const m of this.sneakersMeshes) m.visible = false;
    this.jetpackActive = false;
    this.jetpackMesh.visible = false;
    this.input.clearBuffer();
    this.playClip('Crash', 0.06, false);
    this.events.emit('CrashTriggered', { caughtByInspector, reason, hitType });
  }

  private updateShadowDisc(surfaceY: number): void {
    this.shadowBlob.position.set(this.x, surfaceY + 0.03, 0);
    const airHeight = Math.max(0, this.y - surfaceY);
    const scale = Math.max(0.45, 1 - airHeight * 0.28);
    this.shadowBlob.scale.setScalar(scale);
    (this.shadowBlob.material as THREE.MeshBasicMaterial).opacity = Math.max(0.22, 0.82 - airHeight * 0.25);
  }

  private playClip(
    name: string,
    fade: number,
    loop: boolean,
    targetDurationSec?: number,
    startFraction = 0,
  ): void {
    const next = this.actions.get(name) ?? this.actions.get('Run');
    if (!next) return;
    if (this.currentClipName === name && loop && next.isRunning()) return;

    const prev = this.currentClipName ? this.actions.get(this.currentClipName) : null;

    // Cleanly stop any stale third actions from rapid interruptions so no pose weights linger
    for (const [clipName, act] of this.actions.entries()) {
      if (clipName !== name && act !== prev) {
        act.stop();
        act.enabled = false;
      }
    }

    const dur = next.getClip().duration;
    next.reset();
    next.enabled = true;
    next.setEffectiveWeight(1);
    next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    next.clampWhenFinished = !loop;
    if (startFraction > 0 && startFraction < 0.8) {
      next.time = dur * startFraction;
    }
    if (targetDurationSec && targetDurationSec > 0.05) {
      next.timeScale = (dur * (1 - startFraction)) / targetDurationSec;
    } else {
      next.timeScale = 1.0;
    }
    next.play();

    if (prev && prev !== next) {
      // warp=false prevents Slide's slower timeScale from dragging Run into slow-motion skating
      next.crossFadeFrom(prev, fade, false);
    }
    this.currentClipName = name;
  }

  getX(): number {
    return this.x;
  }

  getY(): number {
    return this.y;
  }

  getState(): PlayerState {
    return this.state;
  }

  isStumbling(): boolean {
    return this.state === 'stumble';
  }

  getTargetLane(): number {
    return this.targetLane;
  }

  isGrounded(): boolean {
    return this.grounded;
  }

  isHoverboardActive(): boolean {
    return this.hoverboardActive;
  }

  isJetpackActive(): boolean {
    return this.jetpackActive;
  }

  isSneakersActive(): boolean {
    return this.sneakersActive;
  }

  getOutfitId(): string {
    return this.currentOutfitId;
  }

  applyOutfitPalette(outfitId: string): void {
    if (this.currentOutfitId === outfitId && this.cachedMaterials.length > 0) return;
    this.currentOutfitId = outfitId;
    const palette = getOutfitById(outfitId);
    const bodyTint = new THREE.Color(palette.bodyTint);
    const accentTint = new THREE.Color(palette.accentTint);
    const emissiveTint = new THREE.Color(palette.emissiveTint);

    for (const entry of this.cachedMaterials) {
      entry.mat.color.copy(entry.baseColor).multiply(entry.isAccent ? accentTint : bodyTint);
      entry.mat.emissive.copy(entry.baseEmissive).lerp(emissiveTint, palette.emissiveIntensity > 0 ? 0.65 : 0);
      entry.mat.emissiveIntensity = Math.max(entry.baseEmissiveIntensity, palette.emissiveIntensity);
      entry.mat.metalness = Math.min(0.95, Math.max(0, entry.baseMetalness + palette.metalnessBoost));
      entry.mat.roughness = Math.min(1, Math.max(0.12, entry.baseRoughness * palette.roughnessScale));
      entry.mat.needsUpdate = true;
    }

    // Also tint hoverboard rim accent to harmonize with the equipped outfit
    const rim = this.hoverboardMesh.children[1] as THREE.Mesh | undefined;
    if (rim && rim.material instanceof THREE.MeshBasicMaterial) {
      rim.material.color.set(palette.swatchTrim);
    }
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
    const seenGeos = new Set<THREE.BufferGeometry>();
    const seenMats = new Set<THREE.Material>();
    const disposeTree = (node: THREE.Object3D | null | undefined) => {
      if (!node) return;
      node.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          if (obj.geometry && !seenGeos.has(obj.geometry)) {
            seenGeos.add(obj.geometry);
            obj.geometry.dispose();
          }
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (m && !seenMats.has(m)) {
              seenMats.add(m);
              m.dispose();
            }
          }
        }
      });
      node.parent?.remove(node);
    };
    disposeTree(this.root);
    disposeTree(this.shadowBlob);
  }
}
