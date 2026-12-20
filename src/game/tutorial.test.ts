import assert from 'node:assert/strict';
import test from 'node:test';
import {
  TUTORIAL_STEP_ORDER,
  TutorialStep,
  advanceTutorialStep,
  getTutorialPrompt,
} from './tutorial';

test('tutorial advances strictly through all 5 guided steps and ends at done', () => {
  let step: TutorialStep = 'left';
  for (const ev of TUTORIAL_STEP_ORDER) {
    const prompt = getTutorialPrompt(step);
    assert.ok(prompt, `Expected prompt for step "${step}"`);
    assert.equal(prompt.step, step);
    assert.equal(prompt.totalSteps, 5);
    step = advanceTutorialStep(step, ev);
  }
  assert.equal(step, 'done');
  assert.equal(getTutorialPrompt('done'), null);
});

test('tutorial ignores out-of-order inputs and never regresses once done', () => {
  assert.equal(advanceTutorialStep('left', 'right'), 'left');
  assert.equal(advanceTutorialStep('left', 'jump'), 'left');
  assert.equal(advanceTutorialStep('jump', 'slide'), 'jump');
  assert.equal(advanceTutorialStep('hoverboard', 'left'), 'hoverboard');
  assert.equal(advanceTutorialStep('done', 'hoverboard'), 'done');
});

test('tutorial prompts expose sequential step numbers and shield arrow for final step', () => {
  const numbers = TUTORIAL_STEP_ORDER.map((s) => getTutorialPrompt(s)?.stepNumber);
  assert.deepEqual(numbers, [1, 2, 3, 4, 5]);
  assert.equal(getTutorialPrompt('hoverboard')?.arrow, 'shield');
});
