export const COYOTE_WINDOW_SEC = 0.15;
export const COYOTE_MIN_VY = -3.9;
export const LANE_CHANGE_Z_DISTANCE_M = 2.45;
export const MIN_LANE_SWITCH_SEC = 0.105;
export const MAX_LANE_SWITCH_SEC = 0.185;
export const MAX_BELL_LEAN_RAD = 0.56; // ~32 deg crisp mid-dodge lean

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function computeJumpVelocity(jumpHeightM: number, gravityMult: number): number {
  const safeH = Math.max(0.2, jumpHeightM);
  const safeG = Math.max(1.0, gravityMult) * 9.81;
  return Math.sqrt(2 * safeG * safeH);
}

export function computeJumpAirtimeSec(jumpHeightM: number, gravityMult: number): number {
  const safeG = Math.max(1.0, gravityMult) * 9.81;
  const v0 = computeJumpVelocity(jumpHeightM, gravityMult);
  return (2 * v0) / safeG;
}

/**
 * Speed-scaled lane swap duration:
 * Scales inversely with forward speed (`Z_dist / speed`) clamped to [0.105s, 0.185s]
 * so opening dodges feel fluid and top-speed dodges feel ultra-snappy.
 */
export function computeLaneSwitchDurationSec(speedMps: number): number {
  const safeSpeed = Math.max(6, Number.isFinite(speedMps) ? speedMps : 12.8);
  const raw = LANE_CHANGE_Z_DISTANCE_M / safeSpeed;
  return Math.max(MIN_LANE_SWITCH_SEC, Math.min(MAX_LANE_SWITCH_SEC, Math.round(raw * 1000) / 1000));
}

/**
 * Bell-curve body lean (`sin(PI * t)`) peaking smoothly mid-lane-change rather than snapping at t=0.
 */
export function computeLaneBellLeanRad(progress01: number, dir: -1 | 1, maxRad = MAX_BELL_LEAN_RAD): number {
  const t = clamp01(progress01);
  return dir * -maxRad * Math.sin(Math.PI * t);
}

/**
 * Speed ramp curve combining a steady linear climb with OutQuad punch
 * so early-to-mid runs accelerate briskly without flattening too soon.
 */
export function computeBlendedSpeedCurve(elapsedSec: number, totalRampTimeSec: number): number {
  const t = clamp01(elapsedSec / Math.max(1, totalRampTimeSec));
  const outQuad = 1 - (1 - t) * (1 - t);
  return 0.55 * t + 0.45 * outQuad;
}

export const JUMP_LAUNCH_CLIP_MAX_SEC = 0.48;
export const HANGTIME_TRANSITION_SEC = 0.38;
export const HOVERBOARD_DOUBLE_JUMP_SPIN_SEC = 0.42;
export const STUMBLE_RECOIL_DURATION_SEC = 0.38;

export type AirborneStage = 'jetpack' | 'launch' | 'hangtime';

/**
 * Splits jump airtime into a snappy launch stride and a poised hangtime hold
 * so long Sneaker / rooftop jumps never stretch the jump stride into slow-motion.
 */
export function computeAirborneStage(
  airtimeSec: number,
  vy: number,
  jetpackActive: boolean,
): AirborneStage {
  if (jetpackActive) return 'jetpack';
  if (airtimeSec >= HANGTIME_TRANSITION_SEC || (airtimeSec < 0.08 && vy < -1.2)) {
    return 'hangtime';
  }
  return 'launch';
}

/**
 * Directional shoulder-recoil curve pushing Sheru cleanly away from a bus graze.
 */
export function computeDirectionalRecoilRad(
  remainingSec: number,
  durationSec = STUMBLE_RECOIL_DURATION_SEC,
  pushSide: -1 | 1 = 1,
  maxRad = 0.44,
): number {
  if (remainingSec <= 0 || durationSec <= 0) return 0;
  const k = clamp01(remainingSec / durationSec);
  return pushSide * -maxRad * Math.sin(Math.PI * 0.5 * k);
}

/**
 * Smooth 360-degree spin arc during a 24K Hoverboard mid-air boost jump.
 */
