export type WeekendMutatorId =
  | 'none'
  | 'floor_is_lava'
  | 'turbo_surge'
  | 'coinless_sprint'
  | 'no_board_pure';

export interface WeekendMutatorDef {
  id: WeekendMutatorId;
  label: string;
  badge: string;
  description: string;
  speedMult: number;
  scoreMult: number;
  bonusCoinsOnFinish: number;
  disableHoverboards: boolean;
  hideCoins: boolean;
  floorIsLava: boolean;
}

export const WEEKEND_MUTATORS: readonly WeekendMutatorDef[] = [
  {
    id: 'none',
    label: 'Classic Chase',
    badge: 'STANDARD',
    description: 'Standard forgiving Mumbai luxury run.',
    speedMult: 1.0,
    scoreMult: 1.0,
    bonusCoinsOnFinish: 0,
    disableHoverboards: false,
    hideCoins: false,
    floorIsLava: false,
  },
  {
    id: 'floor_is_lava',
    label: 'Floor Is Lava',
    badge: 'LAVA +1.5×',
    description: 'Ride bus rooftops & ramps to beat the heat bonus!',
    speedMult: 1.02,
    scoreMult: 1.5,
    bonusCoinsOnFinish: 120,
    disableHoverboards: false,
    hideCoins: false,
    floorIsLava: true,
  },
  {
    id: 'turbo_surge',
    label: 'Turbo Surge',
    badge: 'TURBO +1.6×',
    description: 'Fast boulevard pace right out of the gates.',
    speedMult: 1.24,
    scoreMult: 1.6,
    bonusCoinsOnFinish: 150,
    disableHoverboards: false,
    hideCoins: false,
    floorIsLava: false,
  },
  {
    id: 'coinless_sprint',
    label: 'Coinless Sprint',
    badge: 'PURE +1.4×',
    description: 'No coin clutter — earn a crisp survival payout.',
    speedMult: 1.06,
    scoreMult: 1.4,
    bonusCoinsOnFinish: 180,
    disableHoverboards: false,
    hideCoins: true,
    floorIsLava: false,
  },
  {
    id: 'no_board_pure',
    label: 'Pure Skill Run',
    badge: 'NO BOARD +1.5×',
    description: 'Hoverboards locked for classic dodging mastery.',
    speedMult: 1.05,
    scoreMult: 1.5,
    bonusCoinsOnFinish: 160,
    disableHoverboards: true,
    hideCoins: false,
    floorIsLava: false,
  },
];

export function getMutatorById(id: string | null | undefined): WeekendMutatorDef {
  return WEEKEND_MUTATORS.find((m) => m.id === id) ?? WEEKEND_MUTATORS[0];
}

export function normalizeMutatorId(value: unknown): WeekendMutatorId {
  const found = WEEKEND_MUTATORS.find((m) => m.id === value);
  return found ? found.id : 'none';
}

export function expLerpAlpha(dt: number, rate: number): number {
  const safeDt = Math.max(0, dt);
  const safeRate = Math.max(0, rate);
  return 1 - Math.exp(-safeDt * safeRate);
}

/** Tracks Floor Is Lava gentle rooftop-streak bonus without harsh instant-death traps. */
export interface LavaBonusState {
  groundExposureSec: number;
  elevatedStreakSec: number;
  heatRatio: number; // 0 = cool / safe, 1 = overheated (triggers soft stumble warning)
  stumbleReady: boolean;
}

export const LAVA_GROUND_WARN_SEC = 5.5;

export function createLavaBonusState(): LavaBonusState {
  return {
    groundExposureSec: 0,
    elevatedStreakSec: 0,
    heatRatio: 0,
    stumbleReady: false,
  };
}

export function updateLavaBonusState(
  state: LavaBonusState,
  dt: number,
  playerY: number,
  graceActive: boolean,
): LavaBonusState {
  const safeDt = Math.max(0, dt);
  const elevated = playerY >= 0.45;
  if (elevated || graceActive) {
    return {
      groundExposureSec: Math.max(0, state.groundExposureSec - safeDt * 2.4),
      elevatedStreakSec: state.elevatedStreakSec + (elevated ? safeDt : 0),
      heatRatio: Math.max(0, Math.min(1, Math.max(0, state.groundExposureSec - safeDt * 2.4) / LAVA_GROUND_WARN_SEC)),
      stumbleReady: false,
    };
  }
  const nextExposure = state.groundExposureSec + safeDt;
  const hitThreshold = nextExposure >= LAVA_GROUND_WARN_SEC;
  return {
    groundExposureSec: hitThreshold ? 0 : nextExposure,
    elevatedStreakSec: 0,
    heatRatio: hitThreshold ? 0 : Math.min(1, nextExposure / LAVA_GROUND_WARN_SEC),
    stumbleReady: hitThreshold,
  };
}

