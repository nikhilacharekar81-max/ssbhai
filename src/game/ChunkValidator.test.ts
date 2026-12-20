import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DistrictKind,
  createChunkCatalog,
  getTemplateMaxObstacleReachM,
  isBusKind,
  isChunkAsymmetric,
  isMinorStumbleProp,
  isMovingVehicleKind,
  isRampKind,
  isTrainKind,
  mirrorChunkTemplate,
  WAVE_CHUNK_COUNT,
  WaveCategory,
} from './ChunkCatalog';
import {
  computeSeamBridgeCoinCount,
  DeterministicAltSlotCycler,
  getObstacleDimensions,
  getOncomingWarnTriggerZ,
  getTierWeightForDistance,
  ONCOMING_WARNING_LEAD_SEC,
  pickNextWaveChunkTemplate,
  pickRotatedPowerupKind,
  pickSignatureWaveTemplate,
  selectBoundarySafeWaveTemplate,
  shouldGuaranteeCruiseAfterTier3,
  shouldGuaranteePowerupFallback,
  shouldInjectPowerup,
  shouldPrioritizeCoinCruise,
  SIGNATURE_WAVE_CYCLE,
  VariantShuffleDeck,
} from './ChunkPool';
import {
  BUS_ROOF_HEIGHT_M,
  canJumpOntoBusFromGround,
  computeSpeedScaledGapMeters,
  DEFAULT_MAX_EVAL_SPEED,
  DEFAULT_MIN_EVAL_SPEED,
  expandAltSlotPermutations,
  getObstacleDefaultLengthZ,
  GROUND_JUMP_HEIGHT_M,
  MAX_REACTION_GAP_SEC,
  MIN_REACTION_GAP_SEC,
  MOVING_BUS_RUNWAY_M,
  roofJumpReachMeters,
  simulateHeightAwareReachability,
  simulateHeightAwareStates,
  STEP_UP_TOLERANCE_M,
  validateAndBuildRouteGraph,
  validateCoinTrails,
} from './ChunkValidator';
import {
  DISTRICT_CYCLE_TILES,
  DistrictSectionScheduler,
  TUNNEL_SECTIONS,
  getDistrictZoneForDistance,
  getDistrictZoneForTileIndex,
  getDistrictZoneSpanInfo,
  getTunnelSectionForDistrict,
  isChunkAllowedInDistrict,
  isSeaLinkBridgeTile,
  isTunnelDistrict,
} from './districtPacing';
import {
  MAX_POST_PASS_OFFSET_Z,
  TRAIN_MIN_REACTION_SEC,
  computeProportionalTrainSpeedMps,
  computeTrainWarningTriggerZ,
  getTrainLengthM,
} from './oncomingMotion';
import {
  BUS_VISUAL_LENGTH_M,
  RAMP_HEIGHT_M,
  classifyCriticalHitType,
  getCriticalHitMessage,
} from './runnerPhysics';

test('catalog defines all escalating wave chunks across Tiers 1-3 and mirrored twins pass validation', () => {
  const baseCatalog = createChunkCatalog();
  const waves = baseCatalog.filter((c) => c.baseId !== 't0_mansion_start');
  assert.equal(waves.length, WAVE_CHUNK_COUNT);
  assert.equal(WAVE_CHUNK_COUNT, 37);

  const requiredCategories: WaveCategory[] = [
    'rooftop_chain',
    'ramp_to_bus',
    'hurdle_slide_combo',
    'single_lane_gauntlet',
    'coin_cruise',
  ];
  const presentCategories = new Set(waves.map((w) => w.category));
  for (const cat of requiredCategories) {
    assert.ok(presentCategories.has(cat), `Expected wave category '${cat}'`);
  }

  // Escalating Tiers 1, 2, 3 include 18 open-world + 13 tunnel train + 6 outdoor bus corridor waves
  assert.equal(waves.filter((w) => w.tier === 1).length, 9);
  assert.equal(waves.filter((w) => w.tier === 2).length, 16);
  assert.equal(waves.filter((w) => w.tier === 3).length, 12);

  const report = validateAndBuildRouteGraph(baseCatalog, DEFAULT_MAX_EVAL_SPEED);
  assert.deepEqual(report.issues, []);

  // Verify lane mirroring expands asymmetric templates cleanly without breaking transitions
  const mirroredCount = report.variants.filter((v) => v.mirrored).length;
  assert.ok(mirroredCount >= 10, `Expected lane mirroring to expand asymmetric waves, got ${mirroredCount}`);

  for (const variant of report.variants) {
    if (variant.baseId === 't0_mansion_start') continue;
    const exits = report.exitLanesById.get(variant.id);
    assert.ok(exits && exits.size > 0, `Wave ${variant.id} has no valid exit lane`);

    const nexts = report.compatibleNext.get(variant.id);
    assert.ok(nexts && nexts.size > 0, `Wave ${variant.id} missing compatibleNext`);
    for (const nextId of nexts) {
      const nextTpl = report.variants.find((v) => v.id === nextId)!;
      assert.notEqual(nextTpl.baseId, variant.baseId, `Wave ${variant.id} must never allow repeating base wave ${variant.baseId}`);
    }
  }
});

