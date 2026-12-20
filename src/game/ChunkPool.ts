import * as THREE from 'three';
import {
  ChunkTemplate,
  DistrictKind,
  ObstacleKind,
  PowerupKind,
  WaveCategory,
  createChunkCatalog,
  getTemplateMaxObstacleReachM,
  getTrainCarCount,
  isBusKind,
  isMovingTrainKind,
  isRampKind,
  isTrainKind,
} from './ChunkCatalog';
import { shouldSpawnWeeklyToken } from './retention';
import {
  WORD_HUNT_LETTERS,
  shouldSpawnWordLetter,
} from './wordHunt';
import {
  BUS_ROOF_HEIGHT_M,
  ChunkExitState,
  ChunkValidationReport,
  MOVING_BUS_RUNWAY_M,
  ONCOMING_SPEED_DOUBLE_BUS,
  ONCOMING_SPEED_JET_SHUTTLE,
  computeSpeedScaledGapMeters,
  getObstacleDefaultLengthZ,
  validateAndBuildRouteGraph,
} from './ChunkValidator';
import { LuxuryWorldBuilder } from '../world/LuxuryWorldBuilder';
import { GameTuning } from './tuning';
import {
  DistrictSectionScheduler,
  RoadTilePortalRole,
  getDistrictZoneForTileIndex,
  getDistrictZoneSpanInfo,
  getRoadTilePortalRole,
  getTunnelSectionForDistrict,
  isChunkAllowedInDistrict,
  isTunnelDistrict,
  ROAD_TILE_LENGTH_M,
} from './districtPacing';
import {
  COIN_GLINT_OFFSET_X,
  COIN_GLINT_OFFSET_Y,
  COIN_GLINT_OFFSET_Z,
  COIN_SPACING_M,
  computeCoinWaveSpinY,
  computeCoinWaveY,
  computeSeamBridgeCoinX,
  computeSeamBridgeCoinY,
  shouldHideCoinFromCamera,
} from './coinLayout';
import {
  PassingBusCue,
  computeLockedApproachOffsetZ,
  computeProportionalTrainSpeedMps,
  computeTrainWarningTriggerZ,
  shouldStartCoastPast,
} from './oncomingMotion';

export const ONCOMING_WARNING_LEAD_SEC = 1.5;
export { ROAD_TILE_LENGTH_M };

export interface ActiveObstacle {
  id: number;
  kind: ObstacleKind;
  baseKind: ObstacleKind;
  altKind?: ObstacleKind;
  lane: number;
  x: number;
  zFrontLocal: number; // worldZ = chunk.group.position.z + zFrontLocal (obstacle extends back to zBackLocal)
  zBackLocal: number;
  width: number;
  heightBottom: number;
  heightTop: number;
  isRamp: boolean;
  oncomingSpeedOffset: number;
  dynamicOffsetZ: number;
  coasting: boolean;
  coastSpeedMps: number;
  warningActive: boolean;
  hornPlayed: boolean;
  nearMissAwarded: boolean;
  clearedRecorded: boolean;
  stumbledAlready: boolean;
  mesh: THREE.Group;
  baseMesh: THREE.Group;
  altMesh?: THREE.Group;
  signalGroup?: THREE.Group;
}

export interface ActiveCoin {
  lane: number;
  basePos: THREE.Vector3;
  worldPos: THREE.Vector3;
  glintPhase: number;
  collected: boolean;
  magnetised: boolean;
  mesh: THREE.Object3D;
}

export interface ActivePowerup {
  kind: PowerupKind;
  basePos: THREE.Vector3;
  collected: boolean;
  mesh: THREE.Group;
}

export interface ActiveWordLetter {
  letterIndex: number;
  letter: string;
  basePos: THREE.Vector3;
  collected: boolean;
  mesh: THREE.Group;
}

export interface ActiveWeeklyToken {
  basePos: THREE.Vector3;
  collected: boolean;
  mesh: THREE.Group;
}

export interface ActiveChunk {
  template: ChunkTemplate;
  group: THREE.Group;
  obstacles: ActiveObstacle[];
  coins: ActiveCoin[];
  seamCoinCount: number;
  powerup: ActivePowerup | null;
  powerupIsTemporary?: boolean;
  wordLetter: ActiveWordLetter | null;
  weeklyToken: ActiveWeeklyToken | null;
}

interface ActiveRoadTile {
  key: string;
  district: DistrictKind;
  group: THREE.Group;
  barrierArms?: THREE.Object3D[];
}

let nextObsId = 1;

export function getOncomingWarnTriggerZ(runSpeed: number): number {
  return -runSpeed * ONCOMING_WARNING_LEAD_SEC;
}

const POWERUP_ROTATION_ORDER: readonly PowerupKind[] = ['magnet', 'multiplier', 'sneakers', 'jetpack'];

export function pickRotatedPowerupKind(templateKind: PowerupKind, cycleIdx: number): PowerupKind {
  const startOffset = POWERUP_ROTATION_ORDER.indexOf(templateKind);
  const idx = ((startOffset >= 0 ? startOffset : 0) + Math.max(0, cycleIdx)) % POWERUP_ROTATION_ORDER.length;
  return POWERUP_ROTATION_ORDER[idx];
}

/**
 * Balanced Fisher-Yates shuffle bag for alternating obstacle variants (`altSlots`)
 * so runs get fair ~45% variety without streaky back-to-back RNG repeats.
 */
export class VariantShuffleDeck {
  private cards: boolean[] = [];
  private readonly altCount: number;
  private readonly deckSize: number;

  constructor(altCount = 5, deckSize = 11) {
    this.deckSize = Math.max(2, Math.floor(deckSize));
    this.altCount = Math.max(1, Math.min(this.deckSize - 1, Math.floor(altCount)));
  }

  draw(rng: () => number = Math.random): boolean {
    if (this.cards.length === 0) {
      for (let i = 0; i < this.deckSize; i++) {
        this.cards.push(i < this.altCount);
      }
      for (let i = this.cards.length - 1; i > 0; i--) {
        const j = Math.floor(Math.max(0, Math.min(0.999999, rng())) * (i + 1));
        const tmp = this.cards[i];
        this.cards[i] = this.cards[j];
        this.cards[j] = tmp;
      }
    }
    return this.cards.pop() ?? false;
  }

  reset(): void {
    this.cards = [];
  }
}

/**
 * Deterministic seed + distance alt-slot decorator that cycles alt obstacle variants
 * cleanly across consecutive runs without repeating the exact same slot back-to-back.
 */
export class DeterministicAltSlotCycler {
  private lastBySlotKey = new Map<string, boolean>();
  private runSeed: number;

  constructor(runSeed = 1) {
    this.runSeed = Math.floor(Math.abs(runSeed)) >>> 0;
  }

  setSeed(seed: number): void {
    this.runSeed = Math.floor(Math.abs(seed)) >>> 0;
    this.lastBySlotKey.clear();
  }

  shouldUseAlt(slotKey: string, spawnDistanceMeters: number, slotIndex: number): boolean {
    const bucket = Math.floor(Math.max(0, spawnDistanceMeters) / 28);
    const hash = Math.imul(this.runSeed ^ (bucket * 2654435761) ^ (slotIndex * 40503), 1597334677) >>> 0;
    let pick = (hash & 1) === 1;
    const prev = this.lastBySlotKey.get(slotKey);
    if (prev !== undefined && prev === pick) {
      pick = !prev;
    }
    this.lastBySlotKey.set(slotKey, pick);
    return pick;
  }

  reset(nextSeed?: number): void {
    if (nextSeed !== undefined) {
      this.runSeed = Math.floor(Math.abs(nextSeed)) >>> 0;
    }
    this.lastBySlotKey.clear();
  }
}

export function getObstacleDimensions(kind: ObstacleKind): {
  width: number;
  heightBottom: number;
  heightTop: number;
  isRamp: boolean;
  oncomingSpeedOffset: number;
} {
  let width = 1.95;
  let heightBottom = 0;
  let heightTop = 2.4;
  let isRamp = false;
  let oncomingSpeedOffset = 0;

  if (kind === 'jump_barricade') {
    width = 2.05;
    heightBottom = 0;
    heightTop = 1.00;
  } else if (kind === 'jump_high_barrier') {
    width = 2.15;
    heightBottom = 0;
    heightTop = 2.02;
  } else if (kind === 'split_gate') {
    width = 2.15;
    heightBottom = 1.16;
    heightTop = 1.66;
  } else if (kind === 'slide_arch') {
    width = 2.15;
    heightBottom = 1.18;
    heightTop = 2.65;
  } else if (kind === 'pillar') {
    width = 0.65;
    heightBottom = 0;
    heightTop = 3.55;
  } else if (kind === 'vip_double_bus') {
    width = 2.04;
    heightTop = BUS_ROOF_HEIGHT_M;
  } else if (kind === 'moving_double_bus') {
    width = 2.04;
    heightTop = BUS_ROOF_HEIGHT_M;
    oncomingSpeedOffset = ONCOMING_SPEED_DOUBLE_BUS;
  } else if (kind === 'vault_coach' || kind === 'jet_shuttle') {
    width = 2.04;
    heightTop = BUS_ROOF_HEIGHT_M;
  } else if (kind === 'moving_jet_shuttle') {
    width = 2.04;
    heightTop = BUS_ROOF_HEIGHT_M;
    oncomingSpeedOffset = ONCOMING_SPEED_JET_SHUTTLE;
  } else if (kind === 'ramp_coach' || kind === 'train_ramp') {
    width = 2.04;
    heightTop = BUS_ROOF_HEIGHT_M;
    isRamp = true;
  } else if (isTrainKind(kind)) {
    width = 2.04;
    heightTop = BUS_ROOF_HEIGHT_M;
    if (isMovingTrainKind(kind)) {
      oncomingSpeedOffset = computeProportionalTrainSpeedMps(
        12.8,
        getTrainCarCount(kind) === 3 ? 3 : 2,
      );
    }
  } else if (kind === 'luggage_cart') {
    width = 1.62;
    heightBottom = 0;
    heightTop = 0.88;
  }

  return { width, heightBottom, heightTop, isRamp, oncomingSpeedOffset };
}

