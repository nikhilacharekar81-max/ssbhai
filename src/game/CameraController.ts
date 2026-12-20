import * as THREE from 'three';
import { GameTuning } from './tuning';
import { expLerpAlpha } from './modes';

export type CameraMode = 'intro' | 'transition' | 'run' | 'crash';

export interface TunnelCameraAdjust {
  camYOffset: number;
  camZOffset: number;
  fovOffset: number;
}

export function computeTunnelCameraAdjust(
  tunnelBlend: number,
  flyBlend: number,
  reduceMotion: boolean,
): TunnelCameraAdjust {
  const safeTunnel = Math.max(0, Math.min(1, tunnelBlend));
  const safeFly = Math.max(0, Math.min(1, flyBlend));
  const groundFactor = safeTunnel * (1 - safeFly);
  return {
    camYOffset: groundFactor === 0 ? 0 : -0.34 * groundFactor,
    camZOffset: groundFactor === 0 ? 0 : -0.35 * groundFactor,
    fovOffset: reduceMotion ? 0 : 1.8 * safeTunnel,
  };
}

/**
 * CameraController managing runner camera states & modifiers:
 * - Intro: scenic hero framing outside Sheru Mansion Gates facing Sheru + Inspector
 * - Transition: snappy whip behind Sheru as the chase begins
 * - Run: 0.30s horizontal X lerp, 0.15s vertical Y lerp, dynamic 60->75 deg FOV kick,
 *        plus CameraOffsetModifier stumble impulse shake
 */
export class CameraController {
  readonly camera: THREE.PerspectiveCamera;
  private tuning: GameTuning;

  private mode: CameraMode = 'intro';
  private introTime = 0;
  private transitionTimer = 0;
  private readonly transitionDuration = 0.72;

  private currentPos = new THREE.Vector3(0, 2.3, 5.2);
  private currentLook = new THREE.Vector3(0, 1.35, -1.5);
  private transitionStartPos = new THREE.Vector3();
  private transitionStartLook = new THREE.Vector3();
  private readonly _tmpTargetPos = new THREE.Vector3();
  private readonly _tmpTargetLook = new THREE.Vector3();

  private shakeTimer = 0;
  private shakeSide: -1 | 0 | 1 = 0;
  private landingDip = 0;
  private rollAngle = 0;
  private smoothX = 0;
  private smoothY = 0;
  private fovCurrent = 60;
  private boostFovCurrent = 0;
  private fovPunch = 0;
  private tunnelEnclosureBlend = 0;

  private crashTimer = 0;
  private lastFov = 60;
  private lastAspect = 16 / 9;

  constructor(aspect: number, tuning: GameTuning) {
    this.tuning = tuning;
    this.camera = new THREE.PerspectiveCamera(tuning.cameraFovBase, aspect, 0.15, 240);
    this.fovCurrent = tuning.cameraFovBase;
    this.lastFov = tuning.cameraFovBase;
    this.lastAspect = aspect;
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
  }

  private applyProjectionIfDirty(fov: number, aspect?: number): void {
    const nextAspect = aspect ?? this.camera.aspect;
    if (Math.abs(fov - this.lastFov) > 1e-4 || Math.abs(nextAspect - this.lastAspect) > 1e-4) {
      this.camera.fov = fov;
      this.camera.aspect = nextAspect;
      this.camera.updateProjectionMatrix();
      this.lastFov = fov;
      this.lastAspect = nextAspect;
    }
  }

  setAspect(aspect: number): void {
    this.applyProjectionIfDirty(this.camera.fov, aspect);
  }

  setMode(mode: CameraMode): void {
    if (mode === 'transition') {
      this.transitionStartPos.copy(this.camera.position);
      this.transitionStartLook.copy(this.currentLook);
      this.transitionTimer = 0;
    } else if (mode === 'crash') {
      this.crashTimer = 0;
    } else if (mode === 'intro') {
      this.introTime = 0;
      this.smoothX = 0;
      this.smoothY = 0;
      this.fovCurrent = this.tuning.cameraFovBase;
      this.boostFovCurrent = 0;
      this.tunnelEnclosureBlend = 0;
    }
    this.mode = mode;
  }

  triggerStumbleShake(impactSide: -1 | 0 | 1 = 0): void {
    if (this.tuning.reduceMotion) return;
    this.shakeTimer = this.tuning.stumbleShakeDuration;
    this.shakeSide = impactSide;
  }

  triggerLandingDip(amount = 0.06): void {
    if (this.tuning.reduceMotion) return;
    this.landingDip = Math.max(this.landingDip, Math.min(0.18, amount));
  }

  triggerFovPunch(degrees = 2.6): void {
    if (this.tuning.reduceMotion) return;
    this.fovPunch = Math.max(this.fovPunch, Math.min(5.5, degrees));
  }

