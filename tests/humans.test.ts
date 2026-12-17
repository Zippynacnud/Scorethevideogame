import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canPlayRole } from '../src/game/cards.ts';
import { MatchEngine, type MatchHost, type MatchPlayerInit } from '../src/game/match/MatchEngine.ts';
import type { Pace } from '../src/game/types.ts';

/** Plays human seats through the same message protocol a real client uses. */
function autopilot(engine: MatchEngine, ids: string[], opts: { runCards?: boolean; trades?: boolean } = {}) {
  const log: Record<string, number> = {};
  const bump = (k: string) => (log[k] = (log[k] || 0) + 1);
  let n = 0;
  const iv = setInterval(() => {
    n++;
    for (const id of ids) {
      const s = engine.privateState(id);
      const pm = s.pickMode;
      if (pm) {
        if (pm.kind === 'discard') {
          engine.handle(id, { type: 'game:cardPick', promptId: pm.promptId, cardIds: [s.hand[0].id] });
          bump('discard');
        } else if (pm.kind === 'challengePick' && pm.role) {
          const prim = s.hand.find((c) => canPlayRole(c, pm.role!));
          const en = s.hand.find((c) => c.t === 'en');
          if (prim) {
            engine.handle(id, { type: 'game:cardPick', promptId: pm.promptId, cardIds: en && n % 2 ? [prim.id, en.id] : [prim.id] });
            bump('challengePick');
          }
        } else if (pm.kind === 'tradeOffer') {
          engine.handle(id, { type: 'game:cardPick', promptId: pm.promptId, cardIds: n % 2 ? [s.hand[0].id] : [] });
          bump('tradeOffer');
        } else if (pm.kind === 'tradeRespond') {
          const accept = n % 3 === 0;
          engine.handle(id, {
            type: 'game:tradeRespond',
            promptId: pm.promptId,
            accept,
            cardIds: accept ? s.hand.slice(0, pm.requiredCount || 1).map((c) => c.id) : [],
          });
          bump('tradeRespond');
        }
        continue;
      }
      if (s.tilePromptId && s.legalMoves.length) {
        engine.handle(id, { type: 'game:tilePick', promptId: s.tilePromptId, tileKey: s.legalMoves[n % s.legalMoves.length] });
        bump('tilePick');
        continue;
      }
      const d = s.dock;
      if (d.kind === 'message' && d.promptId && d.buttons?.length) {
        const btn = d.buttons[d.buttons.length > 1 && n % 4 === 0 ? 1 : 0];
        const isIdle = s.idle;
        if (isIdle && opts.runCards && n % 5 === 0 && s.hand.some((c) => c.t === 'run')) {
          engine.handle(id, { type: 'game:playRunCard' });
          bump('runCard');
        } else if (isIdle && opts.trades && n % 7 === 0) {
          engine.handle(id, { type: 'game:tradeRequest' });
          bump('tradeRequest');
        } else {
          engine.handle(id, { type: 'game:dockPick', promptId: d.promptId, value: btn.value });
          bump('dock:' + btn.value);
        }
      }
    }
  }, 5);
  return { stop: () => clearInterval(iv), log };
}

function setup(humans: number, cpusB: number, cpusT: number, connected: Set<string>) {
  const host: MatchHost = {
    isConnected: (id) => !id.startsWith('h') || connected.has(id),
    stateChanged: () => {},
    meta: () => ({ code: 'T', hostId: 'h0' }),
    sound: () => {},
    toast: () => {},
    chipFlash: () => {},
    confetti: () => {},
  };
  const engine = new MatchEngine(host, { timeScale: 0.003, rollMs: 1 });
  const players: MatchPlayerInit[] = [];
  const colors = ['#38b6ff', '#ff6fb1', '#8e5cf0', '#555555'];
  const hum: string[] = [];
  for (let i = 0; i < humans; i++) {
    const id = `h${i}`;
    hum.push(id);
    connected.add(id);
    players.push({ id, team: i % 2 ? 'T' : 'B', human: true, name: `H${i}`, color: colors[i] });
  }
  for (let i = 0; i < cpusB; i++) players.push({ id: `cb${i}`, team: 'B', human: false, name: 'CPU', color: colors[2 + i] });
  for (let i = 0; i < cpusT; i++) players.push({ id: `ct${i}`, team: 'T', human: false, name: 'CPU', color: colors[1 + i] });
  return { engine, players, hum };
}

