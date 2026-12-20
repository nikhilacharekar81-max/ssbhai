import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COYOTE_MIN_VY,
  COYOTE_WINDOW_SEC,
  FORGIVING_JUMP_WINDOW_SEC,
  FreezeWatchdog,
  HANGTIME_TRANSITION_SEC,
  HIGH_ALTITUDE_DROP_SPEED_MPS,
  HOVERBOARD_DOUBLE_JUMP_SPIN_SEC,
  MAX_ARCH_TUCK_HOLD_SEC,
  MAX_LANE_SWITCH_SEC,
  MIN_LANE_SWITCH_SEC,
  RAMP_CLIMB_PITCH_RAD,
  STANDARD_DROP_SPEED_MPS,
  STUMBLE_RECOIL_DURATION_SEC,
  classifyCriticalHitType,
  computeAirborneStage,
  computeBarricadeHopSpeed,
  computeBlendedSpeedCurve,
  computeDirectionalRecoilRad,
  computeFastDropVelocity,
  computeHoverboardDoubleJumpSpinRad,
  computeImpactLandingResponse,
  computeJumpAirtimeSec,
  computeJumpVelocity,
  computeLaneBellLeanRad,
  computeLaneSwitchDurationSec,
  computeScaledLateralSpanDurationSec,
  computeTargetRampPitchRad,
  getCriticalHitMessage,
  isFrontCornerSkim,
  isNearCrestLipClip,
  isOverheadCeilingClip,
  shouldHoldSlideForOverhead,
  shouldLatchLandingJump,
  shouldTriggerForgivingJump,
} from './runnerPhysics';

test('runnerPhysics jump kinematics give crisp ~0.73s airtime with Phase 1 targets (1.56m @ 2.40x g)', () => {
  const v0 = computeJumpVelocity(1.56, 2.4);
  const air = computeJumpAirtimeSec(1.56, 2.4);
  assert.ok(v0 > 8.4 && v0 < 8.8, `Unexpected v0 ${v0}`);
  assert.ok(air >= 0.71 && air <= 0.76, `Unexpected airtime ${air}`);
  assert.equal(COYOTE_WINDOW_SEC, 0.15);
  assert.equal(COYOTE_MIN_VY, -3.9);
});

test('computeLaneSwitchDurationSec scales smoothly from ~0.185s early down to ~0.105s at max speed', () => {
  const startDur = computeLaneSwitchDurationSec(12.8);
  const midDur = computeLaneSwitchDurationSec(20.0);
  const maxDur = computeLaneSwitchDurationSec(30.0);

  assert.equal(startDur, MAX_LANE_SWITCH_SEC);
  assert.ok(midDur < startDur && midDur > maxDur, `Expected midDur (${midDur}) between ${startDur} and ${maxDur}`);
  assert.equal(maxDur, MIN_LANE_SWITCH_SEC);
});

test('computeLaneBellLeanRad follows a smooth bell curve zeroed at both ends and peaking at t=0.5', () => {
  assert.equal(Math.abs(computeLaneBellLeanRad(0, 1)) < 1e-6, true);
  assert.equal(Math.abs(computeLaneBellLeanRad(1, 1)) < 1e-6, true);
  const midRight = computeLaneBellLeanRad(0.5, 1);
  const quarterRight = computeLaneBellLeanRad(0.25, 1);
  assert.ok(midRight < 0, 'Rightward turn leans clockwise (negative Z)');
  assert.ok(Math.abs(midRight) > Math.abs(quarterRight));
  assert.ok(Math.abs(computeLaneBellLeanRad(0.5, -1) + midRight) < 1e-6);
});

test('computeBlendedSpeedCurve monotonically spans 0..1 with balanced mid-run acceleration', () => {
  assert.equal(computeBlendedSpeedCurve(0, 220), 0);
  assert.equal(computeBlendedSpeedCurve(220, 220), 1);
  const mid = computeBlendedSpeedCurve(110, 220);
  // Blend of 0.50 (linear) and 0.75 (OutQuad) -> 0.6125
  assert.ok(Math.abs(mid - 0.6125) < 0.001, `Expected ~0.6125, got ${mid}`);
});

