import {
  ChunkTemplate,
  ObstacleDef,
  ObstacleKind,
  getTrainCarCount,
  isBusKind,
  isChunkAsymmetric,
  isMovingTrainKind,
  isRampKind,
  mirrorChunkTemplate,
} from './ChunkCatalog';
import { isTunnelDistrict } from './districtPacing';
import {
  MAX_POST_PASS_OFFSET_Z,
  computeProportionalTrainSpeedMps,
  getTrainLengthM,
} from './oncomingMotion';
import { BUS_ROOF_HEIGHT_M, BUS_VISUAL_LENGTH_M, RAMP_LENGTH_M } from './runnerPhysics';

export { BUS_ROOF_HEIGHT_M };
export const MOVING_BUS_RUNWAY_M = 30;
export const ONCOMING_SPEED_DOUBLE_BUS = 10.8;
export const ONCOMING_SPEED_JET_SHUTTLE = 11.6;
export const RAMP_SLOPE_LEN_M = RAMP_LENGTH_M;
export const LANE_SWITCH_TIME_S = 0.15;
export const DEFAULT_MIN_EVAL_SPEED = 12.8;
export const DEFAULT_MAX_EVAL_SPEED = 30;
export const MIN_CHUNK_LEAD_IN_M = 7.5;
export const MIN_POST_ROOF_CLEARANCE_M = 12.5;
export const GROUND_JUMP_HEIGHT_M = 1.56;
export const STEP_UP_TOLERANCE_M = 0.30;
export const MIN_REACTION_GAP_SEC = 0.44;
export const MAX_REACTION_GAP_SEC = 0.54;
export const MIN_FORCED_REACTION_SEC_EARLY = 0.95;

export function getObstacleDefaultLengthZ(kind: ObstacleKind, fallback = 1.4): number {
  switch (kind) {
    case 'jump_barricade':
      return 1.3;
    case 'jump_high_barrier':
      return 1.4;
    case 'split_gate':
      return 1.4;
    case 'slide_arch':
      return 1.5;
    case 'pillar':
      return 1.0;
    case 'ramp_coach':
    case 'train_ramp':
      return 14.5;
    case 'vip_double_bus':
    case 'vault_coach':
    case 'jet_shuttle':
    case 'moving_double_bus':
    case 'moving_jet_shuttle':
      return BUS_VISUAL_LENGTH_M;
    case 'metro_train_2car':
    case 'moving_metro_train_2car':
      return getTrainLengthM(2);
    case 'metro_train_3car':
    case 'moving_metro_train_3car':
      return getTrainLengthM(3);
    case 'metro_train_5car':
      return getTrainLengthM(5);
    case 'luggage_cart':
      return 1.6;
    default:
      return fallback;
  }
}

const BUS_KINDS = new Set<ObstacleKind>([
  'vip_double_bus',
  'vault_coach',
  'jet_shuttle',
  'moving_double_bus',
  'moving_jet_shuttle',
  'ramp_coach',
  'train_ramp',
  'metro_train_2car',
  'metro_train_3car',
  'metro_train_5car',
  'moving_metro_train_2car',
  'moving_metro_train_3car',
]);

const STATIC_ROOF_KINDS = new Set<ObstacleKind>([
  'vip_double_bus',
  'vault_coach',
  'jet_shuttle',
  'ramp_coach',
  'train_ramp',
  'metro_train_2car',
  'metro_train_3car',
  'metro_train_5car',
]);

export interface ChunkExitState {
  lane: number;
  roof: boolean;
  roofAirM: number;
  /** Remaining horizontal meters of free-fall from a 2.25m bus roof into the next chunk at the simulated speed. */
  dropRemainingM: number;
}

export interface ChunkValidationReport {
  issues: string[];
  variants: ChunkTemplate[];
  exitLanesById: Map<string, Set<number>>;
  exitStatesById: Map<string, ChunkExitState[]>;
  entryLanesById: Map<string, Set<number>>;
  compatibleNext: Map<string, Set<string>>;
}

/**
 * Scales the coin-bridged seam between consecutive wave chunks by current speed
 * (0.44s to 0.54s) for non-stop arcade flow while keeping >= 1.0s reaction time
 * combined with chunk lead-ins.
 */
export function computeSpeedScaledGapMeters(
  speedMps: number,
  rng: () => number = Math.random,
): number {
  const safeSpeed = Math.max(8, Number.isFinite(speedMps) ? speedMps : DEFAULT_MIN_EVAL_SPEED);
  const t = Math.max(0, Math.min(1, rng()));
  const reactionSec = MIN_REACTION_GAP_SEC + t * (MAX_REACTION_GAP_SEC - MIN_REACTION_GAP_SEC);
  return Math.round(safeSpeed * reactionSec * 100) / 100;
}