export function computeHoverboardDoubleJumpSpinRad(
  remainingSec: number,
  durationSec = HOVERBOARD_DOUBLE_JUMP_SPIN_SEC,
): number {
  if (remainingSec <= 0 || durationSec <= 0) return 0;
  const progress = 1 - clamp01(remainingSec / durationSec);
  const smooth = progress * progress * (3 - 2 * progress);
  return smooth * Math.PI * 2;
}

export const MAX_ARCH_TUCK_HOLD_SEC = 1.25;
export const HIGH_ALTITUDE_DROP_THRESHOLD_M = 1.75;
export const STANDARD_DROP_SPEED_MPS = -10.5;
export const HIGH_ALTITUDE_DROP_SPEED_MPS = -16.8;
export const CORNER_SKIM_MAX_DEPTH_M = 0.36;
export const CORNER_SKIM_MAX_LATERAL_FRAC = 0.46;

/**
 * Keeps Sheru tucked below an overhead beam until clearance opens or the safety hold cap is reached,
 * preventing unfair stand-up collisions halfway under low arches.
 */
export function shouldHoldSlideForOverhead(
  slideRemainingSec: number,
  tuckHoldElapsedSec: number,
  overheadBlocked: boolean,
  maxHoldSec = MAX_ARCH_TUCK_HOLD_SEC,
): boolean {
  if (slideRemainingSec > 0 || !overheadBlocked) return false;
  return tuckHoldElapsedSec < maxHoldSec;
}

/**
 * Computes downward dive speed when swiping down mid-air, applying extra punch when
 * dropping from high elevation such as vehicle rooftops or Super Sneaker peaks.
 */
export function computeFastDropVelocity(currentVy: number, altitudeAboveFloorM: number): number {
  const targetDive =
    altitudeAboveFloorM >= HIGH_ALTITUDE_DROP_THRESHOLD_M
      ? HIGH_ALTITUDE_DROP_SPEED_MPS
      : STANDARD_DROP_SPEED_MPS;
  return Math.min(currentVy, targetDive);
}

/**
 * Detects shallow front-corner edge grazes so near-miss dodges recover into a side-swipe stumble
 * even if the lane swap completed moments before contact.
 */
export function isFrontCornerSkim(
  frontPenetrationM: number,
  lateralOverlapFraction: number,
  duringLaneSwitch: boolean,
  startedOutsideEdge: boolean,
): boolean {
  if (lateralOverlapFraction <= 0 || lateralOverlapFraction > CORNER_SKIM_MAX_LATERAL_FRAC) {
    return false;
  }
  if (duringLaneSwitch && startedOutsideEdge) {
    return true;
  }
  return frontPenetrationM >= 0 && frontPenetrationM <= CORNER_SKIM_MAX_DEPTH_M;
}

export const BUS_ROOF_HEIGHT_M = 2.25;
export const BUS_VISUAL_LENGTH_M = 8.75;
export const RAMP_LENGTH_M = 5.6;
export const RAMP_HEIGHT_M = BUS_ROOF_HEIGHT_M;
export const RAMP_CLIMB_PITCH_RAD = Math.atan2(RAMP_HEIGHT_M, RAMP_LENGTH_M);

/**
 * Computes uphill tilt angle when ascending a bus ramp so Sheru & hoverboard pitch flush with the slope.
 */
export function computeTargetRampPitchRad(
  onRampSlope: boolean,
  grounded: boolean,
  jetpackActive: boolean,
  isSliding: boolean,
): number {
  if (!onRampSlope || !grounded || jetpackActive) return 0;
  return isSliding ? RAMP_CLIMB_PITCH_RAD * 0.55 : RAMP_CLIMB_PITCH_RAD;
}

export const BARRICADE_STUMBLE_HOP_HEIGHT_M = 0.50;
export const OVERHEAD_CEILING_MIN_BOTTOM_M = 0.85;

/**
 * Scales lateral dodge duration proportionally to remaining horizontal travel distance
 * so mid-transition reversals and consecutive two-lane swipes move at consistent speed.
 */