/**
 * Powerup spawn pacing: gate powerups so Magnet / 2x Multiplier / Sneakers / Jetpack feel earned
 * (~every 4+ waves after 90m) instead of cluttering back-to-back waves.
 */
export function shouldInjectPowerup(
  hasPowerup: boolean,
  wavesSinceLast: number,
  distanceMeters: number,
): boolean {
  return hasPowerup && distanceMeters >= 90 && wavesSinceLast >= 4;
}

/**
 * Prevents extended RNG powerup dry spells (>= 6 waves without a pickup) by allowing
 * a rotated powerup to spawn along an existing safe mid-wave coin line.
 */
export function shouldGuaranteePowerupFallback(
  hasTemplatePowerup: boolean,
  wavesSinceLast: number,
  distanceMeters: number,
  hasCoins: boolean,
): boolean {
  return !hasTemplatePowerup && hasCoins && distanceMeters >= 90 && wavesSinceLast >= 6;
}

/**
 * Speed-scaled seam density (speed^0.5): keep inter-wave seam bridges sparse (2-3 coins).
 */
export function computeSeamBridgeCoinCount(runSpeed: number, minSpeed = 12.8): number {
  const ratio = Math.max(1, runSpeed / Math.max(1, minSpeed));
  return Math.max(2, Math.min(3, Math.round(2 * Math.sqrt(ratio))));
}

export function getTierWeightForDistance(tier: 0 | 1 | 2 | 3, distanceMeters: number): number {
  if (tier === 0) return 0;
  if (distanceMeters < 90) {
    return tier === 1 ? 10 : 0;
  }
  if (distanceMeters < 200) {
    if (tier === 1) return 9;
    if (tier === 2) return 2.5;
    return 0;
  }
  if (distanceMeters < 550) {
    if (tier === 1) return 2.8;
    if (tier === 2) return 8.0;
    return distanceMeters >= 340 ? 3.2 : 1.0;
  }
  if (tier === 1) return 1.2;
  if (tier === 2) return 4.2;
  return 8.5;
}

export function shouldPrioritizeCoinCruise(
  wavesSinceCruise: number,
  distanceMeters: number,
): boolean {
  return distanceMeters >= 150 && wavesSinceCruise >= 4;
}

/**
 * Guarantees at least 1 relaxed coin_cruise breather chunk immediately following
 * an intense Tier-3 non-cruise wave for forgiving Poki / CrazyGames pacing.
 */
export function shouldGuaranteeCruiseAfterTier3(
  lastTier: 0 | 1 | 2 | 3,
  lastCategory: WaveCategory | null,
): boolean {
  return lastTier === 3 && lastCategory !== 'coin_cruise';
}

/**
 * Picks randomly across mirrored & normal modular wave chunks with:
 * - Zero immediate base-chunk repeats
 * - Category rotation preference for non-repetitive rhythm
 * - Escalating Tier 1 -> Tier 2 -> Tier 3 difficulty by distance
 * - Periodic coin-cruise breather bias after intense gauntlets
 * - Guaranteed survivability across the coin-bridged inter-chunk seam
 */
export function buildBoundaryCoinSprintTemplate(lengthM: number, district: DistrictKind): ChunkTemplate {
  const safeLen = Math.max(8, Math.min(28, Math.floor(lengthM)));
  const coins: Array<{ lane: -1 | 0 | 1; zLocal: number; y: number }> = [];
  for (let z = -2.5; z >= -(safeLen - 2.5); z -= COIN_SPACING_M) {
    coins.push({ lane: 0, zLocal: Math.round(z * 100) / 100, y: 0.92 });
  }
  return {
    id: `b0_portal_coin_bridge_${safeLen}_${district}`,
    baseId: 'b0_portal_coin_bridge',
    mirrored: false,
    category: 'coin_cruise',
    tier: 0,
    district,
    allowedDistricts: [district],
    length: safeLen,
    obstacles: [],
    coins,
  };
}

function findNextWaveCandidateOrNull(
  catalog: readonly ChunkTemplate[],
  lastChunkId: string,
  routeGraph: ChunkValidationReport,
  rng: () => number,
  distanceMeters: number,
  lastCategory: WaveCategory | null,
  preferCoinCruise: boolean,
  currentDistrict?: DistrictKind,
  maxReachMeters?: number,
): ChunkTemplate | null {
  const lastTpl = catalog.find((c) => c.id === lastChunkId);
  const lastBaseId = lastTpl?.baseId ?? lastChunkId;
  const allowedNext = routeGraph.compatibleNext.get(lastChunkId);
  const tunnelStrict = currentDistrict ? isTunnelDistrict(currentDistrict) : false;

  const districtOk = (c: ChunkTemplate) => {
    if (!currentDistrict) return true;
    if (!isChunkAllowedInDistrict(c.allowedDistricts, currentDistrict)) return false;
    if (tunnelStrict && c.obstacles.some((o) => isBusKind(o.kind))) return false;
    if (!tunnelStrict && c.obstacles.some((o) => isTrainKind(o.kind))) return false;
    return true;
  };
  const fitOk = (c: ChunkTemplate) =>
    maxReachMeters === undefined || getTemplateMaxObstacleReachM(c, MOVING_BUS_RUNWAY_M) <= maxReachMeters;

  let candidates = catalog.filter(
    (c) =>
      c.baseId !== 't0_mansion_start' &&
      c.baseId !== lastBaseId &&
      districtOk(c) &&
      fitOk(c) &&
      (!allowedNext || allowedNext.has(c.id)),
  );

  if (candidates.length === 0) {
    candidates = catalog.filter(
      (c) => c.baseId !== 't0_mansion_start' && c.baseId !== lastBaseId && districtOk(c) && fitOk(c),
    );
  }
  if (candidates.length === 0) {
    candidates = catalog.filter((c) => c.baseId !== 't0_mansion_start' && districtOk(c) && fitOk(c));
  }
  if (candidates.length === 0) {
    return null;
  }

  if (preferCoinCruise) {
    const cruiseCandidates = candidates.filter(
      (c) => c.category === 'coin_cruise' && getTierWeightForDistance(c.tier, distanceMeters) > 0,
    );
    if (cruiseCandidates.length > 0) {
      candidates = cruiseCandidates;
    }
  }

  const rawWeights = candidates.map((c) => {
    let baseW = getTierWeightForDistance(c.tier, distanceMeters);
    if (currentDistrict && c.allowedDistricts?.includes(currentDistrict)) {
      baseW *= 2.8;
    }
    return lastCategory && c.category === lastCategory ? baseW * 0.35 : baseW;
  });
  const hasPositive = rawWeights.some((w) => w > 0);
  const weights = hasPositive ? rawWeights : candidates.map(() => 1);

  const totalWeight = weights.reduce((acc, w) => acc + w, 0);
  if (totalWeight <= 0) {
    return candidates[Math.floor(rng() * candidates.length)];
  }

  let roll = rng() * totalWeight;
  for (let i = 0; i < candidates.length; i++) {
    roll -= weights[i];
    if (roll <= 0) {
      return candidates[i];
    }
  }
  return candidates[candidates.length - 1];
}

export function pickNextWaveChunkTemplate(
  catalog: readonly ChunkTemplate[],
  lastChunkId: string,
  routeGraph: ChunkValidationReport,
  rng: () => number = Math.random,
  distanceMeters = 0,
  lastCategory: WaveCategory | null = null,
  preferCoinCruise = false,
  currentDistrict?: DistrictKind,
  maxReachMeters?: number,
): ChunkTemplate {
  const picked = findNextWaveCandidateOrNull(
    catalog,
    lastChunkId,
    routeGraph,
    rng,
    distanceMeters,
    lastCategory,
    preferCoinCruise,
    currentDistrict,
    maxReachMeters,
  );
  if (picked) return picked;

  const lastTpl = catalog.find((c) => c.id === lastChunkId);
  const lastBaseId = lastTpl?.baseId ?? lastChunkId;
  const fallback = catalog.filter((c) => c.baseId !== 't0_mansion_start' && c.baseId !== lastBaseId);
  if (fallback.length > 0) return fallback[0];
  return catalog.find((c) => c.baseId !== 't0_mansion_start') ?? catalog[0];
}

/**
 * Ordered 24-slot signature wave cycle so skilled players encounter learnable, repeatable
 * showcase sections at predictable intervals alongside weighted random waves.
 */
