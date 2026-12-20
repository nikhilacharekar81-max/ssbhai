export type UpgradeablePowerup = 'magnet' | 'multiplier' | 'jetpack' | 'sneakers';

export interface PowerupUpgradeSpec {
  id: UpgradeablePowerup;
  name: string;
  tagline: string;
  durationsSec: readonly number[];
  upgradeCosts: readonly number[];
}

export const MAX_UPGRADE_TIER = 6; // Tiers 0..6 (7 total levels)

export const POWERUP_UPGRADES: Record<UpgradeablePowerup, PowerupUpgradeSpec> = {
  jetpack: {
    id: 'jetpack',
    name: '24K Jetpack',
    tagline: 'Soar above traffic & sweep sky gold',
    durationsSec: [8.0, 9.2, 10.5, 11.8, 13.2, 14.6, 16.0],
    upgradeCosts: [250, 600, 1200, 2400, 4500, 8000],
  },
  sneakers: {
    id: 'sneakers',
    name: 'Gold Sneakers',
    tagline: 'Vault high barriers & double-bus roofs',
    durationsSec: [10.0, 11.5, 13.0, 14.5, 16.0, 17.5, 19.0],
    upgradeCosts: [250, 600, 1200, 2400, 4500, 8000],
  },
  magnet: {
    id: 'magnet',
    name: 'GHOP Magnet',
    tagline: 'Pull coins across all 3 boulevard lanes',
    durationsSec: [10.0, 11.5, 13.0, 14.5, 16.0, 17.5, 19.0],
    upgradeCosts: [250, 600, 1200, 2400, 4500, 8000],
  },
  multiplier: {
    id: 'multiplier',
    name: '2× Billionaire',
    tagline: 'Double net worth & coin value',
    durationsSec: [12.0, 13.5, 15.0, 16.5, 18.0, 19.5, 21.0],
    upgradeCosts: [250, 600, 1200, 2400, 4500, 8000],
  },
};

export const HEADSTART_COST = 350;
export const SCORE_BOOSTER_COST = 400;
export const VELVET_CRATE_COST = 300;
export const HEADSTART_FLIGHT_METERS = 220;
export const SCORE_BOOSTER_STEP = 5;
export const MAX_SCORE_BOOSTERS_PER_RUN = 3;

export function getPowerupDuration(kind: UpgradeablePowerup, level: number): number {
  const spec = POWERUP_UPGRADES[kind];
  const idx = Math.max(0, Math.min(MAX_UPGRADE_TIER, Math.floor(level)));
  return spec.durationsSec[idx] ?? spec.durationsSec[0];
}

export function getNextUpgradeCost(kind: UpgradeablePowerup, level: number): number | null {
  const spec = POWERUP_UPGRADES[kind];
  const idx = Math.max(0, Math.floor(level));
  if (idx >= MAX_UPGRADE_TIER) return null;
  return spec.upgradeCosts[idx] ?? null;
}

export const COIN_REVIVE_COSTS: readonly number[] = [100, 250, 500];

export function getKeyReviveCost(keyRevivesUsedInRun: number): number {
  return Math.max(1, Math.pow(2, Math.max(0, Math.floor(keyRevivesUsedInRun))));
}

export function getCoinReviveCost(coinRevivesUsedInRun: number): number {
  const idx = Math.max(0, Math.floor(coinRevivesUsedInRun));
  return COIN_REVIVE_COSTS[Math.min(COIN_REVIVE_COSTS.length - 1, idx)] ?? 500;
}

export interface LifetimeStats {
  totalDistance: number;
  totalCoins: number;
  totalRuns: number;
  bestScore: number;
  totalNearMisses: number;
  totalWordHunts: number;
  totalPowerups: number;
  totalHoverboardsUsed: number;
  totalActions: number;
  missionSetsCompleted: number;
  cratesOpened: number;
  keysCollected: number;
  trainsVaulted: number;
  archesSlid: number;
  rooftopLandings: number;
  boardsBroken: number;
  maxCoinStreak: number;
  outfitsUnlocked: number;
  zeroStumble1000mRuns: number;
  tokensCollected: number;
  missionsSkipped: number;
  dailyStreakBest: number;
  headstartsUsed: number;
  megaHeadstartsUsed: number;
  minorPropsClipped: number;
  tunnelsCleared: number;
}

