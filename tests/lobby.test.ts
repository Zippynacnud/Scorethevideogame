import test from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.ts';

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