export const SIGNATURE_WAVE_CYCLE: readonly string[] = [
  'w02_t1_parked_ramp_rush',
  'w13_t1_split_gate_flow',
  'w16_t1_boulevard_coin_cruise',
  'w04_t1_pillar_bus_weave',
  'w05_t2_rooftop_express',
  'w13_t1_split_gate_flow__m',
  'w06_t2_ramp_over_oncoming',
  'w17_t2_express_flank_weave',
  'w14_t2_toll_barrier_rush',
  'w07_t2_jump_slide_gauntlet',
  'w05_t2_rooftop_express__m',
  'w08_t2_bus_canyon_center',
  'w17_t2_express_flank_weave__m',
  'w14_t2_toll_barrier_rush__m',
  'w09_t3_rooftop_slalom',
  'w18_t3_rooftop_coin_cruise',
  'w10_t3_twin_oncoming_weave',
  'w06_t2_ramp_over_oncoming__m',
  'w11_t3_double_alley_sprint',
  'w15_t3_blitz_gauntlet',
  'w09_t3_rooftop_slalom__m',
  'w12_t3_ramp_and_twins',
  'w15_t3_blitz_gauntlet__m',
  'w10_t3_twin_oncoming_weave__m',
];

export function pickSignatureWaveTemplate(
  catalog: readonly ChunkTemplate[],
  lastChunkId: string,
  routeGraph: ChunkValidationReport,
  signatureIdx: number,
  distanceMeters = 0,
  currentDistrict?: DistrictKind,
  maxReachMeters?: number,
): ChunkTemplate | null {
  const allowedNext = routeGraph.compatibleNext.get(lastChunkId);
  const lastTpl = catalog.find((c) => c.id === lastChunkId);
  const lastBaseId = lastTpl?.baseId ?? lastChunkId;
  const maxAllowedTier = distanceMeters < 180 ? 1 : distanceMeters < 420 ? 2 : 3;

  for (let offset = 0; offset < SIGNATURE_WAVE_CYCLE.length; offset++) {
    const id = SIGNATURE_WAVE_CYCLE[(signatureIdx + offset) % SIGNATURE_WAVE_CYCLE.length];
    const tpl = catalog.find((c) => c.id === id);
    if (!tpl) continue;
    if (tpl.tier > maxAllowedTier) continue;
    if (tpl.baseId === lastBaseId) continue;
    if (currentDistrict && !isChunkAllowedInDistrict(tpl.allowedDistricts, currentDistrict)) continue;
    if (currentDistrict && isTunnelDistrict(currentDistrict) && tpl.obstacles.some((o) => isBusKind(o.kind))) continue;
    if (currentDistrict && !isTunnelDistrict(currentDistrict) && tpl.obstacles.some((o) => isTrainKind(o.kind))) continue;
    if (maxReachMeters !== undefined && getTemplateMaxObstacleReachM(tpl, MOVING_BUS_RUNWAY_M) > maxReachMeters) continue;
    if (allowedNext && !allowedNext.has(tpl.id)) continue;
    return tpl;
  }
  return null;
}

export interface BoundarySafeWaveSelection {
  template: ChunkTemplate;
  spawnDistrict: DistrictKind;
  chunkStartDist: number;
  effectiveGapMeters: number;
  usedSignature: boolean;
  activeTunnelSectionDistrict: DistrictKind | null;
}

export function selectBoundarySafeWaveTemplate(params: {
  catalog: readonly ChunkTemplate[];
  routeGraph: ChunkValidationReport;
  tunnelScheduler: DistrictSectionScheduler;
  activeTunnelSectionDistrict: DistrictKind | null;
  distanceMeters: number;
  lastTailZ: number;
  baseGapMeters: number;
  lastWaveId: string;
  lastCategory: WaveCategory | null;
  lastTier: 0 | 1 | 2 | 3;
  wavesSinceCruise: number;
  spawnedWaveCount: number;
  signatureCycleIdx: number;
  rng?: () => number;
}): BoundarySafeWaveSelection {
  const rng = params.rng ?? Math.random;
  let effectiveGapMeters = params.baseGapMeters;
  let chunkStartDist = params.distanceMeters + Math.max(0, -(params.lastTailZ - effectiveGapMeters));
  let spanInfo = getDistrictZoneSpanInfo(chunkStartDist);

  // Snap cleanly across tiny <14m remaining boundary slivers so the new district starts flush
  if (spanInfo.crossesTunnelBoundary && spanInfo.remainingInZoneM < 14) {
    effectiveGapMeters += spanInfo.remainingInZoneM;
    chunkStartDist = spanInfo.zoneEndDistM;
    spanInfo = getDistrictZoneSpanInfo(chunkStartDist);
  }

  const spawnDistrict = spanInfo.zone.kind;
  const maxReachMeters = spanInfo.crossesTunnelBoundary ? spanInfo.remainingInZoneM : undefined;
  const tunnelZone = isTunnelDistrict(spawnDistrict);
  const fitOk = (c: ChunkTemplate) =>
    maxReachMeters === undefined || getTemplateMaxObstacleReachM(c, MOVING_BUS_RUNWAY_M) <= maxReachMeters;
  const zoneSafe = (c: ChunkTemplate) =>
    isChunkAllowedInDistrict(c.allowedDistricts, spawnDistrict) &&
    (tunnelZone ? !c.obstacles.some((o) => isBusKind(o.kind)) : !c.obstacles.some((o) => isTrainKind(o.kind)));

  let activeTunnelSectionDistrict = params.activeTunnelSectionDistrict;
  let tunnelTpl: ChunkTemplate | null = null;
  if (tunnelZone) {
    const sectionDef = getTunnelSectionForDistrict(spawnDistrict);
    if (sectionDef) {
      if (activeTunnelSectionDistrict !== spawnDistrict) {
        activeTunnelSectionDistrict = spawnDistrict;
        params.tunnelScheduler.reset();
      }
      if (!params.tunnelScheduler.getActiveSectionId()) {
        params.tunnelScheduler.beginSection(sectionDef, chunkStartDist, rng);
      }
      if (maxReachMeters === undefined || maxReachMeters >= 39) {
        const pick = params.tunnelScheduler.nextChunk(chunkStartDist, rng);
        if (pick) {
          const lastBaseId =
            params.catalog.find((c) => c.id === params.lastWaveId)?.baseId ?? params.lastWaveId;
          const strictCandidates = params.catalog.filter(
            (c) => c.baseId === pick.chunkId && c.baseId !== lastBaseId && zoneSafe(c) && fitOk(c),
          );
          const fallbackCandidates =
            strictCandidates.length > 0
              ? strictCandidates
              : params.catalog.filter(
                  (c) =>
                    c.baseId !== 't0_mansion_start' &&
                    c.baseId !== lastBaseId &&
                    zoneSafe(c) &&
                    fitOk(c),
                );
          if (fallbackCandidates.length > 0) {
            tunnelTpl = fallbackCandidates[Math.floor(rng() * fallbackCandidates.length)];
          }
        }
      }
    }
  } else if (activeTunnelSectionDistrict !== null) {
    activeTunnelSectionDistrict = null;
    params.tunnelScheduler.reset();
  }

  const guaranteeCruise =
    !tunnelZone && shouldGuaranteeCruiseAfterTier3(params.lastTier, params.lastCategory);
  const useSignature =
    !tunnelTpl && !guaranteeCruise && params.spawnedWaveCount >= 5 && params.spawnedWaveCount % 6 === 0;
  const sigTpl = useSignature
    ? pickSignatureWaveTemplate(
        params.catalog,
        params.lastWaveId,
        params.routeGraph,
        params.signatureCycleIdx,
        chunkStartDist,
        spawnDistrict,
        maxReachMeters,
      )
    : null;
  const preferCruise =
    guaranteeCruise || shouldPrioritizeCoinCruise(params.wavesSinceCruise, chunkStartDist);
  const weightedTpl =
    tunnelTpl ??
    sigTpl ??
    findNextWaveCandidateOrNull(
      params.catalog,
      params.lastWaveId,
      params.routeGraph,
      rng,
      chunkStartDist,
      params.lastCategory,
      preferCruise,
      spawnDistrict,
      maxReachMeters,
    );

  // When remaining distance before an outdoor<->tunnel boundary is shorter than any full wave,
  // bridge cleanly with a pure-coin sprint (zero buses, zero trains) up to the boundary edge.
  const template =
    weightedTpl ??
    buildBoundaryCoinSprintTemplate(
      Math.max(8, Math.min(28, Math.floor(spanInfo.remainingInZoneM - 4))),
      spawnDistrict,
    );

  return {
    template,
    spawnDistrict,
    chunkStartDist,
    effectiveGapMeters,
    usedSignature: Boolean(!tunnelTpl && sigTpl),
    activeTunnelSectionDistrict,
  };
}

/**
 * Modular 3-Lane Wave Generator & Object Pool:
 * - Tiles continuous 36m Mumbai boulevard road/architecture segments seamlessly underneath.
 * - Spawns 15 randomized + lane-mirrored wave chunks with escalating Tier 1->3 difficulty
 *   plus periodic deterministic signature waves.
 * - Bridges inter-wave seams with continuous coin ribbons and drives 30m-runway oncoming buses.
 */
export class ChunkPool {
  private builder: LuxuryWorldBuilder;
  private tuning: GameTuning;
  private scene: THREE.Scene;

  private catalog: ChunkTemplate[];
  private routeGraph: ChunkValidationReport;

  private activeChunks: ActiveChunk[] = [];
  private freeWavePool = new Map<string, ActiveChunk[]>();
  private freeSeamCoinPool: THREE.Object3D[] = [];
  private freeWordLetterPool = new Map<string, THREE.Group[]>();
  private freeWeeklyTokenPool: THREE.Group[] = [];
  private freePowerupPool = new Map<PowerupKind, THREE.Group[]>();

  private activeRoadTiles: ActiveRoadTile[] = [];
  private freeRoadPool = new Map<string, ActiveRoadTile[]>();
  private prewarmedRoadTiles = new Map<ActiveChunk, ActiveRoadTile>();

