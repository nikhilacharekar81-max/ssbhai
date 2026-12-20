import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACHIEVEMENTS,
  MAX_UPGRADE_TIER,
  POWERUP_UPGRADES,
  VELVET_CRATE_COST,
  VELVET_CRATE_ODDS,
  getCoinReviveCost,
  getKeyReviveCost,
  getNextUpgradeCost,
  getPowerupDuration,
  rollVelvetCrateReward,
} from './progression';
import { MetaStore } from './MetaStore';

function installMockLocalStorage() {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => {
        store.clear();
      },
    },
  });
}

test('7-tier powerup upgrades scale durations monotonically and cap cleanly at tier 6', () => {
  for (const kind of Object.keys(POWERUP_UPGRADES) as Array<keyof typeof POWERUP_UPGRADES>) {
    const spec = POWERUP_UPGRADES[kind];
    assert.equal(spec.durationsSec.length, MAX_UPGRADE_TIER + 1);
    assert.equal(spec.upgradeCosts.length, MAX_UPGRADE_TIER);
    for (let lvl = 0; lvl < MAX_UPGRADE_TIER; lvl++) {
      assert.ok(getPowerupDuration(kind, lvl + 1) > getPowerupDuration(kind, lvl));
      assert.ok((getNextUpgradeCost(kind, lvl) ?? 0) > 0);
    }
    assert.equal(getNextUpgradeCost(kind, MAX_UPGRADE_TIER), null);
    assert.equal(getPowerupDuration(kind, 99), spec.durationsSec[MAX_UPGRADE_TIER]);
  }
});

test('key/coin revive costs escalate cleanly and velvet crate odds sum to 100%', () => {
  assert.equal(getKeyReviveCost(0), 1);
  assert.equal(getKeyReviveCost(1), 2);
  assert.equal(getKeyReviveCost(2), 4);

  assert.equal(getCoinReviveCost(0), 100);
  assert.equal(getCoinReviveCost(1), 250);
  assert.equal(getCoinReviveCost(2), 500);
  assert.equal(getCoinReviveCost(5), 500);

  const oddsTotal = VELVET_CRATE_ODDS.reduce((sum, entry) => sum + entry.chancePct, 0);
  assert.equal(oddsTotal, 100);

  for (const roll of [0, 0.25, 0.5, 0.7, 0.88, 0.99]) {
    const std = rollVelvetCrateReward(() => roll, false);
    const vip = rollVelvetCrateReward(() => roll, true);
    assert.ok(std.amount >= 1 && std.label.length > 0);
    assert.ok(vip.amount >= 2 && vip.label.length > 0);
  }

  let totalCoinEv = 0;
  const samples = 200;
  for (let i = 0; i < samples; i++) {
    const r = rollVelvetCrateReward(() => (i + 0.5) / samples, false);
    if (r.kind === 'coins') totalCoinEv += r.amount;
  }
  assert.ok(totalCoinEv / samples < VELVET_CRATE_COST, `Expected non-VIP coin EV < ${VELVET_CRATE_COST}`);
});

test('MetaStore hardens malformed saved missions and migrates legacy high score key', () => {
  installMockLocalStorage();
  globalThis.localStorage.setItem('sheru_bhai_high_score_v1', '4321');
  globalThis.localStorage.setItem(
    'sheru_bhai_meta_v1',
    JSON.stringify({
      missionSet: 1,
      stats: { bestScore: 1200 },
      missions: [
        { id: 'bad-1', kind: 'distance', label: 'bad', target: 0, progress: -5, rewardCoins: -10, completed: 'yes' },
        { id: 'bad-2', kind: 'coins', label: 'bad', target: 10, progress: 0, rewardCoins: 50, completed: false },
        { id: 'bad-3', kind: 'actions', label: 'bad', target: 10, progress: 0, rewardCoins: 50, completed: false },
      ],
    }),
  );

  const meta = new MetaStore();
  const snap = meta.getSnapshot();
  assert.equal(snap.stats.bestScore, 4321);
  assert.equal(snap.missions.length, 3);
  assert.ok(snap.missions.every((m) => m.target >= 1 && m.progress >= 0 && m.rewardCoins >= 0 && typeof m.completed === 'boolean'));
});

