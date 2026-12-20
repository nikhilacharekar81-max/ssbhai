export type AppLocale = 'en' | 'hinglish';

export const APP_LOCALES: readonly { id: AppLocale; label: string }[] = [
  { id: 'en', label: 'EN' },
  { id: 'hinglish', label: 'HINGLISH' },
];

export const STRINGS_EN = {
  // Title / Intro
  brandTitle: 'SHERU BHAI',
  brandSubtitle: 'MUMBAI LUXURY RUN',
  ctaStartRun: 'RUN FROM AUDIT',
  ctaVault: 'LUXURY VAULT',
  ctaWardrobe: 'OUTFITS',
  ctaModes: 'MODES',
  bestLabel: 'BEST',
  coinsLabel: 'COINS',
  keysLabel: 'KEYS',
  boardsLabel: 'BOARDS',

  // Pause & Resume
  pauseTitle: 'CHASE PAUSED',
  resumeCta: 'RESUME CHASE',
  restartCta: 'RESTART RUN',
  homeCta: 'MAIN MENU',
  photoModeCta: 'PHOTO MODE',
  photoModeTitle: 'PHOTO MODE',
  photoModeAngle: 'ANGLE',
  photoModeZoom: 'ZOOM',
  photoModeExit: 'EXIT PHOTO',
  photoModeHint: 'Hide UI or snap a clean screenshot',

  // Game Over / Revive
  reviveTitle: 'CAUGHT BY AUDIT!',
  reviveSkip: 'ACCEPT FATE',
  gameOverTitle: 'AUDIT COMPLETE',
  newRecordBadge: 'NEW RECORD!',
  playAgainCta: 'RUN AGAIN',

  // Settings & Accessibility
  settingsTitle: 'SETTINGS',
  settingAudio: 'SFX',
  settingMusic: 'MUSIC',
  settingQuality: 'QUALITY',
  settingMotion: 'REDUCE MOTION',
  settingHaptics: 'HAPTICS',
  settingHighContrast: 'HIGH CONTRAST',
  settingHighContrastHint: 'Sharp chevron/stripe shapes for jump vs slide obstacles',
  settingLanguage: 'LANGUAGE',

  // HUD & Bonus Modes
  botRaceLabel: 'RIVAL SPRINT',
  botRaceYouWin: 'YOU BEAT RIVAL!',
  botRaceRivalWins: 'RIVAL FINISHED FIRST',
  mutatorLabel: 'MUTATOR',
  lavaWarning: 'STAY HIGH!',
  coinlessHint: 'COINLESS SPRINT',
} as const;

export type StringKey = keyof typeof STRINGS_EN;

const STRINGS_HINGLISH: Partial<Record<StringKey, string>> = {
  brandSubtitle: 'MUMBAI LUXURY BHAGAM-BHAAG',
  ctaStartRun: 'AUDIT SE BHAAG!',
  ctaVault: 'KHAZANA VAULT',
  ctaWardrobe: 'KAPDE & STYLE',
  ctaModes: 'MODES',
  pauseTitle: 'THODA RUKO BHAI',
  resumeCta: 'PHIR SE BHAAG',
  restartCta: 'NAYA RUN',
  homeCta: 'MAIN MENU',
  photoModeCta: 'PHOTO MODE',
  photoModeExit: 'WAPAS',
  reviveTitle: 'INSPECTOR NE PAKAD LIYA!',
  reviveSkip: 'CHHOD DO',
  gameOverTitle: 'AUDIT KHATAM',
  newRecordBadge: 'NAYA RECORD!',
  playAgainCta: 'EK AUR RUN',
  settingsTitle: 'SETTINGS',
  settingHighContrast: 'HIGH CONTRAST',
  settingLanguage: 'BHASHA',
  botRaceLabel: 'SPRINT RACE',
  botRaceYouWin: 'SHERU JEETA!',
  botRaceRivalWins: 'RIVAL AAGE NIKLA',
  lavaWarning: 'UPAR RAHO!',
};

const DICTIONARIES: Record<AppLocale, Partial<Record<StringKey, string>>> = {
  en: STRINGS_EN,
  hinglish: STRINGS_HINGLISH,
};

export function normalizeLocale(value: unknown): AppLocale {
  return value === 'hinglish' ? 'hinglish' : 'en';
}

export function t(key: StringKey, locale: AppLocale = 'en'): string {
  const dict = DICTIONARIES[locale] ?? STRINGS_EN;
  return dict[key] ?? STRINGS_EN[key];
}