export function advanceExitStateAcrossGap(
  exit: ChunkExitState,
  gapMeters: number,
  speedMps: number,
): ChunkExitState {
  const g = Math.max(0, Math.floor(gapMeters));
  if (exit.roof) {
    const dropAfterGap = Math.max(0, dropMetersForSpeed(speedMps) - g);
    return { lane: exit.lane, roof: false, roofAirM: 0, dropRemainingM: dropAfterGap };
  }
  if (exit.roofAirM > 0) {
    if (g < exit.roofAirM) {
      return { lane: exit.lane, roof: false, roofAirM: exit.roofAirM - g, dropRemainingM: 0 };
    }
    const postAirGap = g - exit.roofAirM;
    const dropAfterGap = Math.max(0, dropMetersForSpeed(speedMps) - postAirGap);
    return { lane: exit.lane, roof: false, roofAirM: 0, dropRemainingM: dropAfterGap };
  }
  return {
    lane: exit.lane,
    roof: false,
    roofAirM: 0,
    dropRemainingM: Math.max(0, exit.dropRemainingM - g),
  };
}

function isMovingBusKind(kind: ObstacleKind): boolean {
  return kind === 'moving_double_bus' || kind === 'moving_jet_shuttle' || isMovingTrainKind(kind);
}

export function canJumpOntoBusFromGround(
  jumpHeight = GROUND_JUMP_HEIGHT_M,
  busHeight = BUS_ROOF_HEIGHT_M,
  stepUpTolerance = STEP_UP_TOLERANCE_M,
): boolean {
  return jumpHeight >= busHeight - stepUpTolerance;
}

function getObstacleSweptInterval(obs: ObstacleDef): { zNear: number; zFar: number } {
  return {
    zNear: obs.zLocal,
    zFar: obs.zLocal - obs.lengthZ - (isMovingBusKind(obs.kind) ? MOVING_BUS_RUNWAY_M : 0),
  };
}

/**
 * Returns obstacle front/back Z in chunk-local space when the player is at `playerZ`
 * inside the chunk, matching `ChunkPool.update()`'s oncoming bus & proportional train kinematics.
 */
function getObstacleZRangeAtPlayerZ(
  obs: ObstacleDef,
  playerZ: number,
  speed: number,
): { zNear: number; zFar: number } {
  const zFront = obs.zLocal;
  const zBack = obs.zLocal - obs.lengthZ;
  if (!isMovingBusKind(obs.kind)) {
    return { zNear: zFront, zFar: zBack };
  }
  const speedOffset = isMovingTrainKind(obs.kind)
    ? computeProportionalTrainSpeedMps(speed, getTrainCarCount(obs.kind) === 3 ? 3 : 2)
    : obs.kind === 'moving_jet_shuttle'
      ? ONCOMING_SPEED_JET_SHUTTLE
      : ONCOMING_SPEED_DOUBLE_BUS;
  const moveDuration = MOVING_BUS_RUNWAY_M / speedOffset;
  let offset = 0;
  if (playerZ <= zFront) {
    const dtPast = (zFront - playerZ) / speed;
    offset = Math.min(MAX_POST_PASS_OFFSET_Z, speedOffset * dtPast);
  } else {
    const timeToReach = (playerZ - zFront) / speed;
    offset = timeToReach <= moveDuration ? -speedOffset * timeToReach : -MOVING_BUS_RUNWAY_M;
  }
  return { zNear: zFront + offset, zFar: zBack + offset };
}

function dropMetersForSpeed(speed: number): number {
  // t = sqrt(2 * 2.25 / (9.81 * 2.40)) ~= 0.437s
  return Math.ceil(speed * 0.44);
}

/**
 * Distance a player jumping off a 2.25m roof remains >= (2.25 - 0.30 = 1.95m)
 * under normal gravity (2.40x), allowing roof-to-roof leaps over a 5.0m gap.
 */
export function roofJumpReachMeters(speed: number): number {
  return Math.max(5, Math.floor(speed * 0.68));
}

