import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { dreadBlocks, hexDist } from '../src/game/board.ts';
import {
  DEFAULT_MODIFIERS,
  activeModNames,
  flopCounts,
  pRun,
  rollFactor,
  sanitizeModifiers,
  toggleModifier,
} from '../src/game/modifiers.ts';
import { MatchEngine, type MatchHost } from '../src/game/match/MatchEngine.ts';
import { coinFlip } from '../src/game/random.ts';
import { RoomManager } from '../server/gameRoom.ts';
import { parseClientMessage } from '../server/validate.ts';

test('sanitizeModifiers turns junk into a valid config', () => {
  assert.deepEqual(sanitizeModifiers(undefined), DEFAULT_MODIFIERS);
  assert.deepEqual(sanitizeModifiers('nope'), DEFAULT_MODIFIERS);
  const m = sanitizeModifiers({ blitz: true, greed: true, flop: true, subs: true, portals: true, rspeedIdx: 99, burst: 'yes' });
  assert.equal(m.blitz, true);
  assert.equal(m.burst, false, 'only real booleans count');
  assert.equal(m.greed, true);
  assert.equal(m.portals, true);
  assert.equal(m.flop, true);
  assert.equal(m.subs, false, 'Subs was replaced by card requests');
  assert.equal(sanitizeModifiers({ flopType: 9, subsEveryIdx: -1, subsSecsIdx: 1.5 }).flopType, 0, 'bad indices fall back');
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
  const ok = parseClientMessage({ type: 'lobby:setConfig', mods: { blitz: true, scout: true, rspeedIdx: 2 } }) as any;
  assert.equal(ok.mods.blitz, true);
  assert.equal(ok.mods.scout, false, 'Blitz and Scout cannot both be on');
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
      // Wander randomly so we don't get stuck in one corner of the board.
      const pick = s.legalMoves[Math.floor(Math.random() * s.legalMoves.length)];
      engine.handle('h0', { type: 'game:tilePick', promptId: s.tilePromptId, tileKey: pick });
    } else if (s.dock.kind === 'message' && s.dock.promptId && s.dock.buttons?.length) {
      const flip = s.dock.buttons.find((b) => b.value === 'f') ?? s.dock.buttons[0];
      engine.handle('h0', { type: 'game:dockPick', promptId: s.dock.promptId, value: flip.value });
    }
  }, 5);
  while (dists.length < 20 && Date.now() - t0 < 15000 && !engine.isOver) await new Promise((r) => setTimeout(r, 20));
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

function quietHost(hostId: string): MatchHost {
  return {
    isConnected: () => true,
    stateChanged: () => {},
    meta: () => ({ code: 'T', hostId }),
    sound: () => {},
    toast: () => {},
    chipFlash: () => {},
    confetti: () => {},
  };
}

/** A human who flips and discards whatever comes up, recording hand sizes at each step. */
async function humanHandSizes(mods: Parameters<typeof sanitizeModifiers>[0]) {
  const engine = new MatchEngine(quietHost('h0'), { timeScale: 0.003, rollMs: 1 });
  engine.start({
    players: [
      { id: 'h0', team: 'B', human: true, name: 'Me', color: '#38b6ff' },
      { id: 't0', team: 'T', human: false, name: 'CPU', color: '#ff6fb1' },
    ],
    pace: 'Turns',
    dif: 'easy',
    mods: sanitizeModifiers(mods),
  });
  const atDiscard: number[] = [];
  const atFlip: number[] = [];
  const subs: string[] = [];
  const t0 = Date.now();
  const iv = setInterval(() => {
    const s = engine.privateState('h0');
    const pm = s.pickMode;
    if (pm?.kind === 'discard') {
      atDiscard.push(s.hand.length);
      subs.push(s.dock.kind === 'message' ? String(s.dock.sub) : '');
      engine.handle('h0', { type: 'game:cardPick', promptId: pm.promptId, cardIds: [s.hand[0].id] });
    } else if (s.tilePromptId && s.legalMoves.length) {
      engine.handle('h0', { type: 'game:tilePick', promptId: s.tilePromptId, tileKey: s.legalMoves[0] });
    } else if (s.dock.kind === 'message' && s.dock.promptId && s.dock.buttons?.length) {
      const flipBtn = s.dock.buttons.find((b) => b.value === 'f');
      if (flipBtn) atFlip.push(s.hand.length); // other prompts (challenge reactions) can have fewer cards
      const flip = flipBtn ?? s.dock.buttons[0];
      engine.handle('h0', { type: 'game:dockPick', promptId: s.dock.promptId, value: flip.value });
    }
  }, 5);
  while (atDiscard.length < 8 && Date.now() - t0 < 15000 && !engine.isOver) await new Promise((r) => setTimeout(r, 20));
  clearInterval(iv);
  engine.stop();
  return { atDiscard, atFlip, subs };
}

