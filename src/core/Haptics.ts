export function triggerHaptic(enabled: boolean, pattern: number | number[]): void {
  if (!enabled) return;
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignore blocked vibration before gesture
    }
  }
}
