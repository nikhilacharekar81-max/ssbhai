import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WORD_HUNT_LETTERS,
  getNextNeededLetterIndex,
  getWordLetterListFromMask,
  isWordHuntComplete,
  markWordLetterCollected,
  shouldSpawnWordLetter,
} from './wordHunt';

test('Word Hunt tracks S-H-E-R-U sequence, completion bonus reset, and cooldown gating', () => {
  assert.deepEqual([...WORD_HUNT_LETTERS], ['S', 'H', 'E', 'R', 'U']);
  assert.equal(getNextNeededLetterIndex(0), 0);
  assert.equal(isWordHuntComplete(0), false);

  let mask = 0;
  for (let i = 0; i < 4; i++) {
    const res = markWordLetterCollected(mask, i);
    assert.equal(res.completedWord, false);
    assert.equal(res.alreadyHad, false);
    mask = res.nextMask;
    assert.equal(getNextNeededLetterIndex(mask), i + 1);
  }

  assert.deepEqual(getWordLetterListFromMask(mask), [true, true, true, true, false]);

  const finalRes = markWordLetterCollected(mask, 4);
  assert.equal(finalRes.completedWord, true);
  assert.equal(finalRes.nextMask, 0);

  assert.equal(shouldSpawnWordLetter(3, 59, false), false);
  assert.equal(shouldSpawnWordLetter(2, 120, false), false);
  assert.equal(shouldSpawnWordLetter(3, 120, true), false);
  assert.equal(shouldSpawnWordLetter(3, 120, false), true);
});
