import {
  ACHIEVEMENTS,
  AchievementDef,
  AchievementStatKey,
  AchievementStatus,
  CrateReward,
  HEADSTART_COST,
  LifetimeStats,
  MAX_UPGRADE_TIER,
  SCORE_BOOSTER_COST,
  UpgradeablePowerup,
  VELVET_CRATE_COST,
  defaultLifetimeStats,
  getNextUpgradeCost,
  getPowerupDuration,
  rollMaharajaCrateReward,
  rollVelvetCrateReward,
} from './progression';
import type { QualityPreference } from './quality';
import {
  DailyStreakReward,
  DailyStreakState,
  MAHARAJA_CRATE_COST,
  MEGA_HEADSTART_COST,
  MISSION_SKIP_COST,
  OUTFITS,
  WEEKLY_TOKEN_MILESTONES,
  WeeklyTokenMilestone,
  WeeklyTokenState,
  defaultDailyStreakState,
  defaultWeeklyTokenState,
  evaluateDailyLoginState,
  getIsoWeekKey,
  getLocalDateKey,
  getOutfitById,
  normalizeWeeklyTokenState,
} from './retention';
import { clampWorldBend, DEFAULT_TUNING } from './tuning';
import { getDailyWordForDateKey, markWordLetterCollected } from './wordHunt';
import { AppLocale, normalizeLocale } from '../i18n/strings';

export type MissionKind =
  | 'distance'
  | 'coins'
  | 'actions'
  | 'jump_hurdles'
  | 'slide_arches'
  | 'rooftop_landings'
  | 'near_misses';
export type MissionScope = 'cumulative' | 'single_run';

const VALID_MISSION_KINDS = new Set<MissionKind>([
  'distance',
  'coins',
  'actions',
  'jump_hurdles',
  'slide_arches',
  'rooftop_landings',
  'near_misses',
]);

export interface MissionProgress {
  id: string;
  kind: MissionKind;
  scope?: MissionScope;
  label: string;
  target: number;
  progress: number;
  rewardCoins: number;
  completed: boolean;
}

export interface DailyWordState {
  dateKey: string;
  word: string;
  mask: number;
  completionsToday: number;
}

export interface MetaSnapshot {
  bankCoins: number;
  vaultKeys: number;
  hoverboards: number;
  headstarts: number;
  megaHeadstarts: number;
  scoreBoosters: number;
  pendingCrates: number;
  baseMultiplier: number;
  missionSet: number;
  missions: MissionProgress[];
  powerupLevels: Record<UpgradeablePowerup, number>;
  stats: LifetimeStats;
  unlockedAchievements: string[];
  selectedOutfitId: string;
  unlockedOutfits: string[];
  dailyStreak: DailyStreakState;
  dailyWord: DailyWordState;
  weeklyTokens: WeeklyTokenState;
  qualityTier: QualityPreference;
  reduceMotion: boolean;
  hapticsEnabled: boolean;
  highContrast: boolean;
  locale: AppLocale;
  muted: boolean;
  musicMuted: boolean;
  tutorialCompleted: boolean;
  jumpHeight: number;
  worldBendY: number;
  worldBendX: number;
}

const META_STORAGE_KEY = 'sheru_bhai_meta_v1';
const LEGACY_HIGH_SCORE_KEY = 'sheru_bhai_high_score_v1';
const MAX_MULTIPLIER = 30;
export const HOVERBOARD_COST = 150;
export const REVIVE_COIN_COST = 100;

