import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOT_RACE_PARTICIPATION_COINS,
  BOT_RACE_TARGET_M,
  BOT_RACE_WIN_COINS,
  LAVA_GROUND_WARN_SEC,
  WEEKEND_MUTATORS,
  computeBotRaceBonusCoins,
  computeMutatorBonusCoins,
  createBotRivalState,
  createLavaBonusState,
  expLerpAlpha,
  getMutatorById,
  normalizeMutatorId,
  updateBotRival,
  updateLavaBonusState,
} from './modes.ts';
import { normalizeLocale, t } from '../i18n/strings.ts';
import { CameraController } from './CameraController.ts';
import { DEFAULT_TUNING } from './tuning.ts';

test('expLerpAlpha is framerate independent and clamped to [0, 1]', () => {
  assert.equal(expLerpAlpha(0, 6), 0);
  assert.equal(expLerpAlpha(-1, 6), 0);

  // Two 1/60s steps equal one 1/30s step in exponential smoothing
  const step60 = expLerpAlpha(1 / 60, 6);
  const twoSteps = 1 - (1 - step60) * (1 - step60);
  const step30 = expLerpAlpha(1 / 30, 6);
  assert.ok(Math.abs(twoSteps - step30) < 1e-9);
});

test('Weekend mutators expose expected flags and payout scaling', () => {
  assert.equal(WEEKEND_MUTATORS.length, 5);
  assert.equal(normalizeMutatorId('unknown'), 'none');
  assert.equal(getMutatorById('turbo_surge').speedMult > 1.2, true);
  assert.equal(getMutatorById('coinless_sprint').hideCoins, true);
  assert.equal(getMutatorById('no_board_pure').disableHoverboards, true);
  assert.equal(getMutatorById('floor_is_lava').floorIsLava, true);

  assert.equal(computeMutatorBonusCoins('none', 500), 0);
  assert.equal(computeMutatorBonusCoins('turbo_surge', 80), 0);
  assert.equal(computeMutatorBonusCoins('turbo_surge', 400), 150);
  assert.equal(computeMutatorBonusCoins('coinless_sprint', 800), 360);
});

test('Floor Is Lava gently warns after sustained ground exposure and cools when elevated', () => {
  let state = createLavaBonusState();
  state = updateLavaBonusState(state, LAVA_GROUND_WARN_SEC * 0.5, 0, false);
  assert.equal(state.stumbleReady, false);
  assert.ok(state.heatRatio > 0.4 && state.heatRatio < 0.6);

  // Jumping onto a ramp or bus rooftop rapidly cools down heat
  state = updateLavaBonusState(state, 1.0, 2.25, false);
  assert.ok(state.heatRatio < 0.25);

  // Reaching threshold emits soft warning once and resets exposure
  state = updateLavaBonusState(state, LAVA_GROUND_WARN_SEC, 0, false);
  assert.equal(state.stumbleReady, true);
  assert.equal(state.heatRatio, 0);
});

test('1v1 Bot Sprint Race tracks parallel lane, resolves winner/loser, and computes payouts', () => {
  let bot = createBotRivalState(true, BOT_RACE_TARGET_M);
  assert.equal(bot.outcome, 'racing');
  bot = updateBotRival(bot, 1.0, 18, 25, 0);
  assert.notEqual(bot.rivalLane, 0);
  assert.ok(bot.rivalDistanceM > 4);

  const winState = updateBotRival(bot, 0.2, 20, BOT_RACE_TARGET_M + 2, 0);
  assert.equal(winState.outcome, 'won');
  assert.equal(computeBotRaceBonusCoins(winState.outcome), BOT_RACE_WIN_COINS);

  const nearFinish = { ...bot, rivalDistanceM: BOT_RACE_TARGET_M - 1 };
  const loseState = updateBotRival(nearFinish, 0.5, 20, 250, 0);
  assert.equal(loseState.outcome, 'lost');
  assert.equal(computeBotRaceBonusCoins(loseState.outcome), BOT_RACE_PARTICIPATION_COINS);
});

test('i18n dictionary resolves EN default, Hinglish overrides, and falls back cleanly', () => {
  assert.equal(normalizeLocale('hinglish'), 'hinglish');
  assert.equal(normalizeLocale('fr'), 'en');
  assert.equal(t('ctaStartRun', 'en'), 'RUN FROM AUDIT');
  assert.equal(t('ctaStartRun', 'hinglish'), 'AUDIT SE BHAAG!');
  assert.equal(t('settingHighContrastHint', 'hinglish'), t('settingHighContrastHint', 'en'));
});

test('CameraController.restoreRunFraming resets behind-Sheru chase pose and FOV after Photo Mode orbit', () => {
  const camCtrl = new CameraController(16 / 9, { ...DEFAULT_TUNING });
  camCtrl.setMode('run');
  camCtrl.applyPhotoOrbit(146, 3.2, 1.8, 0.2);

  // Side-front orbit places camera in front/to the side with Photo Mode 52° FOV
  assert.ok(camCtrl.camera.position.z < 0);
  assert.equal(camCtrl.camera.fov, 52);

  camCtrl.restoreRunFraming(1.8, 0.2, 0.5, false, false);
  assert.ok(camCtrl.camera.position.z > 4.5);
  assert.ok(camCtrl.camera.fov >= DEFAULT_TUNING.cameraFovBase);
});

