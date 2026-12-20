export interface OutfitPalette {
  id: string;
  name: string;
  tagline: string;
  costCoins: number;
  costKeys: number;
  swatchPrimary: string;
  swatchAccent: string;
  swatchTrim: string;
  /** RGB tint multipliers applied over sheru.glb materials (ready to swap for dedicated GLBs later). */
  bodyTint: string;
  accentTint: string;
  emissiveTint: string;
  emissiveIntensity: number;
  metalnessBoost: number;
  roughnessScale: number;
}

export const OUTFITS: readonly OutfitPalette[] = [
  {
    id: 'juhu_gold',
    name: 'Juhu Gold Classic',
    tagline: 'Signature Mumbai billionaire streetwear',
    costCoins: 0,
    costKeys: 0,
    swatchPrimary: '#f6c445',
    swatchAccent: '#1c1528',
    swatchTrim: '#fff3b0',
    bodyTint: '#ffffff',
    accentTint: '#ffd86b',
    emissiveTint: '#000000',
    emissiveIntensity: 0,
    metalnessBoost: 0,
    roughnessScale: 1,
  },
  {
    id: 'marine_royal',
    name: 'Marine Drive Royal',
    tagline: 'Midnight sapphire blazer & brass trim',
    costCoins: 1200,
    costKeys: 0,
    swatchPrimary: '#1d4f91',
    swatchAccent: '#ffd24c',
    swatchTrim: '#8cf2ff',
    bodyTint: '#a8cbff',
    accentTint: '#64b5ff',
    emissiveTint: '#0e2854',
    emissiveIntensity: 0.14,
    metalnessBoost: 0.12,
    roughnessScale: 0.88,
  },
  {
    id: 'colaba_emerald',
    name: 'Colaba Emerald',
    tagline: 'Heritage jade velvet & pearl chains',
    costCoins: 2500,
    costKeys: 3,
    swatchPrimary: '#0f7a53',
    swatchAccent: '#f5e6c8',
    swatchTrim: '#63f0b6',
    bodyTint: '#9ef2cc',
    accentTint: '#25d490',
    emissiveTint: '#083b28',
    emissiveIntensity: 0.16,
    metalnessBoost: 0.18,
    roughnessScale: 0.84,
  },
  {
    id: 'malabar_maharaja',
    name: 'Malabar 24K Maharaja',
    tagline: 'Obsidian gold armor & diamond aura',
    costCoins: 4500,
    costKeys: 6,
    swatchPrimary: '#24182e',
    swatchAccent: '#ffcf48',
    swatchTrim: '#ff70c8',
    bodyTint: '#ffe3a3',
    accentTint: '#ffba2e',
    emissiveTint: '#593300',
    emissiveIntensity: 0.22,
    metalnessBoost: 0.28,
    roughnessScale: 0.72,
  },
];

export function getOutfitById(id: string): OutfitPalette {
  return OUTFITS.find((o) => o.id === id) ?? OUTFITS[0];
}

export const MISSION_SKIP_COST = 200;
export const MEGA_HEADSTART_COST = 650;
export const MEGA_HEADSTART_FLIGHT_METERS = 450;
export const MAHARAJA_CRATE_COST = 1200;

export interface DailyStreakReward {
  day: number;
  coins: number;
  keys: number;
  hoverboards: number;
  headstarts: number;
  megaHeadstarts: number;
  crates: number;
  label: string;
}

export const DAILY_STREAK_REWARDS: readonly DailyStreakReward[] = [
  { day: 1, coins: 200, keys: 0, hoverboards: 0, headstarts: 0, megaHeadstarts: 0, crates: 0, label: '200 ₹' },
  { day: 2, coins: 0, keys: 0, hoverboards: 2, headstarts: 0, megaHeadstarts: 0, crates: 0, label: '2 Boards' },
  { day: 3, coins: 450, keys: 0, hoverboards: 0, headstarts: 0, megaHeadstarts: 0, crates: 0, label: '450 ₹' },
  { day: 4, coins: 0, keys: 2, hoverboards: 0, headstarts: 0, megaHeadstarts: 0, crates: 0, label: '2 Keys' },
  { day: 5, coins: 0, keys: 0, hoverboards: 0, headstarts: 1, megaHeadstarts: 0, crates: 0, label: 'Headstart' },
  { day: 6, coins: 800, keys: 1, hoverboards: 2, headstarts: 0, megaHeadstarts: 0, crates: 0, label: '800 ₹ + Key' },
  { day: 7, coins: 1200, keys: 2, hoverboards: 0, headstarts: 0, megaHeadstarts: 1, crates: 1, label: 'Super Crate' },
];

