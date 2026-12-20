import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PLAYER_STANDING_HEIGHT_M,
  intersectsPlayerPickupTrigger,
} from '../entities/characterMetrics';
import {
  COIN_BOB_AMPLITUDE_M,
  COIN_FLY_HUD_MAX_ACTIVE,
  COIN_FLY_HUD_MIN_INTERVAL_MS,
  COIN_GROUND_Y,
  COIN_OUTER_RADIUS_M,
  COIN_PICKUP_HALF_HEIGHT_M,
  COIN_PICKUP_RADIUS_M,
  COIN_SLIDE_Y,
  canEmitFlyingCoinHud,
  computeCoinWaveSpinY,
  computeCoinWaveY,
  computeSeamBridgeCoinX,
  computeSeamBridgeCoinY,
  isCoinMagnetActive,
  shouldForceCollectMagnetCoin,
  shouldHideCoinFromCamera,
  shouldMagnetPullCoin,
  shouldReleaseMagnetCoin,
} from './coinLayout';
import { createChunkCatalog, isRampKind } from './ChunkCatalog';

test('coin proportions stay compact and below Sheru chest/face height', () => {
  const diameter = COIN_OUTER_RADIUS_M * 2;
  assert.ok(diameter < PLAYER_STANDING_HEIGHT_M * 0.42, `Coin diameter ${diameter} too large vs hero ${PLAYER_STANDING_HEIGHT_M}`);
  const maxGroundCoinTop = COIN_GROUND_Y + COIN_BOB_AMPLITUDE_M + COIN_OUTER_RADIUS_M;
  assert.ok(maxGroundCoinTop < 0.9, `Ground coin top ${maxGroundCoinTop} reaches chest height`);
  assert.ok(COIN_BOB_AMPLITUDE_M <= 0.04, 'Bobbing amplitude should stay tight for neat alignment');

  // Still comfortably collectible when standing AND when sliding
  assert.equal(
    intersectsPlayerPickupTrigger(0, 0, false, 0, COIN_GROUND_Y, -0.16, COIN_PICKUP_RADIUS_M, COIN_PICKUP_HALF_HEIGHT_M),
    true,
  );
  assert.equal(
    intersectsPlayerPickupTrigger(0, 0, true, 0, COIN_GROUND_Y, -0.16, COIN_PICKUP_RADIUS_M, COIN_PICKUP_HALF_HEIGHT_M),
    true,
  );
  assert.equal(
    intersectsPlayerPickupTrigger(0, 0, true, 0, COIN_SLIDE_Y, -0.16, COIN_PICKUP_RADIUS_M, COIN_PICKUP_HALF_HEIGHT_M),
    true,
  );
});

test('camera view-blocking guard hides coins behind runner or too close to lens', () => {
  assert.equal(shouldHideCoinFromCamera(-4.0, 49.0), false);
  assert.equal(shouldHideCoinFromCamera(-0.5, 25.0), false);
  assert.equal(shouldHideCoinFromCamera(-0.1, 25.0), true);
  assert.equal(shouldHideCoinFromCamera(0.25, 25.0), true);
  assert.equal(shouldHideCoinFromCamera(1.8, 12.0), true);
  assert.equal(shouldHideCoinFromCamera(-1.2, 10.0), true);
});