test('lane mirroring flips obstacles, coins, and powerups accurately and stays ground-solvable at all speeds', () => {
  const baseCatalog = createChunkCatalog();
  const report = validateAndBuildRouteGraph(baseCatalog, DEFAULT_MAX_EVAL_SPEED);

  const sample = baseCatalog.find((c) => isChunkAsymmetric(c))!;
  const mirrored = mirrorChunkTemplate(sample);
  assert.equal(mirrored.mirrored, true);
  assert.equal(mirrored.baseId, sample.baseId);
  assert.equal(mirrored.obstacles[0].lane, sample.obstacles[0].lane === 0 ? 0 : (-sample.obstacles[0].lane as -1 | 1));

  const speedChecks: Array<{ speed: number; minGapM: number }> = [
    { speed: DEFAULT_MIN_EVAL_SPEED, minGapM: 12 },
    { speed: 22, minGapM: 11 },
    { speed: DEFAULT_MAX_EVAL_SPEED, minGapM: 15 },
  ];

  for (const variant of report.variants) {
    for (const { speed, minGapM } of speedChecks) {
      for (const entryLane of [-1, 0, 1]) {
        const groundExits = simulateHeightAwareReachability(variant, new Set([entryLane]), speed, {
          enforceGroundOnly: true,
          minForcedMoveGapM: minGapM,
        });
        assert.ok(
          groundExits.size > 0,
          `${variant.id} must remain solvable from lane ${entryLane} at ${speed} m/s`,
        );
      }
    }
  }
});

test('rooftop-hopping chains traverse 3-bus sequences in both normal and mirrored orientations', () => {
  assert.equal(canJumpOntoBusFromGround(GROUND_JUMP_HEIGHT_M, BUS_ROOF_HEIGHT_M, STEP_UP_TOLERANCE_M), false);
  assert.ok(roofJumpReachMeters(DEFAULT_MIN_EVAL_SPEED) >= 5);
  assert.ok(roofJumpReachMeters(DEFAULT_MAX_EVAL_SPEED) >= 5);

  const report = validateAndBuildRouteGraph(createChunkCatalog(), DEFAULT_MAX_EVAL_SPEED);
  const chains = report.variants.filter((v) => v.category === 'rooftop_chain');
  assert.ok(chains.length >= 4);

  for (const chain of chains) {
    const rampLane = chain.obstacles.find((o) => isRampKind(o.kind))!.lane;
    for (const spd of [DEFAULT_MIN_EVAL_SPEED, DEFAULT_MAX_EVAL_SPEED]) {
      const exits = simulateHeightAwareStates(
        chain,
        [{ lane: rampLane, roof: false, roofAirM: 0, dropRemainingM: 0 }],
        spd,
      );
      assert.ok(
        exits.some((e) => e.roof),
        `Expected ${chain.id} to complete its elevated 3-bus rooftop chain at ${spd} m/s`,
      );
    }
  }
});

test('inter-wave coin-bridged seam scales smoothly with speed for continuous arcade pacing', () => {
  for (const speed of [12.8, 18.5, 24.0, 30.0]) {
    const minGap = computeSpeedScaledGapMeters(speed, () => 0);
    const maxGap = computeSpeedScaledGapMeters(speed, () => 1);
    assert.ok(
      minGap >= speed * MIN_REACTION_GAP_SEC - 0.01,
      `Min seam ${minGap} at ${speed} m/s below ${MIN_REACTION_GAP_SEC}s`,
    );
    assert.ok(
      maxGap <= speed * MAX_REACTION_GAP_SEC + 0.01,
      `Max seam ${maxGap} at ${speed} m/s above ${MAX_REACTION_GAP_SEC}s`,
    );
    assert.ok(maxGap > minGap);
  }
  assert.ok(
    computeSpeedScaledGapMeters(30, () => 0.5) > computeSpeedScaledGapMeters(12.8, () => 0.5),
  );
});

