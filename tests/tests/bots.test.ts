import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DIFFICULTY_CFG, hitChance } from '../src/game/match/bots.ts';
import type { Card } from '../src/game/types.ts';

const card = (id: number, t: Card['t'], r: number): Card => ({ id, t, r });

const noAttack = [card(1, 'def', 5), card(2, 'run', 0), card(3, 'yel', 0)];
const solid = [card(1, 'atk', 7), card(2, 'en', 6)]; // 13
const monster = [card(1, 'atk', 13), card(2, 'en', 1)]; // 26 (Ace doubles)

test('hard CPUs hesitate without an attacker and press with a strong hand', () => {
  const base = DIFFICULTY_CFG.hard.hit;
  assert.ok(hitChance(noAttack, 'hard') < base * 0.5);
  assert.ok(hitChance(monster, 'hard') > base);
  assert.ok(hitChance(noAttack, 'hard') < hitChance(solid, 'hard'));
  assert.ok(hitChance(solid, 'hard') < hitChance(monster, 'hard'));
});

test('easy CPUs ignore their hand, medium CPUs are only partly swayed', () => {
  assert.equal(hitChance(noAttack, 'easy'), DIFFICULTY_CFG.easy.hit);
  assert.equal(hitChance(monster, 'easy'), DIFFICULTY_CFG.easy.hit);
  const swingMed = hitChance(monster, 'med') - hitChance(noAttack, 'med');
  const swingHard = hitChance(monster, 'hard') - hitChance(noAttack, 'hard');
  assert.ok(swingMed > 0 && swingMed < swingHard);
});

test('hitChance stays a probability and falls back to the base when the hand is unknown', () => {
  for (const d of ['easy', 'med', 'hard'] as const) {
    for (const h of [noAttack, solid, monster]) {
      const p = hitChance(h, d);
      assert.ok(p >= 0.05 && p <= 1);
    }
    assert.equal(hitChance(undefined, d), DIFFICULTY_CFG[d].hit);
  }
});
