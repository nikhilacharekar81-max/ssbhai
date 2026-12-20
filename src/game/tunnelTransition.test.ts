import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MANSION_INTRO_DIST_M,
  ROAD_TILE_LENGTH_M,
} from './districtPacing';
import { getTunnelTransitionState, smoothstep01 } from './tunnelTransition';

// Tile 1..6 = mall (6 tiles), tile 7..18 = tunnel (12 tiles, 2x)
const TUNNEL_START_M = MANSION_INTRO_DIST_M + 6 * ROAD_TILE_LENGTH_M; // 247m
const TUNNEL_END_M = TUNNEL_START_M + 12 * ROAD_TILE_LENGTH_M; // 679m

// Tile 19..23 = club (5 tiles), tile 24..43 = undersea (20 tiles, 2x)
const UNDERSEA_START_M = TUNNEL_END_M + 5 * ROAD_TILE_LENGTH_M; // 859m

// Tile 44..50 = hotel (7 tiles), tile 51..74 = metro (24 tiles, 2x)
const METRO_START_M = UNDERSEA_START_M + (20 + 7) * ROAD_TILE_LENGTH_M; // 1831m

test('smoothstep01 is clamped and monotonic across [0, 1]', () => {
  assert.equal(smoothstep01(-1), 0);
  assert.equal(smoothstep01(0), 0);
  assert.equal(smoothstep01(0.5), 0.5);
  assert.equal(smoothstep01(1), 1);
  assert.equal(smoothstep01(2), 1);
  assert.ok(smoothstep01(0.25) < smoothstep01(0.5));
  assert.ok(smoothstep01(0.5) < smoothstep01(0.75));
});

test('open-air intro and far mall stay at zero tunnel atmosphere', () => {
  const intro = getTunnelTransitionState(12);
  assert.equal(intro.tunnelKind, null);
  assert.equal(intro.isInside, false);
  assert.equal(intro.atmosphereBlend01, 0);
  assert.equal(intro.fogDensityBoost, 0);

  const farMall = getTunnelTransitionState(MANSION_INTRO_DIST_M + 20);
  assert.equal(farMall.tunnelKind, null);
  assert.equal(farMall.atmosphereBlend01, 0);
});

test('approach tile smoothly ramps blend, fog boost, and glow before portal mouth', () => {
  const startApproach = getTunnelTransitionState(TUNNEL_START_M - 35);
  const midApproach = getTunnelTransitionState(TUNNEL_START_M - 18);
  const lipApproach = getTunnelTransitionState(TUNNEL_START_M - 1);

  assert.equal(startApproach.tunnelKind, 'tunnel');
  assert.equal(midApproach.tunnelKind, 'tunnel');
  assert.equal(lipApproach.tunnelKind, 'tunnel');
  assert.equal(midApproach.isInside, false);

  assert.ok(startApproach.approachBlend01 < midApproach.approachBlend01);
  assert.ok(midApproach.approachBlend01 < lipApproach.approachBlend01);
  assert.ok(midApproach.fogDensityBoost > 0);
  assert.ok(lipApproach.ambientGlowStrength01 > midApproach.ambientGlowStrength01);
});

test('interior depth peaks smoothly inside undersea and metro tunnels with higher fog cues', () => {
  const underseaMouth = getTunnelTransitionState(UNDERSEA_START_M + 0.5);
  const underseaDeep = getTunnelTransitionState(UNDERSEA_START_M + 90);
  assert.equal(underseaMouth.tunnelKind, 'undersea');
  assert.equal(underseaMouth.isInside, true);
  assert.ok(underseaDeep.interiorDepth01 > underseaMouth.interiorDepth01);
  assert.ok(underseaDeep.interiorDepth01 > 0.99);
  assert.ok(underseaDeep.fogDensityBoost > underseaMouth.fogDensityBoost);

  const metroDeep = getTunnelTransitionState(METRO_START_M + 120);
  assert.equal(metroDeep.tunnelKind, 'metro');
  assert.equal(metroDeep.isInside, true);
  assert.ok(metroDeep.fogDensityBoost > 0.0015);
  assert.ok(metroDeep.ambientGlowStrength01 >= 0.65);
});

test('exiting a tunnel blooms smoothly out into open Mumbai daylight', () => {
  const preExit = getTunnelTransitionState(TUNNEL_END_M - 4);
  const postExitEarly = getTunnelTransitionState(TUNNEL_END_M + 2);
  const postExitClear = getTunnelTransitionState(TUNNEL_END_M + 24);

  assert.equal(preExit.isInside, true);
  assert.ok(preExit.exitBloom01 > 0.4);
  assert.equal(postExitEarly.isInside, false);
  assert.ok(postExitEarly.exitBloom01 > 0.5);
  assert.ok(postExitEarly.atmosphereBlend01 > 0);
  assert.equal(postExitClear.tunnelKind, null);
  assert.equal(postExitClear.exitBloom01, 0);
  assert.equal(postExitClear.fogDensityBoost, 0);
});