test('escalating tier selector progresses from Tier 1 early to Tier 2/3 at distance, uses lane mirroring, and never repeats base waves', () => {
  const report = validateAndBuildRouteGraph(createChunkCatalog(), DEFAULT_MAX_EVAL_SPEED);
  const variants = report.variants;

  let seed = 20261217;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Early distance (< 90m): only Tier 1 waves
  assert.equal(getTierWeightForDistance(1, 30), 10);
  assert.equal(getTierWeightForDistance(2, 30), 0);
  assert.equal(getTierWeightForDistance(3, 30), 0);

  let prevId = 't0_mansion_start';
  let prevBaseId = 't0_mansion_start';
  let prevCategory = null;
  let mirroredSeen = 0;

  for (let i = 0; i < 40; i++) {
    const next = pickNextWaveChunkTemplate(variants, prevId, report, rng, 40, prevCategory);
    assert.equal(next.tier, 1, `Expected Tier 1 wave at 40m, got ${next.id} (tier ${next.tier})`);
    assert.notEqual(next.baseId, prevBaseId);
    if (next.mirrored) mirroredSeen++;
    prevId = next.id;
    prevBaseId = next.baseId;
    prevCategory = next.category;
  }
  assert.ok(mirroredSeen > 0, 'Expected mirrored variants to appear during Tier 1 flow');

  // High distance (800m+): Tier 2 & Tier 3 dominate, all 15 base waves appear over long run
  const seenBase = new Set<string>();
  let tier3Count = 0;
  for (let i = 0; i < 650; i++) {
    const dist = i < 70 ? 50 : i < 200 ? 320 : 850;
    const next = pickNextWaveChunkTemplate(variants, prevId, report, rng, dist, prevCategory);
    assert.notEqual(next.baseId, 't0_mansion_start');
    assert.notEqual(next.baseId, prevBaseId, `Repeated base wave ${next.baseId} consecutively at draw ${i}`);
    if (dist >= 800 && next.tier === 3) tier3Count++;
    seenBase.add(next.baseId);
    prevId = next.id;
    prevBaseId = next.baseId;
    prevCategory = next.category;
  }
  assert.equal(seenBase.size, WAVE_CHUNK_COUNT, 'Expected all 37 base wave archetypes to appear');
  assert.ok(tier3Count >= 75, `Expected Tier 3 waves to dominate at 850m, got ${tier3Count}/220`);
});

test('long-runway oncoming buses (30m) keep 1.5s warning trigger and unsafe coin trails are caught', () => {
  assert.equal(MOVING_BUS_RUNWAY_M, 30);
  assert.equal(ONCOMING_WARNING_LEAD_SEC, 1.5);
  assert.equal(getOncomingWarnTriggerZ(12.8), -12.8 * 1.5);
  assert.equal(getOncomingWarnTriggerZ(30), -45);

  const badIssues = validateCoinTrails({
    id: 'bad_coins',
    baseId: 'bad_coins',
    mirrored: false,
    category: 'hurdle_slide_combo',
    tier: 1,
    district: 'mall',
    length: 30,
    obstacles: [{ lane: 0, zLocal: -9, kind: 'vip_double_bus', lengthZ: 9.2 }],
    coins: [{ lane: 0, zLocal: -12, y: 0.85 }],
  });
  assert.ok(badIssues.length > 0);
});

test('balanced coin density caps wave clutter and enforces power-up spawn cooldown + speed-scaled seams', () => {
  const waves = createChunkCatalog().filter((c) => c.baseId !== 't0_mansion_start');
  for (const w of waves) {
    assert.ok(
      w.coins.length <= 16,
      `Expected balanced coin count (<= 16) in wave ${w.id}, got ${w.coins.length}`,
    );
  }

  assert.equal(computeSeamBridgeCoinCount(12.8), 2);
  assert.equal(computeSeamBridgeCoinCount(30.0), 3);

  assert.equal(shouldInjectPowerup(false, 6, 300), false);
  assert.equal(shouldInjectPowerup(true, 6, 60), false);
  assert.equal(shouldInjectPowerup(true, 3, 200), false);
  assert.equal(shouldInjectPowerup(true, 4, 90), true);

  assert.equal(shouldGuaranteePowerupFallback(true, 8, 300, true), false);
  assert.equal(shouldGuaranteePowerupFallback(false, 5, 300, true), false);
  assert.equal(shouldGuaranteePowerupFallback(false, 6, 80, true), false);
  assert.equal(shouldGuaranteePowerupFallback(false, 6, 300, false), false);
  assert.equal(shouldGuaranteePowerupFallback(false, 6, 90, true), true);
});