test('airborne stage splits launch from hangtime, directional recoil opposes impact, and double-jump completes 2PI spin', () => {
  assert.equal(computeAirborneStage(0.1, 6, true), 'jetpack');
  assert.equal(computeAirborneStage(0.12, 5.2, false), 'launch');
  assert.equal(computeAirborneStage(HANGTIME_TRANSITION_SEC, -0.5, false), 'hangtime');
  assert.equal(computeAirborneStage(0.02, -2.5, false), 'hangtime'); // Stepping off bus roof

  const recoilRight = computeDirectionalRecoilRad(STUMBLE_RECOIL_DURATION_SEC, STUMBLE_RECOIL_DURATION_SEC, 1);
  const recoilLeft = computeDirectionalRecoilRad(STUMBLE_RECOIL_DURATION_SEC, STUMBLE_RECOIL_DURATION_SEC, -1);
  assert.ok(recoilRight < 0 && recoilLeft > 0);
  assert.equal(computeDirectionalRecoilRad(0, STUMBLE_RECOIL_DURATION_SEC, 1), 0);

  assert.equal(computeHoverboardDoubleJumpSpinRad(HOVERBOARD_DOUBLE_JUMP_SPIN_SEC), 0);
  const midSpin = computeHoverboardDoubleJumpSpinRad(HOVERBOARD_DOUBLE_JUMP_SPIN_SEC * 0.5);
  assert.ok(Math.abs(midSpin - Math.PI) < 0.05);
  assert.equal(computeHoverboardDoubleJumpSpinRad(0), 0);
});

test('overhead slide hold, altitude-aware fast drop, and corner-skim tolerance protect edge transitions', () => {
  assert.equal(shouldHoldSlideForOverhead(0.1, 0, true), false);
  assert.equal(shouldHoldSlideForOverhead(0, 0.12, false), false);
  assert.equal(shouldHoldSlideForOverhead(0, 0.12, true), true);
  assert.ok(MAX_ARCH_TUCK_HOLD_SEC >= 1.0, `Expected safe arch tuck hold >= 1.0s, got ${MAX_ARCH_TUCK_HOLD_SEC}`);
  assert.equal(shouldHoldSlideForOverhead(0, MAX_ARCH_TUCK_HOLD_SEC, true), false);

  assert.equal(computeFastDropVelocity(2.0, 1.1), STANDARD_DROP_SPEED_MPS);
  assert.equal(computeFastDropVelocity(2.0, 2.53), HIGH_ALTITUDE_DROP_SPEED_MPS);
  assert.equal(computeFastDropVelocity(-19.0, 2.53), -19.0);

  assert.equal(isFrontCornerSkim(0.18, 0.3, false, false), true);
  assert.equal(isFrontCornerSkim(0.95, 0.3, false, false), false);
  assert.equal(isFrontCornerSkim(0.95, 0.3, true, true), true);
  assert.equal(isFrontCornerSkim(0.15, 0.7, true, true), false);

  assert.equal(computeTargetRampPitchRad(true, true, false, false), RAMP_CLIMB_PITCH_RAD);
  assert.ok(computeTargetRampPitchRad(true, true, false, true) > 0);
  assert.ok(computeTargetRampPitchRad(true, true, false, true) < RAMP_CLIMB_PITCH_RAD);
  assert.equal(computeTargetRampPitchRad(true, false, false, false), 0);
  assert.equal(computeTargetRampPitchRad(true, true, true, false), 0);
  assert.equal(computeTargetRampPitchRad(false, true, false, false), 0);
});

test('proportional lateral span timing, barricade hop, overhead bonk, and velocity-scaled landing respond accurately', () => {
  const single = computeLaneSwitchDurationSec(20.0);
  assert.equal(computeScaledLateralSpanDurationSec(2.6, 2.6, 20.0), single);
  assert.ok(computeScaledLateralSpanDurationSec(3.9, 2.6, 20.0) > single);
  assert.ok(computeScaledLateralSpanDurationSec(1.3, 2.6, 20.0) < single);

  const hopVy = computeBarricadeHopSpeed(2.4);
  assert.ok(hopVy > 4.4 && hopVy < 5.3, `Unexpected barricade hop speed ${hopVy}`);

  assert.equal(isOverheadCeilingClip(1.18, 2.65, 0.25, 1.45, 4.2), true);
  assert.equal(isOverheadCeilingClip(1.18, 2.65, 0.25, 1.45, -1.5), false);
  assert.equal(isOverheadCeilingClip(0, 1.0, 0.1, 1.4, 4.2), false);

  const lightLand = computeImpactLandingResponse(-4.0, false);
  const heavyLand = computeImpactLandingResponse(-16.8, true);
  assert.ok(heavyLand.squashScaleY < lightLand.squashScaleY);
  assert.ok(heavyLand.dipDurationSec > lightLand.dipDurationSec);
  assert.ok(heavyLand.cameraDipM > lightLand.cameraDipM);
});