test('magnet only pulls ahead of runner and releases or force-collects cleanly with zero stuck coins', () => {
  assert.equal(shouldMagnetPullCoin(false, -5.0, false), false);
  assert.equal(shouldMagnetPullCoin(true, -5.0, false), true);
  assert.equal(shouldMagnetPullCoin(true, -20.0, false), false);
  // Never grab coins behind Sheru's torso plane
  assert.equal(shouldMagnetPullCoin(true, 0.2, false), false);
  assert.equal(shouldMagnetPullCoin(true, 2.5, false), false);
  // Keep pulling already-locked coin while magnet is active
  assert.equal(shouldMagnetPullCoin(true, 0.2, true), true);

  // Release on magnet expiry
  assert.equal(shouldReleaseMagnetCoin(false, true), true);
  assert.equal(shouldReleaseMagnetCoin(true, true), false);
  assert.equal(shouldReleaseMagnetCoin(false, false), false);

  // Force-collect if close or slipping past torso so coins never orbit or stick behind runner
  assert.equal(shouldForceCollectMagnetCoin(true, true, -0.4, 0.65), true);
  assert.equal(shouldForceCollectMagnetCoin(true, true, 0.2, 2.2), true);
  assert.equal(shouldForceCollectMagnetCoin(true, true, -5.0, 5.0), false);
  assert.equal(shouldForceCollectMagnetCoin(false, true, -0.5, 1.2), true);
  assert.equal(shouldForceCollectMagnetCoin(false, true, -8.0, 8.0), false);
});

test('seam bridge alignment interpolates smoothly and wave spin stays synchronized', () => {
  assert.equal(computeSeamBridgeCoinX(-1, 1, 0, 2.85), -2.85);
  assert.equal(computeSeamBridgeCoinX(-1, 1, 0.5, 2.85), 0);
  assert.equal(computeSeamBridgeCoinX(-1, 1, 1, 2.85), 2.85);
  assert.equal(computeSeamBridgeCoinY(false, 0.5), COIN_GROUND_Y);
  assert.ok(computeSeamBridgeCoinY(true, 0) > computeSeamBridgeCoinY(true, 1));
  assert.equal(computeSeamBridgeCoinY(true, 1), COIN_GROUND_Y);

  const y1 = computeCoinWaveY(COIN_GROUND_Y, 1.2, -10);
  const y2 = computeCoinWaveY(COIN_GROUND_Y, 1.2, -10);
  assert.equal(y1, y2);
  assert.ok(Math.abs(y1 - COIN_GROUND_Y) <= COIN_BOB_AMPLITUDE_M + 1e-9);
  assert.equal(computeCoinWaveSpinY(2.0, -6), computeCoinWaveSpinY(2.0, -6));
});

test('flying coin HUD throttle rejects off-screen projections and rapid bursts', () => {
  assert.equal(canEmitFlyingCoinHud(1000, 0, 0.1, 0.2, 0.5), true);
  assert.equal(canEmitFlyingCoinHud(1000 + COIN_FLY_HUD_MIN_INTERVAL_MS - 10, 1000, 0.1, 0.2, 0.5), false);
  assert.equal(canEmitFlyingCoinHud(1000 + COIN_FLY_HUD_MIN_INTERVAL_MS, 1000, 0.1, 0.2, 0.5), true);
  assert.equal(canEmitFlyingCoinHud(2000, 0, 0, 0, 1.2), false);
  assert.equal(canEmitFlyingCoinHud(2000, 0, 1.5, 0, 0.2), false);
  assert.ok(COIN_FLY_HUD_MAX_ACTIVE <= 4);
});

test('catalog ground coins stay neatly below chest height across all waves', () => {
  for (const chunk of createChunkCatalog()) {
    for (const c of chunk.coins) {
      const onRampSlope = chunk.obstacles.some(
        (o) =>
          isRampKind(o.kind) &&
          o.lane === c.lane &&
          c.zLocal <= o.zLocal &&
          c.zLocal >= o.zLocal - 5.6,
      );
      if (!onRampSlope && c.y <= 0.85) {
        assert.ok(
          c.y <= 0.62,
          `Ground coin in ${chunk.id} at z=${c.zLocal} is too high (${c.y}m)`,
        );
      }
    }
  }
});

test('Super Sneakers automatically activates coin magnetism without overriding dedicated magnet', () => {
  assert.equal(isCoinMagnetActive(0, 0), false);
  assert.equal(isCoinMagnetActive(5.2, 0), true);
  assert.equal(isCoinMagnetActive(0, 4.1), true);
  assert.equal(isCoinMagnetActive(2.5, 4.1), true);
});