test('Phase 2 High Barrier (2.02m) and Split Gate (1.16..1.66m) physics, coin safety, altSlots, and powerup rotation', () => {
  const highBarrierDims = getObstacleDimensions('jump_high_barrier');
  assert.equal(highBarrierDims.heightBottom, 0);
  assert.equal(highBarrierDims.heightTop, 2.02);
  assert.ok(GROUND_JUMP_HEIGHT_M + STEP_UP_TOLERANCE_M < highBarrierDims.heightTop);

  const splitGateDims = getObstacleDimensions('split_gate');
  assert.equal(splitGateDims.heightBottom, 1.16);
  assert.equal(splitGateDims.heightTop, 1.66);
  assert.ok(GROUND_JUMP_HEIGHT_M + STEP_UP_TOLERANCE_M >= splitGateDims.heightTop);

  // 3-lane wall of jump_high_barrier is impassable from ground (only clearable from elevated roof)
  const blockedGround = simulateHeightAwareReachability(
    {
      id: 'wall_high',
      baseId: 'wall_high',
      mirrored: false,
      category: 'hurdle_slide_combo',
      tier: 2,
      district: 'jet',
      length: 30,
      obstacles: [
        { lane: -1, zLocal: -12, kind: 'jump_high_barrier', lengthZ: 1.4 },
        { lane: 0, zLocal: -12, kind: 'jump_high_barrier', lengthZ: 1.4 },
        { lane: 1, zLocal: -12, kind: 'jump_high_barrier', lengthZ: 1.4 },
      ],
      coins: [],
    },
    new Set([-1, 0, 1]),
    DEFAULT_MIN_EVAL_SPEED,
    { enforceGroundOnly: true },
  );
  assert.equal(blockedGround.size, 0);

  // Coin validation rejects low coins inside jump_high_barrier and mid-beam coins inside split_gate
  assert.ok(
    validateCoinTrails({
      id: 'bad_hb_coin',
      baseId: 'bad_hb_coin',
      mirrored: false,
      category: 'hurdle_slide_combo',
      tier: 2,
      district: 'jet',
      length: 30,
      obstacles: [{ lane: 0, zLocal: -12, kind: 'jump_high_barrier', lengthZ: 1.4 }],
      coins: [{ lane: 0, zLocal: -12.5, y: 1.5 }],
    }).length > 0,
  );

  assert.ok(
    validateCoinTrails({
      id: 'bad_sg_coin',
      baseId: 'bad_sg_coin',
      mirrored: false,
      category: 'hurdle_slide_combo',
      tier: 1,
      district: 'mall',
      length: 30,
      obstacles: [{ lane: 0, zLocal: -12, kind: 'split_gate', lengthZ: 1.4 }],
      coins: [{ lane: 0, zLocal: -12.5, y: 1.4 }],
    }).length > 0,
  );

  assert.deepEqual(
    validateCoinTrails({
      id: 'good_sg_coins',
      baseId: 'good_sg_coins',
      mirrored: false,
      category: 'hurdle_slide_combo',
      tier: 1,
      district: 'mall',
      length: 30,
      obstacles: [{ lane: 0, zLocal: -12, kind: 'split_gate', lengthZ: 1.4 }],
      coins: [
        { lane: 0, zLocal: -12.5, y: 0.65 },
        { lane: 0, zLocal: -12.5, y: 2.27 },
      ],
    }),
    [],
  );

  // Every altSlot permutation across the catalog validates cleanly
  const baseCatalog = createChunkCatalog();
  const wavesWithAlt = baseCatalog.filter((c) => c.altSlots && c.altSlots.length > 0);
  assert.ok(wavesWithAlt.length >= 10, `Expected >= 10 waves with altSlots, got ${wavesWithAlt.length}`);
  for (const w of wavesWithAlt) {
    const perms = expandAltSlotPermutations(w);
    assert.ok(perms.length >= 1);
    for (const p of perms) {
      assert.deepEqual(validateCoinTrails(p), []);
    }
  }

  // Powerup pool cycles cleanly across all 4 powerups
  const cycled = new Set([0, 1, 2, 3].map((i) => pickRotatedPowerupKind('magnet', i)));
  assert.deepEqual(cycled, new Set(['magnet', 'multiplier', 'sneakers', 'jetpack']));
});

test('signature wave cycle contains 24 valid catalog variants and selects compatible non-repeating tiers', () => {
  const report = validateAndBuildRouteGraph(createChunkCatalog());
  const byId = new Set(report.variants.map((v) => v.id));
  assert.equal(SIGNATURE_WAVE_CYCLE.length, 24);
  for (const id of SIGNATURE_WAVE_CYCLE) {
    assert.ok(byId.has(id), `Expected signature wave ${id} to exist in validated catalog`);
  }

  const earlyPick = pickSignatureWaveTemplate(report.variants, 'w01_t1_rhythm_hurdles', report, 0, 100);
  assert.ok(earlyPick !== null && earlyPick.tier === 1 && earlyPick.baseId !== 'w01_t1_rhythm_hurdles');

  const latePick = pickSignatureWaveTemplate(report.variants, 'w01_t1_rhythm_hurdles', report, 12, 600);
  assert.ok(latePick !== null && latePick.baseId !== 'w01_t1_rhythm_hurdles');
});

test('VariantShuffleDeck delivers exact balanced distribution per cycle and coin_cruise breather prioritizes after intense waves', () => {
  const deck = new VariantShuffleDeck(5, 11);
  let seed = 424242;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  let altTrue = 0;
  for (let i = 0; i < 11; i++) {
    if (deck.draw(rng)) altTrue++;
  }
  assert.equal(altTrue, 5, 'One full 11-card deck must deal exact 5 true / 6 false ratio');

  assert.equal(shouldPrioritizeCoinCruise(3, 500), false);
  assert.equal(shouldPrioritizeCoinCruise(4, 100), false);
  assert.equal(shouldPrioritizeCoinCruise(4, 300), true);

  const report = validateAndBuildRouteGraph(createChunkCatalog());
  const cruisePick = pickNextWaveChunkTemplate(
    report.variants,
    'w10_t3_twin_oncoming_weave',
    report,
    rng,
    800,
    'hurdle_slide_combo',
    true,
  );
  assert.equal(cruisePick.category, 'coin_cruise');
});