export function defaultLifetimeStats(): LifetimeStats {
  return {
    totalDistance: 0,
    totalCoins: 0,
    totalRuns: 0,
    bestScore: 0,
    totalNearMisses: 0,
    totalWordHunts: 0,
    totalPowerups: 0,
    totalHoverboardsUsed: 0,
    totalActions: 0,
    missionSetsCompleted: 0,
    cratesOpened: 0,
    keysCollected: 0,
    trainsVaulted: 0,
    archesSlid: 0,
    rooftopLandings: 0,
    boardsBroken: 0,
    maxCoinStreak: 0,
    outfitsUnlocked: 1,
    zeroStumble1000mRuns: 0,
    tokensCollected: 0,
    missionsSkipped: 0,
    dailyStreakBest: 0,
    headstartsUsed: 0,
    megaHeadstartsUsed: 0,
    minorPropsClipped: 0,
    tunnelsCleared: 0,
  };
}

export type AchievementStatKey = keyof LifetimeStats;

export interface AchievementDef {
  id: string;
  title: string;
  description: string;
  statKey: AchievementStatKey;
  target: number;
  rewardCoins: number;
  rewardKeys: number;
}

export interface AchievementStatus extends AchievementDef {
  progress: number;
  unlocked: boolean;
}

export const ACHIEVEMENTS: readonly AchievementDef[] = [
  {
    id: 'ach_first_escape',
    title: 'Boulevard Sprinter',
    description: 'Run 500m total across chases',
    statKey: 'totalDistance',
    target: 500,
    rewardCoins: 150,
    rewardKeys: 1,
  },
  {
    id: 'ach_marathon_mogul',
    title: 'Sea-Link Mogul',
    description: 'Run 5,000m total across chases',
    statKey: 'totalDistance',
    target: 5000,
    rewardCoins: 600,
    rewardKeys: 2,
  },
  {
    id: 'ach_coin_baron',
    title: '24K Coin Baron',
    description: 'Collect 250 gold coins',
    statKey: 'totalCoins',
    target: 250,
    rewardCoins: 200,
    rewardKeys: 1,
  },
  {
    id: 'ach_treasury_king',
    title: 'Treasury Legend',
    description: 'Collect 2,000 gold coins',
    statKey: 'totalCoins',
    target: 2000,
    rewardCoins: 900,
    rewardKeys: 3,
  },
  {
    id: 'ach_close_shave',
    title: 'Slippery Billionaire',
    description: 'Land 15 near-miss dodges',
    statKey: 'totalNearMisses',
    target: 15,
    rewardCoins: 250,
    rewardKeys: 1,
  },
  {
    id: 'ach_word_collector',
    title: 'Name in Lights',
    description: 'Complete Daily Word Hunt 3 times',
    statKey: 'totalWordHunts',
    target: 3,
    rewardCoins: 450,
    rewardKeys: 2,
  },
  {
    id: 'ach_tech_collector',
    title: 'VIP Gadgeteer',
    description: 'Pick up 20 powerups',
    statKey: 'totalPowerups',
    target: 20,
    rewardCoins: 300,
    rewardKeys: 1,
  },
  {
    id: 'ach_board_rider',
    title: 'Hoverboard Ace',
    description: 'Ride 10 24K Hoverboards',
    statKey: 'totalHoverboardsUsed',
    target: 10,
    rewardCoins: 350,
    rewardKeys: 1,
  },
  {
    id: 'ach_acrobat',
    title: 'Rooftop Acrobat',
    description: 'Perform 120 jumps or rolls',
    statKey: 'totalActions',
    target: 120,
    rewardCoins: 250,
    rewardKeys: 1,
  },
  {
    id: 'ach_mission_master',
    title: 'Audit Evader',
    description: 'Complete 3 full mission sets',
    statKey: 'missionSetsCompleted',
    target: 3,
    rewardCoins: 500,
    rewardKeys: 2,
  },
  {
    id: 'ach_crate_hunter',
    title: 'Velvet Vault Collector',
    description: 'Open 5 Velvet Mystery Crates',
    statKey: 'cratesOpened',
    target: 5,
    rewardCoins: 400,
    rewardKeys: 2,
  },
  {
    id: 'ach_net_worth',
    title: 'Kharabpati Record',
    description: 'Reach ₹ 12,000 Cr in a single run',
    statKey: 'bestScore',
    target: 12000,
    rewardCoins: 1000,
    rewardKeys: 3,
  },
  {
    id: 'ach_regular_runner',
    title: 'Mumbai Regular',
    description: 'Complete 10 total chases',
    statKey: 'totalRuns',
    target: 10,
    rewardCoins: 250,
    rewardKeys: 1,
  },
  {
    id: 'ach_chase_veteran',
    title: 'Marine Drive Legend',
    description: 'Complete 50 total chases',
    statKey: 'totalRuns',
    target: 50,
    rewardCoins: 750,
    rewardKeys: 2,
  },
  {
    id: 'ach_ultra_distance',
    title: 'Expressway Emperor',
    description: 'Run 15,000m total across chases',
    statKey: 'totalDistance',
    target: 15000,
    rewardCoins: 1200,
    rewardKeys: 3,
  },
  {
    id: 'ach_vault_hoarder',
    title: 'Sovereign Mint',
    description: 'Collect 10,000 gold coins',
    statKey: 'totalCoins',
    target: 10000,
    rewardCoins: 2000,
    rewardKeys: 4,
  },
  {
    id: 'ach_key_keeper',
    title: 'Master Keyholder',
    description: 'Collect or earn 15 Vault Keys',
    statKey: 'keysCollected',
    target: 15,
    rewardCoins: 400,
    rewardKeys: 2,
  },
  {
    id: 'ach_tunnel_vaulter',
    title: 'Metro Roof Hopper',
    description: 'Vault onto 10 tunnel train roofs',
    statKey: 'trainsVaulted',
    target: 10,
    rewardCoins: 350,
    rewardKeys: 1,
  },
  {
    id: 'ach_arch_slider',
    title: 'Limbo Luxe',
    description: 'Slide cleanly under 25 arches',
    statKey: 'archesSlid',
    target: 25,
    rewardCoins: 300,
    rewardKeys: 1,
  },
  {
    id: 'ach_roof_king',
    title: 'Double-Decker Surfer',
    description: 'Mount 25 bus or train rooftops',
    statKey: 'rooftopLandings',
    target: 25,
    rewardCoins: 350,
    rewardKeys: 1,
  },
  {
    id: 'ach_board_breaker',
    title: 'Crash-Proof Mogul',
    description: 'Save yourself with 5 Hoverboard shields',
    statKey: 'boardsBroken',
    target: 5,
    rewardCoins: 300,
    rewardKeys: 1,
  },
  {
    id: 'ach_coin_streak',
    title: 'Pentatonic Flow',
    description: 'Hit a 12-coin streak without missing',
    statKey: 'maxCoinStreak',
    target: 12,
    rewardCoins: 300,
    rewardKeys: 1,
  },
  {
    id: 'ach_style_icon',
    title: 'Juhu Fashion Icon',
    description: 'Unlock 2 designer outfits in Wardrobe',
    statKey: 'outfitsUnlocked',
    target: 2,
    rewardCoins: 400,
    rewardKeys: 1,
  },
  {
    id: 'ach_full_wardrobe',
    title: 'Couture Billionaire',
    description: 'Own all 4 Wardrobe outfits',
    statKey: 'outfitsUnlocked',
    target: 4,
    rewardCoins: 1200,
    rewardKeys: 3,
  },
  {
    id: 'ach_clean_run',
    title: 'Untouchable 1K',
    description: 'Run 1,000m with zero stumbles',
    statKey: 'zeroStumble1000mRuns',
    target: 1,
    rewardCoins: 650,
    rewardKeys: 2,
  },
  {
    id: 'ach_token_seeker',
    title: 'Lotus Collector',
    description: 'Collect 10 Weekly Lotus Tokens',
    statKey: 'tokensCollected',
    target: 10,
    rewardCoins: 400,
    rewardKeys: 1,
  },
  {
    id: 'ach_daily_devotion',
    title: 'Seven-Day Streak',
    description: 'Reach a 7-day login streak',
    statKey: 'dailyStreakBest',
    target: 7,
    rewardCoins: 600,
    rewardKeys: 2,
  },
  {
    id: 'ach_sky_rocket',
    title: 'Private Jet Club',
    description: 'Launch 3 Mega Headstarts (450m)',
    statKey: 'megaHeadstartsUsed',
    target: 3,
    rewardCoins: 500,
    rewardKeys: 2,
  },
  {
    id: 'ach_tunnel_cleared',
    title: 'Subsea Explorer',
    description: 'Clear 5 tunnel/metro districts',
    statKey: 'tunnelsCleared',
    target: 5,
    rewardCoins: 450,
    rewardKeys: 2,
  },
  {
    id: 'ach_near_miss_pro',
    title: 'Razor Reflexes',
    description: 'Land 60 near-miss dodges',
    statKey: 'totalNearMisses',
    target: 60,
    rewardCoins: 650,
    rewardKeys: 2,
  },
];

