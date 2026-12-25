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