async function until(cond: () => boolean, ms: number) {
  const t0 = Date.now();
  while (!cond() && Date.now() - t0 < ms) await new Promise((r) => setTimeout(r, 15));
  return cond();
}

for (const pace of ['Live', 'Turns'] as Pace[]) {
  test(`humans (autopilot) vs CPUs finish a ${pace} match using every prompt type`, async () => {
    const connected = new Set<string>();
    const { engine, players, hum } = setup(2, 1, 1, connected); // 2v2: h0+cb0 vs h1+ct0 => trade possible
    engine.start({ players, pace, dif: 'med' });
    const ap = autopilot(engine, hum, { runCards: true, trades: true });
    const done = await until(() => engine.isOver, 30000);
    ap.stop();
    const log = ap.log;
    engine.stop();
    assert.ok(done, `match finished (${JSON.stringify(log)})`);
    assert.ok((log['dock:f'] || 0) > 3, 'humans flipped coins');
    assert.ok((log.tilePick || 0) > 0, 'humans moved');
  });
}

test('an offline human seat is held, then a CPU takes over and the match completes', async () => {
  const connected = new Set<string>();
  const { engine, players, hum } = setup(1, 0, 1, connected); // 1 human vs 1 CPU
  engine.start({ players, pace: 'Live', dif: 'med' });
  const ap = autopilot(engine, hum);
  await new Promise((r) => setTimeout(r, 150));
  connected.delete('h0');
  engine.playerDisconnected('h0');
  ap.stop(); // client is gone
  // While offline the seat is held (nobody can challenge them), so the match must not crash or spin...
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(engine.isOver, false);
  // ...and once the server's grace period expires it hands the seat to a CPU, which finishes the game.
  engine.convertToCpu('h0');
  const done = await until(() => engine.isOver, 25000);
  engine.stop();
  assert.ok(done, 'match completes once the offline seat is taken over by a CPU');
});

test('a human who leaves for good becomes a CPU and the match completes', async () => {
  const connected = new Set<string>();
  const { engine, players, hum } = setup(2, 0, 0, connected); // 1v1 humans
  engine.start({ players, pace: 'Turns', dif: 'med' });
  const ap = autopilot(engine, hum);
  await new Promise((r) => setTimeout(r, 120));
  connected.delete('h1');
  ap.stop();
  engine.convertToCpu('h1');
  const ap2 = autopilot(engine, ['h0']);
  const done = await until(() => engine.isOver, 30000);
  ap2.stop();
  engine.stop();
  assert.ok(done, 'match finishes after one human is replaced by a CPU');
  assert.equal(engine.publicState().players.h1.human, false);
});

test('human actions with stale or forged prompt ids are ignored', async () => {
  const connected = new Set<string>();
  const { engine, players } = setup(1, 0, 1, connected);
  engine.start({ players, pace: 'Turns', dif: 'med' });
  await until(() => engine.privateState('h0').dock.kind === 'message' && !!(engine.privateState('h0').dock as any).promptId, 3000);
  const before = JSON.stringify(engine.privateState('h0').dock);
  engine.handle('h0', { type: 'game:dockPick', promptId: 'bogus', value: 'f' });
  engine.handle('h0', { type: 'game:tilePick', promptId: 'bogus', tileKey: '3,2' });
  engine.handle('h0', { type: 'game:cardPick', promptId: 'bogus', cardIds: [1, 2, 3] });
  assert.equal(JSON.stringify(engine.privateState('h0').dock), before);
  engine.stop();
});
