import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampGravityMult,
  clampJumpHeight,
  clampWorldBend,
  DEFAULT_TUNING,
  MAX_GRAVITY_MULT,
  MAX_JUMP_HEIGHT,
  MAX_WORLD_BEND,
  MIN_GRAVITY_MULT,
  MIN_JUMP_HEIGHT,
  MIN_WORLD_BEND,
} from './tuning';
import { MetaStore } from './MetaStore';

function installMockStorage() {
  const store = new Map<string, string>();
  (globalThis as { localStorage?: Storage }).localStorage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
  return store;
}

test('jump height bounds keep max at 3.08 m and default within range', () => {
  assert.equal(MIN_JUMP_HEIGHT, 1.2);
  assert.equal(MAX_JUMP_HEIGHT, 3.08);
  assert.ok(DEFAULT_TUNING.jumpHeight >= MIN_JUMP_HEIGHT);
  assert.ok(DEFAULT_TUNING.jumpHeight <= MAX_JUMP_HEIGHT);
});

test('clampJumpHeight enforces [1.2, 3.08] and guards invalid values', () => {
  assert.equal(clampJumpHeight(3.08), 3.08);
  assert.equal(clampJumpHeight(4.5), 3.08);
  assert.equal(clampJumpHeight(0.4), 1.2);
  assert.equal(clampJumpHeight(2.5600000001), 2.56);
  assert.equal(clampJumpHeight(Number.NaN), DEFAULT_TUNING.jumpHeight);
});

test('MetaStore keeps jumpHeight non-persisted at default across reloads', () => {
  const store = installMockStorage();
  const meta1 = new MetaStore();
  assert.equal(meta1.getSnapshot().jumpHeight, DEFAULT_TUNING.jumpHeight);

  meta1.setPreferences({ jumpHeight: 3.08 });
  const meta2 = new MetaStore();
  assert.equal(meta2.getSnapshot().jumpHeight, DEFAULT_TUNING.jumpHeight);

  store.clear();
});

test('clampGravityMult enforces [2.2, 3.5] and guards invalid values', () => {
  assert.equal(MIN_GRAVITY_MULT, 2.2);
  assert.equal(MAX_GRAVITY_MULT, 3.5);
  assert.equal(clampGravityMult(1.4), 2.2);
  assert.equal(clampGravityMult(4.8), 3.5);
  assert.equal(clampGravityMult(2.85), 2.85);
  assert.equal(clampGravityMult(Number.NaN), DEFAULT_TUNING.jumpGravityMultNormal);
});

test('clampWorldBend enforces [-0.0025, 0.0025] and MetaStore persists vertical/horizontal curve', () => {
  assert.equal(MIN_WORLD_BEND, -0.0025);
  assert.equal(MAX_WORLD_BEND, 0.0025);
  assert.equal(clampWorldBend(-0.01), -0.0025);
  assert.equal(clampWorldBend(0.01), 0.0025);
  assert.equal(clampWorldBend(-0.00095), -0.00095);
  assert.equal(clampWorldBend(Number.NaN, -0.00095), -0.00095);

  const store = installMockStorage();
  const meta1 = new MetaStore();
  assert.ok(DEFAULT_TUNING.worldBendY < 0);
  assert.ok(DEFAULT_TUNING.worldBendX < 0);
  assert.equal(meta1.getSnapshot().worldBendY, DEFAULT_TUNING.worldBendY);
  assert.equal(meta1.getSnapshot().worldBendX, DEFAULT_TUNING.worldBendX);

  meta1.setPreferences({ worldBendY: 0.0012, worldBendX: -0.0008 });
  const meta2 = new MetaStore();
  assert.equal(meta2.getSnapshot().worldBendY, 0.0012);
  assert.equal(meta2.getSnapshot().worldBendX, -0.0008);

  store.clear();
});
