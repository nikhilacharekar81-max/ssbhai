export const WORD_HUNT_LETTERS = ['S', 'H', 'E', 'R', 'U'] as const;
export type WordHuntLetter = (typeof WORD_HUNT_LETTERS)[number];

export const DAILY_WORD_POOL = ['SHERU', 'BOMBY', 'CRORE', 'GOLDS', 'ROYAL'] as const;
export const WORD_HUNT_BONUS_COINS = 500;
export const DAILY_WORD_BONUS_COINS = 650;
export const WORD_HUNT_SPAWN_MIN_DISTANCE_M = 60;
export const WORD_HUNT_SPAWN_COOLDOWN_WAVES = 3;

export function getDailyWordForDateKey(dateKey: string): string {
  let hash = 0;
  for (let i = 0; i < dateKey.length; i++) {
    hash = (hash * 31 + dateKey.charCodeAt(i)) >>> 0;
  }
  return DAILY_WORD_POOL[hash % DAILY_WORD_POOL.length] ?? 'SHERU';
}

export function getWordLetters(word: string = 'SHERU'): string[] {
  return word.toUpperCase().slice(0, 5).split('');
}

export function getWordLetterListFromMask(mask: number, wordLength: number = WORD_HUNT_LETTERS.length): boolean[] {
  return Array.from({ length: wordLength }, (_, idx) => Boolean(mask & (1 << idx)));
}

export function getNextNeededLetterIndex(mask: number, wordLength: number = WORD_HUNT_LETTERS.length): number {
  for (let i = 0; i < wordLength; i++) {
    if ((mask & (1 << i)) === 0) {
      return i;
    }
  }
  return 0;
}

export function isWordHuntComplete(mask: number, wordLength: number = WORD_HUNT_LETTERS.length): boolean {
  const fullMask = (1 << wordLength) - 1;
  return (mask & fullMask) === fullMask;
}

export function markWordLetterCollected(
  mask: number,
  letterIndex: number,
  wordLength: number = WORD_HUNT_LETTERS.length,
): { nextMask: number; completedWord: boolean; alreadyHad: boolean } {
  const bit = 1 << letterIndex;
  const alreadyHad = Boolean(mask & bit);
  const combined = mask | bit;
  if (isWordHuntComplete(combined, wordLength)) {
    return { nextMask: 0, completedWord: true, alreadyHad };
  }
  return { nextMask: combined, completedWord: false, alreadyHad };
}

export function shouldSpawnWordLetter(
  wavesSinceLetter: number,
  distanceMeters: number,
  jetpackActive: boolean,
): boolean {
  return !jetpackActive && distanceMeters >= WORD_HUNT_SPAWN_MIN_DISTANCE_M && wavesSinceLetter >= WORD_HUNT_SPAWN_COOLDOWN_WAVES;
}