test('Greed: a Card draws 2, then you discard 2, ending back at 5 cards', async () => {
  const greed = await humanHandSizes({ scout: true, greed: true });
  assert.ok(greed.atDiscard.length >= 8, 'got several discard prompts');
  assert.ok(greed.atDiscard.includes(7), 'first discard is from 7 cards (5 + 2 drawn)');
  assert.ok(greed.atDiscard.includes(6), 'second discard is from 6 cards');
  assert.ok(greed.subs.some((t) => t.includes('1 of 2')) && greed.subs.some((t) => t.includes('2 of 2')));
  assert.ok(greed.atFlip.length > 0 && greed.atFlip.every((n) => n === 5), 'back to 5 before every flip');

  const plain = await humanHandSizes({ scout: true });
  assert.ok(plain.atDiscard.length >= 8);
  assert.ok(plain.atDiscard.every((n) => n === 6), 'without Greed you discard 1 from 6');
  assert.ok(plain.atFlip.every((n) => n === 5));
});

test('Greed, Flop, Subs and Portals do not stop a Turns-pace match from finishing', async () => {
  const engine = new MatchEngine(quietHost('b0'), { timeScale: 0.002, rollMs: 1 });
  engine.start({
    players: [
      { id: 'b0', team: 'B', human: false, name: 'CPU', color: '#38b6ff' },
      { id: 't0', team: 'T', human: false, name: 'CPU', color: '#ff6fb1' },
    ],
    pace: 'Turns',
    dif: 'med',
    mods: sanitizeModifiers({ portals: true, greed: true, flop: true, subs: true, scout: true }),
  });
  const t0 = Date.now();
  while (!engine.isOver && Date.now() - t0 < 20000) await new Promise((r) => setTimeout(r, 20));
  assert.ok(engine.isOver, 'the match still finishes');
  engine.stop();
});

test('a room can be created with modifiers already chosen', () => {
  const mgr = new RoomManager({ maxRooms: 50, maxSocketsPerIp: 50, maxCreatesPerWindow: 50, createWindowMs: 60_000 });
  const host = new FakeWs();
  mgr.handleConnection(host as any, '3.3.3.3');
  host.say({ type: 'room:create', name: 'Host', mods: { burst: true, greed: true, blitz: true, scout: true } });
  const lobby = host.last('room:joined').lobby;
  assert.equal(lobby.mods.burst, true);
  assert.equal(lobby.mods.greed, true);
  assert.equal(lobby.mods.scout, false, 'bad combinations are cleaned up on the server too');
  const bad = parseClientMessage({ type: 'room:create', name: 'x', mods: 'nope' }) as any;
  assert.equal(bad.mods, undefined);
});

test('flopCounts follows the chosen streak type', () => {
  const cards = sanitizeModifiers({ flop: true, flopType: 0 });
  const runs = sanitizeModifiers({ flop: true, flopType: 1 });
  const both = sanitizeModifiers({ flop: true, flopType: 2 });
  assert.deepEqual([flopCounts(cards, 'CARD'), flopCounts(cards, 'RUN')], [true, false]);
  assert.deepEqual([flopCounts(runs, 'CARD'), flopCounts(runs, 'RUN')], [false, true]);
  assert.deepEqual([flopCounts(both, 'CARD'), flopCounts(both, 'RUN')], [true, true]);
});