export function computeScaledLateralSpanDurationSec(
  travelDistanceM: number,
  laneWidthM: number,
  speedMps: number,
): number {
  const singleLaneSec = computeLaneSwitchDurationSec(speedMps);
  const safeLaneW = Math.max(0.5, laneWidthM);
  const spanRatio = Math.max(0.25, Math.abs(travelDistanceM) / safeLaneW);
  const scaled = Math.round(singleLaneSec * spanRatio * 1000) / 1000;
  return Math.max(0.045, Math.min(0.32, scaled));
}

/**
 * Computes upward clearance speed when clipping a low ground barrier so feet lift cleanly over the bar.
 */
export function computeBarricadeHopSpeed(gravityMult: number): number {
  return computeJumpVelocity(BARRICADE_STUMBLE_HOP_HEIGHT_M, gravityMult);
}

/**
 * Detects whether an ascending character clipped the underside of an overhead arch or gate
 * rather than striking an obstacle side wall.
 */
export function isOverheadCeilingClip(
  obstacleBottomM: number,
  obstacleTopM: number,
  playerBottomM: number,
  playerTopM: number,
  verticalVelocityMps: number,
): boolean {
  if (verticalVelocityMps <= 0.25 || obstacleBottomM < OVERHEAD_CEILING_MIN_BOTTOM_M) {
    return false;
  }
  return (
    playerBottomM < obstacleBottomM - 0.12 &&
    playerTopM > obstacleBottomM + 0.08 &&
    playerTopM < obstacleTopM + 0.25
  );
}

export type LandingTier = 'soft' | 'medium' | 'heavy';

export interface LandingResponseMetrics {
  tier: LandingTier;
  squashScaleY: number;
  dipDurationSec: number;
  cameraDipM: number;
  dustCount: number;
  thudVolume: number;
}

/**
 * Derives 3-tier landing feel (soft hop / medium drop / heavy fast-fall drop)
 * with distinct squash curve, dip duration, camera drop, dust puff count, and footstep thud volume.
 */
export function computeImpactLandingResponse(
  impactVyMps: number,
  fastFallActive: boolean,
): LandingResponseMetrics {
  const downSpeed = Math.max(0, -impactVyMps);
  const rawIntensity = clamp01((downSpeed - 3.0) / 14.0);
  const intensity = fastFallActive ? Math.max(rawIntensity, 0.72) : rawIntensity;

  let tier: LandingTier = 'soft';
  let dustCount = 4;
  let thudVolume = 0.75;
  if (fastFallActive || downSpeed >= 12.8) {
    tier = 'heavy';
    dustCount = 12;
    thudVolume = 1.35;
  } else if (downSpeed >= 7.5) {
    tier = 'medium';
    dustCount = 7;
    thudVolume = 1.05;
  }

  return {
    tier,
    squashScaleY: Math.round((0.94 - intensity * 0.16) * 1000) / 1000,
    dipDurationSec: Math.round((0.10 + intensity * 0.09) * 1000) / 1000,
    cameraDipM: Math.round((0.035 + intensity * 0.125) * 1000) / 1000,
    dustCount,
    thudVolume,
  };
}

export type CriticalHitType = 'bus' | 'barrier' | 'pillar' | 'oncoming';

export function classifyCriticalHitType(obstacleKind: string): CriticalHitType {
  if (
    obstacleKind === 'moving_double_bus' ||
    obstacleKind === 'moving_jet_shuttle' ||
    obstacleKind === 'moving_metro_train_2car' ||
    obstacleKind === 'moving_metro_train_3car'
  ) {
    return 'oncoming';
  }
  if (
    obstacleKind === 'vip_double_bus' ||
    obstacleKind === 'vault_coach' ||
    obstacleKind === 'jet_shuttle' ||
    obstacleKind === 'ramp_coach' ||
    obstacleKind === 'train_ramp' ||
    obstacleKind === 'metro_train_2car' ||
    obstacleKind === 'metro_train_3car' ||
    obstacleKind === 'metro_train_5car'
  ) {
    return 'bus';
  }
  if (obstacleKind === 'pillar') {
    return 'pillar';
  }
  return 'barrier';
}