  // Instanced coin rendering (reduces ~80-160 draw calls to 1-2 draw calls!)
  private readonly maxCoinInstances = 384;
  private coinBodyInstanced: THREE.InstancedMesh;
  private coinGlintInstanced: THREE.InstancedMesh;
  private hideCoins = false;
  private readonly _tmpDummy = new THREE.Object3D();
  private readonly _tmpGlintQuat = new THREE.Quaternion();
  private readonly _tmpEuler = new THREE.Euler();
  private readonly _tmpGlintPos = new THREE.Vector3();
  private readonly _tmpScale = new THREE.Vector3();
  private readonly _tmpMat = new THREE.Matrix4();

  private maxVisibleAhead = 155;
  private spawnedWaveCount = 0;
  private signatureCycleIdx = 0;
  private wavesSincePowerup = 2;
  private powerupCycleIdx = 0;
  private wavesSinceWordLetter = 1;
  private wavesSinceWeeklyToken = 2;
  private wavesSinceCruise = 0;
  private activeWordLetters: string[] = [...WORD_HUNT_LETTERS];
  private neededLetterIndex = 0;
  private isJetpackActive = false;
  private skyCoinLaneSeq = 0;
  private roadTileCount = 0;
  private lastWaveId = 't0_mansion_start';
  private lastCategory: WaveCategory | null = null;
  private lastTier: 0 | 1 | 2 | 3 = 0;
  private currentSpawnDistanceM = 0;
  private runCounter = 0;
  private altVariantDeck = new VariantShuffleDeck();
  private altSlotCycler = new DeterministicAltSlotCycler(1);
  private tunnelScheduler = new DistrictSectionScheduler();
  private activeTunnelSectionDistrict: DistrictKind | null = null;
  private tutorialMode = false;
  private onOncomingWarning?: (worldX: number, worldZ: number, isTrain?: boolean) => void;

  constructor(
    scene: THREE.Scene,
    builder: LuxuryWorldBuilder,
    tuning: GameTuning,
    onOncomingWarning?: (worldX: number, worldZ: number, isTrain?: boolean) => void,
  ) {
    this.scene = scene;
    this.builder = builder;
    this.tuning = tuning;
    this.onOncomingWarning = onOncomingWarning;

    const baseCatalog = createChunkCatalog();
    this.routeGraph = validateAndBuildRouteGraph(baseCatalog, this.tuning.maxSpeed);
    if (this.routeGraph.issues.length > 0) {
      console.warn('[ChunkValidator]', this.routeGraph.issues);
    }
    this.catalog = this.routeGraph.variants;

    this.coinBodyInstanced = new THREE.InstancedMesh(
      this.builder.getCoinMergedGeo(),
      [this.builder.mats.coinMat, this.builder.mats.coinRimMat],
      this.maxCoinInstances,
    );
    this.coinBodyInstanced.count = 0;
    this.coinBodyInstanced.frustumCulled = false;
    this.coinBodyInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    this.coinGlintInstanced = new THREE.InstancedMesh(
      this.builder.getCoinGlintGeo(),
      this.builder.mats.coinGlintMat,
      this.maxCoinInstances,
    );
    this.coinGlintInstanced.count = 0;
    this.coinGlintInstanced.frustumCulled = false;
    this.coinGlintInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    this.scene.add(this.coinBodyInstanced);
    this.scene.add(this.coinGlintInstanced);
  }

  setHideCoins(hidden: boolean): void {
    this.hideCoins = hidden;
    if (hidden) {
      this.coinBodyInstanced.count = 0;
      this.coinGlintInstanced.count = 0;
    }
  }

  syncCoinInstances(elapsedTime: number, camPos: THREE.Vector3): void {
    if (this.hideCoins) {
      this.coinBodyInstanced.count = 0;
      this.coinGlintInstanced.count = 0;
      return;
    }
    let idx = 0;
    const showGlint = this.builder.isCoinGlintEnabled();
    for (const chunk of this.activeChunks) {
      const cz = chunk.group.position.z;
      for (const coin of chunk.coins) {
        if (coin.collected || !coin.mesh.visible) continue;
        const wz = cz + coin.mesh.position.z;
        const dx = coin.mesh.position.x - camPos.x;
        const dy = coin.mesh.position.y - camPos.y;
        const dz = wz - camPos.z;
        if (shouldHideCoinFromCamera(wz, dx * dx + dy * dy + dz * dz)) continue;
        if (idx >= this.maxCoinInstances) break;

        this._tmpDummy.position.set(coin.mesh.position.x, coin.mesh.position.y, wz);
        this._tmpDummy.rotation.set(0, coin.mesh.rotation.y, 0);
        this._tmpDummy.scale.setScalar(1);
        this._tmpDummy.updateMatrix();
        this.coinBodyInstanced.setMatrixAt(idx, this._tmpDummy.matrix);

        if (showGlint) {
          const twinkle = 0.45 + 0.55 * Math.max(0, Math.sin(elapsedTime * 6.5 + coin.glintPhase));
          this._tmpGlintPos.set(COIN_GLINT_OFFSET_X, COIN_GLINT_OFFSET_Y, COIN_GLINT_OFFSET_Z);
          this._tmpGlintPos.applyQuaternion(this._tmpDummy.quaternion);
          this._tmpGlintPos.x += coin.mesh.position.x;
          this._tmpGlintPos.y += coin.mesh.position.y;
          this._tmpGlintPos.z += wz;
          this._tmpEuler.set(0, coin.mesh.rotation.y, elapsedTime * 2.1 + coin.glintPhase);
          this._tmpGlintQuat.setFromEuler(this._tmpEuler);
          this._tmpScale.setScalar(twinkle);
          this._tmpMat.compose(this._tmpGlintPos, this._tmpGlintQuat, this._tmpScale);
          this.coinGlintInstanced.setMatrixAt(idx, this._tmpMat);
        }
        idx++;
      }
      if (idx >= this.maxCoinInstances) break;
    }
    this.coinBodyInstanced.count = idx;
    this.coinBodyInstanced.instanceMatrix.needsUpdate = true;
    this.coinGlintInstanced.count = showGlint ? idx : 0;
    if (showGlint) {
      this.coinGlintInstanced.instanceMatrix.needsUpdate = true;
    }
  }

  setMaxVisibleAhead(meters: number): void {
    this.maxVisibleAhead = Math.max(72, meters);
  }

  getTemplateCount(): number {
    return this.catalog.length;
  }

  prewarmTemplateAt(idx: number): ActiveChunk | null {
    const tpl = this.catalog[idx];
    if (!tpl) return null;
    const existingActive = this.activeChunks.some((c) => c.template.id === tpl.id);
    const existingFree = (this.freeWavePool.get(tpl.id)?.length ?? 0) > 0;
    if (existingActive || existingFree) return null;

    const chunk = this.instantiateWaveChunk(tpl);
    chunk.group.position.z = -45;
    this.scene.add(chunk.group);

    // Warm each district's 36m road/decor tile plus tunnel approach/entry/mid/exit portal tiles incrementally
    const roadWarmQueue: Array<{ district: DistrictKind; role: RoadTilePortalRole }> = [
      { district: 'mansion', role: { kind: 'none' } },
      { district: 'mall', role: { kind: 'none' } },
      { district: 'club', role: { kind: 'none' } },
      { district: 'hotel', role: { kind: 'none' } },
      { district: 'jet', role: { kind: 'none' } },
      { district: 'mall', role: { kind: 'approach', tunnelKind: 'tunnel' } },
      { district: 'tunnel', role: { kind: 'entry' } },
      { district: 'tunnel', role: { kind: 'mid' } },
      { district: 'tunnel', role: { kind: 'exit' } },
      { district: 'club', role: { kind: 'approach', tunnelKind: 'undersea' } },
      { district: 'undersea', role: { kind: 'entry' } },
      { district: 'undersea', role: { kind: 'mid' } },
      { district: 'undersea', role: { kind: 'exit' } },
      { district: 'hotel', role: { kind: 'approach', tunnelKind: 'metro' } },
      { district: 'metro', role: { kind: 'entry' } },
      { district: 'metro', role: { kind: 'mid' } },
      { district: 'metro', role: { kind: 'exit' } },
    ];
    if (idx < roadWarmQueue.length) {
      const entry = roadWarmQueue[idx];
      const roadTile = this.instantiateRoadTile(entry.district, idx, entry.role);
      roadTile.group.position.z = -45;
      this.scene.add(roadTile.group);
      this.prewarmedRoadTiles.set(chunk, roadTile);
    }

    return chunk;
  }

  prewarmAllTemplates(): ActiveChunk[] {
    const prewarmed: ActiveChunk[] = [];
    for (let idx = 0; idx < this.catalog.length; idx++) {
      const chunk = this.prewarmTemplateAt(idx);
      if (chunk) prewarmed.push(chunk);
    }
    return prewarmed;
  }

  finishPrewarm(chunks: ActiveChunk[]): void {
    for (const chunk of chunks) {
      const roadTile = this.prewarmedRoadTiles.get(chunk);
      if (roadTile) {
        this.prewarmedRoadTiles.delete(chunk);
        this.releaseRoadTile(roadTile);
      }
      this.releaseWaveChunk(chunk);
    }
  }