function checkAtSlice(
  obstacles: ObstacleDef[],
  lane: number,
  z: number,
  wasOnRoof: boolean,
  roofAirM: number,
  dropRemainingM: number,
  speed: number,
): {
  ok: boolean;
  nextRoof: boolean;
  nextRoofAirM: number;
  nextDropRemainingM: number;
  forcedAction: boolean;
} {
  let onRoof = false;
  let forcedAction = false;
  const hasRoofHeight = wasOnRoof || roofAirM > 0;

  for (const obs of obstacles) {
    if (obs.lane !== lane) continue;
    const { zNear, zFar } = getObstacleZRangeAtPlayerZ(obs, z, speed);
    if (z > zNear + 0.35 || z < zFar - 0.35) continue;

    if (obs.kind === 'pillar' || isMovingBusKind(obs.kind)) {
      return { ok: false, nextRoof: false, nextRoofAirM: 0, nextDropRemainingM: 0, forcedAction: false };
    }
    if (obs.kind === 'jump_high_barrier') {
      if (!hasRoofHeight) {
        return { ok: false, nextRoof: false, nextRoofAirM: 0, nextDropRemainingM: 0, forcedAction: false };
      }
    }
    if (STATIC_ROOF_KINDS.has(obs.kind) && !isRampKind(obs.kind)) {
      if (!hasRoofHeight) {
        return { ok: false, nextRoof: false, nextRoofAirM: 0, nextDropRemainingM: 0, forcedAction: false };
      }
      onRoof = true;
    }
    if (isRampKind(obs.kind)) {
      const rampEnd = obs.zLocal - RAMP_SLOPE_LEN_M;
      if (z >= rampEnd - 0.25) {
        onRoof = true;
      } else {
        if (!hasRoofHeight) {
          return { ok: false, nextRoof: false, nextRoofAirM: 0, nextDropRemainingM: 0, forcedAction: false };
        }
        onRoof = true;
      }
    }
    if (
      obs.kind === 'slide_arch' ||
      obs.kind === 'jump_barricade' ||
      obs.kind === 'split_gate' ||
      obs.kind === 'luggage_cart'
    ) {
      if (dropRemainingM > 1) {
        return { ok: false, nextRoof: false, nextRoofAirM: 0, nextDropRemainingM: 0, forcedAction: false };
      }
      if (z <= obs.zLocal && z > obs.zLocal - 1) {
        forcedAction = true;
      }
    }
  }

  let nextDrop = 0;
  let nextRoofAir = 0;
  if (onRoof) {
    nextDrop = 0;
    nextRoofAir = 0;
  } else if (roofAirM > 1) {
    nextRoofAir = roofAirM - 1;
    nextDrop = nextRoofAir === 0 ? dropMetersForSpeed(speed) : 0;
  } else if (wasOnRoof) {
    nextDrop = dropMetersForSpeed(speed);
  } else if (dropRemainingM > 0) {
    nextDrop = Math.max(0, dropRemainingM - 1);
  }

  return {
    ok: true,
    nextRoof: onRoof,
    nextRoofAirM: nextRoofAir,
    nextDropRemainingM: nextDrop,
    forcedAction,
  };
}

/**
 * Height-aware 1m-resolution solver that models:
 * - Ground (0m) vs Rooftop (2.25m), proving buses cannot be jumped onto from ground
 * - Roof-to-roof jump reach (`roofJumpReachMeters`) across 5.0m rooftop gaps
 * - Realistic ~0.41s post-roof fall distance
 * - Real lane-switch cooldown (`Math.ceil(speed * 0.15)` meters per lane change)
 * - Same-direction double-lane dodge for 1-lane gauntlets plus configurable forced-move spacing
 */
