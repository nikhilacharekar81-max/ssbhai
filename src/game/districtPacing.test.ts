import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DISTRICT_CYCLE_TILES,
  DISTRICT_CYCLE_ZONES,
  DistrictSectionDefinition,
  DistrictSectionScheduler,
  getDistrictPhaseForDistance,
  getDistrictZoneForDistance,
  getDistrictZoneForTileIndex,
  getRoadTilePortalRole,
  getTunnelClearBonus,
  isChunkAllowedInDistrict,
  isTunnelDistrict,
  MANSION_INTRO_DIST_M,
  ROAD_TILE_LENGTH_M,
} from './districtPacing';
import { computeTunnelCameraAdjust } from './CameraController';

test('macro-district zones keep every tunnel separated by open Mumbai districts and scale long tunnels properly', () => {
  for (const zone of DISTRICT_CYCLE_ZONES) {
    assert.equal(zone.lengthMeters, zone.tiles * ROAD_TILE_LENGTH_M);
    if (isTunnelDistrict(zone.kind)) {
      assert.ok(zone.tiles >= 12 && zone.tiles <= 24, `${zone.kind} tiles ${zone.tiles} out of range`);
    } else {
      assert.ok(zone.lengthMeters >= 180 && zone.lengthMeters <= 288, `${zone.kind} length ${zone.lengthMeters} out of range`);
    }
  }
  // Never place two tunnels back-to-back in the macro cycle
  for (let i = 0; i < DISTRICT_CYCLE_ZONES.length; i++) {
    const cur = DISTRICT_CYCLE_ZONES[i];
    const next = DISTRICT_CYCLE_ZONES[(i + 1) % DISTRICT_CYCLE_ZONES.length];
    assert.equal(isTunnelDistrict(cur.kind) && isTunnelDistrict(next.kind), false);
  }
  assert.equal(DISTRICT_CYCLE_TILES, 80);
});

test('distance and road tile district lookups stay 100% synchronized across all 3 tunnels and open districts', () => {
  assert.equal(getDistrictZoneForTileIndex(0).kind, 'mansion');
  assert.equal(getDistrictZoneForDistance(0).kind, 'mansion');
  assert.equal(getDistrictZoneForDistance(MANSION_INTRO_DIST_M - 0.1).kind, 'mansion');

  // Tile 1..6 = mall (216m)
  assert.equal(getDistrictZoneForTileIndex(1).kind, 'mall');
  assert.equal(getDistrictZoneForTileIndex(6).kind, 'mall');
  assert.equal(getDistrictZoneForDistance(MANSION_INTRO_DIST_M + 1).kind, 'mall');

  // Tile 7..18 = Sea-Link Neon Tunnel (12 tiles / 432m — 2x length)
  assert.equal(getDistrictZoneForTileIndex(7).kind, 'tunnel');
  assert.equal(getDistrictZoneForTileIndex(18).kind, 'tunnel');
  assert.equal(getDistrictZoneForDistance(MANSION_INTRO_DIST_M + 6 * ROAD_TILE_LENGTH_M + 1).kind, 'tunnel');

  // Tile 19..23 = club (5 tiles / 180m)
  assert.equal(getDistrictZoneForTileIndex(19).kind, 'club');
  assert.equal(getDistrictZoneForTileIndex(23).kind, 'club');

  // Tile 24..43 = Undersea Express (20 tiles / 720m — 2x length)
  assert.equal(getDistrictZoneForTileIndex(24).kind, 'undersea');
  assert.equal(getDistrictZoneForTileIndex(43).kind, 'undersea');

  // Tile 44..50 = hotel (7 tiles / 252m)
  assert.equal(getDistrictZoneForTileIndex(44).kind, 'hotel');
  assert.equal(getDistrictZoneForTileIndex(50).kind, 'hotel');

  // Tile 51..74 = CST Metro Vault (24 tiles / 864m — 2x length)
  assert.equal(getDistrictZoneForTileIndex(51).kind, 'metro');
  assert.equal(getDistrictZoneForTileIndex(74).kind, 'metro');

  // Tile 75..80 = jet (6 tiles / 216m), then Tile 81 wraps back to mall
  assert.equal(getDistrictZoneForTileIndex(75).kind, 'jet');
  assert.equal(getDistrictZoneForTileIndex(80).kind, 'jet');
  assert.equal(getDistrictZoneForTileIndex(81).kind, 'mall');
});

test('every tunnel has natural approach -> entry -> mid -> exit portal roles and exit clear bonuses', () => {
  // Sea-Link tunnel (7..18) approached on tile 6
  assert.deepEqual(getRoadTilePortalRole(5), { kind: 'none' });
  assert.deepEqual(getRoadTilePortalRole(6), { kind: 'approach', tunnelKind: 'tunnel' });
  assert.deepEqual(getRoadTilePortalRole(7), { kind: 'entry' });
  assert.deepEqual(getRoadTilePortalRole(12), { kind: 'mid' });
  assert.deepEqual(getRoadTilePortalRole(18), { kind: 'exit' });
  assert.deepEqual(getRoadTilePortalRole(19), { kind: 'none' });

  // Undersea Express (24..43) approached on tile 23
  assert.deepEqual(getRoadTilePortalRole(23), { kind: 'approach', tunnelKind: 'undersea' });
  assert.deepEqual(getRoadTilePortalRole(24), { kind: 'entry' });
  assert.deepEqual(getRoadTilePortalRole(33), { kind: 'mid' });
  assert.deepEqual(getRoadTilePortalRole(43), { kind: 'exit' });

  // CST Metro Vault (51..74) approached on tile 50
  assert.deepEqual(getRoadTilePortalRole(50), { kind: 'approach', tunnelKind: 'metro' });
  assert.deepEqual(getRoadTilePortalRole(51), { kind: 'entry' });
  assert.deepEqual(getRoadTilePortalRole(62), { kind: 'mid' });
  assert.deepEqual(getRoadTilePortalRole(74), { kind: 'exit' });

  assert.equal(getTunnelClearBonus('mall'), null);
  assert.ok((getTunnelClearBonus('tunnel')?.bonusCoins ?? 0) > 0);
  assert.ok((getTunnelClearBonus('undersea')?.bonusCoins ?? 0) > (getTunnelClearBonus('tunnel')?.bonusCoins ?? 0));
  assert.ok((getTunnelClearBonus('metro')?.bonusCoins ?? 0) >= (getTunnelClearBonus('undersea')?.bonusCoins ?? 0));
});

