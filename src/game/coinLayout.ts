/**
 * Pure, framework-free coin proportion, alignment, visibility, magnet-pull,
 * and HUD flying-coin throttle constants and helpers.
 *
 * Sheru stands 1.41m tall (CHARACTER_SCALE = 0.75). Keeping coins at 0.528m
 * outer diameter and hovering at 0.56m center height places ground lines
 * cleanly at knee-to-waist level, keeping Sheru's torso, head, and sightlines
 * ahead completely unobstructed.
 */

export const COIN_BODY_RADIUS_M = 0.24;
export const COIN_BODY_THICKNESS_M = 0.06;
export const COIN_RIM_TUBE_M = 0.024;
export const COIN_OUTER_RADIUS_M = COIN_BODY_RADIUS_M + COIN_RIM_TUBE_M; // 0.264m (0.528m diameter)

export const COIN_GLINT_SIZE_M = 0.22;
export const COIN_GLINT_OFFSET_X = 0;
export const COIN_GLINT_OFFSET_Y = 0;
export const COIN_GLINT_OFFSET_Z = 0.034;

export const COIN_GROUND_Y = 0.56;
export const COIN_SLIDE_Y = 0.5;
export const COIN_ROOF_OFFSET_Y = 0.56;
export const COIN_BOB_AMPLITUDE_M = 0.032;
export const COIN_BOB_SPEED = 3.2;
export const COIN_SPIN_SPEED = 2.8;
export const COIN_SPACING_M = 3.0;

export const COIN_PICKUP_RADIUS_M = 0.28;
export const COIN_PICKUP_HALF_HEIGHT_M = 0.26;

/** Hide any uncollected coin once it reaches Sheru's torso plane so corners and lens stay clear. */
export const COIN_HIDE_BEHIND_Z = -0.12;
/** Hide any uncollected coin closer than 3.5m to the camera lens (3.5^2 = 12.25). */
export const COIN_HIDE_NEAR_CAM_DIST_SQ = 12.25;

/** Magnet only acquires coins clearly ahead of Sheru — never behind his back. */
export const COIN_MAGNET_MIN_Z = -16.5;
export const COIN_MAGNET_MAX_Z = -0.15;
/** Force-collect radius while magnet-pulled so coins never overshoot or orbit Sheru. */
export const COIN_MAGNET_SNAP_COLLECT_DIST = 0.92;
/** Force-collect any already-magnetised coin that passes past Sheru's torso plane. */
export const COIN_MAGNET_SLIP_COLLECT_Z = 0.12;
/** Distance inside which a coin released at magnet expiry completes collection cleanly. */
export const COIN_MAGNET_RELEASE_COLLECT_DIST = 1.5;

/** Throttle React flying-coin HUD hints so fast sweeps never drop frames. */
export const COIN_FLY_HUD_MIN_INTERVAL_MS = 135;
export const COIN_FLY_HUD_MAX_ACTIVE = 4;

export function shouldHideCoinFromCamera(worldZ: number, distSqToCamera: number): boolean {
  return worldZ >= COIN_HIDE_BEHIND_Z || distSqToCamera < COIN_HIDE_NEAR_CAM_DIST_SQ;
}

export function isCoinMagnetActive(
  magnetRemainingSec: number,
  sneakersRemainingSec: number,
): boolean {
  return magnetRemainingSec > 0 || sneakersRemainingSec > 0;
}

export function shouldMagnetPullCoin(
  magnetOn: boolean,
  worldZ: number,
  alreadyMagnetised: boolean,
): boolean {
  if (!magnetOn) return false;
  if (alreadyMagnetised) return true;
  return worldZ <= COIN_MAGNET_MAX_Z && worldZ > COIN_MAGNET_MIN_Z;
}

export function shouldReleaseMagnetCoin(
  magnetOn: boolean,
  alreadyMagnetised: boolean,
): boolean {
  return !magnetOn && alreadyMagnetised;
}

export function shouldForceCollectMagnetCoin(
  magnetOn: boolean,
  alreadyMagnetised: boolean,
  worldZ: number,
  distToPlayer: number,
): boolean {
  if (!alreadyMagnetised) return false;
  if (magnetOn) {
    return distToPlayer <= COIN_MAGNET_SNAP_COLLECT_DIST || worldZ >= COIN_MAGNET_SLIP_COLLECT_Z;
  }
  return worldZ > -0.75 && distToPlayer <= COIN_MAGNET_RELEASE_COLLECT_DIST;
}

export function computeCoinWaveY(baseY: number, elapsedTime: number, zLocal: number): number {
  return baseY + Math.sin(elapsedTime * COIN_BOB_SPEED + zLocal * 0.22) * COIN_BOB_AMPLITUDE_M;
}

export function computeCoinWaveSpinY(elapsedTime: number, zLocal: number): number {
  return elapsedTime * COIN_SPIN_SPEED + zLocal * 0.18;
}

export function computeSeamBridgeCoinX(
  startLane: number,
  endLane: number,
  t: number,
  laneWidth: number,
): number {
  const clamped = Math.max(0, Math.min(1, t));
  return (startLane + (endLane - startLane) * clamped) * laneWidth;
}

export function computeSeamBridgeCoinY(startRoof: boolean, t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  if (!startRoof) return COIN_GROUND_Y;
  return COIN_GROUND_Y + Math.max(0, 1 - clamped * 1.65) * 2.1;
}

export function canEmitFlyingCoinHud(
  nowMs: number,
  lastEmitMs: number,
  projX: number,
  projY: number,
  projZ: number,
): boolean {
  if (nowMs - lastEmitMs < COIN_FLY_HUD_MIN_INTERVAL_MS) return false;
  if (!Number.isFinite(projX) || !Number.isFinite(projY) || !Number.isFinite(projZ)) return false;
  if (projZ < -1 || projZ > 1) return false;
  if (projX < -1.15 || projX > 1.15 || projY < -1.15 || projY > 1.15) return false;
  return true;
}
