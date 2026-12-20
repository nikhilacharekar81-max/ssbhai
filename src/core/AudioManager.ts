/**
 * Procedural Web Audio engine:
 * - Escalating pentatonic coin chimes
 * - Stride-synced footsteps & heavy land thud with roof metal resonance
 * - Pitch/volume randomized swipe, jump, slide, near-miss, and inspector whistle stings
 * - 136 BPM 64-step Mumbai Surf-Funk electronic soundtrack with lounge menu, run, and boost modes
 *   plus smooth continuous ambient loops for Jetpack, Magnet, and Tax Inspector proximity
 */
import { computeCoinStreakFrequencyHz } from '../game/juice';
import {
  AUDIO_SAMPLE_URLS,
  computeCoinPlaybackRate,
  computeLoopBounds,
  getBgmPlaybackProfile,
  getWhistlePlaybackProfile,
  LoopBounds,
  WhistleKind,
} from './audioSamples';
import {
  PASSING_AUDIO_VOICE_COUNT,
  PassingBusCue,
  selectPassingVoices,
} from '../game/oncomingMotion';

interface PassingBusVoice {
  busId: number | null;
  filter: BiquadFilterNode;
  hum: OscillatorNode;
  panner: StereoPannerNode | null;
  gain: GainNode;
}

export type MusicState = 'menu' | 'run' | 'boost';

const MELODY_64: readonly number[] = [
  // Bar 1 (Em)
  493.88, 0, 587.33, 659.25, 0, 587.33, 493.88, 0, 392.0, 440.0, 493.88, 0, 659.25, 0, 587.33, 0,
  // Bar 2 (C)
  523.25, 0, 587.33, 659.25, 0, 523.25, 440.0, 0, 392.0, 0, 523.25, 0, 493.88, 0, 440.0, 0,
  // Bar 3 (G)
  392.0, 0, 493.88, 587.33, 0, 783.99, 739.99, 0, 659.25, 587.33, 493.88, 0, 587.33, 0, 659.25, 0,
  // Bar 4 (D -> B7 turnaround)
  587.33, 0, 659.25, 739.99, 0, 659.25, 587.33, 0, 622.25, 0, 493.88, 587.33, 659.25, 0, 739.99, 0,
];

const BASS_64: readonly number[] = [
  // Bar 1 (Em octave bounce)
  82.41, 0, 164.81, 0, 82.41, 98.0, 123.47, 0, 82.41, 0, 164.81, 123.47, 98.0, 0, 123.47, 146.83,
  // Bar 2 (C)
  65.41, 0, 130.81, 0, 65.41, 82.41, 98.0, 0, 65.41, 0, 130.81, 98.0, 82.41, 0, 98.0, 123.47,
  // Bar 3 (G)
  98.0, 0, 196.0, 0, 98.0, 123.47, 146.83, 0, 98.0, 0, 196.0, 146.83, 123.47, 0, 146.83, 185.0,
  // Bar 4 (D -> B7)
  73.42, 0, 146.83, 0, 73.42, 92.5, 110.0, 0, 123.47, 0, 246.94, 185.0, 146.83, 0, 155.56, 123.47,
];

const CHORDS_4BAR: readonly (readonly number[])[] = [
  [164.81, 196.0, 246.94], // Em
  [130.81, 164.81, 196.0], // C
  [196.0, 246.94, 293.66], // G
  [146.83, 185.0, 220.0], // D
  [123.47, 155.56, 185.0], // B7 turnaround (bar 4 beat 3)
];

function microVar(min = 0.92, max = 1.08): number {
  return min + Math.random() * (max - min);
}