test('Phase 3 geometry and motion constants stay aligned across validator, catalog, and world builders', () => {
  assert.equal(MAX_POST_PASS_OFFSET_Z, 18);
  assert.equal(BUS_ROOF_HEIGHT_M, RAMP_HEIGHT_M);
  assert.equal(getObstacleDefaultLengthZ('vip_double_bus'), BUS_VISUAL_LENGTH_M);
  assert.equal(getObstacleDefaultLengthZ('moving_double_bus'), BUS_VISUAL_LENGTH_M);
  assert.equal(getObstacleDefaultLengthZ('jet_shuttle'), BUS_VISUAL_LENGTH_M);
  assert.equal(getObstacleDefaultLengthZ('moving_jet_shuttle'), BUS_VISUAL_LENGTH_M);
  assert.equal(getObstacleDefaultLengthZ('vault_coach'), BUS_VISUAL_LENGTH_M);
  assert.equal(getObstacleDefaultLengthZ('ramp_coach'), 14.5);
  assert.equal(getObstacleDefaultLengthZ('pillar'), 1.0);
});

test('Phase 5A multi-car trains stay strictly inside tunnel districts, scale proportionally, and validate cleanly', () => {
  const outdoorDistricts: DistrictKind[] = ['mansion', 'mall', 'club', 'hotel', 'jet'];
  const tunnelDistricts: Array<'tunnel' | 'undersea' | 'metro'> = ['tunnel', 'undersea', 'metro'];
  const baseCatalog = createChunkCatalog();

  const trainWaves = baseCatalog.filter((c) => c.obstacles.some((o) => isTrainKind(o.kind)));
  assert.equal(trainWaves.length, 13, 'Expected 13 dedicated tunnel train waves (u01..u02, m01..m02, tr01..tr09)');

  // Strict tunnel-only exclusivity AND zero buses inside tunnels
  for (const wave of trainWaves) {
    assert.ok(
      wave.allowedDistricts && wave.allowedDistricts.length > 0,
      `Train wave ${wave.id} must declare allowedDistricts`,
    );
    for (const o of wave.obstacles) {
      assert.equal(isBusKind(o.kind), false, `Tunnel train wave ${wave.id} must not spawn bus '${o.kind}'`);
    }
    for (const d of wave.allowedDistricts!) {
      assert.ok(isTunnelDistrict(d), `Train wave ${wave.id} leaked into non-tunnel district '${d}'`);
    }
    for (const outdoor of outdoorDistricts) {
      assert.equal(
        isChunkAllowedInDistrict(wave.allowedDistricts, outdoor),
        false,
        `Train wave ${wave.id} must never spawn in outdoor district '${outdoor}'`,
      );
    }
  }

  // Exact articulated train & train_ramp lengths & validator consistency
  assert.equal(getTrainLengthM(2), 17.75);
  assert.equal(getTrainLengthM(3), 26.9);
  assert.equal(getTrainLengthM(5), 45.2);
  assert.equal(getObstacleDefaultLengthZ('train_ramp'), 14.5);
  assert.equal(getObstacleDefaultLengthZ('metro_train_2car'), 17.75);
  assert.equal(getObstacleDefaultLengthZ('metro_train_3car'), 26.9);
  assert.equal(getObstacleDefaultLengthZ('metro_train_5car'), 45.2);
  assert.equal(getObstacleDefaultLengthZ('moving_metro_train_2car'), 17.75);
  assert.equal(getObstacleDefaultLengthZ('moving_metro_train_3car'), 26.9);

  // Train roof height matches BUS_ROOF_HEIGHT_M / RAMP_HEIGHT_M exactly
  for (const kind of [
    'train_ramp',
    'metro_train_2car',
    'metro_train_3car',
    'metro_train_5car',
    'moving_metro_train_2car',
    'moving_metro_train_3car',
  ] as const) {
    const dims = getObstacleDimensions(kind);
    assert.equal(dims.heightTop, BUS_ROOF_HEIGHT_M);
    assert.equal(dims.width, 2.04);
  }

  // Proportional oncoming train speed scales smoothly with forgiving >= 1.15s reaction time
  const slow2 = computeProportionalTrainSpeedMps(12.8, 2);
  const mid2 = computeProportionalTrainSpeedMps(22, 2);
  const fast2 = computeProportionalTrainSpeedMps(30, 2);
  assert.ok(slow2 < mid2 && mid2 < fast2, `Expected monotonic train scaling: ${slow2} < ${mid2} < ${fast2}`);
  for (const runSpeed of [12.8, 18, 22, 26, 30]) {
    for (const cars of [2, 3] as const) {
      const trainSpeed = computeProportionalTrainSpeedMps(runSpeed, cars);
      assert.ok(trainSpeed >= runSpeed * 0.54 && trainSpeed <= runSpeed * 0.86);
      const warnZ = computeTrainWarningTriggerZ(runSpeed, trainSpeed);
      const reactionSec = Math.abs(warnZ) / (runSpeed + trainSpeed);
      assert.ok(
        reactionSec >= TRAIN_MIN_REACTION_SEC - 0.01,
        `Reaction time ${reactionSec.toFixed(2)}s below ${TRAIN_MIN_REACTION_SEC}s at ${runSpeed} m/s (${cars}-car)`,
      );
    }
  }

  // Validate all tunnel train waves across 12.8, 22, and 30 m/s for all 3 entry lanes
  const report = validateAndBuildRouteGraph(baseCatalog, DEFAULT_MAX_EVAL_SPEED);
  for (const wave of trainWaves) {
    const variants = report.variants.filter((v) => v.baseId === wave.baseId);
    assert.ok(variants.length >= 1);
    for (const variant of variants) {
      for (const speed of [DEFAULT_MIN_EVAL_SPEED, 22, DEFAULT_MAX_EVAL_SPEED]) {
        for (const entryLane of [-1, 0, 1]) {
          const exits = simulateHeightAwareReachability(variant, new Set([entryLane]), speed, {
            enforceGroundOnly: true,
          });
          assert.ok(exits.size > 0, `${variant.id} blocked from lane ${entryLane} at ${speed} m/s`);
        }
      }
    }
  }

  // TUNNEL_SECTIONS bookend entry -> mid -> exit cleanly and reference only valid tunnel waves with zero buses
  const byBaseId = new Map(baseCatalog.map((c) => [c.baseId, c]));
  const scheduler = new DistrictSectionScheduler();
  for (const d of tunnelDistricts) {
    const def = getTunnelSectionForDistrict(d);
    assert.ok(def && def.id === TUNNEL_SECTIONS[d].id);
    for (const id of [...def.entryIds, ...def.midIds, ...def.exitIds]) {
      const tpl = byBaseId.get(id);
      assert.ok(tpl, `Tunnel section ${def.id} references missing wave '${id}'`);
      assert.ok(
        isChunkAllowedInDistrict(tpl.allowedDistricts, d),
        `Tunnel section ${def.id} wave '${id}' not allowed in '${d}'`,
      );
      for (const o of tpl.obstacles) {
        assert.equal(isBusKind(o.kind), false, `Tunnel section wave '${id}' must not include bus '${o.kind}'`);
      }
    }
    scheduler.reset();
    assert.equal(scheduler.beginSection(def, 500, () => 0), true);
    const phases: string[] = [];
    for (let i = 0; i < 16; i++) {
      const pick = scheduler.nextChunk(500 + i * 50, () => 0);
      if (!pick) break;
      phases.push(pick.phase);
    }
    assert.equal(phases[0], 'entry');
    assert.equal(phases[phases.length - 1], 'exit');
    assert.ok(phases.slice(1, -1).every((p) => p === 'mid'));
  }

  // Train hit classification & copy
  assert.equal(classifyCriticalHitType('moving_metro_train_2car'), 'oncoming');
  assert.equal(classifyCriticalHitType('moving_metro_train_3car'), 'oncoming');
  assert.equal(classifyCriticalHitType('metro_train_5car'), 'bus');
  assert.equal(classifyCriticalHitType('train_ramp'), 'bus');
  assert.ok(getCriticalHitMessage('oncoming', 'moving_metro_train_2car', false).includes('Metro Express'));
  assert.ok(getCriticalHitMessage('bus', 'metro_train_3car', false).includes('Local Train'));
  assert.ok(getCriticalHitMessage('bus', 'train_ramp', false).includes('Local Train'));
});