export type CrateRewardKind = 'coins' | 'keys' | 'hoverboards' | 'headstarts' | 'scoreBoosters' | 'megaHeadstarts';

export interface CrateReward {
  kind: CrateRewardKind;
  amount: number;
  label: string;
  tier?: 'velvet' | 'maharaja';
}

export interface CrateOddsEntry {
  kind: CrateRewardKind;
  amount: number;
  chancePct: number;
  shortLabel: string;
  label: string;
}

export const VELVET_CRATE_ODDS: readonly CrateOddsEntry[] = [
  { kind: 'coins', amount: 100, chancePct: 44, shortLabel: '100 ₹', label: '+100 ₹ Gold Coins' },
  { kind: 'coins', amount: 220, chancePct: 22, shortLabel: '220 ₹', label: '+220 ₹ Gold Pouch' },
  { kind: 'coins', amount: 420, chancePct: 6, shortLabel: '420 ₹', label: '+420 ₹ Gold Jackpot' },
  { kind: 'keys', amount: 1, chancePct: 10, shortLabel: '1 Key', label: '+1 Golden Vault Key' },
  { kind: 'hoverboards', amount: 1, chancePct: 10, shortLabel: '1 Shield', label: '+1 24K Hoverboard' },
  { kind: 'headstarts', amount: 1, chancePct: 4, shortLabel: '1 Headstart', label: '+1 VIP Headstart' },
  { kind: 'scoreBoosters', amount: 1, chancePct: 4, shortLabel: '1 Booster', label: '+1 Score Booster' },
];