export class AudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private muted = false;
  private musicMuted = false;
  private musicPlaying = false;
  private musicState: MusicState = 'run';
  private musicStep = 0;
  private nextStepTime = 0;
  private musicTimer: number | null = null;
  private dangerLevel = 0;
  private boostStemActive = false;
  private adaptiveStemTimer: number | null = null;
  private adaptiveStep = 0;
  private nextAdaptiveTime = 0;

  private coinCombo = 0;
  private lastCoinTime = 0;

  private loopNodesReady = false;
  private jetpackLoopGain: GainNode | null = null;
  private magnetLoopGain: GainNode | null = null;
  private dangerLoopGain: GainNode | null = null;
  private passingVoices: PassingBusVoice[] = [];
  private loopSources: Array<{ stop: () => void }> = [];

  private samplesRequested = false;
  private whistleBuffer: AudioBuffer | null = null;
  private stumbleBuffer: AudioBuffer | null = null;
  private coinBuffer: AudioBuffer | null = null;
  private bgmBuffer: AudioBuffer | null = null;
  private bgmLoopBounds: LoopBounds = { loopStart: 0, loopEnd: 0 };
  private bgmFilter: BiquadFilterNode | null = null;
  private bgmSource: AudioBufferSourceNode | null = null;
  private bgmPausedOffset = 0;
  private bgmStartedAtCtxTime = 0;

  unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.72;
      this.masterGain.connect(this.ctx.destination);

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.musicMuted ? 0 : getBgmPlaybackProfile(this.musicState).volume;
      this.musicGain.connect(this.masterGain);

      this.bgmFilter = this.ctx.createBiquadFilter();
      this.bgmFilter.type = 'lowpass';
      this.bgmFilter.Q.value = 0.7;
      this.bgmFilter.frequency.value = getBgmPlaybackProfile(this.musicState).lowpassHz;
      this.bgmFilter.connect(this.musicGain);

      this.noiseBuffer = this.buildNoiseBuffer(this.ctx);
      this.ensureAmbientLoops();
      this.preloadSamples();
    }
    const state = this.ctx.state as string;
    if (state === 'suspended' || state === 'interrupted') {
      void this.ctx.resume();
    }
  }

  private preloadSamples(): void {
    if (this.samplesRequested || !this.ctx) return;
    this.samplesRequested = true;
    const ctx = this.ctx;

    const loadBuffer = async (url: string): Promise<AudioBuffer | null> => {
      try {
        const res = await fetch(url);
        if (!res.ok) return null;
        const arr = await res.arrayBuffer();
        if (this.ctx !== ctx) return null;
        return await ctx.decodeAudioData(arr.slice(0));
      } catch {
        return null;
      }
    };

    void loadBuffer(AUDIO_SAMPLE_URLS.whistle).then((buf) => {
      if (buf && this.ctx === ctx) this.whistleBuffer = buf;
    });
    void loadBuffer(AUDIO_SAMPLE_URLS.stumble).then((buf) => {
      if (buf && this.ctx === ctx) this.stumbleBuffer = buf;
    });
    void loadBuffer(AUDIO_SAMPLE_URLS.coin).then((buf) => {
      if (buf && this.ctx === ctx) this.coinBuffer = buf;
    });
    void loadBuffer(AUDIO_SAMPLE_URLS.bgm).then((buf) => {
      if (!buf || this.ctx !== ctx) return;
      this.bgmBuffer = buf;
      this.bgmLoopBounds = computeLoopBounds(buf.getChannelData(0), buf.sampleRate);
      if (this.musicPlaying && !this.bgmSource) {
        this.stopProceduralScheduler();
        this.startBgmLoop();
      }
    });
  }

  private ensureAmbientLoops(): void {
    if (this.loopNodesReady || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    this.loopNodesReady = true;

    // 1. Jetpack turbine hum + filtered air rush
    const jetSrc = this.ctx.createBufferSource();
    jetSrc.buffer = this.noiseBuffer;
    jetSrc.loop = true;
    const jetFilter = this.ctx.createBiquadFilter();
    jetFilter.type = 'bandpass';
    jetFilter.frequency.value = 540;
    jetFilter.Q.value = 0.8;
    const jetHum = this.ctx.createOscillator();
    jetHum.type = 'triangle';
    jetHum.frequency.value = 112;
    this.jetpackLoopGain = this.ctx.createGain();
    this.jetpackLoopGain.gain.value = 0;
    jetSrc.connect(jetFilter);
    jetFilter.connect(this.jetpackLoopGain);
    jetHum.connect(this.jetpackLoopGain);
    this.jetpackLoopGain.connect(this.masterGain);
    jetSrc.start();
    jetHum.start();
    this.loopSources.push(jetSrc, jetHum);

    // 2. Magnet shimmering harmonic hum
    const magOscA = this.ctx.createOscillator();
    const magOscB = this.ctx.createOscillator();
    magOscA.type = 'sine';
    magOscB.type = 'triangle';
    magOscA.frequency.value = 293.66;
    magOscB.frequency.value = 440.0;
    this.magnetLoopGain = this.ctx.createGain();
    this.magnetLoopGain.gain.value = 0;
    magOscA.connect(this.magnetLoopGain);
    magOscB.connect(this.magnetLoopGain);
    this.magnetLoopGain.connect(this.masterGain);
    magOscA.start();
    magOscB.start();
    this.loopSources.push(magOscA, magOscB);

    // 3. Tax Inspector close-chase tension rumble
    const dangerOsc = this.ctx.createOscillator();
    dangerOsc.type = 'sawtooth';
    dangerOsc.frequency.value = 68;
    const dangerLp = this.ctx.createBiquadFilter();
    dangerLp.type = 'lowpass';
    dangerLp.frequency.value = 190;
    this.dangerLoopGain = this.ctx.createGain();
    this.dangerLoopGain.gain.value = 0;
    dangerOsc.connect(dangerLp);
    dangerLp.connect(this.dangerLoopGain);
    this.dangerLoopGain.connect(this.masterGain);
    dangerOsc.start();
    this.loopSources.push(dangerOsc);

    // 4. 3-voice stereo passing-bus whoosh pool (zero per-frame allocations)
    for (let i = 0; i < PASSING_AUDIO_VOICE_COUNT; i++) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      noise.loop = true;

      const hum = this.ctx.createOscillator();
      hum.type = 'sawtooth';
      hum.frequency.value = 62 + i * 6;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 280;
      filter.Q.value = 0.85;

      const gain = this.ctx.createGain();
      gain.gain.value = 0;

      const panner = typeof this.ctx.createStereoPanner === 'function'
        ? this.ctx.createStereoPanner()
        : null;

      noise.connect(filter);
      hum.connect(filter);
      filter.connect(gain);
      if (panner) {
        gain.connect(panner);
        panner.connect(this.masterGain);
      } else {
        gain.connect(this.masterGain);
      }

      noise.start();
      hum.start();
      this.loopSources.push(noise, hum);
      this.passingVoices.push({ busId: null, filter, hum, panner, gain });
    }
  }

  updatePassingBuses(cues: readonly PassingBusCue[], inTunnel: boolean): void {
    if (!this.ctx || !this.loopNodesReady || this.passingVoices.length === 0) return;
    const now = this.ctx.currentTime;
    if (this.muted) {
      for (const v of this.passingVoices) {
        v.busId = null;
        v.gain.gain.setTargetAtTime(0, now, 0.04);
      }
      return;
    }

    const active = selectPassingVoices(cues, inTunnel, this.passingVoices.length);
    const assigned = new Set<number>();

    // Keep existing voices pinned to the same bus ID to avoid abrupt voice swaps
    for (const v of this.passingVoices) {
      if (v.busId === null) continue;
      const match = active.find((item) => item.id === v.busId);
      if (match) {
        assigned.add(match.id);
        const dopplerShift = inTunnel ? 1.0 + Math.min(0.14, match.mix.gain * 1.1) : 1.0 + Math.min(0.06, match.mix.gain * 0.45);
        v.hum.frequency.setTargetAtTime((inTunnel ? 74 : 58) * dopplerShift, now, 0.05);
        v.filter.Q.setTargetAtTime(inTunnel ? 1.45 : 0.85, now, 0.06);
        v.gain.gain.setTargetAtTime(match.mix.gain * (inTunnel ? 1.18 : 1.0), now, 0.045);
        v.filter.frequency.setTargetAtTime(match.mix.filterHz * (inTunnel ? 1.12 : 1.0), now, 0.05);
        v.panner?.pan.setTargetAtTime(Math.max(-0.92, Math.min(0.92, match.mix.pan * 1.12)), now, 0.04);
      } else {
        v.busId = null;
        v.gain.gain.setTargetAtTime(0, now, 0.08);
      }
    }

    // Assign newly active buses to idle voices with subtle per-bus pitch variation
    for (const item of active) {
      if (assigned.has(item.id)) continue;
      const free = this.passingVoices.find((v) => v.busId === null);
      if (!free) break;
      free.busId = item.id;
      const baseHz = inTunnel ? 74 : 58;
      free.hum.frequency.setTargetAtTime(baseHz * microVar(0.9, 1.1), now, 0.03);
      free.filter.Q.setTargetAtTime(inTunnel ? 1.45 : 0.85, now, 0.06);
      free.gain.gain.setTargetAtTime(item.mix.gain * (inTunnel ? 1.18 : 1.0), now, 0.05);
      free.filter.frequency.setTargetAtTime(item.mix.filterHz * (inTunnel ? 1.12 : 1.0), now, 0.05);
      free.panner?.pan.setTargetAtTime(Math.max(-0.92, Math.min(0.92, item.mix.pan * 1.12)), now, 0.04);
    }
  }

  setAmbientLoops(opts: {
    jetpackActive: boolean;
    magnetActive: boolean;
    dangerLevel: number;
    boostActive?: boolean;
  }): void {
    this.dangerLevel = Math.max(0, Math.min(1, opts.dangerLevel));
    this.boostStemActive = Boolean(opts.boostActive || opts.jetpackActive);
    if (!this.ctx || !this.loopNodesReady) return;
    const now = this.ctx.currentTime;
    const active = !this.muted && this.musicPlaying;
    const jetTarget = active && opts.jetpackActive ? 0.085 : 0;
    const magTarget = active && opts.magnetActive ? 0.038 : 0;
    const dangerTarget = active && this.dangerLevel > 0.15 ? 0.055 * this.dangerLevel : 0;
    this.jetpackLoopGain?.gain.setTargetAtTime(jetTarget, now, 0.12);
    this.magnetLoopGain?.gain.setTargetAtTime(magTarget, now, 0.14);
    this.dangerLoopGain?.gain.setTargetAtTime(dangerTarget, now, 0.10);

    if (active && (this.dangerLevel > 0.2 || this.boostStemActive) && this.adaptiveStemTimer === null) {
      this.nextAdaptiveTime = this.ctx.currentTime + 0.02;
      this.adaptiveStemTimer = window.setInterval(() => this.runAdaptiveStems(), 42);
    } else if ((!active || (this.dangerLevel <= 0.2 && !this.boostStemActive)) && this.adaptiveStemTimer !== null) {
      clearInterval(this.adaptiveStemTimer);
      this.adaptiveStemTimer = null;
    }
  }

  silenceAmbientLoops(): void {
    if (this.adaptiveStemTimer !== null) {
      clearInterval(this.adaptiveStemTimer);
      this.adaptiveStemTimer = null;
    }
    if (!this.ctx || !this.loopNodesReady) return;
    const now = this.ctx.currentTime;
    this.jetpackLoopGain?.gain.setTargetAtTime(0, now, 0.05);
    this.magnetLoopGain?.gain.setTargetAtTime(0, now, 0.05);
    this.dangerLoopGain?.gain.setTargetAtTime(0, now, 0.05);
    for (const v of this.passingVoices) {
      v.busId = null;
      v.gain.gain.setTargetAtTime(0, now, 0.05);
    }
  }

  setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(mute ? 0 : 0.72, this.ctx.currentTime, 0.03);
    }
    if (mute) {
      this.silenceAmbientLoops();
    }
  }

  setMusicMuted(mute: boolean): void {
    this.musicMuted = mute;
    if (this.musicGain && this.ctx) {
      const profile = getBgmPlaybackProfile(this.musicState);
      this.musicGain.gain.setTargetAtTime(mute ? 0 : profile.volume, this.ctx.currentTime, 0.04);
    }
  }

  setMusicState(state: MusicState): void {
    if (this.musicState === state) return;
    this.musicState = state;
    this.applyBgmState(0.28);
  }

  private applyBgmState(timeConstant = 0.12): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const profile = getBgmPlaybackProfile(this.musicState);
    if (this.musicGain && !this.musicMuted) {
      this.musicGain.gain.setTargetAtTime(profile.volume, now, timeConstant);
    }
    if (this.bgmFilter) {
      this.bgmFilter.frequency.setTargetAtTime(profile.lowpassHz, now, timeConstant);
    }
    if (this.bgmSource) {
      this.bgmSource.playbackRate.setTargetAtTime(profile.playbackRate, now, timeConstant);
    }
  }

  isMusicMuted(): boolean {
    return this.musicMuted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  setDangerLevel(v: number): void {
    this.dangerLevel = Math.max(0, Math.min(1, v));
  }

  private stopProceduralScheduler(): void {
    if (this.musicTimer !== null) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  private startBgmLoop(resumeFromOffset = false): void {
    if (!this.ctx || !this.bgmBuffer || !this.bgmFilter) return;
    this.stopBgmLoop(false);
    const src = this.ctx.createBufferSource();
    src.buffer = this.bgmBuffer;
    src.loop = true;
    const duration = this.bgmBuffer.duration;
    const hasCustomLoop =
      this.bgmLoopBounds.loopEnd > this.bgmLoopBounds.loopStart + 0.5 &&
      this.bgmLoopBounds.loopEnd <= duration;
    const loopStart = hasCustomLoop ? this.bgmLoopBounds.loopStart : 0;
    const loopEnd = hasCustomLoop ? this.bgmLoopBounds.loopEnd : Math.max(0, duration - 0.1);
    if (hasCustomLoop) {
      src.loopStart = loopStart;
      src.loopEnd = loopEnd;
    }
    const loopLen = Math.max(0.1, loopEnd - loopStart);
    const startOffset = resumeFromOffset
      ? loopStart + (((this.bgmPausedOffset - loopStart) % loopLen + loopLen) % loopLen)
      : Math.max(0, Math.min(loopStart, Math.max(0, duration - 0.1)));
    const profile = getBgmPlaybackProfile(this.musicState);
    src.playbackRate.value = profile.playbackRate;
    src.connect(this.bgmFilter);
    src.start(0, startOffset);
    this.bgmPausedOffset = startOffset;
    this.bgmStartedAtCtxTime = this.ctx.currentTime;
    this.bgmSource = src;
    this.applyBgmState(0.08);
  }

  private stopBgmLoop(captureOffset: boolean): void {
    if (!this.bgmSource) return;
    if (captureOffset && this.ctx && this.bgmBuffer) {
      const rate = this.bgmSource.playbackRate.value || 1;
      const elapsed = Math.max(0, (this.ctx.currentTime - this.bgmStartedAtCtxTime) * rate);
      const duration = this.bgmBuffer.duration;
      const hasCustomLoop =
        this.bgmLoopBounds.loopEnd > this.bgmLoopBounds.loopStart + 0.5 &&
        this.bgmLoopBounds.loopEnd <= duration;
      const loopStart = hasCustomLoop ? this.bgmLoopBounds.loopStart : 0;
      const loopEnd = hasCustomLoop ? this.bgmLoopBounds.loopEnd : Math.max(0, duration - 0.1);
      const loopLen = Math.max(0.1, loopEnd - loopStart);
      this.bgmPausedOffset =
        loopStart + (((this.bgmPausedOffset - loopStart + elapsed) % loopLen + loopLen) % loopLen);
    }
    try {
      this.bgmSource.stop();
      this.bgmSource.disconnect();
    } catch {
      // Ignore already-stopped source nodes
    }
    this.bgmSource = null;
  }

  startMusic(): void {
    this.unlock();
    if (this.musicPlaying || !this.ctx) return;
    this.musicPlaying = true;
    this.bgmPausedOffset = 0;
    if (this.bgmBuffer) {
      this.stopProceduralScheduler();
      this.startBgmLoop(false);
    } else {
      this.musicStep = 0;
      this.nextStepTime = this.ctx.currentTime + 0.05;
      this.musicTimer = window.setInterval(() => this.scheduler(), 28);
    }
  }

  pauseMusic(): void {
    if (!this.musicPlaying) return;
    this.musicPlaying = false;
    this.silenceAmbientLoops();
    this.stopProceduralScheduler();
    this.stopBgmLoop(true);
  }

  resumeMusic(): void {
    this.unlock();
    if (this.musicPlaying || !this.ctx) return;
    this.musicPlaying = true;
    if (this.bgmBuffer) {
      this.stopProceduralScheduler();
      this.startBgmLoop(true);
    } else {
      this.nextStepTime = this.ctx.currentTime + 0.05;
      this.musicTimer = window.setInterval(() => this.scheduler(), 28);
    }
  }

  stopMusic(): void {
    this.musicPlaying = false;
    this.silenceAmbientLoops();
    this.stopProceduralScheduler();
    this.stopBgmLoop(false);
    this.bgmPausedOffset = 0;
    this.musicStep = 0;
  }

  playCoin(isDiamondBonus = false): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.lastCoinTime < 0.55) {
      this.coinCombo = Math.min(this.coinCombo + 1, 16);
    } else {
      this.coinCombo = 0;
    }
    this.lastCoinTime = now;

    if (this.coinBuffer) {
      const src = this.ctx.createBufferSource();
      const g = this.ctx.createGain();
      src.buffer = this.coinBuffer;
      src.playbackRate.value = computeCoinPlaybackRate(this.coinCombo, isDiamondBonus) * microVar(0.99, 1.01);
      g.gain.value = 0.28;
      src.connect(g);
      g.connect(this.masterGain);
      src.start(now);
      return;
    }

    const freq = computeCoinStreakFrequencyHz(this.coinCombo, isDiamondBonus);

    const osc = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc2.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.025, now + 0.08);
    osc2.frequency.setValueAtTime(freq * 2.0, now);

    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.16, now + 0.009);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.19);

    osc.connect(g);
    osc2.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc2.start(now);
    osc.stop(now + 0.20);
    osc2.stop(now + 0.20);

    // Subtle fifth sparkle accent every 8 consecutive coins in a line
    if (this.coinCombo > 0 && this.coinCombo % 8 === 0) {
      const accent = this.ctx.createOscillator();
      const ag = this.ctx.createGain();
      accent.type = 'sine';
      accent.frequency.setValueAtTime(freq * 1.5, now + 0.02);
      ag.gain.setValueAtTime(0.001, now + 0.02);
      ag.gain.linearRampToValueAtTime(0.09, now + 0.035);
      ag.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      accent.connect(ag);
      ag.connect(this.masterGain);
      accent.start(now + 0.02);
      accent.stop(now + 0.23);
    }
  }

  playSwipe(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const pitchVar = microVar(0.92, 1.09);
    const volVar = microVar(0.90, 1.08);
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(900 * pitchVar, now);
    filter.frequency.exponentialRampToValueAtTime(2400 * pitchVar, now + 0.09);
    filter.Q.value = 1.6;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.18 * volVar, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.12);
  }

  playJump(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const pitchVar = microVar(0.93, 1.08);
    const volVar = microVar(0.92, 1.07);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(195 * pitchVar, now);
    osc.frequency.exponentialRampToValueAtTime(530 * pitchVar, now + 0.14);

    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.22 * volVar, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  playSlide(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const pitchVar = microVar(0.91, 1.09);
    const volVar = microVar(0.90, 1.08);
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2200 * pitchVar, now);
    filter.frequency.exponentialRampToValueAtTime(420 * pitchVar, now + 0.22);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.20 * volVar, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.25);
  }

  playFastFall(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(340 * microVar(0.95, 1.05), now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.13);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.16, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  playFootstep(heavy = false, surface: 'road' | 'roof' = 'road', volumeScale = 1): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const safeScale = Math.max(0.2, Math.min(1.8, volumeScale));
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    const pitch = (heavy ? 120 : 95) * microVar(0.92, 1.08);
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.06);

    g.gain.setValueAtTime((heavy ? 0.22 : 0.09) * safeScale * microVar(0.92, 1.08), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.08);

    // Metallic coach rooftop resonance when running or landing on top of a bus!
    if (surface === 'roof') {
      const clang = this.ctx.createOscillator();
      const cg = this.ctx.createGain();
      clang.type = 'triangle';
      const metalFreq = (heavy ? 360 : 410) * microVar(0.94, 1.06);
      clang.frequency.setValueAtTime(metalFreq, now);
      clang.frequency.exponentialRampToValueAtTime(metalFreq * 0.62, now + 0.09);
      cg.gain.setValueAtTime((heavy ? 0.11 : 0.055) * safeScale, now);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.10);
      clang.connect(cg);
      cg.connect(this.masterGain);
      clang.start(now);
      clang.stop(now + 0.11);
    }
  }

  playEdgeBounce(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(140 * microVar(0.94, 1.06), now);
    osc.frequency.exponentialRampToValueAtTime(58, now + 0.075);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.11, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  playCountdownTick(isGo = false): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = isGo ? 'triangle' : 'sine';
    const baseFreq = isGo ? 880 : 520;
    osc.frequency.setValueAtTime(baseFreq, now);
    if (isGo) {
      osc.frequency.exponentialRampToValueAtTime(1174.66, now + 0.12);
    }
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(isGo ? 0.16 : 0.11, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, now + (isGo ? 0.22 : 0.12));
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + (isGo ? 0.24 : 0.13));
  }

  playWhistle(kind: WhistleKind = 'stumble'): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const profile = getWhistlePlaybackProfile(kind);
    const startAt = now + profile.delaySec;
    const pitchVar = microVar(0.97, 1.03);

    if (this.whistleBuffer) {
      const src = this.ctx.createBufferSource();
      const g = this.ctx.createGain();
      src.buffer = this.whistleBuffer;
      src.playbackRate.value = profile.rate * pitchVar;
      g.gain.value = profile.gain;
      src.connect(g);
      g.connect(this.masterGain);
      src.start(startAt);
      return;
    }

    // Fallback synth pea-whistle if sample is not decoded yet
    const w1 = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    w1.type = 'triangle';
    const baseFreq = 2420 * profile.rate * pitchVar;
    w1.frequency.setValueAtTime(baseFreq, startAt);
    w1.frequency.linearRampToValueAtTime(baseFreq * 1.18, startAt + 0.09);
    w1.frequency.linearRampToValueAtTime(baseFreq * 1.06, startAt + 0.23);

    g.gain.setValueAtTime(0.001, startAt);
    g.gain.linearRampToValueAtTime(0.16, startAt + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, startAt + 0.29);

    w1.connect(g);
    g.connect(this.masterGain);
    w1.start(startAt);
    w1.stop(startAt + 0.3);
  }

  playStumble(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    if (this.stumbleBuffer) {
      const src = this.ctx.createBufferSource();
      const g = this.ctx.createGain();
      src.buffer = this.stumbleBuffer;
      src.playbackRate.value = microVar(0.96, 1.04);
      g.gain.value = 0.56;
      src.connect(g);
      g.connect(this.masterGain);
      src.start(now);
    } else {
      this.playFootstep(true);
    }
    this.playWhistle('stumble');
  }

  playCrash(caughtByInspector = false): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    // Impact noise burst
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1400, now);
    filter.frequency.exponentialRampToValueAtTime(140, now + 0.45);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.36, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    src.connect(filter);
    filter.connect(ng);
    ng.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.46);

    if (caughtByInspector) {
      this.playWhistle('caught');
    }

    // Falling comedy brass sting
    const freqs = [392, 349, 293];
    freqs.forEach((f, idx) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'sawtooth';
      const t = now + 0.12 + idx * 0.13;
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * 0.86, t + 0.12);
      const lp = this.ctx!.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1100;
      g.gain.setValueAtTime(0.13, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 0.17);
    });
  }

  playPowerup(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.055;
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.18, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 0.25);
    });
  }

  playMilestone(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [587.33, 739.99, 880, 1174.66];
    notes.forEach((f, idx) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'sine';
      const t = now + idx * 0.07;
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.14, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  /** Approaching luxury coach dual-tone horn cue synced with road signal poles */
  playBusHorn(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const hornVar = microVar(0.96, 1.04);
    for (const baseFreq of [311.13, 392.0]) {
      const freq = baseFreq * hornVar;
      const osc = this.ctx.createOscillator();
      const lp = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.linearRampToValueAtTime(freq * 1.04, now + 0.14);
      osc.frequency.linearRampToValueAtTime(freq * 0.94, now + 0.38);
      lp.type = 'lowpass';
      lp.frequency.value = 1150;
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.08, now + 0.03);
      g.gain.setValueAtTime(0.075, now + 0.22);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.40);
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.42);
    }
  }

  /** Approaching tunnel metro/local twin-chord electric horn cue */
  playTrainHorn(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const hornVar = microVar(0.97, 1.03);
    for (const baseFreq of [233.08, 293.66, 349.23]) {
      const freq = baseFreq * hornVar;
      const osc = this.ctx.createOscillator();
      const lp = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.linearRampToValueAtTime(freq * 1.015, now + 0.18);
      osc.frequency.linearRampToValueAtTime(freq * 0.96, now + 0.56);
      lp.type = 'lowpass';
      lp.frequency.value = 980;
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.055, now + 0.045);
      g.gain.setValueAtTime(0.05, now + 0.34);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.60);
    }
  }

  playNearMiss(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const pitchVar = microVar(0.94, 1.08);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(660 * pitchVar, now);
    osc.frequency.exponentialRampToValueAtTime(1180 * pitchVar, now + 0.12);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.12, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  playWordLetter(letterIndex: number): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const semis = [0, 4, 7, 11, 12];
    const base = 587.33 * Math.pow(2, (semis[letterIndex % semis.length] ?? 0) / 12);
    [base, base * 1.5].forEach((freq, i) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      const t = now + i * 0.055;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.16, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 0.25);
    });
  }

  playJetpackLaunch(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(320, now);
    bp.frequency.exponentialRampToValueAtTime(1400, now + 0.35);
    bp.Q.value = 1.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.22, now + 0.06);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.44);
  }

  private scheduler(): void {
    if (!this.ctx || !this.musicPlaying) return;
    const stepLen = 60 / 136 / 4; // 136 BPM 16th-note pulse (~0.1103s)
    if (this.nextStepTime < this.ctx.currentTime - 0.35) {
      this.nextStepTime = this.ctx.currentTime;
    }
    while (this.nextStepTime < this.ctx.currentTime + 0.12) {
      this.scheduleStep(this.musicStep, this.nextStepTime, stepLen);
      this.nextStepTime += stepLen;
      this.musicStep = (this.musicStep + 1) % 64;
    }
  }

  private scheduleStep(step: number, time: number, stepLen: number): void {
    const bgmOut = this.bgmFilter ?? this.musicGain;
    if (!this.ctx || !bgmOut || this.muted || this.musicMuted) return;
    const barStep = step % 16;
    const barIdx = Math.floor(step / 16);
    const isMenu = this.musicState === 'menu';
    const boost = this.musicState === 'boost';
    const highEnergy = boost || (!isMenu && this.dangerLevel > 0.35);

    // 1. Punchy Dance / Lounge Kick
    const isKick = isMenu
      ? barStep === 0 || barStep === 8
      : barStep === 0 ||
        barStep === 6 ||
        barStep === 8 ||
        barStep === 14 ||
        (barIdx === 3 && barStep === 12);
    if (isKick) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(isMenu ? 112 : 138, time);
      osc.frequency.exponentialRampToValueAtTime(45, time + 0.095);
      g.gain.setValueAtTime(isMenu ? 0.14 : 0.24, time);
      g.gain.exponentialRampToValueAtTime(0.001, time + 0.13);
      osc.connect(g);
      g.connect(bgmOut);
      osc.start(time);
      osc.stop(time + 0.14);
    }

    // 2. Crisp Snare + Clap backbeat on beats 2 & 4 (plus turnaround fill on step 31/63)
    const isBackbeat = barStep === 4 || barStep === 12;
    const isGhostFill = (step === 31 || step === 62 || step === 63) && barStep >= 14;
    if (isBackbeat || isGhostFill) {
      const punch = this.ctx.createOscillator();
      const pg = this.ctx.createGain();
      punch.type = 'triangle';
      punch.frequency.setValueAtTime(isGhostFill ? 220 : 195, time);
      punch.frequency.exponentialRampToValueAtTime(92, time + 0.07);
      pg.gain.setValueAtTime(isGhostFill ? 0.06 : 0.11, time);
      pg.gain.exponentialRampToValueAtTime(0.001, time + 0.08);
      punch.connect(pg);
      pg.connect(bgmOut);
      punch.start(time);
      punch.stop(time + 0.085);

      if (this.noiseBuffer) {
        const snap = this.ctx.createBufferSource();
        snap.buffer = this.noiseBuffer;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1850;
        bp.Q.value = 0.85;
        const sg = this.ctx.createGain();
        sg.gain.setValueAtTime(isGhostFill ? 0.05 : 0.11, time);
        sg.gain.exponentialRampToValueAtTime(0.001, time + (isGhostFill ? 0.05 : 0.11));
        snap.connect(bp);
        bp.connect(sg);
        sg.connect(bgmOut);
        snap.start(time);
        snap.stop(time + 0.12);
      }
    }

    // 3. Driving Hi-Hat / Tambourine groove (offbeat open hat + crisp 16ths)
    if (this.noiseBuffer && (barStep % 2 === 1 || barStep % 4 === 2 || highEnergy)) {
      const isOffOpen = barStep % 4 === 2;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = isOffOpen ? 5800 : 7600;
      const g = this.ctx.createGain();
      const level = isOffOpen ? (highEnergy ? 0.065 : 0.048) : highEnergy ? 0.036 : 0.022;
      const decay = isOffOpen ? 0.075 : 0.03;
      g.gain.setValueAtTime(level, time);
      g.gain.exponentialRampToValueAtTime(0.001, time + decay);
      src.connect(hp);
      hp.connect(g);
      g.connect(bgmOut);
      src.start(time);
      src.stop(time + decay + 0.01);
    }

    // 4. Syncopated Octave Funk Bassline
    const bassFreq = BASS_64[step];
    if (bassFreq > 0) {
      const sub = this.ctx.createOscillator();
      const grit = this.ctx.createOscillator();
      const lp = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      sub.type = 'triangle';
      grit.type = 'sawtooth';
      sub.frequency.setValueAtTime(bassFreq, time);
      grit.frequency.setValueAtTime(bassFreq, time);
      lp.type = 'lowpass';
      const cutoff = 520 + (boost ? 340 : 0) + this.dangerLevel * 380;
      lp.frequency.setValueAtTime(cutoff * 1.4, time);
      lp.frequency.exponentialRampToValueAtTime(cutoff, time + stepLen * 1.2);
      g.gain.setValueAtTime(0.001, time);
      g.gain.linearRampToValueAtTime(0.14, time + 0.008);
      g.gain.exponentialRampToValueAtTime(0.001, time + stepLen * 1.45);
      sub.connect(lp);
      grit.connect(lp);
      lp.connect(g);
      g.connect(bgmOut);
      sub.start(time);
      grit.start(time);
      sub.stop(time + stepLen * 1.55);
      grit.stop(time + stepLen * 1.55);
    }

    // 5. Warm Electric Key Chord Stabs on beats 1 & 3 (steps 0, 8 per bar)
    if (barStep === 0 || barStep === 8) {
      const chordIdx = barIdx === 3 && barStep === 8 ? 4 : barIdx;
      const chord = CHORDS_4BAR[chordIdx] ?? CHORDS_4BAR[0];
      for (const noteFreq of chord) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(noteFreq, time);
        g.gain.setValueAtTime(0.001, time);
        g.gain.linearRampToValueAtTime(0.032, time + 0.015);
        g.gain.exponentialRampToValueAtTime(0.001, time + stepLen * 3.2);
        osc.connect(g);
        g.connect(bgmOut);
        osc.start(time);
        osc.stop(time + stepLen * 3.3);
      }
    }

    // 6. Dual-Oscillator Synth Lead Melody (softer electric-piano pluck in menu mode)
    const leadFreq = isMenu && barStep % 4 !== 0 ? 0 : MELODY_64[step];
    if (leadFreq > 0) {
      const oscA = this.ctx.createOscillator();
      const oscB = this.ctx.createOscillator();
      const lp = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      oscA.type = 'sawtooth';
      oscB.type = 'triangle';
      const targetFreq = boost ? leadFreq * 1.0 : leadFreq;
      oscA.frequency.setValueAtTime(targetFreq, time);
      oscB.frequency.setValueAtTime(targetFreq * (boost ? 2.0 : 1.004), time);
      lp.type = 'lowpass';
      lp.Q.value = 1.6;
      const startCut = boost ? 3200 : 2400;
      const endCut = boost ? 1150 : 760;
      lp.frequency.setValueAtTime(startCut + this.dangerLevel * 450, time);
      lp.frequency.exponentialRampToValueAtTime(endCut, time + stepLen * 1.6);

      g.gain.setValueAtTime(0.001, time);
      g.gain.linearRampToValueAtTime(boost ? 0.088 : 0.072, time + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, time + stepLen * 1.75);

      oscA.connect(lp);
      oscB.connect(lp);
      lp.connect(g);
      g.connect(bgmOut);
      oscA.start(time);
      oscB.start(time);
      oscA.stop(time + stepLen * 1.85);
      oscB.stop(time + stepLen * 1.85);
    }
  }

  private runAdaptiveStems(): void {
    if (!this.ctx || !this.masterGain || !this.musicPlaying || this.muted || this.musicMuted) return;
    const stepLen = 60 / 136 / 2; // 8th-note adaptive stem pulse (~0.2206s)
    if (this.nextAdaptiveTime < this.ctx.currentTime - 0.3) {
      this.nextAdaptiveTime = this.ctx.currentTime;
    }
    while (this.nextAdaptiveTime < this.ctx.currentTime + 0.1) {
      const t = this.nextAdaptiveTime;
      const step = this.adaptiveStep % 8;

      // Soft tension percussion pulse when Tax Inspector danger > 0.2
      if (this.dangerLevel > 0.2 && this.musicState !== 'menu') {
        const pulseAmt = Math.min(1, (this.dangerLevel - 0.2) / 0.8);
        if (step % 2 === 0 || pulseAmt > 0.6) {
          const osc = this.ctx.createOscillator();
          const g = this.ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(step % 4 === 0 ? 118 : 96, t);
          osc.frequency.exponentialRampToValueAtTime(48, t + 0.065);
          const vol = (0.022 + pulseAmt * 0.04) * (step % 2 === 0 ? 1 : 0.65);
          g.gain.setValueAtTime(vol, t);
          g.gain.exponentialRampToValueAtTime(0.0008, t + 0.08);
          osc.connect(g);
          g.connect(this.masterGain);
          osc.start(t);
          osc.stop(t + 0.09);
        }
      }

      // Bright synth shimmer arpeggio during Jetpack / 2x Boost
      if (this.boostStemActive && this.musicState === 'boost') {
        const shimmerNotes = [987.77, 1174.66, 1318.51, 1479.98, 1318.51, 1174.66, 1567.98, 1318.51];
        const freq = shimmerNotes[step];
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.018, t + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0008, t + stepLen * 0.9);
        osc.connect(g);
        g.connect(this.masterGain);
        osc.start(t);
        osc.stop(t + stepLen);
      }

      this.nextAdaptiveTime += stepLen;
      this.adaptiveStep = (this.adaptiveStep + 1) % 8;
    }
  }

  playToken(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    [784, 1046.5, 1318.5].forEach((freq, i) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'triangle';
      const t = now + i * 0.045;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.085, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 0.26);
    });
  }

  playCrateReveal(isMaharaja: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = isMaharaja
      ? [523.25, 659.25, 783.99, 1046.5, 1318.51]
      : [440, 554.37, 659.25, 880];
    notes.forEach((freq, i) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = isMaharaja ? 'sawtooth' : 'triangle';
      const lp = this.ctx!.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = isMaharaja ? 2600 : 1800;
      const t = now + i * 0.065;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(isMaharaja ? 0.075 : 0.085, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  private buildNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * 0.5);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  dispose(): void {
    this.stopMusic();
    for (const s of this.loopSources) {
      try {
        s.stop();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    this.loopSources = [];
    this.passingVoices = [];
    this.loopNodesReady = false;
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
