import * as THREE from 'three';
import { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GameTuning } from '../game/tuning';
import { LuxuryTextures } from '../world/LuxuryTextures';
import { isTrainKind } from '../game/ChunkCatalog';
import { ActiveChunk } from '../game/ChunkPool';
import { RAMP_LENGTH_M } from '../game/runnerPhysics';
import { CHARACTER_SCALE, INSPECTOR_SHADOW_RADIUS_M } from './characterMetrics';
import { expLerpAlpha } from '../game/modes';

export type ChaserMode = 'intro' | 'opening_chase' | 'hidden' | 'reaction' | 'surge' | 'decay' | 'caught';

/**
 * Tax Inspector chase state machine:
 * - Intro: stands outside Sheru Mansion pointing right arm + holding red AUDIT folder in LeftHand
 * - Stumble Trigger: 0.35s reaction delay -> 0.75s surge up behind Sheru -> 1.35s decay back
 *   with obstacle-aware parabolic leaps
 */
export class InspectorController {
  readonly root = new THREE.Group();
  private model: THREE.Group;
  private mixer: THREE.AnimationMixer;
  private actions = new Map<string, THREE.AnimationAction>();
  private currentClip = '';
  private shadowBlob: THREE.Mesh;

  private tuning: GameTuning;
  private mode: ChaserMode = 'intro';
  private timer = 0;
  private dangerRemaining = 0;

  private x = -1.45;
  private y = 0;
  private surfaceY = 0;
  private vy = 0;
  private grounded = true;
  private z = -1.85;
  private rotY = 0.55;

  private readonly runHideZ = 7.8;
  private readonly closeChaseZ = 1.65;
  private decayStartZ = 1.65;

