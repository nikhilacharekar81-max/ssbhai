import type { QualityPreference } from './quality';

export interface GameTuning {
  // Lanes & World
  laneWidth: number;
  roadWidth: number;
  chunkLength: number;

  // Input
  inputBufferWindow: number;
  swipeDistanceThresholdPx: number;
  swipeVelocityThresholdPx: number;
  laneSwitchLerpTime: number;

  // Jump & Slide Physics
  jumpHeight: number;
  jumpGravityMultNormal: number;
  jumpGravityMultFastFall: number;
  slideGravityMult: number;
  slideDuration: number;

  // Speed Pacing (OutQuad curve)
  minSpeed: number;
  maxSpeed: number;
  totalRampTime: number;
  obstacleMinSpacingSec: number;

  // Forgiving Collision & Tax Inspector Chase
  sideSwipeCollisionFraction: number;
  fatalCollisionFraction: number;
  ankleStepUpTolerance: number;
  stumbleRecoveryWindow: number;
  invincibilityFrames: number;
  chaserReactionDelay: number;
  chaserCatchupDuration: number;
  chaserDecayDuration: number;

  // Camera & Horizon Curve Shader
  cameraHorizontalLerpTime: number;
  cameraVerticalLerpTime: number;
  cameraFovBase: number;
  cameraFovMax: number;
  stumbleShakeDuration: number;
  stumbleShakeAmp: number;
  worldBendY: number;
  worldBendX: number;

  // Graphics & Accessibility
  qualityTier: QualityPreference;
  bloomEnabled: boolean;
  shadowsEnabled: boolean;
  reduceMotion: boolean;
  hapticsEnabled: boolean;
}

export const DEFAULT_TUNING: GameTuning = {
  laneWidth: 2.6,
  roadWidth: 9.2,
  chunkLength: 36,

  inputBufferWindow: 0.45,
  swipeDistanceThresholdPx: 37,
  swipeVelocityThresholdPx: 123,
  laneSwitchLerpTime: 0.115,

  jumpHeight: 1.56,
  jumpGravityMultNormal: 2.40,
  jumpGravityMultFastFall: 4.10,
  slideGravityMult: 2.45,
  slideDuration: 0.56,

  minSpeed: 12.8,
  maxSpeed: 28.8,
  totalRampTime: 215.0,
  obstacleMinSpacingSec: 1.33,

  sideSwipeCollisionFraction: 0.67,
  fatalCollisionFraction: 0.90,
  ankleStepUpTolerance: 0.30,
  stumbleRecoveryWindow: 0.56,
  invincibilityFrames: 0.80,
  chaserReactionDelay: 0.35,
  chaserCatchupDuration: 0.75,
  chaserDecayDuration: 1.35,

  cameraHorizontalLerpTime: 0.14,
  cameraVerticalLerpTime: 0.15,
  cameraFovBase: 60,
  cameraFovMax: 75,
  stumbleShakeDuration: 0.24,
  stumbleShakeAmp: 0.17,
  worldBendY: -0.00145,
  worldBendX: -0.00038,

  qualityTier: 'auto',
  bloomEnabled: true,
  shadowsEnabled: true,
  reduceMotion: false,
  hapticsEnabled: true,
};

export const MIN_JUMP_HEIGHT = 1.2;
export const MAX_JUMP_HEIGHT = 3.08;
export const MIN_GRAVITY_MULT = 2.2;
export const MAX_GRAVITY_MULT = 3.5;
export const MIN_WORLD_BEND = -0.0025;
export const MAX_WORLD_BEND = 0.0025;

export function clampJumpHeight(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_TUNING.jumpHeight;
  const clamped = Math.max(MIN_JUMP_HEIGHT, Math.min(MAX_JUMP_HEIGHT, value));
  return Math.round(clamped * 100) / 100;
}

export function clampGravityMult(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_TUNING.jumpGravityMultNormal;
  const clamped = Math.max(MIN_GRAVITY_MULT, Math.min(MAX_GRAVITY_MULT, value));
  return Math.round(clamped * 100) / 100;
}

export function clampWorldBend(value: number, fallback = 0): number {
  if (!Number.isFinite(value)) return fallback;
  const clamped = Math.max(MIN_WORLD_BEND, Math.min(MAX_WORLD_BEND, value));
  return Math.round(clamped * 100000) / 100000;
}

export function createTuning(): GameTuning {
  return { ...DEFAULT_TUNING };
}
