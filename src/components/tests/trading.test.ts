import test from 'node:test';
import assert from 'node:assert/strict';
import { MatchEngine } from '../src/game/match/MatchEngine.ts';
import { DEFAULT_MODIFIERS } from '../src/game/modifiers.ts';

function start(tradingIdx: number) {
  const engine = new MatchEngine(
    { isConnected: () => true, stateChanged: () => {}, meta: () => ({ code: 'T', hostId: 'a' }), sound: () => {}, toast: () => {}, chipFlash: () => {}, confetti: () => {} },
    { timeScale: 0.001, rollMs: 1 }
  );
  const players = ['a', 'b', 'x'].map((id) => ({ id, team: id === 'x' ? ('T' as const) : ('B' as const), human: true, name: id, color: '#38b6ff' }));
  engine.start({ players, pace: 'Live', dif: 'med', mods: { ...DEFAULT_MODIFIERS, tradingIdx } });
  return engine as any;
}

test('Trading off and between breaks ignores requests; a break opens them and then ends', async () => {
  for (const idx of [1, 2]) {
    const e = start(idx);
    e.handle('a', { type: 'game:request', cardTypes: ['run'] });
    assert.equal(e.privateState('a').team.open, false);
    assert.deepEqual(e.requests.a ?? [], []);
    e.stop?.();
  }
  const e = start(1);
  for (let i = 0; i < 30; i++) e.countFlip(e.gid);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(e.privateState('a').team.open, true);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(e.privateState('a').team.open, false);
  e.stop?.();
});
