import { COIN_GROUND_Y, COIN_ROOF_OFFSET_Y, COIN_SLIDE_Y, COIN_SPACING_M } from './coinLayout';

export type DistrictKind = 'mansion' | 'mall' | 'club' | 'hotel' | 'jet' | 'tunnel' | 'undersea' | 'metro';

export type ObstacleKind =
  | 'jump_barricade'
  | 'jump_high_barrier'
  | 'split_gate'
  | 'slide_arch'
  | 'pillar'
  | 'vip_double_bus'
  | 'vault_coach'
  | 'jet_shuttle'
  | 'ramp_coach'
  | 'train_ramp'
  | 'moving_double_bus'
  | 'moving_jet_shuttle'
  | 'metro_train_2car'
  | 'metro_train_3car'
  | 'metro_train_5car'
  | 'moving_metro_train_2car'
  | 'moving_metro_train_3car'
  | 'luggage_cart';

export function isMinorStumbleProp(kind: ObstacleKind): boolean {
  return kind === 'luggage_cart';
}

export function isRampKind(kind: ObstacleKind): boolean {
  return kind === 'ramp_coach' || kind === 'train_ramp';
}

export function isBusKind(kind: ObstacleKind): boolean {
  return (
    kind === 'vip_double_bus' ||
    kind === 'vault_coach' ||
    kind === 'jet_shuttle' ||
    kind === 'ramp_coach' ||
    kind === 'moving_double_bus' ||
    kind === 'moving_jet_shuttle'
  );
}

export function isTrainKind(kind: ObstacleKind): boolean {
  return (
    kind === 'train_ramp' ||
    kind === 'metro_train_2car' ||
    kind === 'metro_train_3car' ||
    kind === 'metro_train_5car' ||
    kind === 'moving_metro_train_2car' ||
    kind === 'moving_metro_train_3car'
  );
}

export function isMovingTrainKind(kind: ObstacleKind): boolean {
  return kind === 'moving_metro_train_2car' || kind === 'moving_metro_train_3car';
}

export function isMovingVehicleKind(kind: ObstacleKind): boolean {
  return (
    kind === 'moving_double_bus' ||
    kind === 'moving_jet_shuttle' ||
    isMovingTrainKind(kind)
  );
}

export function getTrainCarCount(kind: ObstacleKind): 2 | 3 | 5 {
  if (kind === 'metro_train_5car') return 5;
  if (kind === 'metro_train_3car' || kind === 'moving_metro_train_3car') return 3;
  return 2;
}

/**
 * Returns the maximum forward reach (in meters from chunk z=0) of the chunk
 * including static lengths and any oncoming vehicle 30m approach runways.
 */
export function getTemplateMaxObstacleReachM(tpl: ChunkTemplate, movingRunwayM = 30): number {
  let reach = tpl.length;
  for (const o of tpl.obstacles) {
    const baseEnd = Math.max(0, -o.zLocal) + o.lengthZ;
    const sweptEnd = isMovingVehicleKind(o.kind) ? baseEnd + movingRunwayM : baseEnd;
    if (sweptEnd > reach) reach = sweptEnd;
  }
  return reach;
}

export type WaveCategory =
  | 'intro'
  | 'rooftop_chain'
  | 'ramp_to_bus'
  | 'hurdle_slide_combo'
  | 'single_lane_gauntlet'
  | 'coin_cruise';

export interface ObstacleDef {
  lane: -1 | 0 | 1;
  /** Local Z inside chunk: 0 (front edge) .. -chunkLength (back edge). Negative means further down track. */
  zLocal: number;
  kind: ObstacleKind;
  lengthZ: number;
}

export interface AltObstacleSlot {
  /** Index inside `obstacles` that can dynamically swap to `altKind` on chunk reuse */
  obstacleIndex: number;
  altKind: ObstacleKind;
}

export interface CoinDef {
  lane: -1 | 0 | 1;
  zLocal: number;
  y: number;
}

export type PowerupKind = 'magnet' | 'multiplier' | 'jetpack' | 'sneakers';

export interface PowerupDef {
  lane: -1 | 0 | 1;
  zLocal: number;
  y: number;
  kind: PowerupKind;
}

export interface ChunkTemplate {
  id: string;
  baseId: string;
  mirrored: boolean;
  category: WaveCategory;
  tier: 0 | 1 | 2 | 3;
  district: DistrictKind;
  /** Optional restriction limiting which districts may spawn this chunk (empty/undefined = any). */
  allowedDistricts?: readonly DistrictKind[];
  length: number;
  obstacles: ObstacleDef[];
  altSlots?: AltObstacleSlot[];
  coins: CoinDef[];
  powerup?: PowerupDef;
}

export const WAVE_CHUNK_COUNT = 37;

function flipLane(lane: -1 | 0 | 1): -1 | 0 | 1 {
  if (lane === 0) return 0;
  return (lane === -1 ? 1 : -1) as -1 | 0 | 1;
}

/**
 * Mirrors a wave template across the center lane (lane -> -lane) so asymmetric
 * obstacles, coin lines, and powerups double layout variety without repetition.
 */
export function mirrorChunkTemplate(tpl: ChunkTemplate): ChunkTemplate {
  return {
    ...tpl,
    id: `${tpl.baseId}__m`,
    mirrored: true,
    obstacles: tpl.obstacles.map((o) => ({ ...o, lane: flipLane(o.lane) })),
    altSlots: tpl.altSlots ? tpl.altSlots.map((s) => ({ ...s })) : undefined,
    coins: tpl.coins.map((c) => ({ ...c, lane: flipLane(c.lane) })),
    powerup: tpl.powerup ? { ...tpl.powerup, lane: flipLane(tpl.powerup.lane) } : undefined,
  };
}

export function isChunkAsymmetric(tpl: ChunkTemplate): boolean {
  const flipped = mirrorChunkTemplate(tpl);
  if (tpl.obstacles.length !== flipped.obstacles.length) return true;
  const sig = (obs: ObstacleDef[]) =>
    obs
      .map((o) => `${o.lane}:${o.zLocal}:${o.kind}`)
      .sort()
      .join('|');
  return sig(tpl.obstacles) !== sig(flipped.obstacles);
}

/**
 * Balanced coin packets:
 * Clean 3.0m-spaced guide ribbons (8-14 coins per chunk) instead of multi-lane coin walls,
 * keeping obstacles, oncoming headlights, and routes visually crisp.
 */
function addLineCoins(
  out: CoinDef[],
  lane: -1 | 0 | 1,
  zStart: number,
  zEnd: number,
  step = COIN_SPACING_M,
  y = COIN_GROUND_Y,
): void {
  const dir = zEnd < zStart ? -1 : 1;
  const count = Math.floor(Math.abs(zEnd - zStart) / step) + 1;
  for (let i = 0; i < count; i++) {
    out.push({ lane, zLocal: zStart + dir * i * step, y });
  }
}

function addJumpArcCoins(
  out: CoinDef[],
  lane: -1 | 0 | 1,
  zCenter: number,
  baseHeight = COIN_GROUND_Y,
  apexBoost = 1.44,
): void {
  const offsets = [-2.2, 0, 2.2];
  for (const dz of offsets) {
    const norm = dz / 2.6;
    const y = baseHeight + apexBoost * (1 - norm * norm);
    out.push({ lane, zLocal: zCenter + dz, y });
  }
}

function addRampClimbCoins(out: CoinDef[], lane: -1 | 0 | 1, zRampFront: number, roofHeight = 2.25): void {
  const startY = 0.72;
  const endY = roofHeight + COIN_ROOF_OFFSET_Y;
  for (let i = 0; i < 3; i++) {
    const t = i / 2;
    out.push({
      lane,
      zLocal: zRampFront - 0.8 - t * 4.2,
      y: startY + t * (endY - startY),
    });
  }
  addLineCoins(out, lane, zRampFront - 7.5, zRampFront - 13.5, COIN_SPACING_M, endY);
}