export function simulateHeightAwareStates(
  chunk: ChunkTemplate,
  initialStates: Array<{
    lane: number;
    roof?: boolean;
    roofAirM?: number;
    dropRemainingM?: number;
    sinceLastMoveM?: number;
  }>,
  speed: number,
  options: {
    enforceGroundOnly?: boolean;
    initialDelayMeters?: number;
    minForcedMoveGapM?: number;
  } = {},
): ChunkExitState[] {
  const switchDist = Math.max(1, Math.ceil(speed * LANE_SWITCH_TIME_S));
  const departureGuardM = Math.max(1, Math.floor(switchDist * 0.35));
  const initialCooldown = Math.max(0, Math.floor(options.initialDelayMeters ?? 0));
  const groundOnly = options.enforceGroundOnly ?? false;
  const minMoveGap = options.minForcedMoveGapM ?? 0;

  interface SimState {
    lane: number;
    roof: boolean;
    roofAirM: number;
    dropRemainingM: number;
    cd: number;
    sinceLastMoveM: number;
    lastLaneDir: -1 | 0 | 1;
  }

  let states = new Map<string, SimState>();
  for (const init of initialStates) {
    const roof = Boolean(init.roof);
    const roofAir = Math.max(0, Math.floor(init.roofAirM ?? 0));
    const drop = Math.max(0, Math.floor(init.dropRemainingM ?? 0));
    const sinceMove = Math.max(0, Math.floor(init.sinceLastMoveM ?? chunk.length));
    const key = `${init.lane}:${roof ? 1 : 0}:${roofAir}:${drop}:${initialCooldown}:${Math.min(48, sinceMove)}:0`;
    states.set(key, {
      lane: init.lane,
      roof,
      roofAirM: roofAir,
      dropRemainingM: drop,
      cd: initialCooldown,
      sinceLastMoveM: sinceMove,
      lastLaneDir: 0,
    });
  }

  const roofJumpDist = roofJumpReachMeters(speed);

  for (let z = 0; z >= -chunk.length; z -= 1) {
    const nextMap = new Map<string, SimState>();

    const tryPush = (st: SimState) => {
      const clampedGap = Math.min(48, st.sinceLastMoveM);
      const key = `${st.lane}:${st.roof ? 1 : 0}:${st.roofAirM}:${st.dropRemainingM}:${st.cd}:${clampedGap}:${st.lastLaneDir}`;
      const existing = nextMap.get(key);
      if (!existing || st.sinceLastMoveM > existing.sinceLastMoveM) {
        nextMap.set(key, st);
      }
    };

    for (const st of states.values()) {
      const nextDist = st.sinceLastMoveM + 1;

      // Option 0: continue in current lane
      const stayRes = checkAtSlice(chunk.obstacles, st.lane, z, st.roof, st.roofAirM, st.dropRemainingM, speed);
      if (stayRes.ok && (!groundOnly || (!stayRes.nextRoof && stayRes.nextRoofAirM === 0))) {
        if (!stayRes.forcedAction || minMoveGap === 0 || nextDist >= minMoveGap) {
          tryPush({
            lane: st.lane,
            roof: stayRes.nextRoof,
            roofAirM: stayRes.nextRoofAirM,
            dropRemainingM: stayRes.nextDropRemainingM,
            cd: Math.max(0, st.cd - 1),
            sinceLastMoveM: stayRes.forcedAction ? 0 : nextDist,
            lastLaneDir: stayRes.forcedAction ? 0 : st.lastLaneDir,
          });
        }
      }

      // Option 0b: if stepping off a 2.25m roof edge, can initiate a roof-to-roof jump
      if (!groundOnly && st.roof && stayRes.ok && !stayRes.nextRoof && st.roofAirM === 0) {
        if (minMoveGap === 0 || nextDist >= minMoveGap) {
          tryPush({
            lane: st.lane,
            roof: false,
            roofAirM: roofJumpDist,
            dropRemainingM: 0,
            cd: Math.max(0, st.cd - 1),
            sinceLastMoveM: 0,
            lastLaneDir: 0,
          });
        }
      }

      // Option -1 / +1: switch lane if cooldown clear and origin departure is clear
      if (st.cd === 0) {
        let originClear = true;
        for (let dz = 0; dz <= departureGuardM; dz++) {
          const checkZ = z - dz;
          if (checkZ < -chunk.length) break;
          const depRes = checkAtSlice(chunk.obstacles, st.lane, checkZ, st.roof, st.roofAirM, st.dropRemainingM, speed);
          if (!depRes.ok) {
            originClear = false;
            break;
          }
        }

        const canDiagRoofJump =
          !groundOnly && st.roof && stayRes.ok && !stayRes.nextRoof && st.roofAirM === 0;

        if (originClear || canDiagRoofJump) {
          for (const delta of [-1, 1] as const) {
            const cand = st.lane + delta;
            if (cand < -1 || cand > 1) continue;

            // Allow completing an immediate same-direction 2-lane gauntlet dodge (+1 -> 0 -> -1)
            const isDoubleSwipeContinuation =
              st.lastLaneDir === delta && st.sinceLastMoveM <= switchDist + 2;
            if (minMoveGap > 0 && !isDoubleSwipeContinuation && nextDist < minMoveGap) {
              continue;
            }

            if (originClear) {
              const moveRes = checkAtSlice(
                chunk.obstacles,
                cand,
                z,
                st.roof,
                st.roofAirM,
                st.dropRemainingM,
                speed,
              );
              if (moveRes.ok && (!groundOnly || (!moveRes.nextRoof && moveRes.nextRoofAirM === 0))) {
                tryPush({
                  lane: cand,
                  roof: moveRes.nextRoof,
                  roofAirM: moveRes.nextRoofAirM,
                  dropRemainingM: moveRes.nextDropRemainingM,
                  cd: switchDist,
                  sinceLastMoveM: 0,
                  lastLaneDir: isDoubleSwipeContinuation ? 0 : delta,
                });
              }
            }

            if (canDiagRoofJump) {
              const jumpRes = checkAtSlice(chunk.obstacles, cand, z, false, roofJumpDist, 0, speed);
              if (jumpRes.ok) {
                tryPush({
                  lane: cand,
                  roof: jumpRes.nextRoof,
                  roofAirM: jumpRes.nextRoof ? 0 : roofJumpDist,
                  dropRemainingM: jumpRes.nextDropRemainingM,
                  cd: switchDist,
                  sinceLastMoveM: 0,
                  lastLaneDir: 0,
                });
              }
            }
          }
        }
      }
    }

    states = nextMap;
    if (states.size === 0) return [];
  }

  const dedup = new Map<string, ChunkExitState>();
  for (const st of states.values()) {
    const key = `${st.lane}:${st.roof ? 1 : 0}:${st.roofAirM}:${st.dropRemainingM}`;
    if (!dedup.has(key)) {
      dedup.set(key, {
        lane: st.lane,
        roof: st.roof,
        roofAirM: st.roofAirM,
        dropRemainingM: st.dropRemainingM,
      });
    }
  }
  return Array.from(dedup.values());
}

