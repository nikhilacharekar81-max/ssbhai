import test from 'node:test';
import assert from 'node:assert/strict';
import { computeStepProgress, formatLoadPercent, PREPARE_LABELS } from './loadingFlow';

test('computeStepProgress interpolates monotonically within range and clamps safely', () => {
  assert.equal(computeStepProgress(0, 10, 0.24, 0.62), 0.24);
  assert.equal(computeStepProgress(5, 10, 0.24, 0.62), 0.43);
  assert.equal(computeStepProgress(10, 10, 0.24, 0.62), 0.62);
  assert.equal(computeStepProgress(15, 10, 0.24, 0.62), 0.62);
  assert.equal(computeStepProgress(-2, 10, 0.24, 0.62), 0.24);
  assert.equal(computeStepProgress(1, 0, 0.62, 0.88), 0.88);
});

test('formatLoadPercent clamps values to integer 0..100', () => {
  assert.equal(formatLoadPercent(-0.2), 0);
  assert.equal(formatLoadPercent(0.556), 56);
  assert.equal(formatLoadPercent(1.4), 100);
  assert.equal(formatLoadPercent(Number.NaN), 0);
});

test('PREPARE_LABELS provides clear initial preparation copy', () => {
  assert.equal(PREPARE_LABELS.start, 'Sheru is preparing for run...');
  assert.equal(PREPARE_LABELS.ready, 'Ready to Run!');
});