test('Phase 5D minor stumble props, outdoor bus corridors, Sea-Link vista tiles, deterministic alt-slots, and post-Tier-3 cruise', () => {
  const baseCatalog = createChunkCatalog();
  const phase5dWaves = baseCatalog.filter((c) => c.baseId.startsWith('v0'));
  assert.equal(phase5dWaves.length, 6, 'Expected 6 Phase 5D outdoor bus corridor/prop/vista/cruise waves');

  // Helper checks
  assert.equal(isMinorStumbleProp('luggage_cart'), true);
  assert.equal(isMinorStumbleProp('jump_barricade'), false);

  // Forgiving height & aligned length
  assert.equal(getObstacleDefaultLengthZ('luggage_cart'), 1.6);
  assert.ok(getObstacleDimensions('luggage_cart').heightTop <= 0.95);

  // Outdoor exclusivity: zero trains or Phase 5D leaks
  for (const w of phase5dWaves) {
    assert.ok(w.coins.length <= 16, `Expected <= 16 coins in ${w.id}, got ${w.coins.length}`);
    for (const o of w.obstacles) {
      assert.equal(isTrainKind(o.kind), false, `Outdoor Phase 5D wave ${w.id} must not use trains`);
    }
    for (const d of w.allowedDistricts ?? []) {
      assert.equal(isTunnelDistrict(d), false, `Phase 5D outdoor wave ${w.id} must stay outdoors`);
    }
  }

  // Validate all 6 Phase 5D waves across 12.8, 22, and 30 m/s from all 3 lanes
  const report = validateAndBuildRouteGraph(baseCatalog, DEFAULT_MAX_EVAL_SPEED);
  for (const w of phase5dWaves) {
    const variants = report.variants.filter((v) => v.baseId === w.baseId);
    assert.ok(variants.length >= 1);
    for (const variant of variants) {
      for (const speed of [DEFAULT_MIN_EVAL_SPEED, 22, DEFAULT_MAX_EVAL_SPEED]) {
        for (const entryLane of [-1, 0, 1]) {
          const exits = simulateHeightAwareReachability(variant, new Set([entryLane]), speed, {
            enforceGroundOnly: true,
          });
          assert.ok(exits.size > 0, `${variant.id} blocked from lane ${entryLane} at ${speed} m/s`);
        }
      }
    }
  }

  // Coin validation rejects low coins inside minor props
  assert.ok(
    validateCoinTrails({
      id: 'bad_prop_coin',
      baseId: 'bad_prop_coin',
      mirrored: false,
      category: 'hurdle_slide_combo',
      tier: 1,
      district: 'mall',
      length: 30,
      obstacles: [{ lane: 0, zLocal: -12, kind: 'luggage_cart', lengthZ: 1.6 }],
      coins: [{ lane: 0, zLocal: -12.6, y: 0.7 }],
    }).length > 0,
  );

  // Sea-Link Bridge visual variation activates only on open-air hotel & jet tiles
  let seaLinkCount = 0;
  for (let tile = 0; tile <= DISTRICT_CYCLE_TILES; tile++) {
    const zone = getDistrictZoneForTileIndex(tile);
    const active = isSeaLinkBridgeTile(tile);
    if (active) {
      seaLinkCount++;
      assert.ok(zone.kind === 'hotel' || zone.kind === 'jet');
    }
    if (isTunnelDistrict(zone.kind) || zone.kind === 'mansion') {
      assert.equal(active, false);
    }
  }
  assert.ok(seaLinkCount >= 6, `Expected >= 6 Sea-Link Bridge vista tiles per cycle, got ${seaLinkCount}`);

  // Deterministic alt-slot cycler never repeats the same slot value back-to-back
  const cycler = new DeterministicAltSlotCycler(101);
  let prev = cycler.shouldUseAlt('jump_barricade:0', 100, 1);
  for (let i = 1; i < 12; i++) {
    const next = cycler.shouldUseAlt('jump_barricade:0', 100 + i * 35, 1);
    assert.notEqual(next, prev, `DeterministicAltSlotCycler repeated slot state at step ${i}`);
    prev = next;
  }

  // Guaranteed coin_cruise breather immediately after intense Tier-3 non-cruise waves
  assert.equal(shouldGuaranteeCruiseAfterTier3(3, 'single_lane_gauntlet'), true);
  assert.equal(shouldGuaranteeCruiseAfterTier3(3, 'rooftop_chain'), true);
  assert.equal(shouldGuaranteeCruiseAfterTier3(3, 'coin_cruise'), false);
  assert.equal(shouldGuaranteeCruiseAfterTier3(2, 'single_lane_gauntlet'), false);
});