export function simulateHeightAwareReachability(
  chunk: ChunkTemplate,
  startLanes: Set<number>,
  speed: number,
  options: { enforceGroundOnly?: boolean; initialDelayMeters?: number; minForcedMoveGapM?: number } = {},
): Set<number> {
  const initialStates = Array.from(startLanes).map((lane) => ({
    lane,
    roof: false,
    roofAirM: 0,
    dropRemainingM: 0,
  }));
  const exits = simulateHeightAwareStates(chunk, initialStates, speed, options);
  return new Set(exits.map((e) => e.lane));
}

/**
 * Verifies that every coin in `chunk` sits cleanly along a safe collectible path
 * (never buried inside a static bus, moving oncoming bus path, barrier, or solid coach section).
 */
export function validateCoinTrails(chunk: ChunkTemplate): string[] {
  const issues: string[] = [];
  for (const coin of chunk.coins) {
    if (coin.zLocal > 0 || coin.zLocal < -chunk.length) {
      issues.push(`Chunk '${chunk.id}' has out-of-bounds coin at z=${coin.zLocal}`);
      continue;
    }

    for (const obs of chunk.obstacles) {
      if (obs.lane !== coin.lane) continue;

      if (isMovingBusKind(obs.kind)) {
        const swept = getObstacleSweptInterval(obs);
        if (coin.zLocal <= swept.zNear + 0.5 && coin.zLocal >= swept.zFar - 0.5 && coin.y < 2.6) {
          issues.push(
            `Chunk '${chunk.id}' places coin inside oncoming ${obs.kind} path in lane ${coin.lane} at z=${coin.zLocal}`,
          );
        }
        continue;
      }

      if (coin.zLocal > obs.zLocal + 0.3 || coin.zLocal < obs.zLocal - obs.lengthZ - 0.3) {
        continue;
      }

      if (STATIC_ROOF_KINDS.has(obs.kind) && !isRampKind(obs.kind)) {
        if (coin.y < BUS_ROOF_HEIGHT_M + 0.35) {
          issues.push(
            `Chunk '${chunk.id}' places ground coin inside ${obs.kind} in lane ${coin.lane} at z=${coin.zLocal}`,
          );
        }
      } else if (isRampKind(obs.kind)) {
        const slopeEnd = obs.zLocal - RAMP_SLOPE_LEN_M;
        if (coin.zLocal >= slopeEnd) {
          const frac = Math.max(0, Math.min(1, (obs.zLocal - coin.zLocal) / RAMP_SLOPE_LEN_M));
          const minY = frac * BUS_ROOF_HEIGHT_M + 0.35;
          if (coin.y < minY) {
            issues.push(
              `Chunk '${chunk.id}' places coin clipping ramp slope at z=${coin.zLocal} (y=${coin.y} < ${minY.toFixed(2)})`,
            );
          }
        } else if (coin.y < BUS_ROOF_HEIGHT_M + 0.35) {
          issues.push(
            `Chunk '${chunk.id}' places coin inside ${obs.kind} roof section at z=${coin.zLocal}`,
          );
        }
      } else if (obs.kind === 'jump_barricade' && coin.y < 1.15) {
        issues.push(
          `Chunk '${chunk.id}' places low coin colliding with jump_barricade at z=${coin.zLocal} (y=${coin.y})`,
        );
      } else if (obs.kind === 'jump_high_barrier' && coin.y < 2.25) {
        issues.push(
          `Chunk '${chunk.id}' places coin colliding with jump_high_barrier at z=${coin.zLocal} (y=${coin.y})`,
        );
      } else if (obs.kind === 'split_gate' && coin.y > 0.85 && coin.y < 1.95) {
        issues.push(
          `Chunk '${chunk.id}' places mid-band coin colliding with split_gate beam at z=${coin.zLocal} (y=${coin.y})`,
        );
      } else if (obs.kind === 'slide_arch' && coin.y > 0.90 && coin.y < 2.65) {
        issues.push(
          `Chunk '${chunk.id}' places standing coin inside slide_arch at z=${coin.zLocal} (y=${coin.y})`,
        );
      } else if (obs.kind === 'pillar') {
        issues.push(
          `Chunk '${chunk.id}' places coin inside pillar in lane ${coin.lane} at z=${coin.zLocal}`,
        );
      } else if (obs.kind === 'luggage_cart' && coin.y < 1.05) {
        issues.push(
          `Chunk '${chunk.id}' places low coin colliding with ${obs.kind} at z=${coin.zLocal} (y=${coin.y})`,
        );
      }
    }
  }
  return issues;
}

/**
 * Builds the full runtime variant list (base chunks + left/right mirrored copies of asymmetric chunks),
 * validates physics/coin safety/reaction timing across all speeds, and computes compatible transitions.
 */
