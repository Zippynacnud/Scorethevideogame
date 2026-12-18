import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { hexDist } from '../src/game/board.ts';
import {
  DEFAULT_MODIFIERS,
  activeModNames,
  pRun,
  rollFactor,
  sanitizeModifiers,
  toggleModifier,
} from '../src/game/modifiers.ts';
import { MatchEngine, type MatchHost } from '../src/game/match/MatchEngine.ts';
import { coinFlip } from '../src/game/random.ts';
import { RoomManager } from '../server/gameRoom.ts';
import { parseClientMessage } from '../server/validate.ts';

test('sanitizeModifiers turns junk into a valid config and keeps unbuilt modifiers off', () => {
  assert.deepEqual(sanitizeModifiers(undefined), DEFAULT_MODIFIERS);
  assert.deepEqual(sanitizeModifiers('nope'), DEFAULT_MODIFIERS);
  const m = sanitizeModifiers({ blitz: true, greed: true, flop: true, subs: true, coolIdx: 3, rspeedIdx: 99, burst: 'yes' });
  assert.equal(m.blitz, true);
  assert.equal(m.burst, false, 'only real booleans count');
  assert.equal(m.greed, false, 'not built yet');
  assert.equal(m.flop, false);
  assert.equal(m.subs, false);
  assert.equal(m.coolIdx, 0, 'not built yet');
  assert.equal(m.rspeedIdx, 0, 'out-of-range index falls back');
});

test('Blitz and Scout never stay on together', () => {
  assert.equal(sanitizeModifiers({ blitz: true, scout: true }).scout, false);
  let m = toggleModifier(DEFAULT_MODIFIERS, 'blitz');
  assert.ok(m.blitz && !m.scout);
  m = toggleModifier(m, 'scout');
  assert.ok(m.scout && !m.blitz, 'turning Scout on turns Blitz off');
  m = toggleModifier(m, 'scout');
  assert.ok(!m.scout && !m.blitz);
});

test('roll speed cycles through all five settings and back to normal', () => {
  let m = DEFAULT_MODIFIERS;
  const seen: number[] = [];
  for (let i = 0; i < 5; i++) {
    m = toggleModifier(m, 'rspeed');
    seen.push(m.rspeedIdx);
  }
  assert.deepEqual(seen, [1, 2, 3, 4, 0]);
  assert.equal(rollFactor(sanitizeModifiers({ rspeedIdx: 1 })), 0.5);
  assert.equal(rollFactor(undefined), 1);
  assert.deepEqual(activeModNames(sanitizeModifiers({ burst: true, rspeedIdx: 2 })), ['Burst', 'Roll speed']);
});

test('coin flips follow Blitz (2/3 runs) and Scout (1/3 runs)', () => {
  const rate = (p: number) => {
    let runs = 0;
    const n = 9000;
    for (let i = 0; i < n; i++) if (coinFlip(p) === 'RUN') runs++;
    return runs / n;
  };
  assert.ok(Math.abs(rate(pRun(sanitizeModifiers({ blitz: true }))) - 2 / 3) < 0.03);
  assert.ok(Math.abs(rate(pRun(sanitizeModifiers({ scout: true }))) - 1 / 3) < 0.03);
  assert.ok(Math.abs(rate(pRun(DEFAULT_MODIFIERS)) - 0.5) < 0.03);
});

test('the server accepts modifier config in setConfig and sanitizes it', () => {
  const ok = parseClientMessage({ type: 'lobby:setConfig', mods: { blitz: true, flop: true, rspeedIdx: 2 } }) as any;
  assert.equal(ok.mods.blitz, true);
  assert.equal(ok.mods.flop, false);
  assert.equal(ok.mods.rspeedIdx, 2);
  assert.equal((parseClientMessage({ type: 'lobby:setConfig', pace: 'Live' }) as any).mods, undefined);
  assert.equal((parseClientMessage({ type: 'lobby:setConfig', mods: 'x' }) as any).mods, undefined);
});

