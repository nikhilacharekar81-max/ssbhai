export const HITSTOP_DURATIONS = {
  stumble: 0.048,
  shieldSave: 0.068,
  crash: 0.088,
} as const;

export const COIN_PITCH_SEMITONES = [
  0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28, 31, 33, 36, 36,
] as const;

export function computeCoinStreakFrequencyHz(streakIndex: number, isBonus = false): number {
  const safeIdx = Math.max(0, Math.min(COIN_PITCH_SEMITONES.length - 1, Math.floor(streakIndex)));
  const baseHz = 740 * Math.pow(2, COIN_PITCH_SEMITONES[safeIdx] / 12);
  return isBonus ? baseHz * 1.25 : baseHz;
}

/**
 * Brief impact freeze-frame controller that preserves camera/VFX smoothness
 * while momentarily pausing obstacle/player simulation for studio hit weight.
 */
export class HitstopController {
  private remainingSec = 0;

  trigger(durationSec: number): void {
    const safe = Number.isFinite(durationSec) ? Math.max(0, Math.min(0.18, durationSec)) : 0;
    this.remainingSec = Math.max(this.remainingSec, safe);
  }

  reset(): void {
    this.remainingSec = 0;
  }

  isFrozen(): boolean {
    return this.remainingSec > 0;
  }

  /** Consumes real dt and returns simulation dt (0 while frozen, remainder once released). */
  consume(dt: number): number {
    const safeDt = Math.max(0, Math.min(0.05, dt));
    if (this.remainingSec <= 0) return safeDt;
    if (safeDt <= this.remainingSec) {
      this.remainingSec -= safeDt;
      return 0;
    }
    const simDt = safeDt - this.remainingSec;
    this.remainingSec = 0;
    return simDt;
  }
}

export interface FlashSnapshot {
  opacity: number;
  colorHex: string;
}

export class ImpactFlashController {
  private opacity = 0;
  private decayRate = 5.5;
  private colorHex = '#fff6dc';

  trigger(peakOpacity: number, colorHex = '#fff6dc', decayRate = 5.5): void {
    const safePeak = Math.max(0, Math.min(0.65, peakOpacity));
    if (safePeak >= this.opacity) {
      this.opacity = safePeak;
      this.colorHex = colorHex;
      this.decayRate = Math.max(1.5, decayRate);
    }
  }

  reset(): void {
    this.opacity = 0;
  }

  step(dt: number): FlashSnapshot {
    if (this.opacity > 0) {
      const safeDt = Math.max(0, Math.min(0.1, dt));
      this.opacity *= Math.exp(-safeDt * this.decayRate);
      if (this.opacity < 0.008) {
        this.opacity = 0;
      }
    }
    return { opacity: this.opacity, colorHex: this.colorHex };
  }
}