test('tunnel camera framing dips on ground runs and yields during Jetpack flight and reduceMotion', () => {
  const ground = computeTunnelCameraAdjust(1, 0, false);
  assert.ok(ground.camYOffset < -0.2 && ground.camZOffset < -0.2);
  assert.ok(ground.fovOffset > 1.0);

  const jetpack = computeTunnelCameraAdjust(1, 1, false);
  assert.equal(jetpack.camYOffset, 0);
  assert.equal(jetpack.camZOffset, 0);

  const calm = computeTunnelCameraAdjust(1, 0, true);
  assert.equal(calm.fovOffset, 0);
});

test('district phases mark entry, mid, and exit tiles accurately across a zone', () => {
  const mallEntry = getDistrictPhaseForDistance(MANSION_INTRO_DIST_M + 2);
  assert.equal(mallEntry.zone.kind, 'mall');
  assert.equal(mallEntry.phase, 'entry');

  const mallMid = getDistrictPhaseForDistance(MANSION_INTRO_DIST_M + 2 * ROAD_TILE_LENGTH_M + 5);
  assert.equal(mallMid.zone.kind, 'mall');
  assert.equal(mallMid.phase, 'mid');

  const mallExit = getDistrictPhaseForDistance(MANSION_INTRO_DIST_M + 5 * ROAD_TILE_LENGTH_M + 10);
  assert.equal(mallExit.zone.kind, 'mall');
  assert.equal(mallExit.phase, 'exit');

  assert.equal(isChunkAllowedInDistrict(undefined, 'tunnel'), false);
  assert.equal(isChunkAllowedInDistrict(undefined, 'hotel'), true);
  assert.equal(isChunkAllowedInDistrict([], 'hotel'), true);
  assert.equal(isChunkAllowedInDistrict(['tunnel'], 'tunnel'), true);
  assert.equal(isChunkAllowedInDistrict(['tunnel'], 'mall'), false);
});

test('DistrictSectionScheduler emits entry -> mid -> exit bookends and enforces repeat cooldowns', () => {
  const scheduler = new DistrictSectionScheduler();
  const tunnelA: DistrictSectionDefinition = {
    id: 'tunnel_a',
    district: 'tunnel',
    entryIds: ['t_entry'],
    midIds: ['t_mid_1', 't_mid_2'],
    exitIds: ['t_exit'],
    midCountMin: 2,
    midCountMax: 2,
    repeatRule: {
      sectionsBetweenRepeats: 1,
      minDistanceBetweenRepeatsM: 300,
    },
  };
  const bridgeB: DistrictSectionDefinition = {
    id: 'bridge_b',
    district: 'hotel',
    entryIds: ['b_entry'],
    midIds: ['b_mid'],
    exitIds: ['b_exit'],
    midCountMin: 1,
    midCountMax: 1,
    repeatRule: {
      sectionsBetweenRepeats: 0,
      minDistanceBetweenRepeatsM: 0,
      doNotSpawnAfter: ['tunnel_a'],
    },
  };
  const fillerC: DistrictSectionDefinition = {
    id: 'filler_c',
    district: 'mall',
    entryIds: ['c_entry'],
    midIds: [],
    exitIds: [],
    midCountMin: 1,
    midCountMax: 1,
    repeatRule: {
      sectionsBetweenRepeats: 0,
      minDistanceBetweenRepeatsM: 0,
    },
  };

  assert.equal(scheduler.beginSection(tunnelA, 100, () => 0), true);
  assert.deepEqual(scheduler.nextChunk(100, () => 0), { sectionId: 'tunnel_a', phase: 'entry', chunkId: 't_entry' });
  assert.deepEqual(scheduler.nextChunk(136, () => 0.1), { sectionId: 'tunnel_a', phase: 'mid', chunkId: 't_mid_1' });
  assert.deepEqual(scheduler.nextChunk(172, () => 0.9), { sectionId: 'tunnel_a', phase: 'mid', chunkId: 't_mid_2' });
  assert.deepEqual(scheduler.nextChunk(208, () => 0), { sectionId: 'tunnel_a', phase: 'exit', chunkId: 't_exit' });
  assert.equal(scheduler.getActiveSectionId(), null);

  // Blocked immediately after by both section cooldown and distance cooldown
  assert.equal(scheduler.canScheduleSection(tunnelA, 250), false);
  // Blocked immediately after by doNotSpawnAfter
  assert.equal(scheduler.canScheduleSection(bridgeB, 250), false);

  // Play one filler section to decrement cooldown & clear previous section id
  assert.equal(scheduler.beginSection(fillerC, 250, () => 0), true);
  assert.equal(scheduler.nextChunk(250, () => 0)?.chunkId, 'c_entry');

  // Still blocked until minDistanceBetweenRepeatsM (208 + 300 = 508)
  assert.equal(scheduler.canScheduleSection(tunnelA, 480), false);
  assert.equal(scheduler.canScheduleSection(tunnelA, 520), true);
  assert.equal(scheduler.canScheduleSection(bridgeB, 260), true);
});