function createSkillMission(scale: number, reward: number): MissionProgress {
  if (scale === 1) {
    return {
      id: `m-${scale}-actions`,
      kind: 'actions',
      scope: 'cumulative',
      label: 'Do 12 jumps or rolls',
      target: 12,
      progress: 0,
      rewardCoins: reward,
      completed: false,
    };
  }

  const rotation: readonly MissionKind[] = [
    'jump_hurdles',
    'slide_arches',
    'rooftop_landings',
    'near_misses',
    'actions',
  ];
  const skillKind = rotation[(scale - 2) % rotation.length];
  const singleRun = scale >= 5 && scale % 2 === 1 && skillKind !== 'actions';

  if (skillKind === 'jump_hurdles') {
    const target = singleRun ? 3 + Math.floor(scale * 0.7) : 5 + scale * 2;
    return {
      id: `m-${scale}-hurdles`,
      kind: 'jump_hurdles',
      scope: singleRun ? 'single_run' : 'cumulative',
      label: singleRun ? `Vault ${target} street hurdles in 1 chase` : `Vault ${target} street hurdles`,
      target,
      progress: 0,
      rewardCoins: reward,
      completed: false,
    };
  }
  if (skillKind === 'slide_arches') {
    const target = singleRun ? 3 + Math.floor(scale * 0.7) : 5 + scale * 2;
    return {
      id: `m-${scale}-slides`,
      kind: 'slide_arches',
      scope: singleRun ? 'single_run' : 'cumulative',
      label: singleRun ? `Duck under ${target} arches in 1 chase` : `Duck under ${target} overhead arches`,
      target,
      progress: 0,
      rewardCoins: reward,
      completed: false,
    };
  }
  if (skillKind === 'rooftop_landings') {
    const target = singleRun ? 2 + Math.floor(scale * 0.5) : 3 + Math.floor(scale * 1.2);
    return {
      id: `m-${scale}-rooftops`,
      kind: 'rooftop_landings',
      scope: singleRun ? 'single_run' : 'cumulative',
      label: singleRun ? `Mount ${target} bus rooftops in 1 chase` : `Mount ${target} bus rooftops`,
      target,
      progress: 0,
      rewardCoins: reward,
      completed: false,
    };
  }
  if (skillKind === 'near_misses') {
    const target = singleRun ? 2 + Math.floor(scale * 0.6) : 3 + Math.floor(scale * 1.3);
    return {
      id: `m-${scale}-nearmiss`,
      kind: 'near_misses',
      scope: singleRun ? 'single_run' : 'cumulative',
      label: singleRun ? `Score ${target} close dodges in 1 chase` : `Score ${target} close dodges`,
      target,
      progress: 0,
      rewardCoins: reward,
      completed: false,
    };
  }

  const actTarget = 12 + (scale - 1) * 6;
  return {
    id: `m-${scale}-actions`,
    kind: 'actions',
    scope: 'cumulative',
    label: `Do ${actTarget} jumps or rolls`,
    target: actTarget,
    progress: 0,
    rewardCoins: reward,
    completed: false,
  };
}

function createMissionsForSet(setNum: number): MissionProgress[] {
  const scale = Math.max(1, setNum);
  const distSingleRun = scale >= 2 && scale % 2 === 0;
  const coinsSingleRun = scale >= 3 && scale % 2 === 1;

  const distTarget = distSingleRun
    ? 260 + (scale - 1) * 110
    : 300 + (scale - 1) * 180;
  const coinTarget = coinsSingleRun
    ? 24 + (scale - 1) * 10
    : 35 + (scale - 1) * 20;
  const reward = 50 + (scale - 1) * 25;

  return [
    {
      id: `m-${scale}-dist`,
      kind: 'distance',
      scope: distSingleRun ? 'single_run' : 'cumulative',
      label: distSingleRun ? `Run ${distTarget}m in 1 chase` : `Run ${distTarget}m total`,
      target: distTarget,
      progress: 0,
      rewardCoins: reward,
      completed: false,
    },
    {
      id: `m-${scale}-coins`,
      kind: 'coins',
      scope: coinsSingleRun ? 'single_run' : 'cumulative',
      label: coinsSingleRun ? `Grab ${coinTarget} coins in 1 chase` : `Collect ${coinTarget} gold coins`,
      target: coinTarget,
      progress: 0,
      rewardCoins: reward,
      completed: false,
    },
    createSkillMission(scale, reward),
  ];
}

function defaultDailyWordState(dateKey: string = getLocalDateKey()): DailyWordState {
  return {
    dateKey,
    word: getDailyWordForDateKey(dateKey),
    mask: 0,
    completionsToday: 0,
  };
}

function defaultMeta(): MetaSnapshot {
  return {
    bankCoins: 0,
    vaultKeys: 2,
    hoverboards: 3,
    headstarts: 1,
    megaHeadstarts: 0,
    scoreBoosters: 1,
    pendingCrates: 0,
    baseMultiplier: 1,
    missionSet: 1,
    missions: createMissionsForSet(1),
    powerupLevels: {
      jetpack: 0,
      sneakers: 0,
      magnet: 0,
      multiplier: 0,
    },
    stats: defaultLifetimeStats(),
    unlockedAchievements: [],
    selectedOutfitId: OUTFITS[0].id,
    unlockedOutfits: [OUTFITS[0].id],
    dailyStreak: defaultDailyStreakState(),
    dailyWord: defaultDailyWordState(),
    weeklyTokens: defaultWeeklyTokenState(),
    qualityTier: 'auto',
    reduceMotion: false,
    hapticsEnabled: true,
    highContrast: false,
    locale: 'en',
    muted: false,
    musicMuted: false,
    tutorialCompleted: false,
    jumpHeight: DEFAULT_TUNING.jumpHeight,
    worldBendY: DEFAULT_TUNING.worldBendY,
    worldBendX: DEFAULT_TUNING.worldBendX,
  };
}

function clampNonNegInt(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : fallback;
}

export class MetaStore {
  private data: MetaSnapshot;

  constructor() {
    this.data = this.load();
  }