export interface DailyStreakState {
  count: number; // 0..7 claimed days in current cycle
  lastClaimDateKey: string; // YYYY-MM-DD or ''
  bestStreak: number;
}

export function defaultDailyStreakState(): DailyStreakState {
  return { count: 0, lastClaimDateKey: '', bestStreak: 0 };
}

export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseDateKeyUtcMs(dateKey: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return Date.UTC(y, mo - 1, d);
}

export function diffDateKeysDays(fromKey: string, toKey: string): number | null {
  const a = parseDateKeyUtcMs(fromKey);
  const b = parseDateKeyUtcMs(toKey);
  if (a === null || b === null) return null;
  return Math.round((b - a) / 86_400_000);
}

export function evaluateDailyLoginState(
  state: DailyStreakState,
  todayKey: string = getLocalDateKey(),
): {
  canClaim: boolean;
  nextDay: number; // 1..7
  displayStreak: number; // 0..7
  resetOccurred: boolean;
  reward: DailyStreakReward;
} {
  if (!state.lastClaimDateKey) {
    return {
      canClaim: true,
      nextDay: 1,
      displayStreak: 0,
      resetOccurred: false,
      reward: DAILY_STREAK_REWARDS[0],
    };
  }
  const diff = diffDateKeysDays(state.lastClaimDateKey, todayKey);
  if (diff === 0) {
    const clamped = Math.max(1, Math.min(7, state.count));
    return {
      canClaim: false,
      nextDay: clamped < 7 ? clamped + 1 : 1,
      displayStreak: clamped,
      resetOccurred: false,
      reward: DAILY_STREAK_REWARDS[clamped - 1] ?? DAILY_STREAK_REWARDS[0],
    };
  }
  if (diff === 1) {
    const nextDay = state.count >= 7 ? 1 : Math.max(1, state.count + 1);
    return {
      canClaim: true,
      nextDay,
      displayStreak: state.count >= 7 ? 0 : state.count,
      resetOccurred: false,
      reward: DAILY_STREAK_REWARDS[nextDay - 1] ?? DAILY_STREAK_REWARDS[0],
    };
  }
  // Safe reset when a day is missed (or clock rolled backward)
  return {
    canClaim: true,
    nextDay: 1,
    displayStreak: 0,
    resetOccurred: diff !== null && diff > 1,
    reward: DAILY_STREAK_REWARDS[0],
  };
}

export function getIsoWeekKey(date: Date = new Date()): string {
  const utc = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export interface WeeklyTokenMilestone {
  tier: number;
  target: number;
  coins: number;
  keys: number;
  hoverboards: number;
  crates: number;
  label: string;
}

export const WEEKLY_TOKEN_MILESTONES: readonly WeeklyTokenMilestone[] = [
  { tier: 0, target: 5, coins: 300, keys: 0, hoverboards: 1, crates: 0, label: '300 ₹ + Board' },
  { tier: 1, target: 12, coins: 600, keys: 1, hoverboards: 0, crates: 0, label: '600 ₹ + Key' },
  { tier: 2, target: 22, coins: 1000, keys: 2, hoverboards: 2, crates: 0, label: '1,000 ₹ + 2 Keys' },
  { tier: 3, target: 35, coins: 1500, keys: 3, hoverboards: 0, crates: 1, label: 'Maharaja Crate' },
];

export interface WeeklyTokenState {
  weekKey: string;
  tokens: number;
  claimedTiers: number[];
}

export function defaultWeeklyTokenState(weekKey: string = getIsoWeekKey()): WeeklyTokenState {
  return { weekKey, tokens: 0, claimedTiers: [] };
}

export function normalizeWeeklyTokenState(
  state: WeeklyTokenState,
  currentWeekKey: string = getIsoWeekKey(),
): WeeklyTokenState {
  if (state.weekKey !== currentWeekKey) {
    return { weekKey: currentWeekKey, tokens: 0, claimedTiers: [] };
  }
  return state;
}

export const WEEKLY_TOKEN_SPAWN_MIN_DISTANCE_M = 85;
export const WEEKLY_TOKEN_SPAWN_COOLDOWN_WAVES = 4;

export function shouldSpawnWeeklyToken(
  wavesSinceToken: number,
  distanceMeters: number,
  jetpackActive: boolean,
  hasWordLetterOnChunk: boolean,
): boolean {
  return (
    !jetpackActive &&
    !hasWordLetterOnChunk &&
    distanceMeters >= WEEKLY_TOKEN_SPAWN_MIN_DISTANCE_M &&
    wavesSinceToken >= WEEKLY_TOKEN_SPAWN_COOLDOWN_WAVES
  );
}