export function expandMirroredCatalog(baseCatalog: ChunkTemplate[]): ChunkTemplate[] {
  const variants: ChunkTemplate[] = [];
  for (const tpl of baseCatalog) {
    variants.push(tpl);
    if (tpl.id !== 't0_mansion_start' && isChunkAsymmetric(tpl)) {
      variants.push(mirrorChunkTemplate(tpl));
    }
  }
  return variants;
}

/**
 * Expands every non-empty `altSlots` permutation on a chunk template so every
 * dynamic selector configuration can be verified by the validator.
 */
export function expandAltSlotPermutations(chunk: ChunkTemplate): ChunkTemplate[] {
  const slots = chunk.altSlots;
  if (!slots || slots.length === 0) return [];
  const results: ChunkTemplate[] = [];
  const maxMask = 1 << Math.min(4, slots.length);
  for (let mask = 1; mask < maxMask; mask++) {
    const clonedObs = chunk.obstacles.map((o) => ({ ...o }));
    for (let bit = 0; bit < slots.length && bit < 4; bit++) {
      if ((mask & (1 << bit)) === 0) continue;
      const slot = slots[bit];
      if (slot.obstacleIndex >= 0 && slot.obstacleIndex < clonedObs.length) {
        clonedObs[slot.obstacleIndex] = {
          ...clonedObs[slot.obstacleIndex],
          kind: slot.altKind,
          lengthZ: getObstacleDefaultLengthZ(slot.altKind, clonedObs[slot.obstacleIndex].lengthZ),
        };
      }
    }
    results.push({
      ...chunk,
      id: `${chunk.id}__alt${mask}`,
      obstacles: clonedObs,
      altSlots: undefined,
    });
  }
  return results;
}

