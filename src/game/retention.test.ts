import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACHIEVEMENTS,
  MAHARAJA_CRATE_ODDS,
  defaultLifetimeStats,
  rollMaharajaCrateReward,
} from './progression';
import {
  DAILY_STREAK_REWARDS,
  MAHARAJA_CRATE_COST,
  MEGA_HEADSTART_COST,
  MEGA_HEADSTART_FLIGHT_METERS,
  MISSION_SKIP_COST,
  OUTFITS,
  WEEKLY_TOKEN_MILESTONES,
  evaluateDailyLoginState,
  getLocalDateKey,
  shouldSpawnWeeklyToken,
} from './retention';
import { DAILY_WORD_POOL, getDailyWordForDateKey } from './wordHunt';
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

test('Phase 6 expanded stats (26+), achievements (30+), and Maharaja Super Crate odds sum to 100%', () => {
  assert.ok(Object.keys(defaultLifetimeStats()).length >= 26);
  assert.ok(ACHIEVEMENTS.length >= 30);
  const ids = new Set(ACHIEVEMENTS.map((a) => a.id));
  assert.equal(ids.size, ACHIEVEMENTS.length);

  const oddsSum = MAHARAJA_CRATE_ODDS.reduce((s, o) => s + o.chancePct, 0);
  assert.equal(oddsSum, 100);
  for (const r of [0, 0.25, 0.5, 0.72, 0.85, 0.96]) {
    const reward = rollMaharajaCrateReward(() => r);
    assert.equal(reward.tier, 'maharaja');
    assert.ok(reward.amount >= 1 && reward.label.length > 0);
  }
  assert.equal(MEGA_HEADSTART_FLIGHT_METERS, 450);
  assert.ok(MAHARAJA_CRATE_COST > 300);
  assert.ok(MEGA_HEADSTART_COST > 350);
  assert.ok(MISSION_SKIP_COST > 0);
});

test('Daily Login Streak Calendar escalates Days 1-7, blocks double-claim, and resets safely on missed days', () => {
  assert.equal(DAILY_STREAK_REWARDS.length, 7);
  installMockLocalStorage();
  const meta = new MetaStore();

  const d1 = meta.claimDailyLoginReward('2026-12-01');
  assert.equal(d1.newStreak, 1);
  assert.equal(d1.reward?.coins, DAILY_STREAK_REWARDS[0].coins);

  // Same-day claim blocked
  const dup = meta.claimDailyLoginReward('2026-12-01');
  assert.equal(dup.reward, null);

  // Consecutive day advances streak
  const d2 = meta.claimDailyLoginReward('2026-12-02');
  assert.equal(d2.newStreak, 2);
  assert.equal(d2.reward?.hoverboards, 2);

  // Gap of 3 days safely resets back to Day 1
  const evalReset = evaluateDailyLoginState(meta.getSnapshot().dailyStreak, '2026-12-05');
  assert.equal(evalReset.canClaim, true);
  assert.equal(evalReset.nextDay, 1);
  assert.equal(evalReset.resetOccurred, true);

  const dReset = meta.claimDailyLoginReward('2026-12-05');
  assert.equal(dReset.newStreak, 1);
  assert.equal(meta.getSnapshot().dailyStreak.bestStreak, 2);
});

test('Outfits unlock/equip persist, Mega Headstart & Maharaja Crate work, and Mission Skip clears a mission', () => {
  installMockLocalStorage();
  const meta = new MetaStore();
  meta.addCoins(10000);

  // Start with Juhu Gold Classic equipped
  assert.equal(meta.getSnapshot().selectedOutfitId, OUTFITS[0].id);
  const unlock = meta.unlockOutfit('marine_royal');
  assert.equal(unlock.ok, true);
  assert.equal(meta.getSnapshot().selectedOutfitId, 'marine_royal');
  assert.ok(meta.getSnapshot().unlockedOutfits.includes('marine_royal'));
  assert.ok(meta.getSnapshot().stats.outfitsUnlocked >= 2);
  assert.ok(unlock.unlockedAchievements.some((a) => a.id === 'ach_style_icon'));

  assert.equal(meta.selectOutfit('juhu_gold'), true);
  assert.equal(meta.getSnapshot().selectedOutfitId, 'juhu_gold');

  // Mega Headstart buy & consume
  assert.equal(meta.buyMegaHeadstart(), true);
  assert.equal(meta.getSnapshot().megaHeadstarts, 1);
  assert.equal(meta.consumeMegaHeadstart(), true);
  assert.equal(meta.getSnapshot().megaHeadstarts, 0);
  assert.equal(meta.getSnapshot().stats.megaHeadstartsUsed, 1);

  // Buy & open Maharaja Super Crate
  const crate = meta.buyAndOpenMaharajaCrate(() => 0.85);
  assert.ok(crate && crate.kind === 'megaHeadstarts');
  assert.equal(meta.getSnapshot().megaHeadstarts, 2);

  // Skip one active mission
  const firstMission = meta.getSnapshot().missions[0];
  const skip = meta.skipMission(firstMission.id);
  assert.equal(skip.ok, true);
  assert.equal(meta.getSnapshot().missions[0].completed, true);
  assert.equal(meta.getSnapshot().stats.missionsSkipped, 1);
});

test('Persistent Daily Word Hunt rotates 5-letter words across dates and persists across runs', () => {
  const words = new Set(
    ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'].map((k) =>
      getDailyWordForDateKey(k),
    ),
  );
  assert.ok(words.size >= 3);
  for (const w of words) {
    assert.ok((DAILY_WORD_POOL as readonly string[]).includes(w));
    assert.equal(w.length, 5);
  }

  installMockLocalStorage();
  const meta = new MetaStore();
  const today = getLocalDateKey();
  meta.recordDailyWordLetter(0, today);
  meta.recordDailyWordLetter(1, today);
  meta.beginRun(); // Progress must persist across runs on the same day!
  assert.equal(meta.getSnapshot().dailyWord.mask & 0b00011, 0b00011);

  meta.recordDailyWordLetter(2, today);
  meta.recordDailyWordLetter(3, today);
  const fin = meta.recordDailyWordLetter(4, today);
  assert.equal(fin.completedWord, true);
  assert.equal(meta.getSnapshot().pendingCrates, 1);
  assert.equal(meta.getSnapshot().stats.totalWordHunts, 1);
});

test('Weekly Lotus Token Hunt collects tokens, enforces spawn gating, and pays escalating milestones', () => {
  assert.equal(shouldSpawnWeeklyToken(2, 120, false, false), false);
  assert.equal(shouldSpawnWeeklyToken(4, 120, true, false), false);
  assert.equal(shouldSpawnWeeklyToken(4, 120, false, true), false);
  assert.equal(shouldSpawnWeeklyToken(4, 120, false, false), true);

  installMockLocalStorage();
  const meta = new MetaStore();
  for (let i = 0; i < WEEKLY_TOKEN_MILESTONES[0].target; i++) {
    meta.collectWeeklyToken('2026-W50');
  }
  const claim = meta.claimWeeklyTokenMilestone(0, '2026-W50');
  assert.ok(claim.milestone !== null);
  assert.equal(claim.milestone.coins, 300);

  // Duplicate claim blocked
  const dup = meta.claimWeeklyTokenMilestone(0, '2026-W50');
  assert.equal(dup.milestone, null);
});
