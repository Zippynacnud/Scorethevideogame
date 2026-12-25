import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MatchEngine, type MatchHost, type MatchPlayerInit } from '../src/game/match/MatchEngine.ts';
import { TILES } from '../src/game/board.ts';
import type { Pace, Team } from '../src/game/types.ts';

interface Counters {
  emits: number;
}

function makeHost(c: Counters): MatchHost {
  return {
    isConnected: () => true,
    stateChanged: () => {
      c.emits++;
    },
    meta: () => ({ code: 'TEST', hostId: 'p0' }),
    sound: () => {},
    toast: () => {},
    chipFlash: () => {},
    confetti: () => {},
  };
}

function cpus(b: number, t: number): MatchPlayerInit[] {
  const out: MatchPlayerInit[] = [];
  const colors = ['#38b6ff', '#ff6fb1', '#8e5cf0', '#555555'];
  for (let i = 0; i < b; i++) out.push({ id: `b${i}`, team: 'B', human: false, name: 'CPU', color: colors[i] });
  for (let i = 0; i < t; i++) out.push({ id: `t${i}`, team: 'T', human: false, name: 'CPU', color: colors[2 + i] });
  return out;
}

async function playToEnd(pace: Pace, b: number, t: number, dif: 'easy' | 'med' | 'hard', limitMs = 20000) {
  const counters: Counters = { emits: 0 };
  const engine = new MatchEngine(makeHost(counters), { timeScale: 0.002, rollMs: 1 });
  engine.start({ players: cpus(b, t), pace, dif });
  const t0 = Date.now();
  while (!engine.isOver && Date.now() - t0 < limitMs) {
    await new Promise((r) => setTimeout(r, 20));
    // invariants checked every tick
    const pub = engine.publicState();
    const seen = new Set<string>();
    for (const id of pub.order) {
      assert.ok(TILES[pub.pos[id]], `player ${id} on a real tile`);
      assert.ok(pub.trophies[id] >= 0 && pub.trophies[id] <= 3, 'trophies within 0..3');
      const hand = engine.privateState(id).hand;
      assert.ok(hand.length <= 5, 'hand never exceeds 5');
      for (const c of hand) {
        assert.ok(!seen.has(`${c.id}`), `card ${c.id} is in only one hand`);
        seen.add(`${c.id}`);
      }
    }
  }
  const over = engine.isOver;
  const pub = engine.publicState();
  engine.stop();
  return { over, pub, emits: counters.emits };
}

for (const pace of ['Live', 'Turns'] as const) {
  for (const [b, t] of [[1, 1], [2, 1], [1, 2], [2, 2]]) {
    test(`CPU-only ${b}v${t} ${pace} finishes with a winner`, async () => {
      const r = await playToEnd(pace, b, t, 'med');
      assert.ok(r.over, 'match should reach game over');
      assert.ok(r.pub.winnerId && r.pub.winnerTeam);
      assert.equal(r.pub.trophies[r.pub.winnerId!], 3, 'winner has all 3 trophies');
    });
  }
}

test('all difficulties finish', async () => {
  for (const dif of ['easy', 'med', 'hard'] as const) {
    const r = await playToEnd('Live', 1, 1, dif);
    assert.ok(r.over, `${dif} finished`);
  }
});

test('stop() halts the match cleanly', async () => {
  const counters: Counters = { emits: 0 };
  const engine = new MatchEngine(makeHost(counters), { timeScale: 0.002, rollMs: 1 });
  engine.start({ players: cpus(1, 1), pace: 'Live', dif: 'med' });
  await new Promise((r) => setTimeout(r, 30));
  engine.stop();
  const before = counters.emits;
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(counters.emits, before, 'no emits after stop');
});

test('state pushes are coalesced into one per tick', async () => {
  const counters: Counters = { emits: 0 };
  const engine = new MatchEngine(makeHost(counters), { timeScale: 1, rollMs: 1 });
  engine.start({ players: cpus(2, 2), pace: 'Turns', dif: 'med' });
  assert.equal(counters.emits, 0, 'nothing is pushed synchronously');
  await Promise.resolve();
  assert.equal(counters.emits, 1, 'start() produced exactly one push');
  engine.stop();
  await Promise.resolve();
  assert.equal(counters.emits, 1, 'no push after stop');
});

void (0 as unknown as Team);
