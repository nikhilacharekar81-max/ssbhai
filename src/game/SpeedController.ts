import { GameTuning } from './tuning';
import { computeBlendedSpeedCurve } from './runnerPhysics';
import { expLerpAlpha } from './modes';

/**
 * SpeedController:
 * Blends steady linear speed build with OutQuad responsiveness
 * so early runs build brisk momentum without flattening prematurely.
 */
export class SpeedController {
  private tuning: GameTuning;
  private elapsedRampTime = 0;
  private currentSpeed: number;
  private stumbleSlowTimer = 0;
  private speedMult = 1.0;

  constructor(tuning: GameTuning) {
    this.tuning = tuning;
    this.currentSpeed = tuning.minSpeed;
  }

  setSpeedMultiplier(mult: number): void {
    this.speedMult = Math.max(0.75, Math.min(1.5, mult));
  }

  reset(): void {
    this.elapsedRampTime = 0;
    this.stumbleSlowTimer = 0;
    this.currentSpeed = this.tuning.minSpeed * this.speedMult;
  }

  triggerStumbleSlow(): void {
    this.stumbleSlowTimer = this.tuning.stumbleRecoveryWindow;
  }

  update(dt: number): number {
    this.elapsedRampTime += dt;
    const curve = computeBlendedSpeedCurve(this.elapsedRampTime, this.tuning.totalRampTime);
    const target =
      (this.tuning.minSpeed + (this.tuning.maxSpeed - this.tuning.minSpeed) * curve) * this.speedMult;

    if (this.stumbleSlowTimer > 0) {
      this.stumbleSlowTimer = Math.max(0, this.stumbleSlowTimer - dt);
      const stumbleTarget = Math.max(this.tuning.minSpeed * 0.78, target * 0.72);
      this.currentSpeed += (stumbleTarget - this.currentSpeed) * expLerpAlpha(dt, 10);
    } else {
      this.currentSpeed += (target - this.currentSpeed) * expLerpAlpha(dt, 5);
    }

    return this.currentSpeed;
  }

  getSpeed(): number {
    return this.currentSpeed;
  }

  getSpeedProgress(): number {
    const span = Math.max(0.01, this.tuning.maxSpeed - this.tuning.minSpeed);
    return Math.max(0, Math.min(1, (this.currentSpeed - this.tuning.minSpeed) / span));
  }

  getMinObstacleSpacing(): number {
    return this.currentSpeed * this.tuning.obstacleMinSpacingSec;
  }
}
