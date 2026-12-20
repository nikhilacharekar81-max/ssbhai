import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHARACTER_SCALE,
  DIZZY_STARS_HEIGHT_Y,
  getPlayerCollisionBox,
  getPlayerPickupTrigger,
  intersectsPlayerPickupTrigger,
  PLAYER_HALF_WIDTH_M,
  PLAYER_PICKUP_CENTER_Y,
  PLAYER_PICKUP_TRIGGER_RADIUS_M,
  PLAYER_SLIDE_HEIGHT_M,
  PLAYER_STANDING_HEIGHT_M,
  RAW_INSPECTOR_HEIGHT_M,
  RAW_SHERU_HEIGHT_M,
} from './characterMetrics';
import { DEFAULT_TUNING } from '../game/tuning';

const BUS_HEIGHT_M = 2.231;
const BUS_ROOF_COLLIDER_M = 2.25;
const SLIDE_ARCH_BOTTOM_M = 1.18;
const SLIDE_ARCH_GRACE_M = 0.08;
const OVERHEAD_GANTRY_BOTTOM_M = 5.68;

test('character scale is 0.75 and produces ~1.41m-1.42m runner proportions vs 2.23m bus', () => {
  assert.equal(CHARACTER_SCALE, 0.75);
  const scaledSheru = RAW_SHERU_HEIGHT_M * CHARACTER_SCALE;
  const scaledInspector = RAW_INSPECTOR_HEIGHT_M * CHARACTER_SCALE;

  assert.ok(scaledSheru >= 1.40 && scaledSheru <= 1.43, `Expected ~1.41m, got ${scaledSheru}`);
  assert.ok(scaledInspector >= 1.36 && scaledInspector <= 1.39, `Expected ~1.38m, got ${scaledInspector}`);

  const busHeightRatio = scaledSheru / BUS_HEIGHT_M;
  assert.ok(busHeightRatio >= 0.60 && busHeightRatio <= 0.66, `Bus ratio ${busHeightRatio} out of target range`);
});

test('standing and sliding solid colliders preserve radius/scale and match squeeze ratio', () => {
  const stand = getPlayerCollisionBox(false);
  const slide = getPlayerCollisionBox(true);

  assert.equal(stand.height, PLAYER_STANDING_HEIGHT_M);
  assert.equal(slide.height, PLAYER_SLIDE_HEIGHT_M);
  assert.equal(stand.halfWidth, PLAYER_HALF_WIDTH_M);
  assert.equal(slide.halfWidth, stand.halfWidth);
  assert.equal(stand.halfDepth, 0.26);
  assert.equal(slide.halfDepth, stand.halfDepth);
  assert.ok(slide.height / stand.height >= 0.42 && slide.height / stand.height <= 0.46);
  assert.ok(stand.height > SLIDE_ARCH_BOTTOM_M + SLIDE_ARCH_GRACE_M, 'Standing must hit slide arch');
  assert.ok(slide.height < SLIDE_ARCH_BOTTOM_M, 'Sliding must cleanly clear slide arch');
  assert.ok(stand.halfWidth < 0.34, 'Half-width should be scaled down proportionally');
});

test('collectible trigger uses 1.5x horizontal reach, forward Z-lead, and squeeze compaction', () => {
  const standSolid = getPlayerCollisionBox(false);
  const standTrig = getPlayerPickupTrigger(false);
  const slideTrig = getPlayerPickupTrigger(true);

  assert.ok(standTrig.radius > standSolid.halfWidth * 1.45 && standTrig.radius < standSolid.halfWidth * 1.6);
  assert.equal(slideTrig.radius, PLAYER_PICKUP_TRIGGER_RADIUS_M);
  assert.ok(standTrig.forwardOffsetZ < 0, 'Pickup trigger leads forward along -Z track');
  assert.equal(slideTrig.forwardOffsetZ, standTrig.forwardOffsetZ);
  assert.ok(standTrig.height > standSolid.height);
  assert.ok(slideTrig.topY < 1.05, 'Sliding trigger drops below split-gate beam height');

  // Ground coin at y=0.85m is collected standing and sliding
  assert.equal(intersectsPlayerPickupTrigger(0, 0, false, 0, 0.85, -0.2), true);
  assert.equal(intersectsPlayerPickupTrigger(0, 0, true, 0, 0.85, -0.2), true);

  // High jump-arc apex coin (2.27m) is NOT vacuumed from flat ground, but IS collected mid-jump
  assert.equal(intersectsPlayerPickupTrigger(0, 0, false, 0, 2.27, -0.16), false);
  assert.equal(intersectsPlayerPickupTrigger(0, 0.9, false, 0, 2.27, -0.16), true);

  // Sliding does not steal high coins above a split gate
  assert.equal(intersectsPlayerPickupTrigger(0, 0, true, 0, 1.55, -0.16), false);

  // Forward lead catches upcoming coins cleanly while ignoring coins already far behind
  assert.equal(intersectsPlayerPickupTrigger(0, 0, false, 0, 0.85, -0.92), true);
  assert.equal(intersectsPlayerPickupTrigger(0, 0, false, 0, 0.85, 0.85), false);

  // Jetpack sky altitude (7.6m) collects torso-aligned sky coin ribbon (8.15m)
  assert.equal(intersectsPlayerPickupTrigger(0, 7.6, false, 0, 8.15, -0.16), true);
});

test('bus-roof jump apex plus character height clears overhead metro gantry cleanly', () => {
  const roofJumpTop = BUS_ROOF_COLLIDER_M + DEFAULT_TUNING.jumpHeight + PLAYER_STANDING_HEIGHT_M;
  assert.ok(
    roofJumpTop < OVERHEAD_GANTRY_BOTTOM_M - 0.35,
    `Roof jump head height ${roofJumpTop} should have >=0.35m clearance under ${OVERHEAD_GANTRY_BOTTOM_M}`,
  );
  assert.ok(DIZZY_STARS_HEIGHT_Y > PLAYER_STANDING_HEIGHT_M && DIZZY_STARS_HEIGHT_Y < PLAYER_STANDING_HEIGHT_M + 0.25);
  assert.ok(PLAYER_PICKUP_CENTER_Y >= 0.70 && PLAYER_PICKUP_CENTER_Y <= 0.95);
});