export function getCriticalHitMessage(
  hitType: CriticalHitType,
  obstacleKind: string,
  caughtByInspector: boolean,
): string {
  if (caughtByInspector) {
    return 'Tax Inspector slapped the audit notice!';
  }
  const isTrain = obstacleKind.includes('metro_train') || obstacleKind === 'train_ramp';
  if (hitType === 'oncoming') {
    return isTrain ? 'Clipped by Mumbai Metro Express!' : 'Head-on with Express Coach!';
  }
  if (hitType === 'bus') {
    return isTrain ? 'Rear-ended the Local Train!' : 'Rear-ended the Double-Decker!';
  }
  if (hitType === 'pillar') {
    return 'Kissed the Signal Pole!';
  }
  if (obstacleKind === 'slide_arch') {
    return 'Clipped the VIP Arch!';
  }
  if (obstacleKind === 'split_gate') {
    return 'Snagged the Heritage Gate!';
  }
  if (obstacleKind === 'jump_high_barrier') {
    return 'Met the Tall Audit Barrier!';
  }
  return 'Tripped on the Audit Barricade!';
}

export const FORGIVING_JUMP_WINDOW_SEC = 0.15;
export const RAMP_EDGE_DROP_THRESHOLD_M = 0.28;
export const NEAR_CREST_LIP_TOLERANCE_M = 0.36;
export const LOW_BARRIER_SHIN_CLIP_TOP_M = 0.42;

/**
 * Allows a brief forgiving jump when stepping down off a ramp crest or vehicle roof edge
 * even if downward velocity already dipped past the normal coyote threshold.
 */
export function shouldTriggerForgivingJump(
  forgivingTimerSec: number,
  grounded: boolean,
  jumpedThisAirtime: boolean,
): boolean {
  return !grounded && !jumpedThisAirtime && forgivingTimerSec > 0;
}

/**
 * Latches a jump pressed mid-descent so tall jumps (like Super Sneakers) always
 * re-jump cleanly on touchdown even if the short input buffer already expired.
 */
export function shouldLatchLandingJump(
  grounded: boolean,
  vyMps: number,
  jetpackActive: boolean,
): boolean {
  return !grounded && !jetpackActive && vyMps < -0.5;
}

/**
 * Distinguishes a narrow near-crest toe clip (turning an unfair top-edge miss into
 * a forgiving vault-hop stumble) from a true body-level front collision.
 */
export function isNearCrestLipClip(
  playerBottomM: number,
  obstacleTopM: number,
  obstacleHeightBottomM: number,
  isVehicle: boolean,
): boolean {
  if (obstacleTopM <= obstacleHeightBottomM + 0.3) return false;
  const shortfall = obstacleTopM - playerBottomM;
  if (shortfall <= 0) return false;
  if (isVehicle) {
    return playerBottomM >= 1.5 && shortfall <= NEAR_CREST_LIP_TOLERANCE_M;
  }
  return obstacleHeightBottomM <= 0.05 && shortfall <= LOW_BARRIER_SHIN_CLIP_TOP_M;
}

/**
 * Safety watchdog that detects if forward run progress ever freezes for multiple
 * consecutive active simulation steps while not stumbling.
 */
export class FreezeWatchdog {
  private readonly maxStalledSteps: number;
  private lastDistanceM: number | null = null;
  private stalledSteps = 0;

  constructor(maxStalledSteps = 6) {
    this.maxStalledSteps = Math.max(2, Math.floor(maxStalledSteps));
  }

  reset(): void {
    this.lastDistanceM = null;
    this.stalledSteps = 0;
  }

  step(distanceM: number, isStumbling: boolean): boolean {
    if (isStumbling || !Number.isFinite(distanceM)) {
      this.stalledSteps = 0;
      if (Number.isFinite(distanceM)) this.lastDistanceM = distanceM;
      return false;
    }

    if (this.lastDistanceM !== null && distanceM <= this.lastDistanceM + 1e-5) {
      this.stalledSteps += 1;
      return this.stalledSteps >= this.maxStalledSteps;
    }

    this.lastDistanceM = distanceM;
    this.stalledSteps = 0;
    return false;
  }
}