test('Flop: five in a row blocks the other team, and blocked players do not flip', async () => {
  const events: { id: string; at: number; real: number }[] = [];
  const flips: { id: string; at: number }[] = [];
  // A quick CPU match can end before anyone strings five together, so keep playing fresh matches until a block happens.
  for (let attempt = 0; attempt < 8 && events.length === 0; attempt++) {
    const engine = new MatchEngine(quietHost('b0'), { timeScale: 0.02, rollMs: 1 });
    const e: any = engine;
    const origBlock = e.blockPlayer.bind(engine);
    e.blockPlayer = (id: string, ms: number, g: number) => {
      events.push({ id, at: Date.now(), real: ms * 0.02 });
      return origBlock(id, ms, g);
    };
    const origSpin = e.spinCoin.bind(engine);
    e.spinCoin = (w: string, ...rest: unknown[]) => {
      flips.push({ id: w, at: Date.now() });
      return origSpin(w, ...rest);
    };
    engine.start({
      players: [
        { id: 'b0', team: 'B', human: false, name: 'CPU', color: '#38b6ff' },
        { id: 't0', team: 'T', human: false, name: 'CPU', color: '#ff6fb1' },
      ],
      pace: 'Live',
      dif: 'med',
      mods: sanitizeModifiers({ flop: true, flopType: 2, flopSecsIdx: 4, blitz: true }),
    });
    const t0 = Date.now();
    while (events.length < 3 && !engine.isOver && Date.now() - t0 < 8000) await new Promise((r) => setTimeout(r, 20));
    engine.stop();
  }
  assert.ok(events.length >= 1, 'a streak of five blocked someone');
  for (const ev of events) {
    const bad = flips.filter((f) => f.id === ev.id && f.at > ev.at + 15 && f.at < ev.at + ev.real - 40);
    assert.equal(bad.length, 0, `${ev.id} flipped while blocked`);
  }
  assert.ok(events.every((ev) => ev.id === 'b0' || ev.id === 't0'));
});

test('Flop: a human waiting at the flip prompt is moved to a Blocked screen, then released', async () => {
  const engine = new MatchEngine(quietHost('h0'), { timeScale: 0.05, rollMs: 1 });
  engine.start({
    players: [
      { id: 'h0', team: 'B', human: true, name: 'Me', color: '#38b6ff' },
      { id: 't0', team: 'T', human: false, name: 'CPU', color: '#ff6fb1' },
    ],
    pace: 'Live',
    dif: 'easy',
    mods: sanitizeModifiers({ flop: true }),
  });
  const wait = async (cond: () => boolean, ms = 3000) => {
    const t0 = Date.now();
    while (!cond() && Date.now() - t0 < ms) await new Promise((r) => setTimeout(r, 10));
    return cond();
  };
  assert.ok(await wait(() => engine.privateState('h0').idle), 'human reaches the flip prompt');
  (engine as any).blockPlayer('h0', 3000, (engine as any).gid);
  assert.ok(await wait(() => engine.privateState('h0').dock.kind === 'message' && (engine.privateState('h0').dock as any).big === 'Blocked'));
  assert.equal(engine.privateState('h0').idle, false, 'blocked player cannot flip or play Run cards');
  assert.ok(await wait(() => engine.privateState('h0').idle, 3000), 'released after the block runs out');
  engine.stop();
});

test('Equalizer switches off the modifiers that depend on chance, and they switch it off in turn', () => {
  // Sanitizing never leaves a conflicting pair on.
  const m = sanitizeModifiers({ equalizer: true, blitz: true, scout: true, flop: true, burst: true, rspeedIdx: 2, portals: true });
  assert.equal(m.equalizer, true);
  assert.deepEqual([m.blitz, m.scout, m.flop], [false, false, false]);
  assert.deepEqual([m.burst, m.portals, m.rspeedIdx], [true, true, 2], 'compatible modifiers are untouched');

  // Tapping cards in the menu.
  let t = toggleModifier(sanitizeModifiers({ blitz: true, flop: true }), 'equalizer');
  assert.equal(t.equalizer, true);
  assert.deepEqual([t.blitz, t.flop], [false, false], 'turning Equalizer on clears them');
  for (const k of ['blitz', 'scout', 'flop'] as const) {
    const back = toggleModifier(t, k);
    assert.equal(back[k], true);
    assert.equal(back.equalizer, false, `turning ${k} on clears Equalizer`);
  }
  t = toggleModifier(t, 'equalizer');
  assert.equal(t.equalizer, false, 'tapping again turns it off');
  assert.ok(activeModNames(sanitizeModifiers({ equalizer: true })).includes('Equalizer'));
});