test('forgiving jump window, descending jump latch, near-crest lip stumble, and freeze watchdog behave safely', () => {
  assert.equal(FORGIVING_JUMP_WINDOW_SEC, 0.15);
  assert.equal(shouldTriggerForgivingJump(0.12, false, false), true);
  assert.equal(shouldTriggerForgivingJump(0.12, false, true), false);
  assert.equal(shouldTriggerForgivingJump(0, false, false), false);

  assert.equal(shouldLatchLandingJump(false, -2.1, false), true);
  assert.equal(shouldLatchLandingJump(false, 2.5, false), false);
  assert.equal(shouldLatchLandingJump(true, -2.1, false), false);
  assert.equal(shouldLatchLandingJump(false, -2.1, true), false);

  // Bus front: chest-level stays fatal, narrow top-lip clip vaults into stumble
  assert.equal(isNearCrestLipClip(1.0, 2.25, 0, true), false);
  assert.equal(isNearCrestLipClip(1.98, 2.25, 0, true), true);
  assert.equal(isNearCrestLipClip(2.3, 2.25, 0, true), false);
  // Ground barrier: lower body fatal, top crest clip stumbles cleanly
  assert.equal(isNearCrestLipClip(0.1, 1.0, 0, false), false);
  assert.equal(isNearCrestLipClip(0.7, 1.0, 0, false), true);
  // Overhead gate is handled separately, not by ground crest clip
  assert.equal(isNearCrestLipClip(1.4, 1.66, 1.16, false), false);

  const dog = new FreezeWatchdog(4);
  assert.equal(dog.step(10, false), false);
  assert.equal(dog.step(10, false), false);
  assert.equal(dog.step(10, false), false);
  assert.equal(dog.step(10, true), false); // Stumble resets stall counter
  assert.equal(dog.step(10, false), false);
  assert.equal(dog.step(10, false), false);
  assert.equal(dog.step(10, false), false);
  assert.equal(dog.step(10, false), true); // 4th consecutive stalled step triggers guard
  dog.reset();
  assert.equal(dog.step(10, false), false);
  assert.equal(dog.step(10.5, false), false);
});

test('computeImpactLandingResponse distinguishes soft, medium, and heavy landing tiers', () => {
  const soft = computeImpactLandingResponse(-5.0, false);
  const medium = computeImpactLandingResponse(-11.0, false);
  const heavy = computeImpactLandingResponse(-17.0, true);

  assert.equal(soft.tier, 'soft');
  assert.equal(medium.tier, 'medium');
  assert.equal(heavy.tier, 'heavy');
  assert.ok(soft.dustCount < medium.dustCount && medium.dustCount < heavy.dustCount);
  assert.ok(soft.thudVolume < medium.thudVolume && medium.thudVolume < heavy.thudVolume);
});

test('classifyCriticalHitType and getCriticalHitMessage categorize Mumbai hazards accurately', () => {
  assert.equal(classifyCriticalHitType('moving_double_bus'), 'oncoming');
  assert.equal(classifyCriticalHitType('moving_jet_shuttle'), 'oncoming');
  assert.equal(classifyCriticalHitType('vip_double_bus'), 'bus');
  assert.equal(classifyCriticalHitType('pillar'), 'pillar');
  assert.equal(classifyCriticalHitType('jump_barricade'), 'barrier');
  assert.equal(classifyCriticalHitType('slide_arch'), 'barrier');

  const oncomingMsg = getCriticalHitMessage('oncoming', 'moving_double_bus', false);
  const caughtMsg = getCriticalHitMessage('barrier', 'jump_barricade', true);
  assert.ok(oncomingMsg.length > 5);
  assert.ok(caughtMsg.length > 5);
  assert.notEqual(oncomingMsg, caughtMsg);
});