function addDiagonalCurveCoins(
  out: CoinDef[],
  fromLane: -1 | 0 | 1,
  toLane: -1 | 0 | 1,
  zStart: number,
  zEnd: number,
  y = COIN_GROUND_Y,
  switchFraction = 0.5,
): void {
  const steps = 4;
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1);
    const zLocal = zStart + (zEnd - zStart) * t;
    const lane: -1 | 0 | 1 = t < switchFraction ? fromLane : toLane;
    out.push({ lane, zLocal, y });
  }
}

function addRoofJumpCoins(
  out: CoinDef[],
  fromLane: -1 | 0 | 1,
  toLane: -1 | 0 | 1,
  zStart: number,
  zEnd: number,
  roofHeight = 2.25,
): void {
  const steps = 3;
  for (let i = 0; i < steps; i++) {
    const t = (i + 0.5) / steps;
    const zLocal = zStart + (zEnd - zStart) * t;
    const arc = Math.sin(t * Math.PI) * 1.1;
    const lane: -1 | 0 | 1 = t < 0.5 ? fromLane : toLane;
    out.push({ lane, zLocal, y: roofHeight + COIN_ROOF_OFFSET_Y + arc });
  }
}

export function createChunkCatalog(): ChunkTemplate[] {
  const templates: ChunkTemplate[] = [];

  // Short punchy Mansion Gate sprint: clean 4-coin runway into Wave 1
  {
    const coins: CoinDef[] = [];
    addLineCoins(coins, 0, -7.5, -16.5, 3.0, COIN_GROUND_Y);
    templates.push({
      id: 't0_mansion_start',
      baseId: 't0_mansion_start',
      mirrored: false,
      category: 'intro',
      tier: 0,
      district: 'mansion',
      length: 18,
      obstacles: [],
      coins,
    });
  }

  // ==================== TIER 1: WARM-UP FLOW ====================

  // W01 [T1 / hurdle_slide_combo]: Clean jump -> pillar weave -> slide line (~9 coins)
  {
    const coins: CoinDef[] = [];
    addJumpArcCoins(coins, 0, -7.5);
    addDiagonalCurveCoins(coins, 0, -1, -12.0, -21.0, COIN_GROUND_Y, 0.5);
    addJumpArcCoins(coins, -1, -27.5);
    templates.push({
      id: 'w01_t1_rhythm_hurdles',
      baseId: 'w01_t1_rhythm_hurdles',
      mirrored: false,
      category: 'hurdle_slide_combo',
      tier: 1,
      district: 'mall',
      length: 34,
      obstacles: [
        { lane: 0, zLocal: -7.5, kind: 'jump_barricade', lengthZ: 1.3 },
        { lane: -1, zLocal: -15.0, kind: 'slide_arch', lengthZ: 1.5 },
        { lane: 1, zLocal: -15.0, kind: 'pillar', lengthZ: 1.0 },
        { lane: 0, zLocal: -27.0, kind: 'slide_arch', lengthZ: 1.5 },
        { lane: -1, zLocal: -27.5, kind: 'jump_barricade', lengthZ: 1.3 },
      ],
      altSlots: [
        { obstacleIndex: 0, altKind: 'split_gate' },
        { obstacleIndex: 2, altKind: 'jump_high_barrier' },
        { obstacleIndex: 4, altKind: 'split_gate' },
      ],
      coins,
      powerup: { lane: 1, zLocal: -28.0, y: 1.15, kind: 'multiplier' },
    });
  }

  // W02 [T1 / ramp_to_bus]: Ramp-to-bus elevated coin reward + right jump arc (~12 coins)
  {
    const coins: CoinDef[] = [];
    addRampClimbCoins(coins, -1, -2.5);
    addRoofJumpCoins(coins, -1, -1, -17.0, -22.0, 2.25);
    addLineCoins(coins, -1, -24.0, -30.0, 3.0, 2.25 + COIN_ROOF_OFFSET_Y);
    addJumpArcCoins(coins, 1, -9.5);
    templates.push({
      id: 'w02_t1_parked_ramp_rush',
      baseId: 'w02_t1_parked_ramp_rush',
      mirrored: false,
      category: 'ramp_to_bus',
      tier: 1,
      district: 'jet',
      length: 34,
      obstacles: [
        { lane: -1, zLocal: -2.5, kind: 'ramp_coach', lengthZ: 14.5 },
        { lane: -1, zLocal: -22.0, kind: 'vip_double_bus', lengthZ: 8.75 },
        { lane: 1, zLocal: -9.5, kind: 'jump_barricade', lengthZ: 1.3 },
        { lane: 0, zLocal: -20.0, kind: 'slide_arch', lengthZ: 1.5 },
        { lane: 1, zLocal: -27.0, kind: 'pillar', lengthZ: 1.0 },
      ],
      altSlots: [
        { obstacleIndex: 2, altKind: 'split_gate' },
        { obstacleIndex: 3, altKind: 'split_gate' },
        { obstacleIndex: 4, altKind: 'jump_high_barrier' },
      ],
      coins,
      powerup: { lane: -1, zLocal: -27.5, y: 3.35, kind: 'magnet' },
    });
  }

  // W03 [T1 / hurdle_slide_combo]: Oncoming bus + outer slide/jump choice packets (~9 coins)
  {
    const coins: CoinDef[] = [];
    addLineCoins(coins, -1, -18.5, -24.5, 3.0, COIN_SLIDE_Y);
    addJumpArcCoins(coins, 1, -21.0);
    addLineCoins(coins, 1, -5.0, -11.0, 3.0, COIN_GROUND_Y);
    templates.push({
      id: 'w03_t1_oncoming_intro',
      baseId: 'w03_t1_oncoming_intro',
      mirrored: false,
      category: 'hurdle_slide_combo',
      tier: 1,
      district: 'club',
      length: 32,
      obstacles: [
        { lane: 0, zLocal: -10.5, kind: 'moving_double_bus', lengthZ: 8.75 },
        { lane: -1, zLocal: -21.0, kind: 'slide_arch', lengthZ: 1.5 },
        { lane: 1, zLocal: -21.0, kind: 'jump_barricade', lengthZ: 1.3 },
      ],
      altSlots: [
        { obstacleIndex: 1, altKind: 'split_gate' },
        { obstacleIndex: 2, altKind: 'split_gate' },
      ],
      coins,
      powerup: { lane: -1, zLocal: -26.5, y: 1.15, kind: 'sneakers' },
    });
  }

  // W04 [T1 / single_lane_gauntlet]: Chicane S-curve between parked buses (~10 coins)
  {
    const coins: CoinDef[] = [];
    addJumpArcCoins(coins, 1, -6.5);
    addDiagonalCurveCoins(coins, 1, 0, -11.0, -20.5, COIN_GROUND_Y, 0.5);
    addLineCoins(coins, 0, -23.5, -29.5, 3.0, COIN_SLIDE_Y);
    templates.push({
      id: 'w04_t1_pillar_bus_weave',
      baseId: 'w04_t1_pillar_bus_weave',
      mirrored: false,
      category: 'single_lane_gauntlet',
      tier: 1,
      district: 'hotel',
      length: 36,
      obstacles: [
        { lane: -1, zLocal: -9.5, kind: 'vip_double_bus', lengthZ: 8.75 },
        { lane: 1, zLocal: -18.5, kind: 'jet_shuttle', lengthZ: 8.75 },
        { lane: 1, zLocal: -6.5, kind: 'jump_barricade', lengthZ: 1.3 },
        { lane: 0, zLocal: -26.0, kind: 'slide_arch', lengthZ: 1.5 },
      ],
      altSlots: [
        { obstacleIndex: 2, altKind: 'split_gate' },
        { obstacleIndex: 3, altKind: 'split_gate' },
      ],
      coins,
    });
  }

  // W13 [T1 / hurdle_slide_combo]: Split-gate Over/Under choice corridor + High Barrier weave (~10 coins)
  {
    const coins: CoinDef[] = [];
    addLineCoins(coins, 0, -7.0, -13.0, 3.0, COIN_SLIDE_Y);
    addDiagonalCurveCoins(coins, 0, 1, -15.5, -23.5, COIN_GROUND_Y, 0.5);
    addJumpArcCoins(coins, 1, -26.5);
    templates.push({
      id: 'w13_t1_split_gate_flow',
      baseId: 'w13_t1_split_gate_flow',
      mirrored: false,
      category: 'hurdle_slide_combo',
      tier: 1,
      district: 'mall',
      length: 34,
      obstacles: [
        { lane: 0, zLocal: -9.5, kind: 'split_gate', lengthZ: 1.4 },
        { lane: -1, zLocal: -12.5, kind: 'jump_high_barrier', lengthZ: 1.4 },
        { lane: 1, zLocal: -12.5, kind: 'pillar', lengthZ: 1.0 },
        { lane: 1, zLocal: -26.5, kind: 'split_gate', lengthZ: 1.4 },
        { lane: -1, zLocal: -26.5, kind: 'slide_arch', lengthZ: 1.5 },
      ],
      altSlots: [
        { obstacleIndex: 2, altKind: 'jump_high_barrier' },
        { obstacleIndex: 3, altKind: 'jump_barricade' },
      ],
      coins,
      powerup: { lane: 0, zLocal: -29.0, y: 1.15, kind: 'magnet' },
    });
  }

  // ==================== TIER 2: MUMBAI RUSH ====================

  // W05 [T2 / rooftop_chain]: 3-bus rooftop express coin trail (~14 coins)
  {
    const coins: CoinDef[] = [];
    addRampClimbCoins(coins, -1, -2.5);
    addRoofJumpCoins(coins, -1, -1, -17.0, -22.0, 2.25);
    addRoofJumpCoins(coins, -1, -1, -30.75, -35.35, 2.25);
    addLineCoins(coins, -1, -38.0, -41.0, 3.0, 2.25 + COIN_ROOF_OFFSET_Y);
    templates.push({
      id: 'w05_t2_rooftop_express',
      baseId: 'w05_t2_rooftop_express',
      mirrored: false,
      category: 'rooftop_chain',
      tier: 2,
      district: 'jet',
      length: 44,
      obstacles: [
        { lane: -1, zLocal: -2.5, kind: 'ramp_coach', lengthZ: 14.5 },
        { lane: -1, zLocal: -22.0, kind: 'vip_double_bus', lengthZ: 8.75 },
        { lane: -1, zLocal: -35.35, kind: 'jet_shuttle', lengthZ: 8.75 },
        { lane: 0, zLocal: -10.5, kind: 'moving_jet_shuttle', lengthZ: 8.75 },
        { lane: 1, zLocal: -24.5, kind: 'slide_arch', lengthZ: 1.5 },
        { lane: 1, zLocal: -41.0, kind: 'jump_barricade', lengthZ: 1.3 },
      ],
      altSlots: [
        { obstacleIndex: 4, altKind: 'split_gate' },
        { obstacleIndex: 5, altKind: 'split_gate' },
      ],
      coins,
      powerup: { lane: -1, zLocal: -40.5, y: 3.35, kind: 'magnet' },
    });
  }

  // W06 [T2 / ramp_to_bus]: Center ramp over oncoming express + clean right slide streak (~12 coins)
  {
    const coins: CoinDef[] = [];
    addRampClimbCoins(coins, 0, -6.0);
    addRoofJumpCoins(coins, 0, 0, -20.5, -25.5, 2.25);
    addLineCoins(coins, 0, -28.0, -33.0, 2.5, 2.25 + COIN_ROOF_OFFSET_Y);
    addLineCoins(coins, 1, -23.0, -29.0, 3.0, COIN_SLIDE_Y);
    templates.push({
      id: 'w06_t2_ramp_over_oncoming',
      baseId: 'w06_t2_ramp_over_oncoming',
      mirrored: false,
      category: 'ramp_to_bus',
      tier: 2,
      district: 'mall',
      length: 37,
      obstacles: [
        { lane: 0, zLocal: -6.0, kind: 'ramp_coach', lengthZ: 14.5 },
        { lane: 0, zLocal: -25.5, kind: 'jet_shuttle', lengthZ: 8.75 },
        { lane: -1, zLocal: -12.5, kind: 'moving_double_bus', lengthZ: 8.75 },
        { lane: 1, zLocal: -25.5, kind: 'slide_arch', lengthZ: 1.5 },
      ],
      altSlots: [{ obstacleIndex: 3, altKind: 'split_gate' }],
      coins,
      powerup: { lane: 0, zLocal: -31.5, y: 3.35, kind: 'jetpack' },
    });
  }

  // W07 [T2 / hurdle_slide_combo]: Right twin-bus wall + left jump->slide curve (~10 coins)
  {
    const coins: CoinDef[] = [];
    addJumpArcCoins(coins, -1, -7.5);
    addDiagonalCurveCoins(coins, 0, -1, -18.0, -26.0, COIN_SLIDE_Y, 0.55);
    addJumpArcCoins(coins, 0, -30.5);
    templates.push({
      id: 'w07_t2_jump_slide_gauntlet',
      baseId: 'w07_t2_jump_slide_gauntlet',
      mirrored: false,
      category: 'hurdle_slide_combo',
      tier: 2,
      district: 'club',
      length: 36,
      obstacles: [
        { lane: 1, zLocal: -9.0, kind: 'vip_double_bus', lengthZ: 8.75 },
        { lane: 1, zLocal: -21.5, kind: 'vault_coach', lengthZ: 8.75 },
        { lane: -1, zLocal: -7.5, kind: 'jump_barricade', lengthZ: 1.3 },
        { lane: -1, zLocal: -25.5, kind: 'slide_arch', lengthZ: 1.5 },
        { lane: 0, zLocal: -15.0, kind: 'pillar', lengthZ: 1.0 },
        { lane: 0, zLocal: -30.5, kind: 'jump_barricade', lengthZ: 1.3 },
      ],
      altSlots: [
        { obstacleIndex: 2, altKind: 'split_gate' },
        { obstacleIndex: 4, altKind: 'jump_high_barrier' },
        { obstacleIndex: 5, altKind: 'split_gate' },
      ],
      coins,
      powerup: { lane: 0, zLocal: -22.5, y: 1.15, kind: 'multiplier' },
    });
  }

  // W08 [T2 / single_lane_gauntlet]: Twin-bus canyon into center slide->jump (~10 coins)
  {
    const coins: CoinDef[] = [];
    addLineCoins(coins, 0, -7.0, -16.0, 3.0, COIN_GROUND_Y);
    addLineCoins(coins, 0, -19.5, -24.5, 2.5, COIN_SLIDE_Y);
    addJumpArcCoins(coins, 0, -37.0);
    templates.push({
      id: 'w08_t2_bus_canyon_center',
      baseId: 'w08_t2_bus_canyon_center',
      mirrored: false,
      category: 'single_lane_gauntlet',
      tier: 2,
      district: 'hotel',
      length: 41,
      obstacles: [
        { lane: -1, zLocal: -9.0, kind: 'vip_double_bus', lengthZ: 8.75 },
        { lane: -1, zLocal: -21.0, kind: 'vault_coach', lengthZ: 8.75 },
        { lane: 1, zLocal: -9.0, kind: 'jet_shuttle', lengthZ: 8.75 },
        { lane: 1, zLocal: -21.0, kind: 'vip_double_bus', lengthZ: 8.75 },
        { lane: 0, zLocal: -21.0, kind: 'slide_arch', lengthZ: 1.5 },
        { lane: 0, zLocal: -37.0, kind: 'jump_barricade', lengthZ: 1.3 },
      ],
      altSlots: [
        { obstacleIndex: 4, altKind: 'split_gate' },
        { obstacleIndex: 5, altKind: 'split_gate' },
      ],
      coins,
      powerup: { lane: 0, zLocal: -30.5, y: 1.15, kind: 'sneakers' },
    });
  }

  // W14 [T2 / hurdle_slide_combo]: Audit High Tollway — dodge around 2.02m High Barriers or Sneaker-vault straight over!
  {
    const coins: CoinDef[] = [];
    addDiagonalCurveCoins(coins, -1, 0, -6.5, -14.5, COIN_GROUND_Y, 0.5);
    addLineCoins(coins, 0, -17.0, -23.0, 3.0, COIN_SLIDE_Y);
    addJumpArcCoins(coins, -1, -29.0);
    templates.push({
      id: 'w14_t2_toll_barrier_rush',
      baseId: 'w14_t2_toll_barrier_rush',
      mirrored: false,
      category: 'hurdle_slide_combo',
      tier: 2,
      district: 'jet',
      length: 38,
      obstacles: [
        { lane: -1, zLocal: -10.5, kind: 'jump_high_barrier', lengthZ: 1.4 },
        { lane: 1, zLocal: -10.5, kind: 'moving_double_bus', lengthZ: 8.75 },
        { lane: 0, zLocal: -20.0, kind: 'split_gate', lengthZ: 1.4 },
        { lane: -1, zLocal: -29.0, kind: 'jump_barricade', lengthZ: 1.3 },
        { lane: 0, zLocal: -32.0, kind: 'jump_high_barrier', lengthZ: 1.4 },
      ],
      altSlots: [
        { obstacleIndex: 2, altKind: 'slide_arch' },
        { obstacleIndex: 3, altKind: 'split_gate' },
      ],
      coins,
      powerup: { lane: 0, zLocal: -25.5, y: 1.15, kind: 'sneakers' },
    });
  }

  // ==================== TIER 3: PEAK AUDIT CHAOS ====================

  // W09 [T3 / rooftop_chain]: Diagonal 3-bus slalom (+1 -> 0 -> +1) coin path (~14 coins)
  {
    const coins: CoinDef[] = [];
    addRampClimbCoins(coins, 1, -2.5);
    addRoofJumpCoins(coins, 1, 0, -17.0, -22.0, 2.25);
    addLineCoins(coins, 0, -24.5, -27.5, 3.0, 2.25 + COIN_ROOF_OFFSET_Y);
    addRoofJumpCoins(coins, 0, 1, -30.6, -35.4, 2.25);
    templates.push({
      id: 'w09_t3_rooftop_slalom',
      baseId: 'w09_t3_rooftop_slalom',
      mirrored: false,
      category: 'rooftop_chain',
      tier: 3,
      district: 'hotel',
      length: 44,
      obstacles: [
        { lane: 1, zLocal: -2.5, kind: 'ramp_coach', lengthZ: 14.5 },
        { lane: 0, zLocal: -22.0, kind: 'vault_coach', lengthZ: 8.75 },
        { lane: 1, zLocal: -35.4, kind: 'jet_shuttle', lengthZ: 8.75 },
        { lane: -1, zLocal: -11.5, kind: 'slide_arch', lengthZ: 1.5 },
        { lane: -1, zLocal: -29.5, kind: 'jump_barricade', lengthZ: 1.3 },
      ],
      altSlots: [
        { obstacleIndex: 3, altKind: 'split_gate' },
        { obstacleIndex: 4, altKind: 'split_gate' },
      ],
      coins,
      powerup: { lane: 1, zLocal: -40.5, y: 3.35, kind: 'multiplier' },
    });
  }

  // W10 [T3 / hurdle_slide_combo]: Twin staggered oncoming expresses + right escape streak (~9 coins)
  {
    const coins: CoinDef[] = [];
    addLineCoins(coins, 1, -9.0, -15.0, 3.0, COIN_SLIDE_Y);
    addLineCoins(coins, 1, -18.5, -21.5, 3.0, COIN_GROUND_Y);
    addJumpArcCoins(coins, 1, -26.5);
    templates.push({
      id: 'w10_t3_twin_oncoming_weave',
      baseId: 'w10_t3_twin_oncoming_weave',
      mirrored: false,
      category: 'hurdle_slide_combo',
      tier: 3,
      district: 'club',
      length: 38,
      obstacles: [
        { lane: -1, zLocal: -10.5, kind: 'moving_double_bus', lengthZ: 8.75 },
        { lane: 0, zLocal: -23.5, kind: 'moving_jet_shuttle', lengthZ: 8.75 },
        { lane: 1, zLocal: -11.5, kind: 'slide_arch', lengthZ: 1.5 },
        { lane: 1, zLocal: -26.5, kind: 'jump_barricade', lengthZ: 1.3 },
      ],
      altSlots: [
        { obstacleIndex: 2, altKind: 'split_gate' },
        { obstacleIndex: 3, altKind: 'split_gate' },
      ],
      coins,
      powerup: { lane: 1, zLocal: -19.0, y: 1.15, kind: 'magnet' },
    });
  }

  // W11 [T3 / single_lane_gauntlet]: Right bus wall + center oncoming jet -> left alley (~9 coins)
  {
    const coins: CoinDef[] = [];
    addLineCoins(coins, -1, -7.0, -16.0, 3.0, COIN_GROUND_Y);
    addLineCoins(coins, -1, -20.0, -25.0, 2.5, COIN_SLIDE_Y);
    addJumpArcCoins(coins, -1, -38.0);
    templates.push({
      id: 'w11_t3_double_alley_sprint',
      baseId: 'w11_t3_double_alley_sprint',
      mirrored: false,
      category: 'single_lane_gauntlet',
      tier: 3,
      district: 'jet',
      length: 42,
      obstacles: [
        { lane: 1, zLocal: -9.5, kind: 'vip_double_bus', lengthZ: 8.75 },
        { lane: 1, zLocal: -22.0, kind: 'vault_coach', lengthZ: 8.75 },
        { lane: 0, zLocal: -11.5, kind: 'moving_jet_shuttle', lengthZ: 8.75 },
        { lane: -1, zLocal: -22.0, kind: 'slide_arch', lengthZ: 1.5 },
        { lane: -1, zLocal: -38.0, kind: 'jump_barricade', lengthZ: 1.3 },
      ],
      altSlots: [
        { obstacleIndex: 3, altKind: 'split_gate' },
        { obstacleIndex: 4, altKind: 'split_gate' },
      ],
      coins,
    });
  }

  // W12 [T3 / ramp_to_bus]: Left ramp->VIP bus + right oncoming + center jump/slide (~13 coins)
  {
    const coins: CoinDef[] = [];
    addRampClimbCoins(coins, -1, -2.5);
    addRoofJumpCoins(coins, -1, -1, -17.0, -22.0, 2.25);
    addLineCoins(coins, 0, -18.0, -23.0, 2.5, COIN_SLIDE_Y);
    addJumpArcCoins(coins, 0, -35.5);
    templates.push({
      id: 'w12_t3_ramp_and_twins',
      baseId: 'w12_t3_ramp_and_twins',
      mirrored: false,
      category: 'ramp_to_bus',
      tier: 3,
      district: 'mall',
      length: 39,
      obstacles: [
        { lane: -1, zLocal: -2.5, kind: 'ramp_coach', lengthZ: 14.5 },
        { lane: -1, zLocal: -22.0, kind: 'vip_double_bus', lengthZ: 8.75 },
        { lane: 1, zLocal: -11.5, kind: 'moving_double_bus', lengthZ: 8.75 },
        { lane: 0, zLocal: -20.0, kind: 'slide_arch', lengthZ: 1.5 },
        { lane: 0, zLocal: -35.5, kind: 'jump_barricade', lengthZ: 1.3 },
      ],
      altSlots: [
        { obstacleIndex: 3, altKind: 'split_gate' },
        { obstacleIndex: 4, altKind: 'split_gate' },
      ],
      coins,
      powerup: { lane: -1, zLocal: -26.8, y: 3.35, kind: 'jetpack' },
    });
  }

  // W15 [T3 / single_lane_gauntlet]: Peak Oncoming + High Barrier + Split-Gate Blitz (~10 coins)
  {
    const coins: CoinDef[] = [];
    addDiagonalCurveCoins(coins, 1, 0, -6.5, -14.5, COIN_GROUND_Y, 0.5);
    addLineCoins(coins, 0, -17.5, -23.5, 3.0, COIN_SLIDE_Y);
    addJumpArcCoins(coins, 0, -35.5);
    templates.push({
      id: 'w15_t3_blitz_gauntlet',
      baseId: 'w15_t3_blitz_gauntlet',
      mirrored: false,
      category: 'single_lane_gauntlet',
      tier: 3,
      district: 'hotel',
      length: 41,
      obstacles: [
        { lane: -1, zLocal: -11.0, kind: 'moving_jet_shuttle', lengthZ: 8.75 },
        { lane: 1, zLocal: -13.0, kind: 'jump_high_barrier', lengthZ: 1.4 },
        { lane: 0, zLocal: -20.5, kind: 'split_gate', lengthZ: 1.4 },
        { lane: 1, zLocal: -25.5, kind: 'vip_double_bus', lengthZ: 8.75 },
        { lane: 0, zLocal: -35.5, kind: 'jump_barricade', lengthZ: 1.3 },
      ],
      altSlots: [
        { obstacleIndex: 2, altKind: 'slide_arch' },
        { obstacleIndex: 4, altKind: 'split_gate' },
      ],
      coins,
      powerup: { lane: 0, zLocal: -29.0, y: 1.15, kind: 'multiplier' },
    });
  }

  // ==================== BREATHER COIN-CRUISE & MULTI-EXPRESS SHOWCASES ====================

  // W16 [T1 / coin_cruise]: Twin-coach open center gold boulevard breather (~14 coins)
  {
    const coins: CoinDef[] = [];
    addLineCoins(coins, 0, -5.0, -23.0, 3.0, COIN_GROUND_Y);
    addJumpArcCoins(coins, 0, -27.5);
    addLineCoins(coins, 1, -24.0, -33.0, 3.0, COIN_GROUND_Y);
    templates.push({
      id: 'w16_t1_boulevard_coin_cruise',
      baseId: 'w16_t1_boulevard_coin_cruise',
      mirrored: false,
      category: 'coin_cruise',
      tier: 1,
      district: 'hotel',
      length: 36,
      obstacles: [
        { lane: -1, zLocal: -10.0, kind: 'vip_double_bus', lengthZ: 8.75 },
        { lane: 1, zLocal: -11.0, kind: 'jet_shuttle', lengthZ: 8.75 },
        { lane: 0, zLocal: -27.5, kind: 'jump_barricade', lengthZ: 1.3 },
      ],
      altSlots: [{ obstacleIndex: 2, altKind: 'split_gate' }],
      coins,
      powerup: { lane: 0, zLocal: -32.5, y: 1.15, kind: 'magnet' },
    });
  }

  // W17 [T2 / single_lane_gauntlet]: Staggered center + side multi-express oncoming weave (~10 coins)
  {
    const coins: CoinDef[] = [];
    addJumpArcCoins(coins, -1, -11.5);
    addLineCoins(coins, -1, -17.5, -26.5, 3.0, COIN_GROUND_Y);
    addLineCoins(coins, -1, -29.0, -35.0, 3.0, COIN_SLIDE_Y);
    templates.push({
      id: 'w17_t2_express_flank_weave',
      baseId: 'w17_t2_express_flank_weave',
      mirrored: false,
      category: 'single_lane_gauntlet',
      tier: 2,
      district: 'club',
      length: 44,
      obstacles: [
        { lane: 0, zLocal: -10.5, kind: 'moving_double_bus', lengthZ: 8.75 },
        { lane: 1, zLocal: -25.0, kind: 'moving_jet_shuttle', lengthZ: 8.75 },
        { lane: -1, zLocal: -11.5, kind: 'jump_barricade', lengthZ: 1.3 },
        { lane: -1, zLocal: -30.5, kind: 'slide_arch', lengthZ: 1.5 },
      ],
      altSlots: [
        { obstacleIndex: 2, altKind: 'split_gate' },
        { obstacleIndex: 3, altKind: 'split_gate' },
      ],
      coins,
      powerup: { lane: -1, zLocal: -39.0, y: 1.15, kind: 'sneakers' },
    });
  }

  // W18 [T3 / coin_cruise]: High-tier VIP rooftop coin-cruise breather (~14 coins)
  {
    const coins: CoinDef[] = [];
    addRampClimbCoins(coins, 1, -2.5);
    addRoofJumpCoins(coins, 1, 1, -17.0, -22.0, 2.25);
    addLineCoins(coins, 1, -24.5, -30.5, 3.0, 2.25 + COIN_ROOF_OFFSET_Y);
    addLineCoins(coins, 0, -18.5, -24.5, 3.0, COIN_SLIDE_Y);
    templates.push({
      id: 'w18_t3_rooftop_coin_cruise',
      baseId: 'w18_t3_rooftop_coin_cruise',
      mirrored: false,
      category: 'coin_cruise',
      tier: 3,
      district: 'jet',
      length: 39,
      obstacles: [
        { lane: 1, zLocal: -2.5, kind: 'ramp_coach', lengthZ: 14.5 },
        { lane: 1, zLocal: -22.0, kind: 'vip_double_bus', lengthZ: 8.75 },
        { lane: 0, zLocal: -22.0, kind: 'slide_arch', lengthZ: 1.5 },
      ],
      altSlots: [{ obstacleIndex: 2, altKind: 'split_gate' }],
      coins,
      powerup: { lane: 1, zLocal: -28.0, y: 3.35, kind: 'jetpack' },
    });
  }

  // ==================== DEDICATED LONG-TUNNEL TRAIN SHOWCASE WAVES ====================

  // U01 [T2 / single_lane_gauntlet]: Undersea Express near-miss weave beside fast oncoming train
  {
    const coins: CoinDef[] = [];
    addJumpArcCoins(coins, -1, -11.5);
    addLineCoins(coins, -1, -17.5, -23.5, 3.0, COIN_GROUND_Y);
    addLineCoins(coins, 1, -26.5, -35.5, 3.0, COIN_SLIDE_Y);
    templates.push({
      id: 'u01_undersea_express_weave',
      baseId: 'u01_undersea_express_weave',
      mirrored: false,
      category: 'single_lane_gauntlet',
      tier: 2,
      district: 'undersea',
      allowedDistricts: ['undersea', 'tunnel'],
      length: 44,
      obstacles: [
        { lane: 0, zLocal: -10.5, kind: 'moving_metro_train_2car', lengthZ: 17.75 },
        { lane: -1, zLocal: -11.5, kind: 'jump_barricade', lengthZ: 1.3 },
        { lane: 1, zLocal: -31.0, kind: 'split_gate', lengthZ: 1.4 },
      ],
      altSlots: [{ obstacleIndex: 1, altKind: 'split_gate' }],
      coins,
      powerup: { lane: 1, zLocal: -38.5, y: 1.15, kind: 'magnet' },
    });
  }

  // U02 [T3 / single_lane_gauntlet]: Staggered Undersea twin oncoming trains with crisp center rhythm
  {
    const coins: CoinDef[] = [];
    addLineCoins(coins, 0, -4.5, -7.5, 3.0, COIN_GROUND_Y);
    addJumpArcCoins(coins, 0, -11.0);
    addLineCoins(coins, 0, -28.5, -34.5, 3.0, COIN_SLIDE_Y);
    templates.push({
      id: 'u02_undersea_twin_blitz',
      baseId: 'u02_undersea_twin_blitz',
      mirrored: false,
      category: 'single_lane_gauntlet',
      tier: 3,
      district: 'undersea',
      allowedDistricts: ['undersea', 'tunnel'],
      length: 48,
      obstacles: [
        { lane: -1, zLocal: -8.0, kind: 'moving_metro_train_2car', lengthZ: 17.75 },
        { lane: 0, zLocal: -11.0, kind: 'jump_barricade', lengthZ: 1.3 },
        { lane: 1, zLocal: -27.5, kind: 'moving_metro_train_2car', lengthZ: 17.75 },
        { lane: 0, zLocal: -31.0, kind: 'slide_arch', lengthZ: 1.5 },
      ],
      altSlots: [{ obstacleIndex: 3, altKind: 'split_gate' }],
      coins,
      powerup: { lane: 0, zLocal: -40.5, y: 1.15, kind: 'multiplier' },
    });
  }

  // M01 [T2 / rooftop_chain]: CST Metro multi-car parked train roof run beside oncoming train
  {
    const coins: CoinDef[] = [];
    addRampClimbCoins(coins, 1, -2.5);
    addLineCoins(coins, 1, -22.5, -28.5, 3.0, 2.25 + COIN_ROOF_OFFSET_Y);
    addLineCoins(coins, 1, -34.5, -43.5, 4.5, 2.25 + COIN_ROOF_OFFSET_Y);
    addLineCoins(coins, -1, -14.0, -23.0, 4.5, COIN_GROUND_Y);
    templates.push({
      id: 'm01_metro_multicar_roof',
      baseId: 'm01_metro_multicar_roof',
      mirrored: false,
      category: 'rooftop_chain',
      tier: 2,
      district: 'metro',
      allowedDistricts: ['metro'],
      length: 48,
      obstacles: [
        { lane: 1, zLocal: -2.5, kind: 'train_ramp', lengthZ: 14.5 },
        { lane: 1, zLocal: -21.5, kind: 'metro_train_3car', lengthZ: 26.9 },
        { lane: 0, zLocal: -20.0, kind: 'moving_metro_train_2car', lengthZ: 17.75 },
      ],
      coins,
      powerup: { lane: 1, zLocal: -43.5, y: 3.35, kind: 'sneakers' },
    });
  }

  // M02 [T2 / coin_cruise]: CST Metro cathedral coin breather flanked by twin parked metro cars
  {
    const coins: CoinDef[] = [];
    addLineCoins(coins, 0, -5.0, -23.0, 4.5, COIN_GROUND_Y);
    addLineCoins(coins, 0, -26.0, -32.0, 3.0, COIN_SLIDE_Y);
    templates.push({
      id: 'm02_metro_cathedral_run',
      baseId: 'm02_metro_cathedral_run',
      mirrored: false,
      category: 'coin_cruise',
      tier: 2,
      district: 'metro',
      allowedDistricts: ['metro'],
      length: 44,
      obstacles: [
        { lane: 1, zLocal: -9.5, kind: 'metro_train_2car', lengthZ: 17.75 },
        { lane: -1, zLocal: -18.5, kind: 'metro_train_2car', lengthZ: 17.75 },
        { lane: 0, zLocal: -28.5, kind: 'split_gate', lengthZ: 1.4 },
      ],
      altSlots: [{ obstacleIndex: 2, altKind: 'slide_arch' }],
      coins,
      powerup: { lane: 0, zLocal: -37.5, y: 1.15, kind: 'magnet' },
    });
  }

  // ==================== MULTI-CAR TUNNEL-ONLY TRAIN WAVES (NO OUTDOOR DISTRICTS) ====================

  // TR01 [T2 / rooftop_chain]: Articulated 2-car Mumbai Local roof run with rail ramp entry
  {
    const coins: CoinDef[] = [];
    addRampClimbCoins(coins, 1, -2.5);
    addLineCoins(coins, 1, -23.0, -37.0, 3.5, 2.25 + COIN_ROOF_OFFSET_Y);
    addJumpArcCoins(coins, 0, -14.0);
    templates.push({
      id: 'tr01_tunnel_parked_2car_roof',
      baseId: 'tr01_tunnel_parked_2car_roof',
      mirrored: false,
      category: 'rooftop_chain',
      tier: 2,
      district: 'tunnel',
      allowedDistricts: ['tunnel', 'undersea', 'metro'],
      length: 39,
      obstacles: [
        { lane: 1, zLocal: -2.5, kind: 'train_ramp', lengthZ: 14.5 },
        { lane: 1, zLocal: -21.5, kind: 'metro_train_2car', lengthZ: 17.75 },
        { lane: 0, zLocal: -14.0, kind: 'jump_barricade', lengthZ: 1.3 },
      ],
      altSlots: [{ obstacleIndex: 2, altKind: 'split_gate' }],
      coins,
      powerup: { lane: 1, zLocal: -32.0, y: 3.35, kind: 'magnet' },
    });
  }

  // TR02 [T2 / single_lane_gauntlet]: Oncoming 2-car express train weave with proportional tunnel speed
  {
    const coins: CoinDef[] = [];
    addJumpArcCoins(coins, -1, -12.0);
    addLineCoins(coins, -1, -18.0, -24.0, 3.0, COIN_GROUND_Y);
    addLineCoins(coins, 1, -28.0, -36.0, 4.0, COIN_SLIDE_Y);
    templates.push({
      id: 'tr02_undersea_express_2car_weave',
      baseId: 'tr02_undersea_express_2car_weave',
      mirrored: false,
      category: 'single_lane_gauntlet',
      tier: 2,
      district: 'undersea',
      allowedDistricts: ['undersea', 'tunnel'],
      length: 48,
      obstacles: [
        { lane: 0, zLocal: -10.5, kind: 'moving_metro_train_2car', lengthZ: 17.75 },
        { lane: -1, zLocal: -12.0, kind: 'jump_barricade', lengthZ: 1.3 },
        { lane: 1, zLocal: -32.0, kind: 'split_gate', lengthZ: 1.4 },
      ],
      altSlots: [{ obstacleIndex: 2, altKind: 'slide_arch' }],
      coins,
      powerup: { lane: 1, zLocal: -41.0, y: 1.15, kind: 'multiplier' },
    });
  }

  // TR03 [T3 / rooftop_chain]: 2-car to adjacent 3-car metro rooftop transfer parkour
  {
    const coins: CoinDef[] = [];
    addRampClimbCoins(coins, -1, -2.5);
    addLineCoins(coins, -1, -23.0, -35.0, 6.0, 2.25 + COIN_ROOF_OFFSET_Y);
    addLineCoins(coins, 0, -28.0, -46.0, 6.0, 2.25 + COIN_ROOF_OFFSET_Y);
    addLineCoins(coins, 1, -12.0, -20.0, 8.0, COIN_GROUND_Y);
    templates.push({
      id: 'tr03_metro_3car_express_parkour',
      baseId: 'tr03_metro_3car_express_parkour',
      mirrored: false,
      category: 'rooftop_chain',
      tier: 3,
      district: 'metro',
      allowedDistricts: ['metro', 'undersea'],
      length: 49,
      obstacles: [
        { lane: -1, zLocal: -2.5, kind: 'train_ramp', lengthZ: 14.5 },
        { lane: -1, zLocal: -21.5, kind: 'metro_train_2car', lengthZ: 17.75 },
        { lane: 0, zLocal: -23.0, kind: 'metro_train_3car', lengthZ: 26.9 },
      ],
      coins,
      powerup: { lane: 0, zLocal: -42.0, y: 3.35, kind: 'sneakers' },
    });
  }

  // TR04 [T2 / coin_cruise]: Iconic 5-car parked Mumbai Local cathedral sprint
  {
    const coins: CoinDef[] = [];
    addRampClimbCoins(coins, 1, -2.5);
    addLineCoins(coins, 1, -25.0, -61.0, 9.0, 2.25 + COIN_ROOF_OFFSET_Y);
    addLineCoins(coins, 0, -12.0, -24.0, 6.0, COIN_GROUND_Y);
    addLineCoins(coins, 0, -50.0, -54.0, 4.0, COIN_SLIDE_Y);
    templates.push({
      id: 'tr04_metro_5car_cathedral_sprint',
      baseId: 'tr04_metro_5car_cathedral_sprint',
      mirrored: false,
      category: 'coin_cruise',
      tier: 2,
      district: 'metro',
      allowedDistricts: ['metro'],
      length: 70,
      obstacles: [
        { lane: 1, zLocal: -2.5, kind: 'train_ramp', lengthZ: 14.5 },
        { lane: 1, zLocal: -21.5, kind: 'metro_train_5car', lengthZ: 45.2 },
        { lane: -1, zLocal: -24.0, kind: 'metro_train_2car', lengthZ: 17.75 },
        { lane: 0, zLocal: -52.0, kind: 'slide_arch', lengthZ: 1.5 },
      ],
      altSlots: [{ obstacleIndex: 3, altKind: 'split_gate' }],
      coins,
      powerup: { lane: 1, zLocal: -58.0, y: 3.35, kind: 'jetpack' },
    });
  }

  // TR05 [T3 / rooftop_chain]: Oncoming 2-car express beside parked 2-car train roof run
  {
    const coins: CoinDef[] = [];
    addRampClimbCoins(coins, -1, -2.5);
    addLineCoins(coins, -1, -23.0, -36.5, 4.5, 2.25 + COIN_ROOF_OFFSET_Y);
    addJumpArcCoins(coins, 1, -14.0);
    addLineCoins(coins, 1, -31.0, -37.0, 6.0, COIN_SLIDE_Y);
    templates.push({
      id: 'tr05_undersea_dual_express_leap',
      baseId: 'tr05_undersea_dual_express_leap',
      mirrored: false,
      category: 'rooftop_chain',
      tier: 3,
      district: 'undersea',
      allowedDistricts: ['undersea', 'metro'],
      length: 39,
      obstacles: [
        { lane: -1, zLocal: -2.5, kind: 'train_ramp', lengthZ: 14.5 },
        { lane: -1, zLocal: -21.5, kind: 'metro_train_2car', lengthZ: 17.75 },
        { lane: 0, zLocal: -18.5, kind: 'moving_metro_train_2car', lengthZ: 17.75 },
        { lane: 1, zLocal: -14.0, kind: 'jump_barricade', lengthZ: 1.3 },
        { lane: 1, zLocal: -34.0, kind: 'slide_arch', lengthZ: 1.5 },
      ],
      altSlots: [{ obstacleIndex: 4, altKind: 'split_gate' }],
      coins,
      powerup: { lane: -1, zLocal: -31.5, y: 3.35, kind: 'multiplier' },
    });
  }

  // TR06 [T2 / hurdle_slide_combo]: Tunnel twin parked 2-car slalom with jump-barricade -> slide-arch rhythm
  {
    const coins: CoinDef[] = [];
    addJumpArcCoins(coins, 0, -20.0);
    addLineCoins(coins, 0, -26.0, -32.0, 3.0, COIN_GROUND_Y);
    addLineCoins(coins, 0, -35.0, -41.0, 3.0, COIN_SLIDE_Y);
    templates.push({
      id: 'tr06_tunnel_twin_2car_rush',
      baseId: 'tr06_tunnel_twin_2car_rush',
      mirrored: false,
      category: 'hurdle_slide_combo',
      tier: 2,
      district: 'tunnel',
      allowedDistricts: ['tunnel', 'undersea'],
      length: 50,
      obstacles: [
        { lane: -1, zLocal: -11.0, kind: 'metro_train_2car', lengthZ: 17.75 },
        { lane: 1, zLocal: -25.0, kind: 'metro_train_2car', lengthZ: 17.75 },
        { lane: 0, zLocal: -20.0, kind: 'jump_barricade', lengthZ: 1.3 },
        { lane: 0, zLocal: -38.0, kind: 'slide_arch', lengthZ: 1.5 },
      ],
      altSlots: [{ obstacleIndex: 2, altKind: 'split_gate' }],
      coins,
      powerup: { lane: 0, zLocal: -45.5, y: 1.15, kind: 'magnet' },
    });
  }

  // TR07 [T3 / single_lane_gauntlet]: Undersea oncoming 3-car bullet weave flanked by track barriers
  {
    const coins: CoinDef[] = [];
    addJumpArcCoins(coins, -1, -14.0);
    addLineCoins(coins, -1, -20.0, -28.0, 4.0, COIN_GROUND_Y);
    addLineCoins(coins, 1, -30.0, -36.0, 3.0, COIN_SLIDE_Y);
    templates.push({
      id: 'tr07_undersea_3car_weave',
      baseId: 'tr07_undersea_3car_weave',
      mirrored: false,
      category: 'single_lane_gauntlet',
      tier: 3,
      district: 'undersea',
      allowedDistricts: ['undersea', 'metro'],
      length: 50,
      obstacles: [
        { lane: 0, zLocal: -9.5, kind: 'moving_metro_train_3car', lengthZ: 26.9 },
        { lane: -1, zLocal: -14.0, kind: 'jump_barricade', lengthZ: 1.3 },
        { lane: 1, zLocal: -33.0, kind: 'slide_arch', lengthZ: 1.5 },
      ],
      altSlots: [{ obstacleIndex: 2, altKind: 'split_gate' }],
      coins,
      powerup: { lane: 1, zLocal: -42.5, y: 1.15, kind: 'multiplier' },
    });
  }

  // TR08 [T2 / ramp_to_bus]: Rail ramp to 2-car roof flanked by parallel 2-car metro & center hurdle
  {
    const coins: CoinDef[] = [];
    addRampClimbCoins(coins, 1, -2.5);
    addLineCoins(coins, 1, -23.0, -35.0, 4.0, 2.25 + COIN_ROOF_OFFSET_Y);
    addJumpArcCoins(coins, 0, -18.0);
    addLineCoins(coins, 0, -24.0, -32.0, 4.0, COIN_GROUND_Y);
    templates.push({
      id: 'tr08_metro_parallel_roof_run',
      baseId: 'tr08_metro_parallel_roof_run',
      mirrored: false,
      category: 'ramp_to_bus',
      tier: 2,
      district: 'metro',
      allowedDistricts: ['metro', 'tunnel'],
      length: 44,
      obstacles: [
        { lane: 1, zLocal: -2.5, kind: 'train_ramp', lengthZ: 14.5 },
        { lane: 1, zLocal: -21.5, kind: 'metro_train_2car', lengthZ: 17.75 },
        { lane: 0, zLocal: -18.0, kind: 'jump_barricade', lengthZ: 1.3 },
        { lane: -1, zLocal: -22.0, kind: 'metro_train_2car', lengthZ: 17.75 },
      ],
      altSlots: [{ obstacleIndex: 2, altKind: 'split_gate' }],
      coins,
      powerup: { lane: 1, zLocal: -31.0, y: 3.35, kind: 'sneakers' },
    });
  }

  // TR09 [T3 / rooftop_chain]: Tunnel rail ramp -> 3-car express roof run beside oncoming 2-car train
  {
    const coins: CoinDef[] = [];
    addRampClimbCoins(coins, -1, -2.5);
    addLineCoins(coins, -1, -23.5, -43.5, 5.0, 2.25 + COIN_ROOF_OFFSET_Y);
    addLineCoins(coins, 0, -14.0, -26.0, 4.0, COIN_GROUND_Y);
    templates.push({
      id: 'tr09_tunnel_3car_ramp_blitz',
      baseId: 'tr09_tunnel_3car_ramp_blitz',
      mirrored: false,
      category: 'rooftop_chain',
      tier: 3,
      district: 'tunnel',
      allowedDistricts: ['tunnel', 'undersea', 'metro'],
      length: 48,
      obstacles: [
        { lane: -1, zLocal: -2.5, kind: 'train_ramp', lengthZ: 14.5 },
        { lane: -1, zLocal: -21.5, kind: 'metro_train_3car', lengthZ: 26.9 },
        { lane: 1, zLocal: -14.0, kind: 'moving_metro_train_2car', lengthZ: 17.75 },
        { lane: 0, zLocal: -32.0, kind: 'split_gate', lengthZ: 1.4 },
      ],
      altSlots: [{ obstacleIndex: 3, altKind: 'slide_arch' }],
      coins,
      powerup: { lane: -1, zLocal: -39.0, y: 3.35, kind: 'jetpack' },
    });
  }

  // ==================== PHASE 5D: OUTDOOR BUS CORRIDOR WEAVES & CRUISE ====================

  // V01 [T1 / single_lane_gauntlet]: 1-lane VIP bus corridor with short red-and-white jump barrier
  {
    const coins: CoinDef[] = [];
    addLineCoins(coins, 0, -10.0, -28.0, 4.5, COIN_GROUND_Y);
    addJumpArcCoins(coins, 0, -32.0);
    templates.push({
      id: 'v01_vip_palace_corridor_1lane',
      baseId: 'v01_vip_palace_corridor_1lane',
      mirrored: false,
      category: 'single_lane_gauntlet',
      tier: 1,
      district: 'mansion',
      allowedDistricts: ['mansion', 'mall', 'hotel'],
      length: 40,
      obstacles: [
        { lane: -1, zLocal: -10.0, kind: 'vip_double_bus', lengthZ: 8.75 },
        { lane: 1, zLocal: -10.0, kind: 'jet_shuttle', lengthZ: 8.75 },
        { lane: 0, zLocal: -32.0, kind: 'jump_barricade', lengthZ: 1.3 },
      ],
      altSlots: [{ obstacleIndex: 2, altKind: 'luggage_cart' }],
      coins,
    });
  }

  // V02 [T1 / hurdle_slide_combo]: Overturned luggage cart + red-white barricade forgiving weave
  {
    const coins: CoinDef[] = [];
    addJumpArcCoins(coins, -1, -12.0);
    addLineCoins(coins, 0, -17.0, -20.0, 3.0, COIN_GROUND_Y);
    addJumpArcCoins(coins, 0, -24.0);
    addJumpArcCoins(coins, 1, -30.0);
    templates.push({
      id: 'v02_bazaar_luggage_weave',
      baseId: 'v02_bazaar_luggage_weave',
      mirrored: false,
      category: 'hurdle_slide_combo',
      tier: 1,
      district: 'mall',
      allowedDistricts: ['mansion', 'mall', 'hotel'],
      length: 38,
      obstacles: [
        { lane: -1, zLocal: -12.0, kind: 'luggage_cart', lengthZ: 1.6 },
        { lane: 1, zLocal: -12.0, kind: 'jump_barricade', lengthZ: 1.3 },
        { lane: 0, zLocal: -24.0, kind: 'jump_barricade', lengthZ: 1.3 },
        { lane: 1, zLocal: -30.0, kind: 'luggage_cart', lengthZ: 1.6 },
      ],
      altSlots: [
        { obstacleIndex: 0, altKind: 'jump_barricade' },
        { obstacleIndex: 3, altKind: 'jump_barricade' },
      ],
      coins,
    });
  }

  // V03 [T2 / single_lane_gauntlet]: Staggered dual-bus outdoor corridor shifting cleanly across lanes
  {
    const coins: CoinDef[] = [];
    addJumpArcCoins(coins, -1, -12.0);
    addLineCoins(coins, 0, -22.0, -30.0, 4.0, COIN_SLIDE_Y);
    addJumpArcCoins(coins, 1, -40.0);
    templates.push({
      id: 'v03_hoarding_dual_corridor_weave',
      baseId: 'v03_hoarding_dual_corridor_weave',
      mirrored: false,
      category: 'single_lane_gauntlet',
      tier: 2,
      district: 'club',
      allowedDistricts: ['mall', 'club', 'hotel'],
      length: 48,
      obstacles: [
        { lane: 1, zLocal: -9.5, kind: 'vault_coach', lengthZ: 8.75 },
        { lane: -1, zLocal: -12.0, kind: 'luggage_cart', lengthZ: 1.6 },
        { lane: -1, zLocal: -30.0, kind: 'vip_double_bus', lengthZ: 8.75 },
        { lane: 0, zLocal: -32.0, kind: 'split_gate', lengthZ: 1.4 },
        { lane: 1, zLocal: -40.0, kind: 'jump_barricade', lengthZ: 1.3 },
      ],
      altSlots: [
        { obstacleIndex: 1, altKind: 'jump_barricade' },
        { obstacleIndex: 3, altKind: 'slide_arch' },
      ],
      coins,
      powerup: { lane: 1, zLocal: -30.0, y: 1.15, kind: 'magnet' },
    });
  }

  // V04 [T2 / ramp_to_bus]: Elevated Sea-Link Bridge vista bus vault
  {
    const coins: CoinDef[] = [];
    addRampClimbCoins(coins, 1, -2.5);
    addLineCoins(coins, 1, -22.5, -31.5, 4.5, 2.25 + COIN_ROOF_OFFSET_Y);
    addJumpArcCoins(coins, -1, -14.0);
    templates.push({
      id: 'v04_sealink_hotel_vista',
      baseId: 'v04_sealink_hotel_vista',
      mirrored: false,
      category: 'ramp_to_bus',
      tier: 2,
      district: 'hotel',
      allowedDistricts: ['hotel', 'jet'],
      length: 44,
      obstacles: [
        { lane: 1, zLocal: -2.5, kind: 'ramp_coach', lengthZ: 14.5 },
        { lane: 1, zLocal: -22.0, kind: 'vault_coach', lengthZ: 8.75 },
        { lane: -1, zLocal: -14.0, kind: 'jump_barricade', lengthZ: 1.3 },
        { lane: 0, zLocal: -18.5, kind: 'jet_shuttle', lengthZ: 8.75 },
      ],
      altSlots: [{ obstacleIndex: 2, altKind: 'luggage_cart' }],
      coins,
      powerup: { lane: 1, zLocal: -27.5, y: 3.35, kind: 'sneakers' },
    });
  }

  // V05 [T3 / single_lane_gauntlet]: Intense twin-bus club corridor + express coach weave
  {
    const coins: CoinDef[] = [];
    addLineCoins(coins, 1, -12.0, -24.0, 4.0, COIN_GROUND_Y);
    addJumpArcCoins(coins, 1, -30.0);
    addLineCoins(coins, -1, -30.0, -38.0, 4.0, COIN_SLIDE_Y);
    templates.push({
      id: 'v05_club_palace_corridor_blitz',
      baseId: 'v05_club_palace_corridor_blitz',
      mirrored: false,
      category: 'single_lane_gauntlet',
      tier: 3,
      district: 'club',
      allowedDistricts: ['club', 'hotel', 'jet'],
      length: 48,
      obstacles: [
        { lane: 0, zLocal: -10.5, kind: 'moving_double_bus', lengthZ: 8.75 },
        { lane: -1, zLocal: -11.0, kind: 'vault_coach', lengthZ: 8.75 },
        { lane: 1, zLocal: -30.0, kind: 'luggage_cart', lengthZ: 1.6 },
        { lane: -1, zLocal: -34.0, kind: 'slide_arch', lengthZ: 1.5 },
      ],
      altSlots: [
        { obstacleIndex: 2, altKind: 'jump_barricade' },
        { obstacleIndex: 3, altKind: 'split_gate' },
      ],
      coins,
      powerup: { lane: 0, zLocal: -39.0, y: 1.15, kind: 'multiplier' },
    });
  }

  // V06 [T1 / coin_cruise]: Relaxed royal boulevard breather (guaranteed after intense Tier-3 weaves)
  {
    const coins: CoinDef[] = [];
    addLineCoins(coins, -1, -9.0, -29.0, 5.0, COIN_GROUND_Y);
    addLineCoins(coins, 0, -10.0, -30.0, 5.0, COIN_GROUND_Y);
    addLineCoins(coins, 1, -11.0, -31.0, 5.0, COIN_GROUND_Y);
    templates.push({
      id: 'v06_royal_boulevard_cruise',
      baseId: 'v06_royal_boulevard_cruise',
      mirrored: false,
      category: 'coin_cruise',
      tier: 1,
      district: 'hotel',
      allowedDistricts: ['mansion', 'mall', 'club', 'hotel', 'jet'],
      length: 38,
      obstacles: [
        { lane: -1, zLocal: -21.0, kind: 'jump_barricade', lengthZ: 1.3 },
        { lane: 1, zLocal: -22.8, kind: 'luggage_cart', lengthZ: 1.6 },
      ],
      altSlots: [
        { obstacleIndex: 0, altKind: 'luggage_cart' },
        { obstacleIndex: 1, altKind: 'jump_barricade' },
      ],
      coins,
      powerup: { lane: 0, zLocal: -34.0, y: 1.15, kind: 'magnet' },
    });
  }

  return templates;
}
