import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTO_QUALITY_COOLDOWN_SEC,
  AUTO_QUALITY_STEP_DOWN_FPS,
  AUTO_QUALITY_STEP_UP_FPS,
  AUTO_QUALITY_WARMUP_SEC,
  createAutoQualityState,
  detectQualityTier,
  evaluateAutoQualityWindow,
  getQualityProfile,
  resolveQualityTier,
  stepDownQuality,
  stepUpQuality,
} from './quality';

test('detectQualityTier selects low on software GL or constrained RAM/CPU', () => {
  assert.equal(detectQualityTier({ isSoftwareGl: true, deviceMemoryGb: 16, hardwareConcurrency: 8 }), 'low');
  assert.equal(detectQualityTier({ deviceMemoryGb: 2, hardwareConcurrency: 4 }), 'low');
  assert.equal(detectQualityTier({ deviceMemoryGb: 4, hardwareConcurrency: 2 }), 'low');
  assert.equal(detectQualityTier({ deviceMemoryGb: 8, hardwareConcurrency: 8, maxTextureSize: 2048 }), 'low');
});

test('detectQualityTier selects medium for entry/mid mobile and high for modern phones/desktops', () => {
  assert.equal(detectQualityTier({ isMobile: true, deviceMemoryGb: 4, hardwareConcurrency: 4 }), 'medium');
  assert.equal(detectQualityTier({ isMobile: true, deviceMemoryGb: 8, hardwareConcurrency: 8 }), 'high');
  assert.equal(detectQualityTier({ isMobile: false, deviceMemoryGb: 8, hardwareConcurrency: 8 }), 'high');
});

test('resolveQualityTier respects manual overrides over auto detection', () => {
  assert.equal(resolveQualityTier('low', { deviceMemoryGb: 16, hardwareConcurrency: 12 }), 'low');
  assert.equal(resolveQualityTier('high', { deviceMemoryGb: 2, hardwareConcurrency: 2 }), 'high');
  assert.equal(resolveQualityTier('auto', { deviceMemoryGb: 2, hardwareConcurrency: 4 }), 'low');
});

test('getQualityProfile balances tree loading, bloom, shadows, and DPR per tier', () => {
  const low = getQualityProfile('low');
  const med = getQualityProfile('medium');
  const high = getQualityProfile('high');

  assert.equal(low.loadTreeModels, false);
  assert.equal(low.bloomEnabled, false);
  assert.equal(low.shadowsEnabled, false);
  assert.equal(low.maxPixelRatio, 1.0);

  assert.equal(med.loadTreeModels, true);
  assert.equal(med.bloomEnabled, false);
  assert.equal(med.shadowsEnabled, false);

  assert.equal(high.loadTreeModels, true);
  assert.equal(high.bloomEnabled, true);
  assert.equal(high.shadowsEnabled, true);
});

test('stepDownQuality and stepUpQuality transition smoothly within device ceiling', () => {
  assert.equal(stepDownQuality('high'), 'medium');
  assert.equal(stepDownQuality('medium'), 'low');
  assert.equal(stepDownQuality('low'), null);

  assert.equal(stepUpQuality('low', 'high'), 'medium');
  assert.equal(stepUpQuality('medium', 'high'), 'high');
  assert.equal(stepUpQuality('high', 'high'), null);
  assert.equal(stepUpQuality('medium', 'medium'), null);
});

test('auto quality ignores warmup dips, resists single spikes, and recovers when FPS stabilizes', () => {
  const st = createAutoQualityState();

  // Warmup hiccup does not degrade
  assert.equal(evaluateAutoQualityWindow(st, 22, 2.5, AUTO_QUALITY_WARMUP_SEC - 1, 'high', 'high'), null);

  // Single 2.5s lag spike does not degrade; normal FPS resets streak
  assert.equal(evaluateAutoQualityWindow(st, AUTO_QUALITY_STEP_DOWN_FPS - 4, 2.5, 8, 'high', 'high'), null);
  assert.equal(evaluateAutoQualityWindow(st, 45, 2.5, 10.5, 'high', 'high'), null);
  assert.equal(st.lowFpsStreak, 0);

  // Two consecutive low-FPS windows step down high -> medium
  assert.equal(evaluateAutoQualityWindow(st, 28, 2.5, 13, 'high', 'high'), null);
  assert.equal(evaluateAutoQualityWindow(st, 29, 2.5, 15.5, 'high', 'high'), 'medium');

  // Cooldown prevents instant flip-flop even at 60 FPS
  assert.equal(evaluateAutoQualityWindow(st, 60, 2.5, 18, 'medium', 'high'), null);

  // After cooldown, two smooth windows recover medium -> high
  assert.equal(
    evaluateAutoQualityWindow(st, AUTO_QUALITY_STEP_UP_FPS + 6, AUTO_QUALITY_COOLDOWN_SEC, 28, 'medium', 'high'),
    null,
  );
  assert.equal(
    evaluateAutoQualityWindow(st, AUTO_QUALITY_STEP_UP_FPS + 8, 3.0, 31, 'medium', 'high'),
    null,
  );
  assert.equal(
    evaluateAutoQualityWindow(st, AUTO_QUALITY_STEP_UP_FPS + 8, 3.0, 34, 'medium', 'high'),
    'high',
  );
});