test('boundary-safe wave stream keeps 100% of buses outside tunnels and 100% of trains inside tunnels over 15,000m', () => {
  const report = validateAndBuildRouteGraph(createChunkCatalog(), DEFAULT_MAX_EVAL_SPEED);
  const tunnelIntervals: Array<{ start: number; end: number; kind: DistrictKind }> = [];
  let cursor = 0;
  while (cursor < 16000) {
    const info = getDistrictZoneSpanInfo(cursor);
    if (isTunnelDistrict(info.zone.kind)) {
      tunnelIntervals.push({ start: info.zoneStartDistM, end: info.zoneEndDistM, kind: info.zone.kind });
    }
    cursor = info.zoneEndDistM + 0.01;
  }
  assert.ok(tunnelIntervals.length >= 12);

  for (const runSpeed of [DEFAULT_MIN_EVAL_SPEED, 20, DEFAULT_MAX_EVAL_SPEED]) {
    let seed = Math.round(runSpeed * 1000) + 777;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const scheduler = new DistrictSectionScheduler();
    let activeTunnelDistrict: DistrictKind | null = null;
    let lastWaveId = 't0_mansion_start';
    let lastCategory: WaveCategory | null = null;
    let lastTier: 0 | 1 | 2 | 3 = 0;
    let wavesSinceCruise = 0;
    let spawnedWaveCount = 1;
    let signatureIdx = 0;
    let tailDist = 13;

    while (tailDist < 15000) {
      const baseGap = lastWaveId === 't0_mansion_start' ? 4.0 : computeSpeedScaledGapMeters(runSpeed, rng);
      const sel = selectBoundarySafeWaveTemplate({
        catalog: report.variants,
        routeGraph: report,
        tunnelScheduler: scheduler,
        activeTunnelSectionDistrict: activeTunnelDistrict,
        distanceMeters: 0,
        lastTailZ: -tailDist,
        baseGapMeters: baseGap,
        lastWaveId,
        lastCategory,
        lastTier,
        wavesSinceCruise,
        spawnedWaveCount,
        signatureCycleIdx: signatureIdx,
        rng,
      });

      activeTunnelDistrict = sel.activeTunnelSectionDistrict;
      if (sel.usedSignature) signatureIdx++;

      const reachM = getTemplateMaxObstacleReachM(sel.template, MOVING_BUS_RUNWAY_M);
      assert.ok(
        Math.abs(sel.chunkStartDist - (tailDist + sel.effectiveGapMeters)) < 0.001,
        'Chunk start distance must match tailDist + effectiveGapMeters',
      );

      for (const obs of sel.template.obstacles) {
        const obsStart = sel.chunkStartDist + Math.max(0, -obs.zLocal);
        const obsEnd = obsStart + obs.lengthZ + (isMovingVehicleKind(obs.kind) ? MOVING_BUS_RUNWAY_M : 0);

        if (isBusKind(obs.kind)) {
          for (const t of tunnelIntervals) {
            const overlaps = obsEnd > t.start && obsStart < t.end;
            assert.equal(
              overlaps,
              false,
              `Bus '${obs.kind}' in ${sel.template.id} [${obsStart.toFixed(1)}..${obsEnd.toFixed(1)}m] spilled into ${t.kind} [${t.start}..${t.end}m] at ${runSpeed} m/s`,
            );
          }
        }

        if (isTrainKind(obs.kind)) {
          const zoneStart = getDistrictZoneForDistance(obsStart).kind;
          const zoneEnd = getDistrictZoneForDistance(Math.max(obsStart, obsEnd - 0.01)).kind;
          assert.ok(
            isTunnelDistrict(zoneStart) && isTunnelDistrict(zoneEnd),
            `Train '${obs.kind}' in ${sel.template.id} [${obsStart.toFixed(1)}..${obsEnd.toFixed(1)}m] spilled outside tunnel (${zoneStart} -> ${zoneEnd}) at ${runSpeed} m/s`,
          );
        }
      }

      tailDist = sel.chunkStartDist + Math.max(sel.template.length, reachM * 0); // advance by template length just like activeChunks[0].template.length
      lastWaveId = sel.template.id;
      lastCategory = sel.template.category;
      lastTier = sel.template.tier;
      wavesSinceCruise = sel.template.category === 'coin_cruise' ? 0 : wavesSinceCruise + 1;
      spawnedWaveCount++;
    }
  }

  // Tight probe checks directly preceding every tunnel entrance & exit portal
  for (const boundaryM of [247, 679, 859, 1579, 1831, 2695]) {
    for (const offsetBefore of [10, 25]) {
      const sel = selectBoundarySafeWaveTemplate({
        catalog: report.variants,
        routeGraph: report,
        tunnelScheduler: new DistrictSectionScheduler(),
        activeTunnelSectionDistrict: null,
        distanceMeters: 0,
        lastTailZ: -(boundaryM - offsetBefore),
        baseGapMeters: 6.0,
        lastWaveId: 'w01_t1_rhythm_hurdles',
        lastCategory: 'hurdle_slide_combo',
        lastTier: 1,
        wavesSinceCruise: 1,
        spawnedWaveCount: 12,
        signatureCycleIdx: 0,
        rng: () => 0.5,
      });
      for (const obs of sel.template.obstacles) {
        const obsStart = sel.chunkStartDist + Math.max(0, -obs.zLocal);
        const obsEnd = obsStart + obs.lengthZ + (isMovingVehicleKind(obs.kind) ? MOVING_BUS_RUNWAY_M : 0);
        if (isBusKind(obs.kind)) {
          assert.equal(
            isTunnelDistrict(getDistrictZoneForDistance(obsStart).kind) ||
              isTunnelDistrict(getDistrictZoneForDistance(Math.max(obsStart, obsEnd - 0.01)).kind),
            false,
            `Probe bus leaked across boundary ${boundaryM}m`,
          );
        }
        if (isTrainKind(obs.kind)) {
          assert.equal(
            isTunnelDistrict(getDistrictZoneForDistance(obsStart).kind) &&
              isTunnelDistrict(getDistrictZoneForDistance(Math.max(obsStart, obsEnd - 0.01)).kind),
            true,
            `Probe train leaked across boundary ${boundaryM}m`,
          );
        }
      }
    }
  }
});