test('Equalizer: every player alternates Run, Card, Run, Card, starting with Run', async () => {
  for (const pace of ['Live', 'Turns'] as const) {
    const engine = new MatchEngine(quietHost('b0'), { timeScale: 0.005, rollMs: 1 });
    const seen: Record<string, string[]> = {};
    const e: any = engine;
    const origSpin = e.spinCoin.bind(engine);
    e.spinCoin = async (w: string, ...rest: unknown[]) => {
      const out = await origSpin(w, ...rest);
      (seen[w] ||= []).push(out);
      return out;
    };
    engine.start({
      players: [
        { id: 'b0', team: 'B', human: false, name: 'CPU', color: '#38b6ff' },
        { id: 't0', team: 'T', human: false, name: 'CPU', color: '#ff6fb1' },
      ],
      pace,
      dif: 'med',
      mods: sanitizeModifiers({ equalizer: true }),
    });
    const t0 = Date.now();
    while (!engine.isOver && Date.now() - t0 < 15000 && !(seen.b0?.length >= 12 && seen.t0?.length >= 12)) {
      await new Promise((r) => setTimeout(r, 20));
    }
    engine.stop();
    for (const id of ['b0', 't0']) {
      const list = seen[id] || [];
      assert.ok(list.length >= 6, `${pace}: ${id} flipped several times`);
      list.forEach((out, i) => assert.equal(out, i % 2 === 0 ? 'RUN' : 'CARD', `${pace}: ${id} flip ${i + 1}`));
    }
  }
});

test('Equalizer: the roll still takes its usual time and the prompt shows what is next', async () => {
  const engine = new MatchEngine(quietHost('h0'), { timeScale: 1, rollMs: 300 });
  engine.start({
    players: [
      { id: 'h0', team: 'B', human: true, name: 'Me', color: '#38b6ff' },
      { id: 't0', team: 'T', human: false, name: 'CPU', color: '#ff6fb1' },
    ],
    pace: 'Live',
    dif: 'easy',
    mods: sanitizeModifiers({ equalizer: true }),
  });
  const e: any = engine;
  const wait = async (cond: () => boolean, ms = 4000) => {
    const t0 = Date.now();
    while (!cond() && Date.now() - t0 < ms) await new Promise((r) => setTimeout(r, 10));
    return cond();
  };
  assert.ok(await wait(() => engine.privateState('h0').idle));
  const dock = engine.privateState('h0').dock as any;
  assert.equal(dock.big, 'Next: Run');

  // Pressing the button rolls for the full time before the result lands.
  const started = Date.now();
  engine.handle('h0', { type: 'game:dockPick', promptId: dock.promptId, value: 'f' });
  assert.ok(await wait(() => engine.privateState('h0').dock.kind === 'coin'), 'the coin roll starts');
  assert.ok(await wait(() => engine.privateState('h0').dock.kind !== 'coin' || !!engine.privateState('h0').tilePromptId, 3000));
  assert.ok(Date.now() - started >= 250, `the roll took ${Date.now() - started}ms; it should still take about 300ms`);
  assert.equal(e.eqNext['h0'], 'CARD', 'and the next flip is a Card');
  engine.stop();
});

test('Dread blocks Energy only for intruders, to the chosen depth', () => {
  // Team B's opponents are at the top (low y); team T's are at the bottom.
  assert.equal(dreadBlocks('B', '3,2', 0), true, 'enemy red');
  assert.equal(dreadBlocks('B', '3,4', 0), true, 'enemy orange');
  assert.equal(dreadBlocks('B', '3,4', 1), false, 'red-only depth spares orange');
  assert.equal(dreadBlocks('B', '3,10', 0), false, 'own red');
  assert.equal(dreadBlocks('T', '3,10', 1), true);
  assert.equal(dreadBlocks('T', '3,2', 0), false);
  assert.equal(dreadBlocks('B', '3,6', 0), false, 'the center is neutral');
  const m = toggleModifier(DEFAULT_MODIFIERS, 'dread');
  assert.equal(m.dread, true);
  assert.equal(sanitizeModifiers({ dread: true, dreadZoneIdx: 7 }).dreadZoneIdx, 0);
});

test('a CPU-only match still finishes with Dread on, and intruders never play Energy', async () => {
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
    mods: sanitizeModifiers({ dread: true }),
  });
  const e = engine as any;
  const compare = e.challengeCompare.bind(e);
  let intruderPicks = 0;
  e.challengeCompare = (ctx: any, sel: any) => {
    for (const p of ctx.both) {
      if (!e.noEnergy(p)) continue;
      intruderPicks++;
      assert.equal(sel[p]?.e ?? null, null);
    }
    return compare(ctx, sel);
  };
  const t0 = Date.now();
  while (!engine.isOver && Date.now() - t0 < 20000) await new Promise((r) => setTimeout(r, 20));
  assert.ok(engine.isOver);
  assert.ok(intruderPicks > 0, 'at least one Challenge happened in enemy territory');
  engine.stop();
});