function validateSingleChunkLayout(
  chunk: ChunkTemplate,
  evalSpeeds: number[],
  cappedMaxSpeed: number,
  minLaneDistAtMax: number,
): {
  issues: string[];
  validEntryLanes: Set<number>;
  combinedExitLanes: Set<number>;
  exitStatesForSpeed: Map<number, ChunkExitState[]>;
} {
  const issues: string[] = [];
  issues.push(...validateCoinTrails(chunk));

  if (chunk.altSlots) {
    for (const slot of chunk.altSlots) {
      if (slot.obstacleIndex < 0 || slot.obstacleIndex >= chunk.obstacles.length) {
        issues.push(`Chunk '${chunk.id}' has out-of-range altSlot obstacleIndex ${slot.obstacleIndex}`);
      }
    }
  }

  const tunnelRestricted =
    Boolean(chunk.allowedDistricts && chunk.allowedDistricts.length > 0 && chunk.allowedDistricts.every(isTunnelDistrict));
  if (tunnelRestricted) {
    for (const o of chunk.obstacles) {
      if (isBusKind(o.kind)) {
        issues.push(`Tunnel chunk '${chunk.id}' must not contain bus obstacle '${o.kind}'`);
      }
    }
  }

  for (let i = 0; i < chunk.obstacles.length; i++) {
    const a = chunk.obstacles[i];
    const sa = getObstacleSweptInterval(a);

    if (isMovingBusKind(a.kind) && a.zLocal - a.lengthZ < -chunk.length) {
      issues.push(
        `Chunk '${chunk.id}' moving bus (${a.kind}) meeting point overflows past -${chunk.length}m (${(a.zLocal - a.lengthZ).toFixed(1)}m)`,
      );
    }

    const solidLeadInZ = isRampKind(a.kind) ? a.zLocal - RAMP_SLOPE_LEN_M : a.zLocal;
    if (
      (BUS_KINDS.has(a.kind) ||
        a.kind === 'pillar' ||
        a.kind === 'jump_high_barrier') &&
      solidLeadInZ > -MIN_CHUNK_LEAD_IN_M
    ) {
      issues.push(
        `Chunk '${chunk.id}' has early solid obstacle (${a.kind}) at z=${solidLeadInZ.toFixed(1)}m (> -${MIN_CHUNK_LEAD_IN_M}m) in lane ${a.lane}`,
      );
    }

    for (let j = i + 1; j < chunk.obstacles.length; j++) {
      const b = chunk.obstacles[j];
      if (a.lane !== b.lane) continue;
      const sb = getObstacleSweptInterval(b);
      const overlaps = sa.zNear >= sb.zFar && sb.zNear >= sa.zFar;
      if (overlaps) {
        issues.push(`Chunk '${chunk.id}' has overlapping obstacles (${a.kind} & ${b.kind}) in lane ${a.lane}`);
      }

      const first = a.zLocal >= b.zLocal ? a : b;
      const second = a.zLocal >= b.zLocal ? b : a;
      const sFirst = getObstacleSweptInterval(first);
      const sSecond = getObstacleSweptInterval(second);
      const gap = sFirst.zFar - sSecond.zNear;

      if (STATIC_ROOF_KINDS.has(first.kind) && !STATIC_ROOF_KINDS.has(second.kind)) {
        if (gap < MIN_POST_ROOF_CLEARANCE_M) {
          issues.push(
            `Chunk '${chunk.id}' places ${second.kind} only ${gap.toFixed(1)}m after ${first.kind} drop-off (< ${MIN_POST_ROOF_CLEARANCE_M}m) in lane ${first.lane}`,
          );
        }
      }

      if (first.kind === 'jump_barricade' && second.kind === 'slide_arch' && gap < 16.0) {
        issues.push(
          `Chunk '${chunk.id}' has tight jump->slide gap (${gap.toFixed(1)}m < 16.0m) in lane ${first.lane}`,
        );
      }

      if (
        first.kind === 'slide_arch' &&
        (second.kind === 'jump_barricade' ||
          second.kind === 'pillar' ||
          second.kind === 'jump_high_barrier' ||
          second.kind === 'split_gate') &&
        gap < 10
      ) {
        issues.push(
          `Chunk '${chunk.id}' has tight slide->${second.kind} gap (${gap.toFixed(1)}m < 10m) in lane ${first.lane}`,
        );
      }

      if (first.kind === 'slide_arch' && BUS_KINDS.has(second.kind) && gap < minLaneDistAtMax) {
        issues.push(
          `Chunk '${chunk.id}' has tight slide->${second.kind} gap (${gap.toFixed(1)}m < ${minLaneDistAtMax}m @ ${cappedMaxSpeed}m/s) in lane ${first.lane}`,
        );
      }
    }
  }

  const busLanes = new Set(chunk.obstacles.filter((o) => BUS_KINDS.has(o.kind)).map((o) => o.lane));
  if (busLanes.size >= 3) {
    issues.push(`Chunk '${chunk.id}' places buses across all 3 lanes (-1, 0, +1)`);
  }

  for (let z = 0; z >= -chunk.length; z -= 0.5) {
    let solidLaneCount = 0;
    for (const lane of [-1, 0, 1]) {
      const laneSolid = chunk.obstacles.some((o) => {
        if (o.lane !== lane) return false;
        if (!BUS_KINDS.has(o.kind) && o.kind !== 'pillar' && o.kind !== 'jump_high_barrier') return false;
        const zNear = isRampKind(o.kind) ? o.zLocal - RAMP_SLOPE_LEN_M : o.zLocal;
        const zFar = o.zLocal - o.lengthZ;
        return z <= zNear && z >= zFar;
      });
      if (laneSolid) solidLaneCount++;
    }
    if (solidLaneCount >= 3) {
      issues.push(`Chunk '${chunk.id}' forms a 3-lane solid wall at z=${z}m`);
      break;
    }
  }

  const combinedExitLanes = new Set<number>();
  const validEntryLanes = new Set<number>();
  const exitStatesForSpeed = new Map<number, ChunkExitState[]>();

  for (const speed of evalSpeeds) {
    const minMoveGap = speed <= DEFAULT_MIN_EVAL_SPEED ? 12 : Math.round(speed * 0.5);
    const exitMapForSpeed = new Map<string, ChunkExitState>();
    for (const entryLane of [-1, 0, 1]) {
      const groundExits = simulateHeightAwareReachability(chunk, new Set([entryLane]), speed, {
        enforceGroundOnly: true,
        minForcedMoveGapM: minMoveGap,
      });
      if (groundExits.size === 0) {
        issues.push(
          `Chunk '${chunk.id}' lacks >= ${(minMoveGap / speed).toFixed(2)}s-spaced ground path from lane ${entryLane} at ${speed} m/s`,
        );
      } else if (speed === cappedMaxSpeed) {
        validEntryLanes.add(entryLane);
      }
      const fullExits = simulateHeightAwareStates(
        chunk,
        [{ lane: entryLane, roof: false, roofAirM: 0, dropRemainingM: 0 }],
        speed,
        { minForcedMoveGapM: minMoveGap },
      );
      for (const ex of fullExits) {
        if (speed === cappedMaxSpeed) {
          combinedExitLanes.add(ex.lane);
        }
        const k = `${ex.lane}:${ex.roof ? 1 : 0}:${ex.roofAirM}:${ex.dropRemainingM}`;
        exitMapForSpeed.set(k, ex);
      }
    }
    exitStatesForSpeed.set(speed, Array.from(exitMapForSpeed.values()));
  }

  return { issues, validEntryLanes, combinedExitLanes, exitStatesForSpeed };
}