  /** Displays only the opening Mansion Gate plaza on the title screen before run begins. */
  resetIntroStage(): void {
    this.clearAllActive();
    this.spawnedWaveCount = 0;
    this.signatureCycleIdx = 0;
    this.wavesSincePowerup = 2;
    this.powerupCycleIdx = 0;
    this.wavesSinceWordLetter = 1;
    this.wavesSinceCruise = 0;
    this.isJetpackActive = false;
    this.skyCoinLaneSeq = 0;
    this.roadTileCount = 0;
    this.lastWaveId = 't0_mansion_start';
    this.lastCategory = null;
    this.lastTier = 0;
    this.currentSpawnDistanceM = 0;
    this.altVariantDeck.reset();
    this.altSlotCycler.reset(++this.runCounter * 97 + 13);
    this.tunnelScheduler.reset();
    this.activeTunnelSectionDistrict = null;

    const mansionTile = this.acquireRoadTile('mansion', 0);
    mansionTile.group.position.z = 5.0;
    this.scene.add(mansionTile.group);
    this.activeRoadTiles.push(mansionTile);
    this.roadTileCount++;
  }

  reset(playerDistanceMeters = 0): void {
    this.clearAllActive();
    this.spawnedWaveCount = 0;
    this.signatureCycleIdx = 0;
    this.wavesSincePowerup = 2;
    this.powerupCycleIdx = 0;
    this.wavesSinceWordLetter = 1;
    this.wavesSinceCruise = 0;
    this.isJetpackActive = false;
    this.skyCoinLaneSeq = 0;
    this.roadTileCount = 0;
    this.lastWaveId = 't0_mansion_start';
    this.lastCategory = null;
    this.lastTier = 0;
    this.currentSpawnDistanceM = Math.max(0, playerDistanceMeters);
    this.altVariantDeck.reset();
    this.altSlotCycler.reset(++this.runCounter * 97 + 13);
    this.tunnelScheduler.reset();
    this.activeTunnelSectionDistrict = null;

    // Seamless Mansion Gate boulevard tile behind Sheru (z = +5.0 -> -31.0)
    const mansionTile = this.acquireRoadTile('mansion', 0);
    mansionTile.group.position.z = 5.0;
    this.scene.add(mansionTile.group);
    this.activeRoadTiles.push(mansionTile);
    this.roadTileCount++;

    // Short punchy opening coin runway inside Mansion Plaza leading straight into Wave 1
    const startCoins = this.acquireWaveChunk(this.catalog[0]);
    startCoins.group.position.z = 5.0;
    this.scene.add(startCoins.group);
    this.activeChunks.push(startCoins);
    this.spawnedWaveCount++;

    this.fillRoadAhead();
    this.fillAhead(playerDistanceMeters, this.tuning.minSpeed);
  }

  update(dt: number, runSpeed: number, distanceMeters: number, elapsedTime: number): void {
    const moveZ = runSpeed * dt;

    // 1. Scroll and recycle continuous 36m boulevard road + building tiles
    for (const tile of this.activeRoadTiles) {
      tile.group.position.z += moveZ;
      if (tile.barrierArms && tile.barrierArms.length > 0) {
        const wave = 0.5 + 0.5 * Math.sin(elapsedTime * 2.2 + tile.group.position.z * 0.04);
        const angle = 0.14 + wave * 0.44;
        for (const pivot of tile.barrierArms) {
          const side = (pivot.userData.side as number) || 1;
          pivot.rotation.z = side * angle;
        }
      }
    }
    while (
      this.activeRoadTiles.length > 0 &&
      this.activeRoadTiles[0].group.position.z - ROAD_TILE_LENGTH_M > 12
    ) {
      const oldTile = this.activeRoadTiles.shift()!;
      this.releaseRoadTile(oldTile);
    }
    this.fillRoadAhead();

    // 2. Scroll obstacle wave chunks, animate coins/powerups, and drive 1.5s oncoming bus alerts
    const warnTriggerZ = getOncomingWarnTriggerZ(runSpeed);
    for (const chunk of this.activeChunks) {
      chunk.group.position.z += moveZ;

      for (const coin of chunk.coins) {
        if (!coin.collected) {
          coin.mesh.rotation.y = computeCoinWaveSpinY(elapsedTime, coin.basePos.z);
          if (!coin.magnetised) {
            coin.mesh.position.y = computeCoinWaveY(coin.basePos.y, elapsedTime, coin.basePos.z);
          }
        }
      }
      if (chunk.powerup && !chunk.powerup.collected) {
        chunk.powerup.mesh.rotation.y += dt * 2.2;
        chunk.powerup.mesh.position.y = chunk.powerup.basePos.y + Math.sin(elapsedTime * 3.5) * 0.14;
      }
      if (chunk.wordLetter && !chunk.wordLetter.collected) {
        chunk.wordLetter.mesh.rotation.y += dt * 2.5;
        chunk.wordLetter.mesh.position.y = chunk.wordLetter.basePos.y + Math.sin(elapsedTime * 4.2) * 0.14;
      }
      if (chunk.weeklyToken && !chunk.weeklyToken.collected) {
        chunk.weeklyToken.mesh.rotation.y += dt * 3.1;
        chunk.weeklyToken.mesh.position.y = chunk.weeklyToken.basePos.y + Math.sin(elapsedTime * 4.6 + 1.1) * 0.15;
      }

      for (const obs of chunk.obstacles) {
        if (obs.oncomingSpeedOffset <= 0) continue;

        const isMovingTrain = isMovingTrainKind(obs.kind);
        const effectiveApproachSpeed = isMovingTrain
          ? computeProportionalTrainSpeedMps(runSpeed, getTrainCarCount(obs.kind) === 3 ? 3 : 2)
          : obs.oncomingSpeedOffset;
        const obsWarnTriggerZ = isMovingTrain
          ? computeTrainWarningTriggerZ(runSpeed, effectiveApproachSpeed)
          : warnTriggerZ;

        const targetWorldZ = chunk.group.position.z + obs.zFrontLocal;
        if (!obs.warningActive && targetWorldZ >= obsWarnTriggerZ && targetWorldZ < 6) {
          obs.warningActive = true;
          if (!obs.hornPlayed) {
            obs.hornPlayed = true;
            this.onOncomingWarning?.(obs.x, targetWorldZ, isMovingTrain);
          }
        }

        if (obs.coasting) {
          obs.dynamicOffsetZ += obs.coastSpeedMps * dt;
        } else {
          obs.dynamicOffsetZ = computeLockedApproachOffsetZ(
            targetWorldZ,
            MOVING_BUS_RUNWAY_M,
            effectiveApproachSpeed,
            runSpeed,
          );
        }
        obs.mesh.position.z = obs.zFrontLocal + obs.dynamicOffsetZ;

        const headlightsOn = obs.warningActive && targetWorldZ < 6;
        const headlights = obs.mesh.userData.headlightMeshes as THREE.Mesh[] | undefined;
        if (headlights && headlights.length > 0) {
          for (const h of headlights) h.visible = headlightsOn;
        }

        const blinkers = obs.mesh.userData.blinkerMeshes as THREE.Mesh[] | undefined;
        if (blinkers && blinkers.length > 0) {
          const flashOn = headlightsOn && Math.sin(elapsedTime * 24) > 0;
          for (const b of blinkers) b.visible = flashOn;
        }

        const sigs = obs.signalGroup?.userData.signalMeshes as THREE.Mesh[] | undefined;
        if (sigs && sigs.length > 0) {
          const phase = Math.sin(elapsedTime * 22);
          sigs[0].visible = headlightsOn && phase > 0;
          if (sigs[1]) sigs[1].visible = headlightsOn && phase <= 0;
        }
      }
    }

    while (
      this.activeChunks.length > 0 &&
      this.activeChunks[0].group.position.z - this.activeChunks[0].template.length > 12
    ) {
      const old = this.activeChunks.shift()!;
      this.releaseWaveChunk(old);
    }

    this.fillAhead(distanceMeters, runSpeed);
  }

  /**
   * Releases nearby oncoming buses into collision-free coast-past mode
   * on Game Over / Revive screens so traffic glides past smoothly instead of freezing.
   */
  activateCrashCoastPast(baseSpeedMps: number): void {
    for (const chunk of this.activeChunks) {
      const cz = chunk.group.position.z;
      for (const obs of chunk.obstacles) {
        if (obs.oncomingSpeedOffset <= 0) continue;
        const wf = cz + obs.zFrontLocal + obs.dynamicOffsetZ;
        const wb = cz + obs.zBackLocal + obs.dynamicOffsetZ;
        if (shouldStartCoastPast(wf, wb)) {
          const approachSpeed = isMovingTrainKind(obs.kind)
            ? computeProportionalTrainSpeedMps(baseSpeedMps, getTrainCarCount(obs.kind) === 3 ? 3 : 2)
            : obs.oncomingSpeedOffset;
          obs.coasting = true;
          obs.coastSpeedMps = Math.max(12, baseSpeedMps * 0.55 + approachSpeed);
          obs.stumbledAlready = true;
        }
      }
    }
  }

  updateCoastingBuses(dt: number, elapsedTime: number): void {
    for (const chunk of this.activeChunks) {
      const cz = chunk.group.position.z;
      for (const obs of chunk.obstacles) {
        if (!obs.coasting) continue;
        const wf = cz + obs.zFrontLocal + obs.dynamicOffsetZ;
        if (wf < 38) {
          obs.dynamicOffsetZ += obs.coastSpeedMps * dt;
          obs.mesh.position.z = obs.zFrontLocal + obs.dynamicOffsetZ;
        }
        const blinkers = obs.mesh.userData.blinkerMeshes as THREE.Mesh[] | undefined;
        if (blinkers && blinkers.length > 0) {
          const flashOn = wf < 14 && Math.sin(elapsedTime * 20) > 0;
          for (const b of blinkers) b.visible = flashOn;
        }
      }
    }
  }

