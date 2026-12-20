/**
 * Pure, framework-free helpers for oncoming express bus kinematics,
 * crash coast-past disengagement, and 3-voice stereo passing audio.
 */

export const PASSING_AUDIO_VOICE_COUNT = 3;
export const PASSING_AUDIO_MAX_DIST_M = 36;
export const PASSING_AUDIO_MIN_DIST_M = 5;
export const COAST_TRIGGER_MAX_DIST_M = 48;
export const MAX_POST_PASS_OFFSET_Z = 18;

export const TRAIN_CAR_LENGTH_M = 8.6;
export const TRAIN_COUPLER_GAP_M = 0.55;
export const TRAIN_APPROACH_SPEED_MIN_FACTOR = 0.55;
export const TRAIN_APPROACH_SPEED_MAX_FACTOR = 0.85;
export const TRAIN_MIN_REACTION_SEC = 1.15;
export const TRAIN_WARNING_LEAD_SEC = 1.55;
export const TRAIN_MAX_WARN_DIST_M = 74;

export function getTrainLengthM(cars: 2 | 3 | 5): number {
  return Number((cars * TRAIN_CAR_LENGTH_M + (cars - 1) * TRAIN_COUPLER_GAP_M).toFixed(2));
}

/**
 * Computes oncoming tunnel express train speed proportional to `runSpeedMps` (0.55x..0.85x),
 * clamped so warning-to-impact reaction time stays forgiving (>= 1.15s) inside visibility range.
 */
export function computeProportionalTrainSpeedMps(
  runSpeedMps: number,
  cars: 2 | 3 = 2,
  maxWarnDistM = TRAIN_MAX_WARN_DIST_M,
): number {
  const safeRun = Math.max(8, Number.isFinite(runSpeedMps) ? runSpeedMps : 12.8);
  const progress01 = Math.max(0, Math.min(1, (safeRun - 12.8) / (30 - 12.8)));
  const carBonus = cars === 3 ? 0.05 : 0;
  const factor = Math.min(
    TRAIN_APPROACH_SPEED_MAX_FACTOR,
    TRAIN_APPROACH_SPEED_MIN_FACTOR +
      progress01 * (TRAIN_APPROACH_SPEED_MAX_FACTOR - TRAIN_APPROACH_SPEED_MIN_FACTOR) +
      carBonus,
  );
  const desired = safeRun * factor;
  const reactionCap = Math.max(4, maxWarnDistM / TRAIN_MIN_REACTION_SEC - safeRun);
  return Number(Math.min(desired, reactionCap).toFixed(2));
}

/**
 * Distance ahead of the player (negative Z) where oncoming train horn, headlamp cones,
 * and track-side LightSignal beacons activate, guaranteeing >= 1.15s reaction time.
 */
export function computeTrainWarningTriggerZ(runSpeedMps: number, trainSpeedMps: number): number {
  const closingSpeed = Math.max(10, runSpeedMps + Math.max(0, trainSpeedMps));
  const rawDist = closingSpeed * TRAIN_WARNING_LEAD_SEC;
  const minDist = closingSpeed * TRAIN_MIN_REACTION_SEC;
  return -Math.min(TRAIN_MAX_WARN_DIST_M, Math.max(minDist, rawDist));
}

export interface PassingBusCue {
  id: number;
  worldFrontZ: number;
  worldBackZ: number;
  laneX: number;
}

export interface PassingAudioMix {
  active: boolean;
  gain: number;
  pan: number;
  filterHz: number;
}

export interface SelectedPassingVoice {
  id: number;
  mix: PassingAudioMix;
}

/**
 * Locks an oncoming bus's dynamic Z offset directly to its target distance
 * ahead of Sheru (`targetWorldZ`), matching ChunkValidator kinematics exactly
 * so every bus crosses the planned wave Z regardless of frame drops or boosts.
 */
export function computeLockedApproachOffsetZ(
  targetWorldZ: number,
  runwayMeters: number,
  approachSpeedMps: number,
  playerSpeedMps: number,
  maxPostPassOffsetZ = MAX_POST_PASS_OFFSET_Z,
): number {
  if (approachSpeedMps <= 0 || runwayMeters <= 0) return 0;
  const safePlayerSpeed = Math.max(1, playerSpeedMps);
  const ratio = approachSpeedMps / safePlayerSpeed;
  const raw = targetWorldZ * ratio;
  if (raw < -runwayMeters) return -runwayMeters;
  if (raw > maxPostPassOffsetZ) return maxPostPassOffsetZ;
  return raw;
}

/**
 * Determines whether an oncoming bus should disengage collision and coast
 * smoothly past the crash site during Game Over / Revive screens.
 */
export function shouldStartCoastPast(worldFrontZ: number, worldBackZ: number): boolean {
  return worldFrontZ >= -COAST_TRIGGER_MAX_DIST_M && worldBackZ <= 12;
}

export function computePassingAudioMix(
  worldFrontZ: number,
  worldBackZ: number,
  laneX: number,
  inTunnel: boolean,
  maxDistM = PASSING_AUDIO_MAX_DIST_M,
): PassingAudioMix {
  const distZ =
    worldFrontZ >= 0 && worldBackZ <= 0
      ? 0
      : Math.min(Math.abs(worldFrontZ), Math.abs(worldBackZ));
  if (distZ >= maxDistM) {
    return { active: false, gain: 0, pan: 0, filterHz: 260 };
  }
  const span = Math.max(1, maxDistM - PASSING_AUDIO_MIN_DIST_M);
  const norm = Math.max(0, Math.min(1, 1 - (distZ - PASSING_AUDIO_MIN_DIST_M) / span));
  const curve = norm * norm;
  const baseGain = inTunnel ? 0.34 : 0.24;
  const pan = Math.max(-0.85, Math.min(0.85, laneX / 3.2));
  const filterHz = (inTunnel ? 220 : 280) + norm * (inTunnel ? 1650 : 1200);
  return {
    active: curve > 0.005,
    gain: Number((curve * baseGain).toFixed(4)),
    pan: Number(pan.toFixed(4)),
    filterHz: Math.round(filterHz),
  };
}

/**
 * Selects up to `maxVoices` closest active oncoming buses for the fixed
 * passing-audio voice pool.
 */
export function selectPassingVoices(
  cues: readonly PassingBusCue[],
  inTunnel: boolean,
  maxVoices = PASSING_AUDIO_VOICE_COUNT,
): SelectedPassingVoice[] {
  const active: SelectedPassingVoice[] = [];
  for (const cue of cues) {
    const mix = computePassingAudioMix(cue.worldFrontZ, cue.worldBackZ, cue.laneX, inTunnel);
    if (mix.active) {
      active.push({ id: cue.id, mix });
    }
  }
  active.sort((a, b) => b.mix.gain - a.mix.gain);
  return active.slice(0, maxVoices);
}
