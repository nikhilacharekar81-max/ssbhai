import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PASSING_AUDIO_VOICE_COUNT,
  computeLockedApproachOffsetZ,
  computePassingAudioMix,
  selectPassingVoices,
  shouldStartCoastPast,
} from './oncomingMotion';

test('computeLockedApproachOffsetZ matches exact crossing point across speeds', () => {
  const runway = 30;
  const approach = 10.8;
  const player = 21.6; // ratio = 0.5

  // Far before runway trigger: clamped cleanly at -runway
  assert.equal(computeLockedApproachOffsetZ(-80, runway, approach, player), -30);
  assert.equal(computeLockedApproachOffsetZ(-60, runway, approach, player), -30);
  // Halfway down approach: offset = -15m
  assert.equal(computeLockedApproachOffsetZ(-30, runway, approach, player), -15);
  // Exactly at planned crossing point: offset = 0m
  assert.equal(computeLockedApproachOffsetZ(0, runway, approach, player), 0);
  // Past player: continues forward cleanly, clamped at +18m
  assert.equal(computeLockedApproachOffsetZ(10, runway, approach, player), 5);
  assert.equal(computeLockedApproachOffsetZ(60, runway, approach, player), 18);
});

test('shouldStartCoastPast activates only for nearby oncoming buses', () => {
  assert.equal(shouldStartCoastPast(-15, -24), true);
  assert.equal(shouldStartCoastPast(2, -7), true);
  assert.equal(shouldStartCoastPast(25, 16), false);
  assert.equal(shouldStartCoastPast(-65, -74), false);
});

test('computePassingAudioMix fades smoothly by distance, pans by lane, and boosts in tunnel', () => {
  const far = computePassingAudioMix(-50, -59, 0, false);
  assert.equal(far.active, false);
  assert.equal(far.gain, 0);

  const leftApproach = computePassingAudioMix(-14, -23, -2.85, false);
  const rightClose = computePassingAudioMix(1, -8, 2.85, false);
  const tunnelClose = computePassingAudioMix(1, -8, 0, true);

  assert.equal(leftApproach.active, true);
  assert.ok(leftApproach.pan < -0.5);
  assert.ok(rightClose.pan > 0.5);
  assert.ok(rightClose.gain > leftApproach.gain);
  assert.ok(tunnelClose.gain > rightClose.gain);
  assert.ok(tunnelClose.filterHz > rightClose.filterHz);
});

test('selectPassingVoices caps concurrent voices at 3 sorted loudest-first', () => {
  const selected = selectPassingVoices(
    [
      { id: 1, worldFrontZ: -30, worldBackZ: -39, laneX: -2.85 },
      { id: 2, worldFrontZ: -2, worldBackZ: -11, laneX: 0 },
      { id: 3, worldFrontZ: -8, worldBackZ: -17, laneX: 2.85 },
      { id: 4, worldFrontZ: -14, worldBackZ: -23, laneX: -2.85 },
    ],
    false,
  );
  assert.equal(selected.length, PASSING_AUDIO_VOICE_COUNT);
  assert.equal(selected[0].id, 2);
  assert.equal(selected[1].id, 3);
  assert.equal(selected[2].id, 4);
});