  getPassingBusCues(): PassingBusCue[] {
    const out: PassingBusCue[] = [];
    for (const chunk of this.activeChunks) {
      const cz = chunk.group.position.z;
      for (const obs of chunk.obstacles) {
        if (obs.oncomingSpeedOffset <= 0) continue;
        out.push({
          id: obs.id,
          worldFrontZ: cz + obs.zFrontLocal + obs.dynamicOffsetZ,
          worldBackZ: cz + obs.zBackLocal + obs.dynamicOffsetZ,
          laneX: obs.x,
        });
      }
    }
    return out;
  }

  getActiveChunks(): readonly ActiveChunk[] {
    return this.activeChunks;
  }

  setWordHuntNextLetterIndex(idx: number): void {
    this.neededLetterIndex = Math.max(0, Math.min(Math.max(1, this.activeWordLetters.length) - 1, idx));
  }

  setDailyWordLetters(letters: string[]): void {
    if (letters.length === 5) {
      this.activeWordLetters = letters.map((l) => l.toUpperCase().slice(0, 1));
    }
  }

  setJetpackFlightActive(active: boolean): void {
    if (this.isJetpackActive === active) return;
    this.isJetpackActive = active;
    if (active) {
      // Populate sweeping 3-lane sky coin arcs immediately ahead on already-queued chunks
      for (const chunk of this.activeChunks) {
        const cz = chunk.group.position.z;
        if (cz - chunk.template.length < -14) {
          this.attachSkyCoinRibbon(chunk);
        }
      }
    }
  }

  clearObstaclesNearPlayer(aheadMeters = 24): void {
    for (const chunk of this.activeChunks) {
      const cz = chunk.group.position.z;
      for (const obs of chunk.obstacles) {
        const wf = cz + obs.zFrontLocal + obs.dynamicOffsetZ;
        const wb = cz + obs.zBackLocal + obs.dynamicOffsetZ;
        if (wf >= -aheadMeters && wb <= 6) {
          obs.stumbledAlready = true;
          obs.baseMesh.visible = false;
          if (obs.altMesh) obs.altMesh.visible = false;
          if (obs.signalGroup) {
            obs.signalGroup.visible = false;
            const sigs = obs.signalGroup.userData.signalMeshes as THREE.Mesh[] | undefined;
            if (sigs) {
              for (const s of sigs) s.visible = false;
            }
          }
        }
      }
    }
  }

  private clearAllActive(): void {
    for (const c of this.activeChunks) {
      this.releaseWaveChunk(c);
    }
    this.activeChunks = [];
    for (const t of this.activeRoadTiles) {
      this.releaseRoadTile(t);
    }
    this.activeRoadTiles = [];
  }

  private fillRoadAhead(): void {
    while (true) {
      const last = this.activeRoadTiles[this.activeRoadTiles.length - 1];
      const tailZ = last ? last.group.position.z - ROAD_TILE_LENGTH_M : 0;
      if (tailZ <= -this.maxVisibleAhead - 36) break;

      const district = getDistrictZoneForTileIndex(this.roadTileCount).kind;
      const tile = this.acquireRoadTile(district, this.roadTileCount);
      tile.group.position.z = tailZ;
      this.scene.add(tile.group);
      this.activeRoadTiles.push(tile);
      this.roadTileCount++;
    }
  }

  setTutorialMode(active: boolean): void {
    this.tutorialMode = active;
  }

  spawnTutorialChunk(kind: 'jump_barricade' | 'slide_arch', lane: -1 | 0 | 1, leadDistM: number): void {
    const lengthZ = getObstacleDefaultLengthZ(kind);
    const tpl: ChunkTemplate = {
      id: `tut_${kind}_${lane}`,
      baseId: `tut_${kind}`,
      mirrored: false,
      category: 'intro',
      tier: 0,
      district: 'mansion',
      length: 14,
      obstacles: [{ lane, zLocal: -6, kind, lengthZ }],
      coins: [],
    };
    const chunk = this.acquireWaveChunk(tpl);
    chunk.group.position.z = -leadDistM;
    this.scene.add(chunk.group);
    this.activeChunks.push(chunk);
  }

  private fillAhead(distanceMeters: number, runSpeed: number): void {
    if (this.tutorialMode) return;
    while (true) {
      const last = this.activeChunks[this.activeChunks.length - 1];
      const lastTailZ = last ? last.group.position.z - last.template.length : 0;
      if (lastTailZ <= -this.maxVisibleAhead - 12) break;

      const baseGapMeters =
        last?.template.id === 't0_mansion_start' ? 4.0 : computeSpeedScaledGapMeters(runSpeed);
      const selection = selectBoundarySafeWaveTemplate({
        catalog: this.catalog,
        routeGraph: this.routeGraph,
        tunnelScheduler: this.tunnelScheduler,
        activeTunnelSectionDistrict: this.activeTunnelSectionDistrict,
        distanceMeters,
        lastTailZ,
        baseGapMeters,
        lastWaveId: this.lastWaveId,
        lastCategory: this.lastCategory,
        lastTier: this.lastTier,
        wavesSinceCruise: this.wavesSinceCruise,
        spawnedWaveCount: this.spawnedWaveCount,
        signatureCycleIdx: this.signatureCycleIdx,
      });

      this.activeTunnelSectionDistrict = selection.activeTunnelSectionDistrict;
      if (selection.usedSignature) {
        this.signatureCycleIdx++;
      }

      const tpl = selection.template;
      const spawnDistrict = selection.spawnDistrict;
      const chunkStartDist = selection.chunkStartDist;
      const gapMeters = selection.effectiveGapMeters;
      this.currentSpawnDistanceM = chunkStartDist;

      const chunk = this.acquireWaveChunk(tpl);
      chunk.group.position.z = lastTailZ - gapMeters;

      if (chunk.powerup && tpl.powerup) {
        const minPowerupGap = isTunnelDistrict(spawnDistrict) ? 3 : 4;
        if (shouldInjectPowerup(true, this.wavesSincePowerup + (4 - minPowerupGap), chunkStartDist)) {
          const rotatedKind = pickRotatedPowerupKind(tpl.powerup.kind, this.powerupCycleIdx++);
          this.setChunkPowerupKind(chunk, rotatedKind);
          this.wavesSincePowerup = 0;
        } else {
          chunk.powerup.collected = true;
          chunk.powerup.mesh.visible = false;
          this.wavesSincePowerup++;
        }
      } else if (shouldGuaranteePowerupFallback(false, this.wavesSincePowerup, chunkStartDist, chunk.coins.length > 0)) {
        const rotatedKind = pickRotatedPowerupKind('magnet', this.powerupCycleIdx++);
        this.attachFallbackPowerup(chunk, rotatedKind);
        this.wavesSincePowerup = 0;
      } else {
        this.wavesSincePowerup++;
      }

      // Daily Word Hunt letter spawn on waves without an active power-up
      const powerupVisible = Boolean(chunk.powerup && !chunk.powerup.collected);
      let spawnedWordLetter = false;
      if (
        !powerupVisible &&
        shouldSpawnWordLetter(this.wavesSinceWordLetter, chunkStartDist, this.isJetpackActive)
      ) {
        this.attachWordLetter(chunk);
        this.wavesSinceWordLetter = 0;
        spawnedWordLetter = true;
      } else {
        this.wavesSinceWordLetter++;
      }

      if (
        !powerupVisible &&
        shouldSpawnWeeklyToken(this.wavesSinceWeeklyToken, chunkStartDist, this.isJetpackActive, spawnedWordLetter)
      ) {
        this.attachWeeklyToken(chunk);
        this.wavesSinceWeeklyToken = 0;
      } else {
        this.wavesSinceWeeklyToken++;
      }

      if (this.isJetpackActive) {
        this.attachSkyCoinRibbon(chunk);
      }

      if (last && gapMeters >= 3.2) {
        this.attachSeamBridgeCoins(last.template, chunk, gapMeters, runSpeed);
      }

      this.scene.add(chunk.group);
      this.activeChunks.push(chunk);
      this.lastWaveId = tpl.id;
      this.lastCategory = tpl.category;
      this.lastTier = tpl.tier;
      this.wavesSinceCruise = tpl.category === 'coin_cruise' ? 0 : this.wavesSinceCruise + 1;
      this.spawnedWaveCount++;
    }
  }

  private pickBridgePath(prevTpl: ChunkTemplate, nextTpl: ChunkTemplate): {
    startLane: number;
    startRoof: boolean;
    endLane: number;
  } {
    const prevExits: ChunkExitState[] = this.routeGraph.exitStatesById.get(prevTpl.id) ?? [
      { lane: 0, roof: false, roofAirM: 0, dropRemainingM: 0 },
    ];
    const nextEntries = this.routeGraph.entryLanesById.get(nextTpl.id) ?? new Set([-1, 0, 1]);

    // Prefer continuing a lane that already has coins near the tail of the previous chunk
    const tailCoins = prevTpl.coins.filter((c) => c.zLocal <= -prevTpl.length + 5.5);
    let chosenExit = prevExits[Math.floor(Math.random() * prevExits.length)];
    if (tailCoins.length > 0) {
      const matchingExit = prevExits.find((e) => tailCoins.some((c) => c.lane === e.lane));
      if (matchingExit) chosenExit = matchingExit;
    }

    let endLane = chosenExit.lane;
    const entryRamp = nextTpl.obstacles.find(
      (o) => isRampKind(o.kind) && o.zLocal >= -14 && nextEntries.has(o.lane),
    );
    if (entryRamp && Math.abs(entryRamp.lane - chosenExit.lane) <= 1) {
      endLane = entryRamp.lane;
    } else if (!nextEntries.has(endLane)) {
      const validList = Array.from(nextEntries);
      validList.sort((a, b) => Math.abs(a - chosenExit.lane) - Math.abs(b - chosenExit.lane));
      endLane = validList[0] ?? 0;
    }

    return {
      startLane: chosenExit.lane,
      startRoof: chosenExit.roof,
      endLane,
    };
  }

