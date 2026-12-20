/**
 * Pure, framework-free audio sample helpers for Sheru Bhai:
 * - Asset URLs referencing the uploaded Mumbai audio kit in public/assets/aistudio/
 * - Pitch-scaled coin playbackRate synced to the existing pentatonic streak ramp
 * - Automatic silence-trimming loop bounds for seamless BGM looping
 * - Dynamic playback profiles for menu / run / boost music and whistle stings
 */
import { computeCoinStreakFrequencyHz } from '../game/juice';

export type WhistleKind = 'start' | 'stumble' | 'caught';
export type BgmMode = 'menu' | 'run' | 'boost';

export const AUDIO_SAMPLE_URLS = {
  whistle: './assets/aistudio/sfx_whistle_87f4c224.wav',
  stumble: './assets/aistudio/sfx_stumble_ef926804.wav',
  coin: './assets/aistudio/sfx_coin_72cba2a4.wav',
  bgm: './assets/aistudio/bgm_mumbai_e0f87607.mp3',
} as const;

export interface WhistlePlaybackProfile {
  rate: number;
  delaySec: number;
  gain: number;
}

export interface BgmPlaybackProfile {
  volume: number;
  lowpassHz: number;
  playbackRate: number;
}

export interface LoopBounds {
  loopStart: number;
  loopEnd: number;
}

const BASE_COIN_HZ = computeCoinStreakFrequencyHz(0, false);

export function computeCoinPlaybackRate(streakCount: number, isDiamondBonus = false): number {
  const targetHz = computeCoinStreakFrequencyHz(streakCount, isDiamondBonus);
  const raw = targetHz / BASE_COIN_HZ;
  return Math.max(0.95, Math.min(2.8, Number(raw.toFixed(4))));
}

export function getWhistlePlaybackProfile(kind: WhistleKind): WhistlePlaybackProfile {
  if (kind === 'start') {
    return { rate: 1.04, delaySec: 0.08, gain: 0.42 };
  }
  if (kind === 'caught') {
    return { rate: 0.9, delaySec: 0.07, gain: 0.48 };
  }
  return { rate: 1.02, delaySec: 0.055, gain: 0.46 };
}

export function getBgmPlaybackProfile(mode: BgmMode): BgmPlaybackProfile {
  if (mode === 'menu') {
    return { volume: 0.34, lowpassHz: 1850, playbackRate: 0.98 };
  }
  if (mode === 'boost') {
    return { volume: 0.68, lowpassHz: 18000, playbackRate: 1.03 };
  }
  return { volume: 0.56, lowpassHz: 15000, playbackRate: 1.0 };
}

/**
 * Finds the first and last non-silent samples so MP3 encoder padding never
 * leaves an audible gap when looping Web Audio AudioBufferSourceNode.
 */
export function computeLoopBounds(
  channelData: Float32Array,
  sampleRate: number,
  threshold = 0.008,
): LoopBounds {
  const len = channelData.length;
  if (len === 0 || sampleRate <= 0) {
    return { loopStart: 0, loopEnd: 0 };
  }
  const duration = len / sampleRate;
  let first = 0;
  while (first < len && Math.abs(channelData[first]) < threshold) {
    first++;
  }
  let last = len - 1;
  while (last > first && Math.abs(channelData[last]) < threshold) {
    last--;
  }
  if (last - first < sampleRate * 0.5) {
    return { loopStart: 0, loopEnd: duration };
  }
  const padSamples = Math.floor(sampleRate * 0.01);
  const startSample = Math.max(0, first - padSamples);
  const endSample = Math.min(len, last + padSamples);
  return {
    loopStart: Number((startSample / sampleRate).toFixed(4)),
    loopEnd: Number((endSample / sampleRate).toFixed(4)),
  };
}