/** A human who always flips, to see what the coin lets them do. */
async function humanRunRanges(mods: Parameters<typeof sanitizeModifiers>[0]) {
  const host: MatchHost = {
    isConnected: () => true,
    stateChanged: () => {},
    meta: () => ({ code: 'T', hostId: 'h0' }),
    sound: () => {},
    toast: () => {},
    chipFlash: () => {},
    confetti: () => {},
  };
  const engine = new MatchEngine(host, { timeScale: 0.003, rollMs: 1 });
  engine.start({
    players: [
      { id: 'h0', team: 'B', human: true, name: 'Me', color: '#38b6ff' },
      { id: 't0', team: 'T', human: false, name: 'CPU', color: '#ff6fb1' },
    ],
    pace: 'Turns',
    dif: 'easy',
    mods: sanitizeModifiers(mods),
  });
  const dists: number[] = [];
  const t0 = Date.now();
  const iv = setInterval(() => {
    const s = engine.privateState('h0');
    const pm = s.pickMode;
    if (pm?.kind === 'discard') {
      engine.handle('h0', { type: 'game:cardPick', promptId: pm.promptId, cardIds: [s.hand[0].id] });
    } else if (s.tilePromptId && s.legalMoves.length) {
      const from = engine.publicState().pos['h0'];
      dists.push(Math.max(...s.legalMoves.map((k) => hexDist(from, k))));
      engine.handle('h0', { type: 'game:tilePick', promptId: s.tilePromptId, tileKey: s.legalMoves[0] });
    } else if (s.dock.kind === 'message' && s.dock.promptId && s.dock.buttons?.length) {
      const flip = s.dock.buttons.find((b) => b.value === 'f') ?? s.dock.buttons[0];
      engine.handle('h0', { type: 'game:dockPick', promptId: s.dock.promptId, value: flip.value });
    }
  }, 5);
  while (dists.length < 12 && Date.now() - t0 < 15000 && !engine.isOver) await new Promise((r) => setTimeout(r, 20));
  clearInterval(iv);
  const pub = engine.publicState();
  engine.stop();
  return { dists, pub };
}

test('Burst lets a coin RUN move 1 or 2 spaces; without it a coin RUN moves 1', async () => {
  const burst = await humanRunRanges({ blitz: true, burst: true });
  assert.ok(burst.dists.length >= 5, 'got several run prompts');
  assert.ok(burst.dists.some((d) => d === 2), 'a 2-space move is offered');
  assert.equal(burst.pub.mods.burst, true, 'public state shows the active modifiers');

  const plain = await humanRunRanges({ blitz: true });
  assert.ok(plain.dists.length >= 5);
  assert.ok(plain.dists.every((d) => d === 1), 'only 1-space moves without Burst');
});

test('a CPU-only match still finishes with every built modifier on', async () => {
  const host: MatchHost = {
    isConnected: () => true,
    stateChanged: () => {},
    meta: () => ({ code: 'T', hostId: 'b0' }),
    sound: () => {},
    toast: () => {},
    chipFlash: () => {},
    confetti: () => {},
  };
  const engine = new MatchEngine(host, { timeScale: 0.002, rollMs: 1 });
  engine.start({
    players: [
      { id: 'b0', team: 'B', human: false, name: 'CPU', color: '#38b6ff' },
      { id: 't0', team: 'T', human: false, name: 'CPU', color: '#ff6fb1' },
    ],
    pace: 'Live',
    dif: 'med',
    mods: sanitizeModifiers({ scout: true, burst: true, rspeedIdx: 1 }),
  });
  const t0 = Date.now();
  while (!engine.isOver && Date.now() - t0 < 20000) await new Promise((r) => setTimeout(r, 20));
  assert.ok(engine.isOver);
  engine.stop();
});

class FakeWs extends EventEmitter {
  readyState = 1;
  sent: any[] = [];
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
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

test('only the host can set modifiers, guests see them, and they reach the match', async () => {
  const mgr = new RoomManager({ maxRooms: 50, maxSocketsPerIp: 50, maxCreatesPerWindow: 50, createWindowMs: 60_000 });
  const host = new FakeWs();
  mgr.handleConnection(host as any, '1.1.1.1');
  host.say({ type: 'room:create', name: 'Host' });
  const code = host.last('room:joined').code;
  const guest = new FakeWs();
  mgr.handleConnection(guest as any, '2.2.2.2');
  guest.say({ type: 'room:join', code, name: 'Guest' });

  guest.say({ type: 'lobby:setConfig', mods: { blitz: true } });
  assert.equal(host.last('lobby:state').lobby.mods.blitz, false, 'a guest cannot change modifiers');

  host.say({ type: 'lobby:setConfig', mods: { scout: true, burst: true } });
  assert.equal(guest.last('lobby:state').lobby.mods.scout, true, 'guests are shown the host\'s choice');

  host.say({ type: 'lobby:start' });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(guest.last('game:state').match.mods.burst, true, 'the running match uses them');

  host.say({ type: 'lobby:setConfig', mods: { blitz: true } });
  assert.equal(guest.last('game:state').match.mods.blitz, false, 'locked once the match has started');
  [...((mgr as any).rooms as Map<string, any>).values()][0].engine.stop();
});
