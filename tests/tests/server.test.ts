import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { RoomManager } from '../server/gameRoom.ts';

class FakeWs extends EventEmitter {
  readyState = 1;
  sent: any[] = [];
  closedWith: number | null = null;
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close(code?: number) {
    this.closedWith = code ?? 1000;
    this.readyState = 3;
    this.emit('close');
  }
  ping() {}
  terminate() {}
  say(msg: unknown) {
    this.emit('message', JSON.stringify(msg));
  }
  last(type: string) {
    return [...this.sent].reverse().find((m) => m.type === type);
  }
}

const limits = { maxRooms: 50, maxSocketsPerIp: 50, maxCreatesPerWindow: 50, createWindowMs: 60_000 };
const connect = (mgr: RoomManager, ip = '1.1.1.1') => {
  const ws = new FakeWs();
  mgr.handleConnection(ws as any, ip);
  return ws;
};

function startedRoom(mgr: RoomManager) {
  const host = connect(mgr);
  host.say({ type: 'room:create', name: 'Host' });
  const joined = host.last('room:joined');
  const guest = connect(mgr, '2.2.2.2');
  guest.say({ type: 'room:join', code: joined.code, name: 'Guest' });
  host.say({ type: 'lobby:start' });
  return { host, guest, code: joined.code as string, hostToken: joined.token as string, guestJoined: guest.last('room:joined') };
}

test('game:playRunCard from a client reaches the match engine', () => {
  const mgr = new RoomManager(limits);
  const { host } = startedRoom(mgr);
  const room = [...((mgr as any).rooms as Map<string, any>).values()][0];
  const calls: any[] = [];
  room.engine.handle = (id: string, msg: any) => calls.push({ id, msg });
  host.say({ type: 'game:playRunCard', cardId: 7 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].msg.type, 'game:playRunCard');
  assert.equal(calls[0].msg.cardId, 7);
  room.engine.stop();
});

test('game:state keeps its wire format: shared match plus a private self per player', async () => {
  const mgr = new RoomManager(limits);
  const { host, guest } = startedRoom(mgr);
  await new Promise((r) => setTimeout(r, 30));
  const h = host.last('game:state');
  const g = guest.last('game:state');
  assert.ok(h && g, 'both players received state');
  assert.deepEqual(h.match.order, g.match.order);
  assert.notEqual(h.self.myId, g.self.myId, 'each player gets their own private state');
  assert.ok(Array.isArray(h.self.hand));
  assert.ok(!('hand' in h.match), 'public state carries no hands');
  [...((mgr as any).rooms as Map<string, any>).values()][0].engine.stop();
});

test('a started match cannot be joined by name alone, only by token', () => {
  const mgr = new RoomManager(limits);
  const { guest, code, guestJoined } = startedRoom(mgr);
  guest.close(); // guest drops mid-match; seat stays reserved

  const thief = connect(mgr, '3.3.3.3');
  thief.say({ type: 'room:join', code, name: 'Guest' });
  assert.match(thief.last('room:error')?.message ?? '', /in progress/i);

  const back = connect(mgr, '2.2.2.2');
  back.say({ type: 'room:join', code, name: 'Guest', token: guestJoined.token });
  assert.equal(back.last('room:joined')?.playerId, guestJoined.playerId);
  [...((mgr as any).rooms as Map<string, any>).values()][0].engine.stop();
});

test('a player who stays disconnected mid-match is replaced by a CPU after the grace period', async () => {
  const mgr = new RoomManager({ ...limits, reconnectGraceMs: 40 });
  const { host, guest, guestJoined } = startedRoom(mgr);
  const room = [...((mgr as any).rooms as Map<string, any>).values()][0];
  const guestSlot = () => room.slots.find((s: any) => s.id === guestJoined.playerId);
  guest.close();
  assert.equal(guestSlot().human, true, 'seat is held at first');
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(guestSlot().human, false, 'seat becomes a CPU after the grace period');
  assert.ok(host.sent.some((m) => m.type === 'game:toast' && /CPU takes over/.test(m.message)));
  room.engine.stop();
});

test('rejoining inside the grace period keeps the seat', async () => {
  const mgr = new RoomManager({ ...limits, reconnectGraceMs: 80 });
  const { guest, code, guestJoined } = startedRoom(mgr);
  const room = [...((mgr as any).rooms as Map<string, any>).values()][0];
  guest.close();
  const back = connect(mgr, '2.2.2.2');
  back.say({ type: 'room:join', code, name: 'Guest', token: guestJoined.token });
  await new Promise((r) => setTimeout(r, 160));
  assert.equal(room.slots.find((s: any) => s.id === guestJoined.playerId).human, true);
  room.engine.stop();
});

test('room cap and per-IP limits', () => {
  const mgr = new RoomManager({ ...limits, maxRooms: 1, maxCreatesPerWindow: 1 });
  const a = connect(mgr, '9.9.9.9');
  a.say({ type: 'room:create', name: 'A' });
  assert.ok(a.last('room:joined'));
  const b = connect(mgr, '8.8.8.8');
  b.say({ type: 'room:create', name: 'B' });
  assert.match(b.last('room:error')?.message ?? '', /busy/i);

  const mgr2 = new RoomManager({ ...limits, maxSocketsPerIp: 2 });
  connect(mgr2, '7.7.7.7');
  connect(mgr2, '7.7.7.7');
  const third = connect(mgr2, '7.7.7.7');
  assert.equal(third.closedWith, 1013);

  const mgr3 = new RoomManager({ ...limits, maxCreatesPerWindow: 1 });
  const c = connect(mgr3, '6.6.6.6');
  c.say({ type: 'room:create', name: 'C' });
  c.say({ type: 'room:create', name: 'C2' });
  assert.match(c.last('room:error')?.message ?? '', /too many rooms/i);
});
