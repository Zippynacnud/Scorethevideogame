import { GameRoom } from '../server/gameRoom.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { MatchEngine } from '../src/game/match/MatchEngine.ts';
import { DEFAULT_MODIFIERS } from '../src/game/modifiers.ts';
import { parseClientMessage } from '../server/validate.ts';

test('request, send and send back keep both hands at five', async () => {
  const engine = new MatchEngine(
    { isConnected: () => true, stateChanged: () => {}, meta: () => ({ code: 'T', hostId: 'a' }), sound: () => {}, toast: () => {}, chipFlash: () => {}, confetti: () => {} },
    { timeScale: 1, rollMs: 1 }
  );
  const players = ['a', 'b', 'x'].map((id) => ({
    id, team: id === 'x' ? ('T' as const) : ('B' as const), human: true, name: id, color: '#38b6ff',
  }));
  engine.start({ players, pace: 'Live', dif: 'med', mods: DEFAULT_MODIFIERS });
  const e = engine as any;
  const hand = (from: number) => [0, 1, 2, 3, 4].map((i) => ({ id: from + i, t: i ? 'run' : 'en', r: i + 2 }));
  e.hands.a = hand(100);
  e.hands.b = hand(200);

  engine.handle('a', { type: 'game:send', toId: 'b', cardId: 100 });
  assert.equal(e.hands.a.length, 5, 'nothing moves without a request');
  engine.handle('b', { type: 'game:request', cardTypes: ['en'] });
  assert.deepEqual(engine.privateState('a').team.mates.b, ['en']);
  assert.deepEqual(engine.privateState('x').team.mates, {}, 'opponents learn nothing');
  engine.handle('a', { type: 'game:send', toId: 'b', cardId: 100 });
  assert.deepEqual([e.hands.a.length, e.hands.b.length], [4, 6]);
  assert.deepEqual([e.swapping('a'), e.swapping('b'), e.swapping('x')], [true, true, false]);
  e.drawUp('a');
  e.drawUp('b');
  assert.deepEqual([e.hands.a.length, e.hands.b.length], [4, 6], 'the owed card is not redrawn');
  engine.handle('b', { type: 'game:sendBack', cardId: 100 });
  assert.equal(e.hands.b.length, 6, 'the received card cannot go straight back');
  engine.handle('b', { type: 'game:sendBack', cardId: 201 });
  assert.deepEqual([e.hands.a.length, e.hands.b.length], [5, 5]);
  assert.equal(e.swapping('a') || e.swapping('b'), false);

  engine.handle('a', { type: 'game:request', cardTypes: ['run'] });
  engine.handle('b', { type: 'game:send', toId: 'a', cardId: 202 });
  e.settleSwapsFor('a');
  assert.deepEqual([e.hands.a.length, e.hands.b.length], [5, 5], 'an unanswered swap settles itself');
  // A Challenge against someone mid-swap cancels it: the sent card goes home, then it starts.
  engine.handle('a', { type: 'game:request', cardTypes: ['run'] });
  const sent = e.hands.b.find((c: any) => c.t === 'run');
  engine.handle('b', { type: 'game:send', toId: 'a', cardId: sent.id });
  assert.equal(e.swapping('a'), true);
  void e.runChallenge('x', 'a', e.gid).catch(() => {});
  assert.equal(e.swapping('a') || e.swapping('b'), false);
  assert.ok(e.hands.b.includes(sent) && !e.hands.a.includes(sent));
  assert.deepEqual([e.hands.a.length, e.hands.b.length], [5, 5]);
  assert.equal(e.busy.a && e.busy.x, true, 'starts at once');
  assert.equal(parseClientMessage({ type: 'game:request', cardTypes: ['nope'] }), null);
  engine.stop();
});

test('an online room seats six, three per team', () => {
  const ws = () => ({ readyState: 1, send: () => {}, close: () => {} }) as any;
  const room = new GameRoom('TEST', 'host', ws(), () => {});
  for (let i = 2; i <= 6; i++) assert.equal(room.joinPlayer(ws(), `p${i}`).ok, true, `player ${i}`);
  assert.equal(room.joinPlayer(ws(), 'p7').ok, false);
  const { players } = (room as any).getLobbyState();
  assert.equal(players.filter((p: any) => p.team === 'B').length, 3);
  assert.equal(new Set(players.map((p: any) => p.color)).size, 6);
  (room as any).destroy();
});

test('the host sets each CPU level, and anyone can rename themselves', () => {
  const ws = () => ({ readyState: 1, send: () => {}, close: () => {} }) as any;
  const room = new GameRoom('TEST', 'host', ws(), () => {});
  const r = room as any;
  room.joinPlayer(ws(), 'pal');
  const [hostId, palId] = r.slots.map((s: any) => s.id);
  room.handleMessage(hostId, { type: 'lobby:addCpu', team: 'T' });
  const cpuId = r.slots.find((s: any) => !s.human).id;
  const level = () => r.getLobbyState().players.find((p: any) => p.id === cpuId).dif;
  room.handleMessage(palId, { type: 'lobby:setCpuLevel', cpuId, dif: 'hard' });
  assert.equal(level(), 'med', 'only the host');
  room.handleMessage(hostId, { type: 'lobby:setCpuLevel', cpuId, dif: 'hard' });
  assert.equal(level(), 'hard');
  room.handleMessage(palId, { type: 'lobby:setName', name: 'Sam' });
  assert.equal(r.slots.find((s: any) => s.id === palId).name, 'Sam');
  r.destroy();
});

test('a request is limited to one card type', () => {
  assert.equal(parseClientMessage({ type: 'game:request', cardTypes: ['run', 'atk'] }), null);
});