export const MAHARAJA_CRATE_ODDS: readonly CrateOddsEntry[] = [
  { kind: 'coins', amount: 1200, chancePct: 30, shortLabel: '1,200 ₹', label: '+1,200 ₹ Maharaja Reserve' },
  { kind: 'keys', amount: 3, chancePct: 22, shortLabel: '3 Keys', label: '+3 Golden Vault Keys' },
  { kind: 'hoverboards', amount: 4, chancePct: 16, shortLabel: '4 Shields', label: '+4 24K Hoverboards' },
  { kind: 'headstarts', amount: 2, chancePct: 12, shortLabel: '2 Headstarts', label: '+2 VIP Headstarts' },
  { kind: 'megaHeadstarts', amount: 2, chancePct: 10, shortLabel: '2 Mega Jets', label: '+2 Mega Headstarts (450m)' },
  { kind: 'scoreBoosters', amount: 2, chancePct: 10, shortLabel: '2 Boosters', label: '+2 Score Boosters' },
];

export function rollVelvetCrateReward(rng: () => number = Math.random, isVip = false): CrateReward {
  const r = Math.max(0, Math.min(0.999999, rng()));
  const table = isVip ? MAHARAJA_CRATE_ODDS : VELVET_CRATE_ODDS;
  let acc = 0;
  for (const entry of table) {
    acc += entry.chancePct / 100;
    if (r < acc) {
      return {
        kind: entry.kind,
        amount: entry.amount,
        label: entry.label,
        tier: isVip ? 'maharaja' : 'velvet',
      };
    }
  }
  const fallback = table[table.length - 1];
  return {
    kind: fallback.kind,
    amount: fallback.amount,
    label: fallback.label,
    tier: isVip ? 'maharaja' : 'velvet',
  };
}

export function rollMaharajaCrateReward(rng: () => number = Math.random): CrateReward {
  return rollVelvetCrateReward(rng, true);
}