/** Friendly 1v1 AI Billionaire Rival Ghost for parallel-lane timed sprint races. */
export type BotRaceOutcome = 'racing' | 'won' | 'lost';

export interface BotRivalState {
  enabled: boolean;
  targetDistanceM: number;
  rivalDistanceM: number;
  rivalLane: -1 | 0 | 1;
  relativeZ: number; // negative = ahead of Sheru, positive = behind Sheru
  laneSwitchTimer: number;
  outcome: BotRaceOutcome;
  bonusCoinsAwarded: boolean;
  name: string;
}

export const BOT_RACE_TARGET_M = 400;
export const BOT_RACE_WIN_COINS = 250;
export const BOT_RACE_PARTICIPATION_COINS = 60;

export function createBotRivalState(
  enabled: boolean,
  targetDistanceM = BOT_RACE_TARGET_M,
): BotRivalState {
  return {
    enabled,
    targetDistanceM: Math.max(100, targetDistanceM),
    rivalDistanceM: 4, // playful slight head start off the line
    rivalLane: 1,
    relativeZ: -4,
    laneSwitchTimer: 2.2,
    outcome: 'racing',
    bonusCoinsAwarded: false,
    name: 'RAJA BLING',
  };
}

export function pickRivalLane(playerLane: number, seed: number): -1 | 0 | 1 {
  const options: Array<-1 | 0 | 1> = ([-1, 0, 1] as const).filter((l) => l !== playerLane);
  if (options.length === 0) return 0;
  return options[Math.abs(Math.floor(seed)) % options.length];
}

export function computeBotRaceBonusCoins(outcome: BotRaceOutcome): number {
  if (outcome === 'won') return BOT_RACE_WIN_COINS;
  if (outcome === 'lost') return BOT_RACE_PARTICIPATION_COINS;
  return 0;
}

export function updateBotRival(
  state: BotRivalState,
  dt: number,
  playerSpeed: number,
  playerDistanceM: number,
  playerLane: number,
): BotRivalState {
  if (!state.enabled) return state;
  const safeDt = Math.max(0, dt);

  // Rubber-band gently so the sprint always feels dramatic and winnable
  const gapToPlayer = state.rivalDistanceM - playerDistanceM;
  const rubberBand = gapToPlayer > 14 ? 0.90 : gapToPlayer < -14 ? 1.07 : 0.985;
  const rivalSpeed = Math.max(10, playerSpeed * rubberBand);
  const nextDist = state.rivalDistanceM + rivalSpeed * safeDt;

  let nextTimer = state.laneSwitchTimer - safeDt;
  let nextLane = state.rivalLane;
  if (nextTimer <= 0 || nextLane === playerLane) {
    nextLane = pickRivalLane(playerLane, Math.floor(nextDist * 0.37));
    nextTimer = 2.4 + ((Math.floor(nextDist) % 5) * 0.35);
  }

  let nextOutcome = state.outcome;
  if (nextOutcome === 'racing') {
    if (playerDistanceM >= state.targetDistanceM) {
      nextOutcome = 'won';
    } else if (nextDist >= state.targetDistanceM) {
      nextOutcome = 'lost';
    }
  }

  const relativeZ = Math.max(-28, Math.min(18, -(nextDist - playerDistanceM)));
  return {
    ...state,
    rivalDistanceM: nextDist,
    rivalLane: nextLane,
    laneSwitchTimer: nextTimer,
    relativeZ,
    outcome: nextOutcome,
  };
}

/** Mutator finish reward helper (scales smoothly with distance). */
export function computeMutatorBonusCoins(
  mutatorId: WeekendMutatorId,
  distanceM: number,
): number {
  const def = getMutatorById(mutatorId);
  if (def.bonusCoinsOnFinish <= 0 || distanceM < 120) return 0;
  const scale = Math.min(2, distanceM / 400);
  return Math.round(def.bonusCoinsOnFinish * Math.max(0.5, scale));
}