  constructor(gltf: GLTF, scene: THREE.Scene, tex: LuxuryTextures, tuning: GameTuning) {
    this.tuning = tuning;
    this.model = gltf.scene;
    this.model.scale.setScalar(CHARACTER_SCALE);
    this.model.rotation.y = Math.PI; // Same Blender -Y -> glTF +Z convention as Sheru
    let leftHandBone: THREE.Object3D | null = null;

    this.model.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.castShadow = true;
        m.receiveShadow = true;
        m.frustumCulled = false;
      }
      if (obj.name.includes('LeftHand') && !obj.name.includes('Thumb') && !obj.name.includes('Index') && !leftHandBone) {
        leftHandBone = obj;
      }
    });

    // Attach crisp red "AUDIT — DUE: INFINITE ₹" ledger folder to Tax Inspector's LeftHand!
    if (leftHandBone) {
      const folderGeo = new THREE.BoxGeometry(0.28, 0.36, 0.045);
      const folderMat = new THREE.MeshStandardMaterial({
        map: tex.getAuditFolderTexture(),
        roughness: 0.35,
        metalness: 0.2,
      });
      const folderMesh = new THREE.Mesh(folderGeo, folderMat);
      folderMesh.position.set(0.05, 0.11, 0.04);
      folderMesh.rotation.set(0.3, 0.4, -0.2);
      (leftHandBone as THREE.Object3D).add(folderMesh);
    }

    this.root.add(this.model);
    scene.add(this.root);

    this.shadowBlob = new THREE.Mesh(
      new THREE.CircleGeometry(INSPECTOR_SHADOW_RADIUS_M, 20),
      new THREE.MeshBasicMaterial({
        map: tex.getShadowBlobTexture(),
        transparent: true,
        depthWrite: false,
        opacity: 0.78,
      }),
    );
    this.shadowBlob.rotation.x = -Math.PI / 2;
    this.shadowBlob.position.set(this.x, 0.03, this.z);
    scene.add(this.shadowBlob);

    this.mixer = new THREE.AnimationMixer(this.model);
    for (const clip of gltf.animations) {
      this.actions.set(clip.name, this.mixer.clipAction(clip));
    }

    this.resetToIntro();
  }

  resetToIntro(): void {
    this.mode = 'intro';
    this.timer = 0;
    this.dangerRemaining = 0;
    this.x = -1.38;
    this.y = 0;
    this.surfaceY = 0;
    this.vy = 0;
    this.grounded = true;
    this.z = -0.72;
    this.rotY = -2.05; // Facing toward Sheru at (0,0,0) while pointing right arm cleanly in camera view!
    this.root.position.set(this.x, this.y, this.z);
    this.root.rotation.set(0, this.rotY, 0);
    this.shadowBlob.position.set(this.x, 0.03, this.z);
    this.playClip('Pointing', 0.12, true);
  }

  startChaseIntro(): void {
    this.mode = 'opening_chase';
    this.timer = 0;
    this.dangerRemaining = 0;
    this.x = -0.75;
    this.y = 0;
    this.surfaceY = 0;
    this.vy = 0;
    this.grounded = true;
    this.z = 2.05;
    this.rotY = 0; // Face forward down -Z with Sheru!
    this.playClip('Run', 0.14, true);
  }

  onPlayerStumble(): void {
    this.mode = 'reaction';
    this.timer = 0;
    this.dangerRemaining =
      this.tuning.chaserReactionDelay +
      this.tuning.chaserCatchupDuration +
      this.tuning.chaserDecayDuration;
  }

  onRevive(): void {
    this.mode = 'decay';
    this.timer = 0;
    this.dangerRemaining = 0;
    this.decayStartZ = this.z;
    this.playClip('Run', 0.12, true);
  }

  onCrash(playerX: number, playerY: number, caughtByInspector: boolean): void {
    this.mode = 'caught';
    this.timer = 0;
    this.dangerRemaining = 0;
    this.x = playerX + (caughtByInspector ? 0.28 : 0.60);
    this.y = Math.min(0.45, playerY);
    this.vy = 0;
    this.grounded = true;
    this.z = caughtByInspector ? 0.85 : 1.40;
    this.rotY = caughtByInspector ? -0.18 : 0.12;
    this.root.rotation.x = 0;
    this.playClip(caughtByInspector ? 'Angry' : 'Pointing', 0.12, true);
  }

  isDangerWindowActive(): boolean {
    return this.dangerRemaining > 0;
  }

  getDangerLevel(): number {
    if (this.mode === 'surge') return 1;
    if (this.mode === 'reaction') return 0.7;
    if (this.mode === 'decay') return Math.max(0, 1 - this.timer / Math.max(0.05, this.tuning.chaserDecayDuration));
    return 0;
  }

  private hasUpcomingObstacleInLane(chunks?: readonly ActiveChunk[]): boolean {
    if (!chunks || this.z > 5.5) return false;
    for (const chunk of chunks) {
      const cz = chunk.group.position.z;
      for (const obs of chunk.obstacles) {
        if (!obs.mesh.visible) continue;
        if (Math.abs(obs.x - this.x) > 1.05) continue;
        const wf = cz + obs.zFrontLocal + obs.dynamicOffsetZ;
        const wb = cz + obs.zBackLocal + obs.dynamicOffsetZ;
        if (wf >= this.z - 2.8 && wb <= this.z + 0.6 && obs.heightTop > 0.5 && obs.heightBottom < 1.2) {
          return true;
        }
      }
    }
    return false;
  }

  private sampleSupportHeight(chunks?: readonly ActiveChunk[]): number {
    if (!chunks) return 0;
    let bestH = 0;
    for (const chunk of chunks) {
      const cz = chunk.group.position.z;
      for (const obs of chunk.obstacles) {
        if (!obs.mesh.visible) continue;
        const obsHalfW = obs.width * 0.5;
        if (Math.abs(this.x - obs.x) > obsHalfW + 0.12) continue;
        const worldFront = cz + obs.zFrontLocal + obs.dynamicOffsetZ;
        const worldBack = cz + obs.zBackLocal + obs.dynamicOffsetZ;
        if (this.z > worldFront + 0.15 || this.z < worldBack - 0.15) continue;

        if (obs.kind === 'ramp_coach' || obs.kind === 'train_ramp') {
          const rampEndZ = worldFront - RAMP_LENGTH_M;
          if (this.z >= rampEndZ) {
            const frac = Math.max(0, Math.min(1, (worldFront - this.z) / RAMP_LENGTH_M));
            const slopeH = frac * obs.heightTop;
            if (slopeH >= bestH) bestH = slopeH;
          } else if (this.y >= obs.heightTop - 0.6 && obs.heightTop >= bestH) {
            bestH = obs.heightTop;
          }
        } else if (
          obs.kind === 'vault_coach' ||
          obs.kind === 'jet_shuttle' ||
          obs.kind === 'vip_double_bus' ||
          obs.kind === 'moving_double_bus' ||
          obs.kind === 'moving_jet_shuttle' ||
          isTrainKind(obs.kind)
        ) {
          if (this.y >= obs.heightTop - 0.6 && obs.heightTop >= bestH) {
            bestH = obs.heightTop;
          }
        }
      }
    }
    return bestH;
  }

  private stepVerticalPhysics(dt: number, playerY: number, chunks?: readonly ActiveChunk[]): void {
    // Follow actual obstacle support height (ramp slope or bus rooftop) underneath the Inspector,
    // otherwise trigger crisp parabolic leaps when Sheru jumps or an obstacle enters our lane
    const groundTargetY = this.sampleSupportHeight(chunks);
    this.surfaceY = groundTargetY;
    const g = 9.81 * this.tuning.jumpGravityMultNormal;

    const shouldVaultObstacle = this.grounded && this.hasUpcomingObstacleInLane(chunks);
    if (this.grounded && ((playerY > this.y + 0.48 && playerY < 4.5 && this.z < 5.5) || shouldVaultObstacle)) {
      const hopHeight = shouldVaultObstacle
        ? 1.48
        : Math.min(1.56, Math.max(0.85, playerY - this.y));
      this.vy = Math.sqrt(2 * g * hopHeight);
      this.grounded = false;
    }

    if (!this.grounded || this.y > groundTargetY + 0.02) {
      this.vy -= g * dt;
      this.y += this.vy * dt;
      if (this.y <= groundTargetY) {
        this.y = groundTargetY;
        this.vy = 0;
        this.grounded = true;
      }
    } else {
      this.y += (groundTargetY - this.y) * expLerpAlpha(dt, 14);
      this.vy = 0;
    }

    const leapPitch = this.grounded ? 0 : Math.max(-0.18, Math.min(0.18, -this.vy * 0.022));
    this.root.rotation.x += (leapPitch - this.root.rotation.x) * expLerpAlpha(dt, 12);
    const airScale = Math.max(0.5, 1 - Math.max(0, this.y - groundTargetY) * 0.24);
    this.shadowBlob.scale.setScalar(airScale);
  }

  update(dt: number, playerX: number, playerY: number, chunks?: readonly ActiveChunk[]): void {
    const strideMult =
      this.mode === 'intro' || this.mode === 'caught'
        ? 1.0
        : this.mode === 'surge'
          ? 1.38
          : 1.18;
    this.mixer.update(dt * strideMult);

    if (this.mode === 'caught') {
      this.root.position.set(this.x, this.y, this.z);
      this.root.rotation.y = this.rotY;
      this.shadowBlob.position.set(this.x, Math.min(this.y, this.surfaceY) + 0.03, this.z);
      this.shadowBlob.scale.setScalar(1);
      return;
    }

    if (this.mode === 'intro') {
      this.root.position.set(this.x, this.y, this.z);
      this.root.rotation.y = this.rotY;
      this.shadowBlob.position.set(this.x, 0.03, this.z);
      this.shadowBlob.scale.setScalar(1);
      return;
    }

    if (this.mode === 'opening_chase') {
      this.timer += dt;
      this.x += (playerX - this.x) * expLerpAlpha(dt, 7);
      this.stepVerticalPhysics(dt, playerY, chunks);
      if (this.timer < 0.7) {
        this.z = 2.05;
      } else {
        // Sheru breaks away! Inspector drops smoothly out behind camera
        const t = Math.min(1, (this.timer - 0.7) / 1.8);
        this.z = 2.05 + (this.runHideZ - 2.05) * t;
        if (t >= 1) {
          this.mode = 'hidden';
        }
      }
      this.root.position.set(this.x, this.y, this.z);
      this.root.rotation.y = 0;
      this.shadowBlob.position.set(this.x, this.surfaceY + 0.03, this.z);
      return;
    }

    if (this.dangerRemaining > 0) {
      this.dangerRemaining = Math.max(0, this.dangerRemaining - dt);
    }

    // Track Sheru horizontally & leap over hazards
    this.x += (playerX - this.x) * expLerpAlpha(dt, 7.2);
    this.stepVerticalPhysics(dt, playerY, chunks);

    if (this.mode === 'reaction') {
      this.timer += dt;
      // Hold slightly back while reacting (0.35s)
      this.z = this.runHideZ * 0.85;
      if (this.timer >= this.tuning.chaserReactionDelay) {
        this.mode = 'surge';
        this.timer = 0;
        this.playClip('Run', 0.1, true);
      }
    } else if (this.mode === 'surge') {
      this.timer += dt;
      const t = Math.min(1, this.timer / Math.max(0.05, this.tuning.chaserCatchupDuration));
      // OutCubic sprint onto Sheru's heels (0.75s)!
      const ease = 1 - Math.pow(1 - t, 3);
      this.z = this.runHideZ * 0.85 + (this.closeChaseZ - this.runHideZ * 0.85) * ease;
      if (t >= 1) {
        this.mode = 'decay';
        this.timer = 0;
        this.decayStartZ = this.closeChaseZ;
      }
    } else if (this.mode === 'decay') {
      this.timer += dt;
      const t = Math.min(1, this.timer / Math.max(0.05, this.tuning.chaserDecayDuration));
      this.z = this.decayStartZ + (this.runHideZ - this.decayStartZ) * t;
      if (t >= 1) {
        this.mode = 'hidden';
      }
    } else if (this.mode === 'hidden') {
      this.z = this.runHideZ;
    }

    this.root.position.set(this.x, this.y, this.z);
    this.root.rotation.y = 0;
    this.shadowBlob.position.set(this.x, this.surfaceY + 0.03, this.z);
  }

  private playClip(name: string, fade: number, loop: boolean): void {
    const next = this.actions.get(name) ?? this.actions.get('Idle');
    if (!next) return;
    if (this.currentClip === name && loop) return;
    const prev = this.currentClip ? this.actions.get(this.currentClip) : null;
    next.reset();
    next.enabled = true;
    next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    next.play();
    if (prev && prev !== next) next.crossFadeFrom(prev, fade, true);
    this.currentClip = name;
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
    const seenGeos = new Set<THREE.BufferGeometry>();
    const seenMats = new Set<THREE.Material>();
    this.root.traverse((obj) => {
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
    if (this.shadowBlob.geometry && !seenGeos.has(this.shadowBlob.geometry)) {
      this.shadowBlob.geometry.dispose();
    }
    if (this.shadowBlob.material instanceof THREE.Material && !seenMats.has(this.shadowBlob.material)) {
      this.shadowBlob.material.dispose();
    }
    this.root.parent?.remove(this.root);
    this.shadowBlob.parent?.remove(this.shadowBlob);
  }
}