  update(
    dt: number,
    playerX: number,
    playerY: number,
    speedNorm: number,
    isPortrait: boolean,
    boostFovTarget = 0,
    inTunnel = false,
  ): void {
    // Portrait screens need a slightly higher/further camera so all 3 lanes stay crisp
    const fovPortraitBoost = isPortrait ? 8 : 0;

    if (this.mode === 'intro') {
      this.introTime += dt;
      const orbitAngle = Math.sin(this.introTime * 0.55) * 0.28;
      const camX = Math.sin(orbitAngle) * 1.15 + 0.55;
      const camY = isPortrait ? 1.72 : 1.56;
      const camZ = isPortrait ? -5.65 : -4.65;
      this.currentPos.set(camX, camY, camZ);
      this.currentLook.set(-0.22, 1.06, 0.35);

      const targetFov = 50 + fovPortraitBoost * 0.5;
      this.fovCurrent += (targetFov - this.fovCurrent) * expLerpAlpha(dt, 6);
      this.applyProjectionIfDirty(this.fovCurrent);
      this.camera.position.copy(this.currentPos);
      this.camera.lookAt(this.currentLook);
      return;
    }

    // Tight lateral follow (~0.063s to 75% of playerX) & 0.10s vertical follow
    const xAlpha = 1 - Math.exp(-dt / Math.max(0.02, this.tuning.cameraHorizontalLerpTime * 0.45));
    const yAlpha = 1 - Math.exp(-dt / Math.max(0.02, this.tuning.cameraVerticalLerpTime * 0.65));
    this.smoothX += (playerX - this.smoothX) * xAlpha;
    this.smoothY += (playerY - this.smoothY) * yAlpha;

    // Smooth jump apex lead and elevated Jetpack flight framing
    const airLead =
      !this.tuning.reduceMotion && playerY > 0.15
        ? Math.min(1, (playerY - 0.15) / 2.2)
        : 0;
    const flyBlend = Math.min(1, Math.max(0, (playerY - 3.6) / 3.4));
    const targetTunnel = inTunnel ? 1 : 0;
    this.tunnelEnclosureBlend += (targetTunnel - this.tunnelEnclosureBlend) * expLerpAlpha(dt, 2.8);
    const tunnelAdj = computeTunnelCameraAdjust(
      this.tunnelEnclosureBlend,
      flyBlend,
      this.tuning.reduceMotion,
    );

    const runCamX = this.smoothX * 0.75;
    const runCamY =
      (isPortrait ? 3.55 : 2.98) +
      this.smoothY * (0.60 + 0.35 * flyBlend) +
      flyBlend * 0.55 -
      this.landingDip +
      tunnelAdj.camYOffset;
    const runCamZ =
      (isPortrait ? 6.15 : 4.95) +
      airLead * 0.45 +
      flyBlend * 0.85 +
      tunnelAdj.camZOffset;
    const runLookX = this.smoothX * 0.58;
    const runLookY = 1.12 + this.smoothY * (0.52 + 0.34 * flyBlend) + airLead * 0.35;
    const runLookZ = -14.5 - flyBlend * 3.5;

    if (this.mode === 'transition') {
      this.transitionTimer += dt;
      const rawT = Math.min(1, this.transitionTimer / this.transitionDuration);
      // Smooth OutCubic whip keeping Sheru cleanly framed instead of swinging off-edge
      const ease = 1 - Math.pow(1 - rawT, 3);
      const arcOffset = Math.sin(ease * Math.PI) * 1.85;
      this._tmpTargetPos.set(runCamX, runCamY, runCamZ);
      this._tmpTargetLook.set(runLookX, runLookY, runLookZ);
      this.currentPos.lerpVectors(this.transitionStartPos, this._tmpTargetPos, ease);
      this.currentPos.x += arcOffset;
      this.currentLook.lerpVectors(this.transitionStartLook, this._tmpTargetLook, ease);
      if (rawT >= 1) {
        this.mode = 'run';
      }
    } else if (this.mode === 'crash') {
      this.crashTimer += dt;
      const pull = Math.min(1, this.crashTimer * 1.6);
      this.currentPos.set(
        runCamX + Math.sin(this.crashTimer * 2.1) * 0.75 * pull,
        runCamY - 0.65 * pull,
        runCamZ + 1.8 * pull,
      );
      this.currentLook.set(playerX, Math.max(0.65, playerY + 0.8), 0.3);
    } else {
      this.currentPos.set(runCamX, runCamY, runCamZ);
      this.currentLook.set(runLookX, runLookY, runLookZ);
    }

    // Dynamic FOV kick: 60° -> 75° across speed curve + +6° powerup punch (disabled under Reduce Motion)
    const fovKick = this.tuning.reduceMotion
      ? 0
      : (this.tuning.cameraFovMax - this.tuning.cameraFovBase) * speedNorm;
    const clampedBoost = this.tuning.reduceMotion ? 0 : Math.max(0, Math.min(10, boostFovTarget));
    this.boostFovCurrent += (clampedBoost - this.boostFovCurrent) * expLerpAlpha(dt, 3.2);
    this.fovPunch *= Math.exp(-dt * 9.5);
    const targetFov =
      this.tuning.cameraFovBase +
      fovKick +
      this.boostFovCurrent +
      fovPortraitBoost +
      tunnelAdj.fovOffset +
      (this.tuning.reduceMotion ? 0 : this.fovPunch);
    this.fovCurrent += (targetFov - this.fovCurrent) * expLerpAlpha(dt, 6);
    this.applyProjectionIfDirty(this.fovCurrent);

    // Apply CameraOffsetModifier stumble shake + directional impact kick
    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeTimer > 0 && !this.tuning.reduceMotion) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      const decay = this.shakeTimer / Math.max(0.01, this.tuning.stumbleShakeDuration);
      const amp = this.tuning.stumbleShakeAmp * decay;
      shakeX = (Math.random() * 2 - 1) * amp + this.shakeSide * amp * 0.85;
      shakeY = (Math.random() * 2 - 1) * amp;
    } else {
      this.shakeTimer = 0;
      this.shakeSide = 0;
    }

    this.landingDip *= Math.exp(-dt * 15);
    if (this.tuning.reduceMotion) {
      this.landingDip = 0;
      this.rollAngle = 0;
    } else {
      const targetRoll = Math.max(-0.028, Math.min(0.028, (this.smoothX - playerX) * 0.018));
      this.rollAngle += (targetRoll - this.rollAngle) * expLerpAlpha(dt, 12);
    }

    this.camera.position.set(this.currentPos.x + shakeX, this.currentPos.y + shakeY, this.currentPos.z);
    this.camera.lookAt(this.currentLook.x, this.currentLook.y, this.currentLook.z);
    if (Math.abs(this.rollAngle) > 0.0002 && (this.mode === 'run' || this.mode === 'transition')) {
      this.camera.rotateZ(this.rollAngle);
    }
  }

  /** Freeze-frame orbit camera used in Pause Photo Mode. */
  applyPhotoOrbit(angleDeg: number, zoomDist: number, playerX: number, playerY: number): void {
    const rad = (angleDeg * Math.PI) / 180;
    const clampedZoom = Math.max(2.6, Math.min(8.5, zoomDist));
    const camX = playerX + Math.sin(rad) * clampedZoom;
    const camZ = Math.cos(rad) * clampedZoom;
    const camY = Math.max(1.0, playerY + 1.55 + Math.max(0, (clampedZoom - 4.0) * 0.14));
    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(playerX, playerY + 1.05, 0);
    this.applyProjectionIfDirty(52);
  }

  /** Restore behind-the-shoulder chase framing and base FOV after exiting Photo Mode. */
  restoreRunFraming(
    playerX: number,
    playerY: number,
    speedNorm: number,
    isPortrait: boolean,
    inTunnel = false,
  ): void {
    this.mode = 'run';
    this.smoothX = playerX;
    this.smoothY = playerY;
    this.shakeTimer = 0;
    this.shakeSide = 0;
    this.landingDip = 0;
    this.rollAngle = 0;
    this.fovPunch = 0;
    this.tunnelEnclosureBlend = inTunnel ? 1 : 0;

    const fovPortraitBoost = isPortrait ? 8 : 0;
    const airLead =
      !this.tuning.reduceMotion && playerY > 0.15
        ? Math.min(1, (playerY - 0.15) / 2.2)
        : 0;
    const flyBlend = Math.min(1, Math.max(0, (playerY - 3.6) / 3.4));
    const tunnelAdj = computeTunnelCameraAdjust(
      this.tunnelEnclosureBlend,
      flyBlend,
      this.tuning.reduceMotion,
    );

    const runCamX = this.smoothX * 0.75;
    const runCamY =
      (isPortrait ? 3.55 : 2.98) +
      this.smoothY * (0.60 + 0.35 * flyBlend) +
      flyBlend * 0.55 +
      tunnelAdj.camYOffset;
    const runCamZ =
      (isPortrait ? 6.15 : 4.95) +
      airLead * 0.45 +
      flyBlend * 0.85 +
      tunnelAdj.camZOffset;
    const runLookX = this.smoothX * 0.58;
    const runLookY = 1.12 + this.smoothY * (0.52 + 0.34 * flyBlend) + airLead * 0.35;
    const runLookZ = -14.5 - flyBlend * 3.5;

    this.currentPos.set(runCamX, runCamY, runCamZ);
    this.currentLook.set(runLookX, runLookY, runLookZ);
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);

    const fovKick = this.tuning.reduceMotion
      ? 0
      : (this.tuning.cameraFovMax - this.tuning.cameraFovBase) * speedNorm;
    const targetFov =
      this.tuning.cameraFovBase +
      fovKick +
      this.boostFovCurrent +
      fovPortraitBoost +
      tunnelAdj.fovOffset;
    this.fovCurrent = targetFov;
    this.applyProjectionIfDirty(this.fovCurrent);
  }
}