  private load(): MetaSnapshot {
    try {
      const raw = localStorage.getItem(META_STORAGE_KEY);
      const legacyHighRaw = Number(localStorage.getItem(LEGACY_HIGH_SCORE_KEY) || 0);
      const legacyHighScore =
        Number.isFinite(legacyHighRaw) && legacyHighRaw > 0 ? Math.floor(legacyHighRaw) : 0;
      if (!raw) {
        const def = defaultMeta();
        if (legacyHighScore > 0) {
          def.stats.bestScore = legacyHighScore;
        }
        return def;
      }
      const parsed = JSON.parse(raw) as Partial<MetaSnapshot>;
      const def = defaultMeta();

      const rawMissions = parsed.missions;
      const seenMissionIds = new Set<string>();
      const validMissions =
        Array.isArray(rawMissions) &&
        rawMissions.length === 3 &&
        rawMissions.every((m) => {
          if (!m || typeof m.id !== 'string' || !m.id || seenMissionIds.has(m.id)) return false;
          seenMissionIds.add(m.id);
          return (
            typeof m.kind === 'string' &&
            VALID_MISSION_KINDS.has(m.kind as MissionKind) &&
            typeof m.label === 'string' &&
            typeof m.target === 'number' &&
            Number.isFinite(m.target) &&
            m.target >= 1 &&
            typeof m.progress === 'number' &&
            Number.isFinite(m.progress) &&
            m.progress >= 0 &&
            typeof m.rewardCoins === 'number' &&
            Number.isFinite(m.rewardCoins) &&
            m.rewardCoins >= 0 &&
            typeof m.completed === 'boolean'
          );
        });
      const missions: MissionProgress[] = validMissions
        ? (rawMissions as MissionProgress[]).map((m) => ({
            ...m,
            scope: m.scope === 'single_run' ? ('single_run' as const) : ('cumulative' as const),
          }))
        : createMissionsForSet(typeof parsed.missionSet === 'number' ? parsed.missionSet : 1);

      const pLevels = parsed.powerupLevels as Partial<Record<UpgradeablePowerup, number>> | undefined;
      const clampTier = (v: unknown) =>
        typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(MAX_UPGRADE_TIER, Math.floor(v))) : 0;

      const rawStats = parsed.stats as Partial<LifetimeStats> | undefined;
      const defStats = defaultLifetimeStats();
      const stats: LifetimeStats = {
        totalDistance: clampNonNegInt(rawStats?.totalDistance, defStats.totalDistance),
        totalCoins: clampNonNegInt(rawStats?.totalCoins, defStats.totalCoins),
        totalRuns: clampNonNegInt(rawStats?.totalRuns, defStats.totalRuns),
        bestScore: Math.max(legacyHighScore, clampNonNegInt(rawStats?.bestScore, defStats.bestScore)),
        totalNearMisses: clampNonNegInt(rawStats?.totalNearMisses, defStats.totalNearMisses),
        totalWordHunts: clampNonNegInt(rawStats?.totalWordHunts, defStats.totalWordHunts),
        totalPowerups: clampNonNegInt(rawStats?.totalPowerups, defStats.totalPowerups),
        totalHoverboardsUsed: clampNonNegInt(rawStats?.totalHoverboardsUsed, defStats.totalHoverboardsUsed),
        totalActions: clampNonNegInt(rawStats?.totalActions, defStats.totalActions),
        missionSetsCompleted: clampNonNegInt(rawStats?.missionSetsCompleted, defStats.missionSetsCompleted),
        cratesOpened: clampNonNegInt(rawStats?.cratesOpened, defStats.cratesOpened),
        keysCollected: clampNonNegInt(rawStats?.keysCollected, defStats.keysCollected),
        trainsVaulted: clampNonNegInt(rawStats?.trainsVaulted, defStats.trainsVaulted),
        archesSlid: clampNonNegInt(rawStats?.archesSlid, defStats.archesSlid),
        rooftopLandings: clampNonNegInt(rawStats?.rooftopLandings, defStats.rooftopLandings),
        boardsBroken: clampNonNegInt(rawStats?.boardsBroken, defStats.boardsBroken),
        maxCoinStreak: clampNonNegInt(rawStats?.maxCoinStreak, defStats.maxCoinStreak),
        outfitsUnlocked: Math.max(1, clampNonNegInt(rawStats?.outfitsUnlocked, defStats.outfitsUnlocked)),
        zeroStumble1000mRuns: clampNonNegInt(rawStats?.zeroStumble1000mRuns, defStats.zeroStumble1000mRuns),
        tokensCollected: clampNonNegInt(rawStats?.tokensCollected, defStats.tokensCollected),
        missionsSkipped: clampNonNegInt(rawStats?.missionsSkipped, defStats.missionsSkipped),
        dailyStreakBest: clampNonNegInt(rawStats?.dailyStreakBest, defStats.dailyStreakBest),
        headstartsUsed: clampNonNegInt(rawStats?.headstartsUsed, defStats.headstartsUsed),
        megaHeadstartsUsed: clampNonNegInt(rawStats?.megaHeadstartsUsed, defStats.megaHeadstartsUsed),
        minorPropsClipped: clampNonNegInt(rawStats?.minorPropsClipped, defStats.minorPropsClipped),
        tunnelsCleared: clampNonNegInt(rawStats?.tunnelsCleared, defStats.tunnelsCleared),
      };

      const unlockedAchievements = Array.isArray(parsed.unlockedAchievements)
        ? Array.from(new Set(parsed.unlockedAchievements.filter((id): id is string => typeof id === 'string')))
        : [];

      const validOutfitIds = new Set(OUTFITS.map((o) => o.id));
      const rawOutfits = Array.isArray(parsed.unlockedOutfits)
        ? parsed.unlockedOutfits.filter((id): id is string => typeof id === 'string' && validOutfitIds.has(id))
        : [];
      const unlockedOutfits = Array.from(new Set([OUTFITS[0].id, ...rawOutfits]));
      stats.outfitsUnlocked = Math.max(stats.outfitsUnlocked, unlockedOutfits.length);
      const selectedOutfitId =
        typeof parsed.selectedOutfitId === 'string' && unlockedOutfits.includes(parsed.selectedOutfitId)
          ? parsed.selectedOutfitId
          : OUTFITS[0].id;

      const rawStreak = parsed.dailyStreak as Partial<DailyStreakState> | undefined;
      const dailyStreak: DailyStreakState = {
        count: Math.min(7, clampNonNegInt(rawStreak?.count, 0)),
        lastClaimDateKey: typeof rawStreak?.lastClaimDateKey === 'string' ? rawStreak.lastClaimDateKey : '',
        bestStreak: clampNonNegInt(rawStreak?.bestStreak, 0),
      };

      const todayKey = getLocalDateKey();
      const rawWord = parsed.dailyWord as Partial<DailyWordState> | undefined;
      const dailyWord: DailyWordState =
        rawWord && rawWord.dateKey === todayKey && typeof rawWord.word === 'string'
          ? {
              dateKey: todayKey,
              word: rawWord.word.toUpperCase().slice(0, 5),
              mask: clampNonNegInt(rawWord.mask, 0) & 0x1f,
              completionsToday: clampNonNegInt(rawWord.completionsToday, 0),
            }
          : defaultDailyWordState(todayKey);

      const curWeek = getIsoWeekKey();
      const rawWeekly = parsed.weeklyTokens as Partial<WeeklyTokenState> | undefined;
      const parsedWeekly: WeeklyTokenState = {
        weekKey: typeof rawWeekly?.weekKey === 'string' ? rawWeekly.weekKey : curWeek,
        tokens: clampNonNegInt(rawWeekly?.tokens, 0),
        claimedTiers: Array.isArray(rawWeekly?.claimedTiers)
          ? Array.from(new Set(rawWeekly.claimedTiers.filter((t): t is number => typeof t === 'number' && Number.isInteger(t))))
          : [],
      };
      const weeklyTokens = normalizeWeeklyTokenState(parsedWeekly, curWeek);

      return {
        bankCoins: clampNonNegInt(parsed.bankCoins, def.bankCoins),
        vaultKeys: clampNonNegInt(parsed.vaultKeys, def.vaultKeys),
        hoverboards: clampNonNegInt(parsed.hoverboards, def.hoverboards),
        headstarts: clampNonNegInt(parsed.headstarts, def.headstarts),
        megaHeadstarts: clampNonNegInt(parsed.megaHeadstarts, def.megaHeadstarts),
        scoreBoosters: clampNonNegInt(parsed.scoreBoosters, def.scoreBoosters),
        pendingCrates: clampNonNegInt(parsed.pendingCrates, def.pendingCrates),
        baseMultiplier:
          typeof parsed.baseMultiplier === 'number' && Number.isFinite(parsed.baseMultiplier)
            ? Math.max(1, Math.min(MAX_MULTIPLIER, Math.floor(parsed.baseMultiplier)))
            : def.baseMultiplier,
        missionSet: typeof parsed.missionSet === 'number' && parsed.missionSet >= 1 ? Math.floor(parsed.missionSet) : 1,
        missions,
        powerupLevels: {
          jetpack: clampTier(pLevels?.jetpack),
          sneakers: clampTier(pLevels?.sneakers),
          magnet: clampTier(pLevels?.magnet),
          multiplier: clampTier(pLevels?.multiplier),
        },
        stats,
        unlockedAchievements,
        selectedOutfitId,
        unlockedOutfits,
        dailyStreak,
        dailyWord,
        weeklyTokens,
        qualityTier:
          parsed.qualityTier === 'low' ||
          parsed.qualityTier === 'medium' ||
          parsed.qualityTier === 'high' ||
          parsed.qualityTier === 'auto'
            ? parsed.qualityTier
            : 'auto',
        reduceMotion: Boolean(parsed.reduceMotion),
        hapticsEnabled: parsed.hapticsEnabled !== false,
        highContrast: Boolean(parsed.highContrast),
        locale: normalizeLocale(parsed.locale),
        muted: Boolean(parsed.muted),
        musicMuted: Boolean(parsed.musicMuted),
        tutorialCompleted: Boolean(parsed.tutorialCompleted),
        jumpHeight: def.jumpHeight,
        worldBendY:
          typeof parsed.worldBendY === 'number'
            ? clampWorldBend(parsed.worldBendY, def.worldBendY)
            : def.worldBendY,
        worldBendX:
          typeof parsed.worldBendX === 'number'
            ? clampWorldBend(parsed.worldBendX, def.worldBendX)
            : def.worldBendX,
      };
    } catch {
      return defaultMeta();
    }
  }

  private save(): void {
    try {
      localStorage.setItem(META_STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // Ignore storage write errors in restricted browsing contexts
    }
  }

  getSnapshot(): MetaSnapshot {
    this.syncDateAndWeekIfNeeded();
    return {
      ...this.data,
      missions: this.data.missions.map((m) => ({ ...m })),
      powerupLevels: { ...this.data.powerupLevels },
      stats: { ...this.data.stats },
      unlockedAchievements: [...this.data.unlockedAchievements],
      unlockedOutfits: [...this.data.unlockedOutfits],
      dailyStreak: { ...this.data.dailyStreak },
      dailyWord: { ...this.data.dailyWord },
      weeklyTokens: {
        ...this.data.weeklyTokens,
        claimedTiers: [...this.data.weeklyTokens.claimedTiers],
      },
    };
  }

  private syncDateAndWeekIfNeeded(todayKey: string = getLocalDateKey(), weekKey: string = getIsoWeekKey()): void {
    let changed = false;
    if (this.data.dailyWord.dateKey !== todayKey) {
      this.data.dailyWord = defaultDailyWordState(todayKey);
      changed = true;
    }
    if (this.data.weeklyTokens.weekKey !== weekKey) {
      this.data.weeklyTokens = defaultWeeklyTokenState(weekKey);
      changed = true;
    }
    if (changed) this.save();
  }

  getPowerupLevel(kind: UpgradeablePowerup): number {
    return this.data.powerupLevels[kind] ?? 0;
  }

  getPowerupDuration(kind: UpgradeablePowerup): number {
    return getPowerupDuration(kind, this.getPowerupLevel(kind));
  }

  getAchievements(): AchievementStatus[] {
    const unlockedSet = new Set(this.data.unlockedAchievements);
    return ACHIEVEMENTS.map((def) => {
      const progress = Math.min(def.target, this.data.stats[def.statKey] ?? 0);
      return {
        ...def,
        progress,
        unlocked: unlockedSet.has(def.id),
      };
    });
  }

  beginRun(): void {
    let changed = false;
    for (const m of this.data.missions) {
      if (!m.completed && m.scope === 'single_run' && m.progress > 0) {
        m.progress = 0;
        changed = true;
      }
    }
    this.data.stats.totalRuns += 1;
    changed = true;
    if (changed) {
      this.evaluateAchievements();
      this.save();
    }
  }

  addCoins(amount: number): void {
    if (amount <= 0) return;
    this.data.bankCoins += Math.floor(amount);
    this.save();
  }

  spendCoins(amount: number): boolean {
    if (amount <= 0 || this.data.bankCoins < amount) return false;
    this.data.bankCoins -= amount;
    this.save();
    return true;
  }

  spendVaultKeys(amount: number): boolean {
    if (amount <= 0 || this.data.vaultKeys < amount) return false;
    this.data.vaultKeys -= amount;
    this.save();
    return true;
  }

  consumeHoverboard(): boolean {
    if (this.data.hoverboards <= 0) return false;
    this.data.hoverboards -= 1;
    this.save();
    return true;
  }

  buyHoverboard(): boolean {
    if (!this.spendCoins(HOVERBOARD_COST)) return false;
    this.data.hoverboards += 1;
    this.save();
    return true;
  }

  buyHeadstart(): boolean {
    if (!this.spendCoins(HEADSTART_COST)) return false;
    this.data.headstarts += 1;
    this.save();
    return true;
  }

  consumeHeadstart(): boolean {
    if (this.data.headstarts <= 0) return false;
    this.data.headstarts -= 1;
    this.save();
    return true;
  }

  buyMegaHeadstart(): boolean {
    if (!this.spendCoins(MEGA_HEADSTART_COST)) return false;
    this.data.megaHeadstarts += 1;
    this.save();
    return true;
  }

  consumeMegaHeadstart(): boolean {
    if (this.data.megaHeadstarts <= 0) return false;
    this.data.megaHeadstarts -= 1;
    this.data.stats.megaHeadstartsUsed += 1;
    this.evaluateAchievements();
    this.save();
    return true;
  }

  buyScoreBooster(): boolean {
    if (!this.spendCoins(SCORE_BOOSTER_COST)) return false;
    this.data.scoreBoosters += 1;
    this.save();
    return true;
  }

  consumeScoreBooster(): boolean {
    if (this.data.scoreBoosters <= 0) return false;
    this.data.scoreBoosters -= 1;
    this.save();
    return true;
  }

  selectOutfit(outfitId: string): boolean {
    if (!this.data.unlockedOutfits.includes(outfitId)) return false;
    this.data.selectedOutfitId = outfitId;
    this.save();
    return true;
  }

  unlockOutfit(outfitId: string): { ok: boolean; unlockedAchievements: AchievementDef[] } {
    if (this.data.unlockedOutfits.includes(outfitId)) {
      this.data.selectedOutfitId = outfitId;
      this.save();
      return { ok: true, unlockedAchievements: [] };
    }
    const spec = getOutfitById(outfitId);
    if (spec.id !== outfitId) return { ok: false, unlockedAchievements: [] };
    if (this.data.bankCoins < spec.costCoins || this.data.vaultKeys < spec.costKeys) {
      return { ok: false, unlockedAchievements: [] };
    }
    this.data.bankCoins -= spec.costCoins;
    this.data.vaultKeys -= spec.costKeys;
    this.data.unlockedOutfits.push(outfitId);
    this.data.selectedOutfitId = outfitId;
    this.data.stats.outfitsUnlocked = this.data.unlockedOutfits.length;
    const unlockedAchievements = this.evaluateAchievements();
    this.save();
    return { ok: true, unlockedAchievements };
  }

  claimDailyLoginReward(todayKey: string = getLocalDateKey()): {
    reward: DailyStreakReward | null;
    newStreak: number;
    unlockedAchievements: AchievementDef[];
  } {
    const evalState = evaluateDailyLoginState(this.data.dailyStreak, todayKey);
    if (!evalState.canClaim) {
      return { reward: null, newStreak: evalState.displayStreak, unlockedAchievements: [] };
    }
    const r = evalState.reward;
    this.data.bankCoins += r.coins;
    if (r.keys > 0) {
      this.data.vaultKeys += r.keys;
      this.data.stats.keysCollected += r.keys;
    }
    this.data.hoverboards += r.hoverboards;
    this.data.headstarts += r.headstarts;
    this.data.megaHeadstarts += r.megaHeadstarts;
    this.data.pendingCrates += r.crates;
    this.data.dailyStreak.count = evalState.nextDay;
    this.data.dailyStreak.lastClaimDateKey = todayKey;
    this.data.dailyStreak.bestStreak = Math.max(this.data.dailyStreak.bestStreak, evalState.nextDay);
    this.data.stats.dailyStreakBest = Math.max(this.data.stats.dailyStreakBest, this.data.dailyStreak.bestStreak);
    const unlockedAchievements = this.evaluateAchievements();
    this.save();
    return { reward: r, newStreak: evalState.nextDay, unlockedAchievements };
  }

  recordDailyWordLetter(
    letterIdx: number,
    todayKey: string = getLocalDateKey(),
  ): {
    nextMask: number;
    completedWord: boolean;
    alreadyHad: boolean;
    word: string;
    unlockedAchievements: AchievementDef[];
  } {
    this.syncDateAndWeekIfNeeded(todayKey);
    const res = markWordLetterCollected(this.data.dailyWord.mask, letterIdx, this.data.dailyWord.word.length);
    this.data.dailyWord.mask = res.nextMask;
    let unlockedAchievements: AchievementDef[] = [];
    if (res.completedWord) {
      this.data.dailyWord.completionsToday += 1;
      this.data.pendingCrates += 1;
      this.data.stats.totalWordHunts += 1;
      unlockedAchievements = this.evaluateAchievements();
    }
    this.save();
    return {
      ...res,
      word: this.data.dailyWord.word,
      unlockedAchievements,
    };
  }

  collectWeeklyToken(weekKey: string = getIsoWeekKey()): {
    tokens: number;
    unlockedAchievements: AchievementDef[];
  } {
    this.syncDateAndWeekIfNeeded(getLocalDateKey(), weekKey);
    this.data.weeklyTokens.tokens += 1;
    this.data.stats.tokensCollected += 1;
    const unlockedAchievements = this.evaluateAchievements();
    this.save();
    return { tokens: this.data.weeklyTokens.tokens, unlockedAchievements };
  }

  claimWeeklyTokenMilestone(
    tierIdx: number,
    weekKey: string = getIsoWeekKey(),
  ): { milestone: WeeklyTokenMilestone | null; unlockedAchievements: AchievementDef[] } {
    this.syncDateAndWeekIfNeeded(getLocalDateKey(), weekKey);
    const spec = WEEKLY_TOKEN_MILESTONES.find((m) => m.tier === tierIdx);
    if (!spec) return { milestone: null, unlockedAchievements: [] };
    if (this.data.weeklyTokens.claimedTiers.includes(tierIdx)) {
      return { milestone: null, unlockedAchievements: [] };
    }
    if (this.data.weeklyTokens.tokens < spec.target) {
      return { milestone: null, unlockedAchievements: [] };
    }
    this.data.weeklyTokens.claimedTiers.push(tierIdx);
    this.data.bankCoins += spec.coins;
    if (spec.keys > 0) {
      this.data.vaultKeys += spec.keys;
      this.data.stats.keysCollected += spec.keys;
    }
    this.data.hoverboards += spec.hoverboards;
    this.data.pendingCrates += spec.crates;
    const unlockedAchievements = this.evaluateAchievements();
    this.save();
    return { milestone: spec, unlockedAchievements };
  }

  skipMission(missionId: string): {
    ok: boolean;
    leveledUpMultiplier: number | null;
    bonusCrateEarned: boolean;
    unlockedAchievements: AchievementDef[];
  } {
    const m = this.data.missions.find((item) => item.id === missionId);
    if (!m || m.completed || this.data.bankCoins < MISSION_SKIP_COST) {
      return { ok: false, leveledUpMultiplier: null, bonusCrateEarned: false, unlockedAchievements: [] };
    }
    this.data.bankCoins -= MISSION_SKIP_COST;
    m.progress = m.target;
    m.completed = true;
    this.data.stats.missionsSkipped += 1;

    let leveledUpMultiplier: number | null = null;
    let bonusCrateEarned = false;
    if (this.data.missions.every((item) => item.completed)) {
      this.data.missionSet += 1;
      this.data.stats.missionSetsCompleted += 1;
      if (this.data.baseMultiplier < MAX_MULTIPLIER) {
        this.data.baseMultiplier += 1;
        leveledUpMultiplier = this.data.baseMultiplier;
      }
      if (this.data.stats.missionSetsCompleted % 3 === 0) {
        this.data.pendingCrates += 1;
        bonusCrateEarned = true;
      }
      this.data.missions = createMissionsForSet(this.data.missionSet);
    }
    const unlockedAchievements = this.evaluateAchievements();
    this.save();
    return { ok: true, leveledUpMultiplier, bonusCrateEarned, unlockedAchievements };
  }

  upgradePowerup(kind: UpgradeablePowerup): boolean {
    const level = this.getPowerupLevel(kind);
    const cost = getNextUpgradeCost(kind, level);
    if (cost === null || this.data.bankCoins < cost) return false;
    this.data.bankCoins -= cost;
    this.data.powerupLevels[kind] = level + 1;
    this.save();
    return true;
  }

  openPendingCrate(rng: () => number = Math.random): CrateReward | null {
    if (this.data.pendingCrates <= 0) return null;
    this.data.pendingCrates -= 1;
    return this.applyCrateReward(rollMaharajaCrateReward(rng));
  }

  buyAndOpenVelvetCrate(rng: () => number = Math.random): CrateReward | null {
    if (this.data.bankCoins < VELVET_CRATE_COST) return null;
    this.data.bankCoins -= VELVET_CRATE_COST;
    return this.applyCrateReward(rollVelvetCrateReward(rng, false));
  }

  buyAndOpenMaharajaCrate(rng: () => number = Math.random): CrateReward | null {
    if (this.data.bankCoins < MAHARAJA_CRATE_COST) return null;
    this.data.bankCoins -= MAHARAJA_CRATE_COST;
    return this.applyCrateReward(rollMaharajaCrateReward(rng));
  }

  private applyCrateReward(reward: CrateReward): CrateReward {
    if (reward.kind === 'coins') {
      this.data.bankCoins += reward.amount;
    } else if (reward.kind === 'keys') {
      this.data.vaultKeys += reward.amount;
      this.data.stats.keysCollected += reward.amount;
    } else if (reward.kind === 'hoverboards') {
      this.data.hoverboards += reward.amount;
    } else if (reward.kind === 'headstarts') {
      this.data.headstarts += reward.amount;
    } else if (reward.kind === 'megaHeadstarts') {
      this.data.megaHeadstarts += reward.amount;
    } else if (reward.kind === 'scoreBoosters') {
      this.data.scoreBoosters += reward.amount;
    }
    this.data.stats.cratesOpened += 1;
    this.evaluateAchievements();
    this.save();
    return reward;
  }

  incrementStat(key: AchievementStatKey, delta: number): AchievementDef[] {
    if (delta <= 0) return [];
    this.data.stats[key] = (this.data.stats[key] ?? 0) + Math.floor(delta);
    const newlyUnlocked = this.evaluateAchievements();
    this.save();
    return newlyUnlocked;
  }

  recordBestScore(score: number): AchievementDef[] {
    const clean = Math.max(0, Math.floor(score));
    if (clean <= this.data.stats.bestScore) return [];
    this.data.stats.bestScore = clean;
    const newlyUnlocked = this.evaluateAchievements();
    this.save();
    return newlyUnlocked;
  }

  private evaluateAchievements(): AchievementDef[] {
    const unlockedSet = new Set(this.data.unlockedAchievements);
    const newlyUnlocked: AchievementDef[] = [];
    for (const def of ACHIEVEMENTS) {
      if (unlockedSet.has(def.id)) continue;
      if ((this.data.stats[def.statKey] ?? 0) >= def.target) {
        unlockedSet.add(def.id);
        this.data.unlockedAchievements.push(def.id);
        this.data.bankCoins += def.rewardCoins;
        this.data.vaultKeys += def.rewardKeys;
        newlyUnlocked.push(def);
      }
    }
    return newlyUnlocked;
  }

  setPreferences(
    patch: Partial<
      Pick<
        MetaSnapshot,
        | 'qualityTier'
        | 'reduceMotion'
        | 'hapticsEnabled'
        | 'highContrast'
        | 'locale'
        | 'muted'
        | 'musicMuted'
        | 'tutorialCompleted'
        | 'jumpHeight'
        | 'worldBendY'
        | 'worldBendX'
      >
    >,
  ): void {
    if (patch.qualityTier) this.data.qualityTier = patch.qualityTier;
    if (typeof patch.reduceMotion === 'boolean') this.data.reduceMotion = patch.reduceMotion;
    if (typeof patch.hapticsEnabled === 'boolean') this.data.hapticsEnabled = patch.hapticsEnabled;
    if (typeof patch.highContrast === 'boolean') this.data.highContrast = patch.highContrast;
    if (patch.locale === 'en' || patch.locale === 'hinglish') this.data.locale = patch.locale;
    if (typeof patch.muted === 'boolean') this.data.muted = patch.muted;
    if (typeof patch.musicMuted === 'boolean') this.data.musicMuted = patch.musicMuted;
    if (typeof patch.tutorialCompleted === 'boolean') this.data.tutorialCompleted = patch.tutorialCompleted;
    if (typeof patch.worldBendY === 'number') {
      this.data.worldBendY = clampWorldBend(patch.worldBendY, DEFAULT_TUNING.worldBendY);
    }
    if (typeof patch.worldBendX === 'number') {
      this.data.worldBendX = clampWorldBend(patch.worldBendX, DEFAULT_TUNING.worldBendX);
    }
    this.save();
  }

  /**
   * Advances active missions and returns completed mission titles, multiplier level-ups,
   * bonus velvet crates, and any newly unlocked achievements.
   */
  recordProgress(
    kind: MissionKind,
    delta: number,
  ): {
    completedLabels: string[];
    leveledUpMultiplier: number | null;
    bonusCrateEarned: boolean;
    unlockedAchievements: AchievementDef[];
  } {
    if (delta <= 0) {
      return {
        completedLabels: [],
        leveledUpMultiplier: null,
        bonusCrateEarned: false,
        unlockedAchievements: [],
      };
    }
    const completedLabels: string[] = [];
    let changed = false;

    for (const m of this.data.missions) {
      if (m.completed || m.kind !== kind) continue;
      m.progress = Math.min(m.target, m.progress + delta);
      changed = true;
      if (m.progress >= m.target) {
        m.completed = true;
        this.data.bankCoins += m.rewardCoins;
        completedLabels.push(`${m.label} (+${m.rewardCoins} ₹)`);
      }
    }

    let leveledUpMultiplier: number | null = null;
    let bonusCrateEarned = false;
    if (this.data.missions.every((m) => m.completed)) {
      this.data.missionSet += 1;
      this.data.stats.missionSetsCompleted += 1;
      if (this.data.baseMultiplier < MAX_MULTIPLIER) {
        this.data.baseMultiplier += 1;
        leveledUpMultiplier = this.data.baseMultiplier;
      }
      if (this.data.stats.missionSetsCompleted % 3 === 0) {
        this.data.pendingCrates += 1;
        bonusCrateEarned = true;
      }
      this.data.missions = createMissionsForSet(this.data.missionSet);
      changed = true;
    }

    const unlockedAchievements = changed ? this.evaluateAchievements() : [];
    if (changed) {
      this.save();
    }
    return { completedLabels, leveledUpMultiplier, bonusCrateEarned, unlockedAchievements };
  }
}