test('MetaStore upgrades powerups, resets single-run missions, unlocks achievements, and opens velvet crates', () => {
  installMockLocalStorage();
  const meta = new MetaStore();
  meta.addCoins(2000);

  assert.equal(meta.upgradePowerup('jetpack'), true);
  assert.equal(meta.getPowerupLevel('jetpack'), 1);
  assert.equal(meta.getPowerupDuration('jetpack'), POWERUP_UPGRADES.jetpack.durationsSec[1]);

  assert.equal(meta.getSnapshot().headstarts, 1);
  assert.equal(meta.getSnapshot().scoreBoosters, 1);

  assert.equal(meta.buyHeadstart(), true);
  assert.equal(meta.buyScoreBooster(), true);
  assert.equal(meta.getSnapshot().headstarts, 2);
  assert.equal(meta.getSnapshot().scoreBoosters, 2);

  assert.equal(meta.consumeHeadstart(), true);
  assert.equal(meta.consumeScoreBooster(), true);
  assert.equal(meta.getSnapshot().headstarts, 1);
  assert.equal(meta.getSnapshot().scoreBoosters, 1);

  // Unlock first achievement via lifetime stats
  const unlocked = meta.incrementStat('totalDistance', 550);
  assert.ok(unlocked.some((a) => a.id === ACHIEVEMENTS[0].id));
  assert.equal(meta.getSnapshot().vaultKeys >= 3, true); // started with 2 + 1 reward

  // Buy & open a velvet crate
  assert.equal(meta.buyAndOpenVelvetCrate(() => 0.4) !== null, true);
  assert.ok(meta.getSnapshot().stats.cratesOpened >= 1);

  // Complete Set 1 so Set 2 generates a single_run distance mission, then verify beginRun() resets it
  meta.recordProgress('distance', 1000);
  meta.recordProgress('coins', 1000);
  meta.recordProgress('actions', 1000);
  assert.equal(meta.getSnapshot().missionSet, 2);

  meta.beginRun();
  const m = meta.getSnapshot().missions.find((item) => item.scope === 'single_run');
  assert.ok(m, 'Set 2 should include a single_run mission');
  meta.recordProgress(m.kind, 15);
  assert.ok((meta.getSnapshot().missions.find((item) => item.id === m.id)?.progress ?? 0) >= 15);
  meta.beginRun();
  assert.equal(meta.getSnapshot().missions.find((item) => item.id === m.id)?.progress, 0);
});

test('MetaStore rotates obstacle-specific chase missions across jump_hurdles, slide_arches, rooftop_landings, and near_misses', () => {
  installMockLocalStorage();
  const meta = new MetaStore();

  // Complete Set 1 -> Set 2 should feature jump_hurdles
  meta.recordProgress('distance', 5000);
  meta.recordProgress('coins', 5000);
  meta.recordProgress('actions', 5000);
  assert.equal(meta.getSnapshot().missionSet, 2);
  assert.ok(meta.getSnapshot().missions.some((m) => m.kind === 'jump_hurdles'));

  // Complete Set 2 -> Set 3 should feature slide_arches
  meta.recordProgress('distance', 5000);
  meta.recordProgress('coins', 5000);
  meta.recordProgress('jump_hurdles', 5000);
  assert.equal(meta.getSnapshot().missionSet, 3);
  assert.ok(meta.getSnapshot().missions.some((m) => m.kind === 'slide_arches'));

  // Complete Set 3 -> Set 4 should feature rooftop_landings
  meta.recordProgress('distance', 5000);
  meta.recordProgress('coins', 5000);
  meta.recordProgress('slide_arches', 5000);
  assert.equal(meta.getSnapshot().missionSet, 4);
  assert.ok(meta.getSnapshot().missions.some((m) => m.kind === 'rooftop_landings'));

  // Complete Set 4 -> Set 5 should feature near_misses
  meta.recordProgress('distance', 5000);
  meta.recordProgress('coins', 5000);
  meta.recordProgress('rooftop_landings', 5000);
  assert.equal(meta.getSnapshot().missionSet, 5);
  assert.ok(meta.getSnapshot().missions.some((m) => m.kind === 'near_misses'));
});
