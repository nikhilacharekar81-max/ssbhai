import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUDIO_SAMPLE_URLS,
  computeCoinPlaybackRate,
  computeLoopBounds,
  getBgmPlaybackProfile,
  getWhistlePlaybackProfile,
} from './audioSamples';

test('audio sample URLs point to uploaded public/assets/aistudio files', () => {
  assert.equal(AUDIO_SAMPLE_URLS.whistle, './assets/aistudio/sfx_whistle_87f4c224.wav');
  assert.equal(AUDIO_SAMPLE_URLS.stumble, './assets/aistudio/sfx_stumble_ef926804.wav');
  assert.equal(AUDIO_SAMPLE_URLS.coin, './assets/aistudio/sfx_coin_72cba2a4.wav');
  assert.equal(AUDIO_SAMPLE_URLS.bgm, './assets/aistudio/bgm_mumbai_e0f87607.mp3');
});

test('computeCoinPlaybackRate rises smoothly along streak and caps safely', () => {
  const r0 = computeCoinPlaybackRate(0, false);
  const r4 = computeCoinPlaybackRate(4, false);
  const r12 = computeCoinPlaybackRate(12, false);
  const rBonus = computeCoinPlaybackRate(0, true);
  assert.equal(r0, 1);
  assert.ok(r4 > r0);
  assert.ok(r12 > r4);
  assert.ok(r12 > 1.85);
  assert.ok(rBonus > r0);
  assert.ok(computeCoinPlaybackRate(99, true) <= 2.8);
});

test('computeLoopBounds trims silent MP3 padding at head and tail', () => {
  const sr = 1000;
  const buf = new Float32Array(4000);
  for (let i = 500; i < 3200; i++) {
    buf[i] = 0.25 * Math.sin(i * 0.1);
  }
  const bounds = computeLoopBounds(buf, sr, 0.01);
  assert.ok(bounds.loopStart >= 0.48 && bounds.loopStart <= 0.51, `Unexpected loopStart ${bounds.loopStart}`);
  assert.ok(bounds.loopEnd >= 3.19 && bounds.loopEnd <= 3.22, `Unexpected loopEnd ${bounds.loopEnd}`);

  // All-silent or tiny buffer falls back safely
  const empty = computeLoopBounds(new Float32Array(100), sr);
  assert.equal(empty.loopStart, 0);
  assert.equal(empty.loopEnd, 0.1);
});

test('whistle and BGM profiles differentiate start, stumble, caught, menu, run, and boost', () => {
  const start = getWhistlePlaybackProfile('start');
  const stumble = getWhistlePlaybackProfile('stumble');
  const caught = getWhistlePlaybackProfile('caught');
  assert.ok(start.rate > caught.rate);
  assert.ok(stumble.delaySec > 0 && stumble.delaySec < 0.12);
  assert.ok(caught.gain >= stumble.gain);

  const menu = getBgmPlaybackProfile('menu');
  const run = getBgmPlaybackProfile('run');
  const boost = getBgmPlaybackProfile('boost');
  assert.ok(menu.volume < run.volume && run.volume < boost.volume);
  assert.ok(menu.lowpassHz < run.lowpassHz);
  assert.ok(boost.playbackRate > run.playbackRate);
});
