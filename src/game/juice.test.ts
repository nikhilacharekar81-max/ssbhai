import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCoinStreakFrequencyHz,
  HITSTOP_DURATIONS,
  HitstopController,
  ImpactFlashController,
} from './juice';

test('HitstopController freezes simulation briefly and returns leftover dt cleanly', () => {
  const hs = new HitstopController();
  assert.equal(hs.isFrozen(), false);
  assert.equal(hs.consume(0.016), 0.016);

  hs.trigger(HITSTOP_DURATIONS.stumble);
  assert.equal(hs.isFrozen(), true);
  assert.equal(hs.consume(0.02), 0);
  assert.equal(hs.consume(0.02), 0);
  const leftover = hs.consume(0.02);
  assert.ok(leftover > 0.01 && leftover < 0.02, `expected leftover dt, got ${leftover}`);
  assert.equal(hs.isFrozen(), false);
});

test('ImpactFlashController peaks and decays smoothly to zero', () => {
  const flash = new ImpactFlashController();
  flash.trigger(0.32, '#ffd86b', 6.0);
  const s1 = flash.step(0.05);
  assert.equal(s1.colorHex, '#ffd86b');
  assert.ok(s1.opacity > 0.1 && s1.opacity < 0.32);

  let sEnd = s1;
  for (let i = 0; i < 30; i++) sEnd = flash.step(0.05);
  assert.equal(sEnd.opacity, 0);
});

test('computeCoinStreakFrequencyHz ascends monotonically and caps safely', () => {
  const f0 = computeCoinStreakFrequencyHz(0, false);
  const f4 = computeCoinStreakFrequencyHz(4, false);
  const f16 = computeCoinStreakFrequencyHz(16, false);
  const fOverflow = computeCoinStreakFrequencyHz(99, false);
  assert.ok(f4 > f0);
  assert.ok(f16 > f4);
  assert.equal(fOverflow, f16);
  assert.ok(computeCoinStreakFrequencyHz(0, true) > f0);
});