  private attachSeamBridgeCoins(
    prevTpl: ChunkTemplate,
    nextChunk: ActiveChunk,
    gapMeters: number,
    runSpeed: number,
  ): void {
    const { startLane, startRoof, endLane } = this.pickBridgePath(prevTpl, nextChunk.template);
    // Keep short straight ground seams clean for visual breathing room
    if (!startRoof && startLane === endLane && gapMeters < 7.0) {
      return;
    }

    const count = computeSeamBridgeCoinCount(runSpeed, this.tuning.minSpeed);
    const span = Math.min(
      Math.max(COIN_SPACING_M, (count - 1) * COIN_SPACING_M),
      Math.max(COIN_SPACING_M, gapMeters - 2.6),
    );
    const startZ = gapMeters * 0.5 + span * 0.5;

    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      // Local z inside nextChunk is positive in the seam before nextChunk's z=0 front edge
      const zLocal = startZ - t * span;
      const lane = t < 0.5 ? startLane : endLane;
      const x = computeSeamBridgeCoinX(startLane, endLane, t, this.tuning.laneWidth);
      const y = computeSeamBridgeCoinY(startRoof, t);

      const mesh = this.freeSeamCoinPool.pop() ?? new THREE.Object3D();
      mesh.visible = true;
      mesh.scale.setScalar(1);
      mesh.rotation.set(0, 0, 0);
      mesh.position.set(x, y, zLocal);
      nextChunk.coins.push({
        lane,
        basePos: new THREE.Vector3(x, y, zLocal),
        worldPos: new THREE.Vector3(),
        glintPhase: i * 0.85,
        collected: false,
        magnetised: false,
        mesh,
      });
      nextChunk.seamCoinCount++;
    }
  }

  private attachWordLetter(chunk: ActiveChunk): void {
    const coins = chunk.coins;
    let lane = 0;
    let x = 0;
    let y = 1.25;
    let zLocal = -chunk.template.length * 0.5;
    if (coins.length > 0) {
      const midIdx = Math.floor(coins.length * 0.5);
      const anchor = coins[midIdx];
      lane = anchor.lane;
      x = anchor.basePos.x;
      y = anchor.basePos.y + 0.48;
      zLocal = anchor.basePos.z;
      anchor.collected = true;
      anchor.mesh.visible = false;
    } else {
      const validEntries = Array.from(this.routeGraph.entryLanesById.get(chunk.template.id) ?? new Set([0]));
      lane = validEntries[0] ?? 0;
      x = lane * this.tuning.laneWidth;
    }

    const idx = this.neededLetterIndex;
    const letter = this.activeWordLetters[idx] ?? WORD_HUNT_LETTERS[idx] ?? 'S';
    const bucket = this.freeWordLetterPool.get(letter);
    const mesh = bucket && bucket.length > 0 ? bucket.pop()! : this.builder.buildWordLetterMesh(letter);
    mesh.visible = true;
    mesh.position.set(x, y, zLocal);
    chunk.group.add(mesh);
    chunk.wordLetter = {
      letterIndex: idx,
      letter,
      basePos: new THREE.Vector3(x, y, zLocal),
      collected: false,
      mesh,
    };
  }

  private attachWeeklyToken(chunk: ActiveChunk): void {
    const coins = chunk.coins.filter((c) => !c.collected);
    if (coins.length === 0) return;
    const anchor = coins[Math.floor(coins.length * 0.5)];
    const x = anchor.basePos.x;
    const y = anchor.basePos.y + 0.52;
    const zLocal = anchor.basePos.z;
    anchor.collected = true;
    anchor.mesh.visible = false;

    const mesh = this.freeWeeklyTokenPool.length > 0
      ? this.freeWeeklyTokenPool.pop()!
      : this.builder.buildWeeklyTokenMesh();
    mesh.visible = true;
    mesh.position.set(x, y, zLocal);
    chunk.group.add(mesh);
    chunk.weeklyToken = {
      basePos: new THREE.Vector3(x, y, zLocal),
      collected: false,
      mesh,
    };
  }

  private attachFallbackPowerup(chunk: ActiveChunk, kind: PowerupKind): void {
    const coins = chunk.coins.filter((c) => !c.collected);
    if (coins.length === 0) return;
    const anchor = coins[Math.floor(coins.length * 0.5)];
    const x = anchor.basePos.x;
    const y = anchor.basePos.y + 0.48;
    const zLocal = anchor.basePos.z;
    anchor.collected = true;
    anchor.mesh.visible = false;

    const bucket = this.freePowerupPool.get(kind);
    const mesh = bucket && bucket.length > 0 ? bucket.pop()! : this.builder.buildPowerupMesh(kind);
    mesh.visible = true;
    mesh.position.set(x, y, zLocal);
    chunk.group.add(mesh);
    chunk.powerup = {
      kind,
      basePos: new THREE.Vector3(x, y, zLocal),
      collected: false,
      mesh,
    };
    chunk.powerupIsTemporary = true;
  }

  private attachSkyCoinRibbon(chunk: ActiveChunk): void {
    const laneOrder = [-1, 0, 1, 0];
    const lane = laneOrder[this.skyCoinLaneSeq++ % laneOrder.length];
    const x = lane * this.tuning.laneWidth;
    const skyY = 8.15;
    const count = Math.max(4, Math.min(8, Math.floor((chunk.template.length - 6) / 4.2)));
    for (let i = 0; i < count; i++) {
      const zLocal = -4.0 - i * 4.0;
      const mesh = this.freeSeamCoinPool.pop() ?? new THREE.Object3D();
      mesh.visible = true;
      mesh.scale.setScalar(1);
      mesh.rotation.set(0, 0, 0);
      mesh.position.set(x, skyY, zLocal);
      chunk.coins.push({
        lane,
        basePos: new THREE.Vector3(x, skyY, zLocal),
        worldPos: new THREE.Vector3(),
        glintPhase: i * 0.65,
        collected: false,
        magnetised: false,
        mesh,
      });
      chunk.seamCoinCount++;
    }
  }

  private portalRoleKey(role: RoadTilePortalRole): string {
    if (role.kind === 'approach') return `approach:${role.tunnelKind}`;
    return role.kind;
  }

  private acquireRoadTile(district: DistrictKind, index: number): ActiveRoadTile {
    const portalRole = getRoadTilePortalRole(index);
    const styleSlot = district === 'mansion' ? 0 : index % 4;
    const key = `${district}:${styleSlot}:${this.portalRoleKey(portalRole)}`;
    const bucket = this.freeRoadPool.get(key);
    if (bucket && bucket.length > 0) {
      return bucket.pop()!;
    }
    return this.instantiateRoadTile(district, index, portalRole);
  }

  private releaseRoadTile(tile: ActiveRoadTile): void {
    this.scene.remove(tile.group);
    let bucket = this.freeRoadPool.get(tile.key);
    if (!bucket) {
      bucket = [];
      this.freeRoadPool.set(tile.key, bucket);
    }
    bucket.push(tile);
  }

  private instantiateRoadTile(
    district: DistrictKind,
    index: number,
    portalRole: RoadTilePortalRole = getRoadTilePortalRole(index),
  ): ActiveRoadTile {
    const group = new THREE.Group();
    const base = isTunnelDistrict(district)
      ? this.builder.buildTrackChunkBase(ROAD_TILE_LENGTH_M)
      : this.builder.buildRoadChunkBase(ROAD_TILE_LENGTH_M);
    group.add(base);
    const decor = this.builder.buildDistrictDecor(district, index, portalRole);
    group.add(decor);
    const barrierArms = decor.userData.barrierArms as THREE.Object3D[] | undefined;
    const styleSlot = district === 'mansion' ? 0 : index % 4;
    const key = `${district}:${styleSlot}:${this.portalRoleKey(portalRole)}`;
    return { key, district, group, barrierArms };
  }

  private applyAltObstacleVariant(obs: ActiveObstacle): void {
    const slotKey = `${obs.baseKind}:${obs.lane}`;
    const useAlt = Boolean(
      obs.altKind &&
        obs.altMesh &&
        this.altSlotCycler.shouldUseAlt(slotKey, this.currentSpawnDistanceM, obs.id),
    );
    obs.kind = useAlt ? obs.altKind! : obs.baseKind;
    const metrics = getObstacleDimensions(obs.kind);
    obs.width = metrics.width;
    obs.heightBottom = metrics.heightBottom;
    obs.heightTop = metrics.heightTop;
    obs.isRamp = metrics.isRamp;
    obs.oncomingSpeedOffset = metrics.oncomingSpeedOffset;
    const lengthZ = getObstacleDefaultLengthZ(obs.kind, obs.zFrontLocal - obs.zBackLocal);
    obs.zBackLocal = obs.zFrontLocal - lengthZ;

    obs.baseMesh.visible = !useAlt;
    if (obs.altMesh) {
      obs.altMesh.visible = useAlt;
    }
    obs.mesh = useAlt ? obs.altMesh! : obs.baseMesh;
    obs.mesh.position.z = obs.zFrontLocal + obs.dynamicOffsetZ;
  }

  private setChunkPowerupKind(chunk: ActiveChunk, nextKind: PowerupKind): void {
    const pw = chunk.powerup;
    if (!pw) return;
    if (pw.kind !== nextKind) {
      chunk.group.remove(pw.mesh);
      pw.mesh.visible = false;
      let oldBucket = this.freePowerupPool.get(pw.kind);
      if (!oldBucket) {
        oldBucket = [];
        this.freePowerupPool.set(pw.kind, oldBucket);
      }
      oldBucket.push(pw.mesh);

      const nextBucket = this.freePowerupPool.get(nextKind);
      const nextMesh =
        nextBucket && nextBucket.length > 0 ? nextBucket.pop()! : this.builder.buildPowerupMesh(nextKind);
      nextMesh.position.copy(pw.basePos);
      chunk.group.add(nextMesh);
      pw.kind = nextKind;
      pw.mesh = nextMesh;
    }
    pw.collected = false;
    pw.mesh.visible = true;
    pw.mesh.position.copy(pw.basePos);
  }

  private acquireWaveChunk(tpl: ChunkTemplate): ActiveChunk {
    const bucket = this.freeWavePool.get(tpl.id);
    if (bucket && bucket.length > 0) {
      const reused = bucket.pop()!;
      for (const obs of reused.obstacles) {
        obs.dynamicOffsetZ = obs.oncomingSpeedOffset > 0 ? -MOVING_BUS_RUNWAY_M : 0;
        obs.coasting = false;
        obs.coastSpeedMps = 0;
        obs.warningActive = false;
        obs.hornPlayed = false;
        obs.nearMissAwarded = false;
        obs.clearedRecorded = false;
        obs.stumbledAlready = false;
        this.applyAltObstacleVariant(obs);

        const headlights = obs.mesh.userData.headlightMeshes as THREE.Mesh[] | undefined;
        if (headlights) {
          for (const h of headlights) h.visible = false;
        }
        const blinkers = obs.mesh.userData.blinkerMeshes as THREE.Mesh[] | undefined;
        if (blinkers) {
          for (const b of blinkers) b.visible = false;
        }
        if (obs.signalGroup) {
          obs.signalGroup.visible = true;
          const sigs = obs.signalGroup.userData.signalMeshes as THREE.Mesh[] | undefined;
          if (sigs) {
            for (const s of sigs) s.visible = false;
          }
        }
      }
      for (const c of reused.coins) {
        c.collected = false;
        c.magnetised = false;
        c.mesh.visible = true;
        c.mesh.scale.setScalar(1);
        c.mesh.rotation.set(0, 0, 0);
        c.mesh.position.copy(c.basePos);
      }
      if (reused.powerup) {
        reused.powerup.collected = false;
        reused.powerup.mesh.visible = true;
        reused.powerup.mesh.position.copy(reused.powerup.basePos);
      }
      return reused;
    }
    return this.instantiateWaveChunk(tpl);
  }

  private releaseWaveChunk(chunk: ActiveChunk): void {
    this.scene.remove(chunk.group);
    if (chunk.powerupIsTemporary && chunk.powerup) {
      const pw = chunk.powerup;
      chunk.group.remove(pw.mesh);
      pw.mesh.visible = false;
      let pwBucket = this.freePowerupPool.get(pw.kind);
      if (!pwBucket) {
        pwBucket = [];
        this.freePowerupPool.set(pw.kind, pwBucket);
      }
      pwBucket.push(pw.mesh);
      chunk.powerup = null;
      chunk.powerupIsTemporary = false;
    }
    if (chunk.wordLetter) {
      const wl = chunk.wordLetter;
      chunk.group.remove(wl.mesh);
      wl.mesh.visible = false;
      let wlBucket = this.freeWordLetterPool.get(wl.letter);
      if (!wlBucket) {
        wlBucket = [];
        this.freeWordLetterPool.set(wl.letter, wlBucket);
      }
      wlBucket.push(wl.mesh);
      chunk.wordLetter = null;
    }
    if (chunk.weeklyToken) {
      const wt = chunk.weeklyToken;
      chunk.group.remove(wt.mesh);
      wt.mesh.visible = false;
      this.freeWeeklyTokenPool.push(wt.mesh);
      chunk.weeklyToken = null;
    }
    while (chunk.seamCoinCount > 0) {
      const seamCoin = chunk.coins.pop();
      chunk.seamCoinCount--;
      if (seamCoin) {
        seamCoin.mesh.visible = false;
        this.freeSeamCoinPool.push(seamCoin.mesh);
      }
    }
    let bucket = this.freeWavePool.get(chunk.template.id);
    if (!bucket) {
      bucket = [];
      this.freeWavePool.set(chunk.template.id, bucket);
    }
    bucket.push(chunk);
  }

  private instantiateWaveChunk(tpl: ChunkTemplate): ActiveChunk {
    const group = new THREE.Group();

    const altByIndex = new Map<number, ObstacleKind>();
    if (tpl.altSlots) {
      for (const slot of tpl.altSlots) {
        altByIndex.set(slot.obstacleIndex, slot.altKind);
      }
    }

    const obstacles: ActiveObstacle[] = [];
    for (let i = 0; i < tpl.obstacles.length; i++) {
      const def = tpl.obstacles[i];
      const x = def.lane * this.tuning.laneWidth;
      const baseMesh = this.builder.buildObstacleMesh(def.kind);
      baseMesh.position.set(x, 0, def.zLocal);
      group.add(baseMesh);

      const altKind = altByIndex.get(i);
      let altMesh: THREE.Group | undefined;
      if (altKind) {
        altMesh = this.builder.buildObstacleMesh(altKind);
        altMesh.position.set(x, 0, def.zLocal);
        altMesh.visible = false;
        group.add(altMesh);
      }

      const metrics = getObstacleDimensions(def.kind);
      const initialOffsetZ = metrics.oncomingSpeedOffset > 0 ? -MOVING_BUS_RUNWAY_M : 0;
      baseMesh.position.z = def.zLocal + initialOffsetZ;
      if (altMesh) {
        altMesh.position.z = def.zLocal + initialOffsetZ;
      }

      let signalGroup: THREE.Group | undefined;
      if (metrics.oncomingSpeedOffset > 0) {
        const side: -1 | 1 = def.lane < 0 ? -1 : 1;
        signalGroup = this.builder.buildOncomingSignalPole(side, isTrainKind(def.kind));
        signalGroup.position.set(side * 4.58, 0.08, Math.min(-2.0, def.zLocal + 3.2));
        group.add(signalGroup);
      }

      const obs: ActiveObstacle = {
        id: nextObsId++,
        kind: def.kind,
        baseKind: def.kind,
        altKind,
        lane: def.lane,
        x,
        zFrontLocal: def.zLocal,
        zBackLocal: def.zLocal - def.lengthZ,
        width: metrics.width,
        heightBottom: metrics.heightBottom,
        heightTop: metrics.heightTop,
        isRamp: metrics.isRamp,
        oncomingSpeedOffset: metrics.oncomingSpeedOffset,
        dynamicOffsetZ: initialOffsetZ,
        coasting: false,
        coastSpeedMps: 0,
        warningActive: false,
        hornPlayed: false,
        nearMissAwarded: false,
        clearedRecorded: false,
        stumbledAlready: false,
        mesh: baseMesh,
        baseMesh,
        altMesh,
        signalGroup,
      };
      if (altKind && altMesh) {
        this.applyAltObstacleVariant(obs);
      }
      obstacles.push(obs);
    }

    const coins: ActiveCoin[] = [];
    for (const cdef of tpl.coins) {
      const mesh = new THREE.Object3D();
      const x = cdef.lane * this.tuning.laneWidth;
      mesh.position.set(x, cdef.y, cdef.zLocal);
      coins.push({
        lane: cdef.lane,
        basePos: new THREE.Vector3(x, cdef.y, cdef.zLocal),
        worldPos: new THREE.Vector3(),
        glintPhase: cdef.zLocal * -0.2,
        collected: false,
        magnetised: false,
        mesh,
      });
    }

    let powerup: ActivePowerup | null = null;
    if (tpl.powerup) {
      const mesh = this.builder.buildPowerupMesh(tpl.powerup.kind);
      const x = tpl.powerup.lane * this.tuning.laneWidth;
      mesh.position.set(x, tpl.powerup.y, tpl.powerup.zLocal);
      group.add(mesh);
      powerup = {
        kind: tpl.powerup.kind,
        basePos: new THREE.Vector3(x, tpl.powerup.y, tpl.powerup.zLocal),
        collected: false,
        mesh,
      };
    }

    return { template: tpl, group, obstacles, coins, seamCoinCount: 0, powerup, wordLetter: null, weeklyToken: null };
  }

  dispose(): void {
    this.clearAllActive();
    this.coinBodyInstanced.dispose();
    this.coinGlintInstanced.dispose();
    this.scene.remove(this.coinBodyInstanced);
    this.scene.remove(this.coinGlintInstanced);
    this.freeWavePool.clear();
    this.freeRoadPool.clear();
    this.freeSeamCoinPool.length = 0;
    this.freeWordLetterPool.clear();
    this.freeWeeklyTokenPool.length = 0;
    this.freePowerupPool.clear();
    this.prewarmedRoadTiles.clear();
  }
}