export function validateAndBuildRouteGraph(
  baseCatalog: ChunkTemplate[],
  maxEvalSpeed = DEFAULT_MAX_EVAL_SPEED,
): ChunkValidationReport {
  const catalog = expandMirroredCatalog(baseCatalog);
  const issues: string[] = [];
  const exitLanesById = new Map<string, Set<number>>();
  const exitStatesById = new Map<string, ChunkExitState[]>();
  const entryLanesById = new Map<string, Set<number>>();
  const exitStatesBySpeed = new Map<number, Map<string, ChunkExitState[]>>();
  const compatibleNext = new Map<string, Set<string>>();

  if (canJumpOntoBusFromGround()) {
    issues.push('Physics invalid: ground jump height allows jumping directly onto bus roofs');
  }

  const cappedMaxSpeed = Math.max(30, maxEvalSpeed);
  const evalSpeeds = Array.from(new Set([DEFAULT_MIN_EVAL_SPEED, 22, cappedMaxSpeed])).sort((a, b) => a - b);
  const minLaneDistAtMax = Math.ceil(cappedMaxSpeed * LANE_SWITCH_TIME_S);

  for (const spd of evalSpeeds) {
    exitStatesBySpeed.set(spd, new Map());
  }

  for (const chunk of catalog) {
    const res = validateSingleChunkLayout(chunk, evalSpeeds, cappedMaxSpeed, minLaneDistAtMax);
    issues.push(...res.issues);

    // Also validate every dynamic altSlot swap permutation for structural, coin, and ground safety
    const altPermutations = expandAltSlotPermutations(chunk);
    for (const alt of altPermutations) {
      const altRes = validateSingleChunkLayout(alt, evalSpeeds, cappedMaxSpeed, minLaneDistAtMax);
      issues.push(...altRes.issues);
      // Merge any distinct alt exit states so inter-chunk transitions cover swapped configurations too
      for (const spd of evalSpeeds) {
        const merged = new Map<string, ChunkExitState>();
        for (const ex of res.exitStatesForSpeed.get(spd) ?? []) {
          merged.set(`${ex.lane}:${ex.roof ? 1 : 0}:${ex.roofAirM}:${ex.dropRemainingM}`, ex);
        }
        for (const ex of altRes.exitStatesForSpeed.get(spd) ?? []) {
          merged.set(`${ex.lane}:${ex.roof ? 1 : 0}:${ex.roofAirM}:${ex.dropRemainingM}`, ex);
        }
        res.exitStatesForSpeed.set(spd, Array.from(merged.values()));
      }
    }

    for (const spd of evalSpeeds) {
      exitStatesBySpeed.get(spd)!.set(chunk.id, res.exitStatesForSpeed.get(spd) ?? []);
    }

    entryLanesById.set(chunk.id, res.validEntryLanes);
    exitLanesById.set(chunk.id, res.combinedExitLanes);
    exitStatesById.set(chunk.id, res.exitStatesForSpeed.get(cappedMaxSpeed) ?? []);
  }

  // Verify chunk-to-chunk transitions across the coin-bridged seam without repeating the same base wave twice
  const transitionSpeeds = Array.from(new Set([DEFAULT_MIN_EVAL_SPEED, cappedMaxSpeed]));
  const nextEntrySafeCache = new Map<string, boolean>();
  for (const prev of catalog) {
    const validSet = new Set<string>();
    for (const next of catalog) {
      if (next.baseId === 't0_mansion_start' || next.baseId === prev.baseId) continue;

      let safeAllSpeeds = true;
      for (const spd of transitionSpeeds) {
        const prevExits = exitStatesBySpeed.get(spd)?.get(prev.id) ?? [];
        if (prevExits.length === 0) {
          safeAllSpeeds = false;
          break;
        }
        const gapM = Math.floor(spd * MIN_REACTION_GAP_SEC);
        const minJoinGapM = spd <= DEFAULT_MIN_EVAL_SPEED ? 12 : Math.round(spd * 0.5);
        const allExitStatesSafe = prevExits.every((exitSt) => {
          const postGapState = advanceExitStateAcrossGap(exitSt, gapM, spd);
          const cacheKey = `${next.id}:${spd}:${postGapState.lane}:${postGapState.roof ? 1 : 0}:${postGapState.roofAirM}:${postGapState.dropRemainingM}`;
          let safe = nextEntrySafeCache.get(cacheKey);
          if (safe === undefined) {
            const nextExits = simulateHeightAwareStates(
              next,
              [{ ...postGapState, sinceLastMoveM: gapM }],
              spd,
              { minForcedMoveGapM: minJoinGapM },
            );
            safe = nextExits.length > 0;
            nextEntrySafeCache.set(cacheKey, safe);
          }
          return safe;
        });
        if (!allExitStatesSafe) {
          safeAllSpeeds = false;
          break;
        }
      }
      if (safeAllSpeeds) {
        validSet.add(next.id);
      }
    }
    compatibleNext.set(prev.id, validSet);
  }

  return { issues, variants: catalog, exitLanesById, exitStatesById, entryLanesById, compatibleNext };
}

export function validateChunkCatalog(
  catalog: ChunkTemplate[],
  maxEvalSpeed = DEFAULT_MAX_EVAL_SPEED,
): string[] {
  return validateAndBuildRouteGraph(catalog, maxEvalSpeed).issues;
}