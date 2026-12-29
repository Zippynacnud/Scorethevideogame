import test from 'node:test';
import assert from 'node:assert/strict';
import { MatchEngine } from '../src/game/match/MatchEngine.ts';
import { DEFAULT_MODIFIERS } from '../src/game/modifiers.ts';
import { passPaths } from '../src/game/board.ts';

const host = { isConnected: () => true, stateChanged: () => {}, meta: () => ({ code: 'T', hostId: 'a' }), sound: () => {}, toast: () => {}, chipFlash: () => {}, confetti: () => {} };
const make = (ids: string[], human: boolean, timeScale: number) => {
  const e = new MatchEngine(host, { timeScale, rollMs: 1 }) as any;
  const players = ids.map((id, i) => ({ id, team: i % 2 ? ('T' as const) : ('B' as const), human, name: id, color: '#38b6ff' }));
  e.start({ players, pace: 'Live', dif: 'med', mods: { ...DEFAULT_MODIFIERS, soccer: true } });
  return e;
};

test('passing needs a straight line with no opponent in it', () => {
  assert.deepEqual(passPaths('3,10', '3,6'), [['3,10', '3,8', '3,6']]);
  // Off the left side and back in from the right, only with Portals.
  assert.deepEqual(passPaths('0,5', '5,4'), []);
  assert.deepEqual(passPaths('0,5', '5,4', false, true)[0], ['0,5', '6,5', '5,4']);
  const e = make(['a', 'x', 'b'], true, 1);
  Object.assign(e.pos, { a: '3,10', b: '3,4', x: '0,1' });
  e.holder = 'a';
  assert.deepEqual(e.passTargets('a').map((t: any) => t.id), ['b']);
  e.pos.x = '3,8';
  assert.deepEqual(e.passTargets('a'), []);
  e.stop();
});

test('a CPU match reaches three goals', async () => {
  const e = make(['a', 'x', 'b', 'y'], false, 0.001);
  for (let i = 0; i < 1500 && !e.over; i++) await new Promise((r) => setTimeout(r, 20));
  const state = e.publicState();
  e.stop();
  assert.ok(state.soccer);
  assert.equal(e.over, true, `score ${JSON.stringify(e.score)}`);
  assert.equal(Math.max(e.score.B, e.score.T), 3);
});

test('a CPU defender steps into an open passing line', () => {
  const e = make(['a', 'x', 'b'], true, 1);
  Object.assign(e.pos, { a: '3,10', b: '3,4', x: '4,7' });
  e.holder = 'a';
  assert.equal(e.blockTile('x', ['3,8', '4,5']), '3,8');
  assert.equal(e.blockTile('x', ['4,5']), null);
  e.stop();
});

test('scoring a goal cancels active challenges, moves, and card draws and deals new hands', async () => {
  const e = make(['a', 'x', 'b', 'y'], true, 0.05);
  const oldHandA = e.hands.a.map((c: any) => c.id);
  const oldHandX = e.hands.x.map((c: any) => c.id);
  const oldGid = e.gid;

  // Simulate an active challenge, a pending tile move, and a pending card discard
  const chPromise = e.runChallenge('b', 'y', oldGid);
  const tilePromise = e.pickTilePrompt('a', ['3,8'], 1);
  const cardPromise = e.pickDiscardPrompt('x');
  e.drawing.x = true;

  // Trigger a goal for team B
  e.goalScored('a', oldGid);

  assert.notEqual(e.gid, oldGid, 'generation bumped on goal');
  assert.equal(e.kickLeft, 3, 'kickoff countdown started');
  assert.equal(e.busy.b ?? false, false, 'challenge busy cleared');
  assert.equal(e.busy.y ?? false, false, 'challenge busy cleared');
  assert.equal(e.drawing.x ?? false, false, 'drawing flag cleared');
  assert.equal(e.pendingTile.a, null, 'tile prompt cancelled');
  assert.equal(e.pendingCard.x, null, 'discard prompt cancelled');
  assert.equal(e.privateState('a').legalMoves.length, 0, 'no legal moves during kickoff');
  assert.equal(e.privateState('x').pickMode, null, 'no discard pick mode during kickoff');

  // Fresh 5-card hands with new card IDs
  assert.equal(e.hands.a.length, 5);
  assert.equal(e.hands.x.length, 5);
  assert.ok(!e.hands.a.some((c: any) => oldHandA.includes(c.id)), 'team B player got brand-new hand');
  assert.ok(!e.hands.x.some((c: any) => oldHandX.includes(c.id)), 'team T player got brand-new hand');

  // Score and positions reset
  assert.equal(e.score.B, 1);
  assert.equal(e.trophies.a, 1);
  assert.equal(e.trophies.b, 1);
  assert.equal(e.trophies.x, 0);
  assert.equal(e.holder, null);
  assert.equal(e.pos.a, '0,11');
  assert.equal(e.pos.b, '6,11');

  // Wait for cancelled promises to settle cleanly
  await Promise.allSettled([chPromise, tilePromise, cardPromise]);
  e.stop();
});

