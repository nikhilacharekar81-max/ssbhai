export type QualityPreference = 'auto' | 'low' | 'medium' | 'high';
export type ResolvedQualityTier = 'low' | 'medium' | 'high';

export interface DeviceCapabilities {
  deviceMemoryGb?: number;
  hardwareConcurrency?: number;
  devicePixelRatio?: number;
  maxTextureSize?: number;
  isMobile?: boolean;
  isSoftwareGl?: boolean;
}

export interface QualityProfile {
  tier: ResolvedQualityTier;
  maxPixelRatio: number;
  bloomEnabled: boolean;
  shadowsEnabled: boolean;
  loadTreeModels: boolean;
  maxVisibleAhead: number;
  particleScale: number;
  coinGlintEnabled: boolean;
}

export function detectQualityTier(caps: DeviceCapabilities): ResolvedQualityTier {
  if (caps.isSoftwareGl) return 'low';

  const mem = typeof caps.deviceMemoryGb === 'number' && caps.deviceMemoryGb > 0 ? caps.deviceMemoryGb : 4;
  const cores = typeof caps.hardwareConcurrency === 'number' && caps.hardwareConcurrency > 0 ? caps.hardwareConcurrency : 4;
  const maxTex = typeof caps.maxTextureSize === 'number' && caps.maxTextureSize > 0 ? caps.maxTextureSize : 4096;
  const isMobile = Boolean(caps.isMobile);

  if (mem <= 2 || cores <= 2 || maxTex < 4096) {
    return 'low';
  }
  if (isMobile && (mem <= 4 || cores <= 4)) {
    return 'medium';
  }
  if (!isMobile && mem <= 4 && cores <= 4) {
    return 'medium';
  }
  return 'high';
}

export function resolveQualityTier(
  preference: QualityPreference,
  caps: DeviceCapabilities,
): ResolvedQualityTier {
  if (preference === 'low' || preference === 'medium' || preference === 'high') {
    return preference;
  }
  return detectQualityTier(caps);
}

export function getQualityProfile(tier: ResolvedQualityTier): QualityProfile {
  switch (tier) {
    case 'low':
      return {
        tier: 'low',
        maxPixelRatio: 1.0,
        bloomEnabled: false,
        shadowsEnabled: false,
        loadTreeModels: false,
        maxVisibleAhead: 84,
        particleScale: 0.45,
        coinGlintEnabled: false,
      };
    case 'medium':
      return {
        tier: 'medium',
        maxPixelRatio: 1.35,
        bloomEnabled: false,
        shadowsEnabled: false,
        loadTreeModels: true,
        maxVisibleAhead: 136,
        particleScale: 0.75,
        coinGlintEnabled: true,
      };
    case 'high':
      return {
        tier: 'high',
        maxPixelRatio: 1.75,
        bloomEnabled: true,
        shadowsEnabled: true,
        loadTreeModels: true,
        maxVisibleAhead: 155,
        particleScale: 1.0,
        coinGlintEnabled: true,
      };
  }
}

export function stepDownQuality(tier: ResolvedQualityTier): ResolvedQualityTier | null {
  if (tier === 'high') return 'medium';
  if (tier === 'medium') return 'low';
  return null;
}

export function stepUpQuality(
  tier: ResolvedQualityTier,
  ceilingTier: ResolvedQualityTier = 'high',
): ResolvedQualityTier | null {
  if (tier === 'low') {
    return ceilingTier === 'low' ? null : 'medium';
  }
  if (tier === 'medium') {
    return ceilingTier === 'high' ? 'high' : null;
  }
  return null;
}

export const AUTO_QUALITY_WARMUP_SEC = 5.0;
export const AUTO_QUALITY_STEP_DOWN_FPS = 34;
export const AUTO_QUALITY_STEP_UP_FPS = 50;
export const AUTO_QUALITY_STEP_DOWN_STREAK = 2;
export const AUTO_QUALITY_STEP_UP_STREAK = 2;
export const AUTO_QUALITY_COOLDOWN_SEC = 10.0;

export interface AutoQualityState {
  lowFpsStreak: number;
  highFpsStreak: number;
  cooldownRemainingSec: number;
}

export function createAutoQualityState(): AutoQualityState {
  return {
    lowFpsStreak: 0,
    highFpsStreak: 0,
    cooldownRemainingSec: 0,
  };
}

export function evaluateAutoQualityWindow(
  state: AutoQualityState,
  avgFps: number,
  windowDurationSec: number,
  elapsedRunSec: number,
  currentTier: ResolvedQualityTier,
  ceilingTier: ResolvedQualityTier,
): ResolvedQualityTier | null {
  if (state.cooldownRemainingSec > 0) {
    state.cooldownRemainingSec = Math.max(0, state.cooldownRemainingSec - windowDurationSec);
    state.lowFpsStreak = 0;
    state.highFpsStreak = 0;
    return null;
  }

  // Ignore early-run shader/asset warm-up spikes so transient load hitches never permanently downgrade quality
  if (elapsedRunSec < AUTO_QUALITY_WARMUP_SEC) {
    state.lowFpsStreak = 0;
    state.highFpsStreak = 0;
    return null;
  }

  if (avgFps < AUTO_QUALITY_STEP_DOWN_FPS) {
    state.lowFpsStreak += 1;
    state.highFpsStreak = 0;
    if (state.lowFpsStreak >= AUTO_QUALITY_STEP_DOWN_STREAK) {
      const next = stepDownQuality(currentTier);
      if (next) {
        state.lowFpsStreak = 0;
        state.cooldownRemainingSec = AUTO_QUALITY_COOLDOWN_SEC;
        return next;
      }
    }
    return null;
  }

  if (avgFps >= AUTO_QUALITY_STEP_UP_FPS) {
    state.highFpsStreak += 1;
    state.lowFpsStreak = 0;
    if (state.highFpsStreak >= AUTO_QUALITY_STEP_UP_STREAK) {
      const next = stepUpQuality(currentTier, ceilingTier);
      if (next) {
        state.highFpsStreak = 0;
        state.cooldownRemainingSec = AUTO_QUALITY_COOLDOWN_SEC;
        return next;
      }
    }
    return null;
  }

  state.lowFpsStreak = 0;
  state.highFpsStreak = 0;
  return null;
}

