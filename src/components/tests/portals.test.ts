import { DEFAULT_MODIFIERS } from '../src/game/modifiers.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PORTAL_TILES, TILES, getLegalMoves, returnTiles, hexDist, portalDist, portalTwin } from '../src/game/board.ts';
import { MatchEngine, type MatchHost } from '../src/game/match/MatchEngine.ts';
import { sanitizeModifiers } from '../src/game/modifiers.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Legal moves for player "a" (team B) with optional other pieces on the board. */
function moves(
  from: string,
  range: number,
  portals: boolean,
  others: { id: string; team: 'B' | 'T'; at: string; busy?: boolean }[] = []
) {
  const players: Record<string, any> = { a: { team: 'B', connected: true } };
  const pos: Record<string, string> = { a: from };
  const busy: Record<string, boolean> = {};
  for (const o of others) {
    players[o.id] = { team: o.team, connected: true };
    pos[o.id] = o.at;
    if (o.busy) busy[o.id] = true;
  }
  const order = Object.keys(players);
  const trophies = Object.fromEntries(order.map((id) => [id, 0]));
  return getLegalMoves('a', range, players, order, pos, trophies, busy, portals);
}

test('portal tiles are the far-left and far-right tiles, paired within the same row', () => {
  assert.equal(PORTAL_TILES.length, 12);
  for (const k of PORTAL_TILES) {
    const t = TILES[k];
    const twin = portalTwin(k)!;
    assert.ok(t.c === 0 || t.c === 6, `${k} is on a side edge`);
    assert.equal(TILES[twin].y, t.y, `${k} links to the same row, never up or down`);
    assert.equal(TILES[twin].c, 6 - t.c, `${k} links to the opposite side`);
    assert.equal(portalTwin(twin), k, 'links are two-way');
  }
  for (const [k, t] of Object.entries(TILES)) {
    if (t.c !== 0 && t.c !== 6) assert.equal(portalTwin(k), null, `${k} is not a portal`);
    if (t.goal) assert.equal(portalTwin(k), null, 'goals are never portals');
  }
});

test('a portal never changes how far you are from either goal', () => {
  for (const k of PORTAL_TILES) {
    const twin = portalTwin(k)!;
    assert.equal(hexDist(k, '3,0'), hexDist(twin, '3,0'));
    assert.equal(hexDist(k, '3,12'), hexDist(twin, '3,12'));
  }
});

test('landing on an edge never warps; the portal is only offered from the tile you stand on', () => {
  // One step from the right edge, a single-space move reaches the edge tile and nothing across the board.
  const one = moves('5,4', 1, true);
  assert.ok(one.includes('6,3') && one.includes('6,5'));
  assert.ok(!one.includes('0,3') && !one.includes('0,5'));
  // Standing on the edge, the twin is one more choice next to the normal neighbours.
  const edge = moves('6,5', 1, true);
  assert.ok(edge.includes('0,5'));
  assert.ok(edge.includes('6,3') && edge.includes('6,7') && edge.includes('5,4') && edge.includes('5,6'), 'normal moves remain');
});

test('with a 2-space move, the far side is a landing spot without landing on the edge first', () => {
  const two = moves('5,4', 2, true);
  assert.ok(two.includes('6,5') && two.includes('6,3'), 'the edge tiles themselves');
  assert.ok(two.includes('0,5') && two.includes('0,3'), 'and their twins across the board');
  // Same on the left side.
  const left = moves('1,4', 2, true);
  assert.ok(left.includes('6,3') && left.includes('6,5'));
  // From the edge: hop and then one more step on the far side.
  const hopStep = moves('6,5', 2, true);
  for (const k of ['0,5', '0,3', '0,7', '1,4', '1,6']) assert.ok(hopStep.includes(k), `${k} reachable by hop then step`);
});

test('with Portals off, nothing crosses the board', () => {
  assert.ok(!moves('6,5', 1, false).includes('0,5'));
  assert.ok(!moves('5,4', 2, false).includes('0,5'));
  assert.deepEqual(moves('6,5', 2, false).filter((k) => k.startsWith('0,')), []);
});

test('a hop only ever moves left or right, from every edge tile', () => {
  for (const k of PORTAL_TILES) {
    for (const range of [1, 2]) {
      const extra = moves(k, range, true).filter((m) => !moves(k, range, false).includes(m));
      assert.ok(extra.length > 0, `${k} gains moves`);
      for (const m of extra) {
        // Anything gained is on the far side of the board; with one space it is exactly the same-row twin.
        assert.ok(TILES[m].c <= 1 && TILES[k].c >= 5 || TILES[m].c >= 5 && TILES[k].c <= 1, `${k} -> ${m} crosses sides`);
        if (range === 1) assert.equal(m, portalTwin(k));
      }
    }
  }
});

test('normal blocking rules apply to portal hops', () => {
  // A teammate on the twin blocks it.
  assert.ok(!moves('6,5', 1, true, [{ id: 'm', team: 'B', at: '0,5' }]).includes('0,5'));
  // An opponent on the twin can be challenged by hopping onto them.
  assert.ok(moves('6,5', 1, true, [{ id: 'x', team: 'T', at: '0,5' }]).includes('0,5'));
  // ...unless they are already busy in a challenge.
  assert.ok(!moves('6,5', 1, true, [{ id: 'x', team: 'T', at: '0,5', busy: true }]).includes('0,5'));
  // You cannot pass through a teammate on the edge tile: 5,4 -> 6,5 -> 0,5 is closed, 5,4 -> 6,3 -> 0,3 is open.
  const blocked = moves('5,4', 2, true, [{ id: 'm', team: 'B', at: '6,5' }]);
  assert.ok(!blocked.includes('0,5') && !blocked.includes('6,5'));
  assert.ok(blocked.includes('0,3'));
  // And not through an opponent either: you may land on them, but not continue past them.
  const foe = moves('5,4', 2, true, [{ id: 'x', team: 'T', at: '6,5' }]);
  assert.ok(foe.includes('6,5') && !foe.includes('0,5'));
});

test('CPU distance understands portals', () => {
  assert.equal(portalDist('6,5', '0,5'), 1);
  assert.ok(hexDist('6,5', '0,5') > 1);
  for (const a of ['6,5', '2,3', '3,6', '0,9']) {
    for (const b of ['0,3', '3,12', '5,8']) assert.ok(portalDist(a, b) <= hexDist(a, b));
  }
});

function makeHost(hostId: string): MatchHost {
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

/** A human on a given start tile who flips until a move prompt appears, then reports the choices and picks one. */
async function humanFirstMove(startTile: string, mods: Parameters<typeof sanitizeModifiers>[0], choose: (legal: string[]) => string) {
  const engine = new MatchEngine(makeHost('h0'), { timeScale: 0.02, rollMs: 1 });
  engine.start({
    players: [
      { id: 'h0', team: 'B', human: true, name: 'Me', color: '#38b6ff' },
      { id: 't0', team: 'T', human: false, name: 'CPU', color: '#ff6fb1' },
    ],
    pace: 'Live',
    dif: 'easy',
    mods: sanitizeModifiers(mods),
  });
  (engine as any).pos['h0'] = startTile;
  let legal: string[] = [];
  let before = '';
  let picked = false;
  const t0 = Date.now();
  while (!picked && Date.now() - t0 < 10000) {
    const s = engine.privateState('h0');
    if (s.pickMode?.kind === 'discard') {
      engine.handle('h0', { type: 'game:cardPick', promptId: s.pickMode.promptId, cardIds: [s.hand[0].id] });
    } else if (s.tilePromptId && s.legalMoves.length) {
      legal = s.legalMoves;
      before = engine.publicState().pos['h0'];
      engine.handle('h0', { type: 'game:tilePick', promptId: s.tilePromptId, tileKey: choose(legal) });
      picked = true;
    } else if (s.dock.kind === 'message' && s.dock.promptId && s.dock.buttons?.length) {
      const flip = s.dock.buttons.find((b) => b.value === 'f') ?? s.dock.buttons[0];
      engine.handle('h0', { type: 'game:dockPick', promptId: s.dock.promptId, value: flip.value });
    }
    await sleep(5);
  }
  await sleep(40);
  const after = engine.publicState().pos['h0'];
  engine.stop();
  return { legal, before, after };
}

test('in a real match, the portal is offered as a choice and only taken when picked', async () => {
  const r = await humanFirstMove('6,5', { portals: true, blitz: true }, (legal) => legal.find((k) => k === '0,5')!);
  assert.equal(r.before, '6,5', 'standing on the edge did not warp anyone');
  assert.ok(r.legal.includes('0,5') && r.legal.includes('5,4'), 'the twin sits alongside the normal moves');
  assert.equal(r.after, '0,5', 'choosing it moves you across, in the same row');

  const walk = await humanFirstMove('6,5', { portals: true, blitz: true }, (legal) => legal.find((k) => k === '5,4')!);
  assert.equal(walk.after, '5,4', 'you can still just walk to a neighbour');
});

test('landing on an edge tile does not warp you; with Burst the far side is offered from one step away', async () => {
  const r = await humanFirstMove('5,4', { portals: true, burst: true, blitz: true }, (legal) => legal.find((k) => k === '6,5')!);
  assert.ok(r.legal.includes('6,5') && r.legal.includes('0,5'), 'edge tile and its twin both offered');
  assert.equal(r.after, '6,5', 'landing on the edge leaves you on the edge');
});

test('a whole CPU match plays out with Portals on, in both paces', async () => {
  for (const pace of ['Turns', 'Live'] as const) {
    const engine = new MatchEngine(makeHost('b0'), { timeScale: 0.002, rollMs: 1 });
    engine.start({
      players: [
        { id: 'b0', team: 'B', human: false, name: 'CPU', color: '#38b6ff' },
        { id: 'b1', team: 'B', human: false, name: 'CPU', color: '#38b6ff' },
        { id: 't0', team: 'T', human: false, name: 'CPU', color: '#ff6fb1' },
        { id: 't1', team: 'T', human: false, name: 'CPU', color: '#ff6fb1' },
      ],
      pace,
      dif: 'hard',
      mods: sanitizeModifiers({ portals: true }),
    });
    const t0 = Date.now();
    while (!engine.isOver && Date.now() - t0 < 30000) await sleep(20);
    assert.ok(engine.isOver, `${pace} match finishes`);
    engine.stop();
  }
});

test('a player sent back takes an open corner, then a corner with room, then a tile beside one', () => {
  assert.deepEqual(returnTiles('B', ['0,11']), ['6,11']);
  assert.deepEqual(returnTiles('B', ['0,11', '0,11', '6,11']), ['6,11']);
  const full = ['0,11', '0,11', '6,11', '6,11'];
  const beside = returnTiles('B', full);
  assert.ok(beside.length > 0);
  for (const k of beside) assert.ok(hexDist(k, '0,11') === 1 || hexDist(k, '6,11') === 1);
  assert.ok(!returnTiles('B', [...full, beside[0]]).includes(beside[0]), 'only empty tiles');
});

test('a three-player team starts on both corners and in front of goal, and can pick a trade partner', async () => {
  const engine = new MatchEngine(
    { isConnected: () => true, stateChanged: () => {}, meta: () => ({ code: 'T', hostId: 'b1' }), sound: () => {}, toast: () => {}, chipFlash: () => {}, confetti: () => {} },
    { timeScale: 0.002, rollMs: 1 }
  );
  const players = ['b1', 'b2', 'b3', 't1'].map((id) => ({
    id, team: id[0] === 'b' ? ('B' as const) : ('T' as const), human: false, name: 'CPU', color: '#38b6ff',
  }));
  engine.start({ players, pace: 'Turns', dif: 'med', mods: DEFAULT_MODIFIERS });
  const { pos } = engine.publicState();
  assert.deepEqual([pos.b1, pos.b2, pos.b3].sort(), ['0,11', '3,10', '6,11']);
  assert.equal(pos.t1, '3,2');
  assert.deepEqual((engine as any).teammates('b1').sort(), ['b2', 'b3']);
  const t0 = Date.now();
  while (!engine.isOver && Date.now() - t0 < 30000) await new Promise((r) => setTimeout(r, 20));
  assert.ok(engine.isOver, 'a 3v1 CPU match finishes');
  engine.stop();
});

test('tiles offered for a Run update when another player moves away', () => {
  const engine = new MatchEngine(
    { isConnected: () => true, stateChanged: () => {}, meta: () => ({ code: 'T', hostId: 'b1' }), sound: () => {}, toast: () => {}, chipFlash: () => {}, confetti: () => {} },
    { timeScale: 0.002, rollMs: 1 }
  );
  const players = ['b1', 'b2', 't1'].map((id) => ({
    id, team: id[0] === 'b' ? ('B' as const) : ('T' as const), human: true, name: id, color: '#38b6ff',
  }));
  engine.start({ players, pace: 'Live', dif: 'med', mods: DEFAULT_MODIFIERS });
  const e = engine as any;
  e.pos.b1 = '0,11';
  e.pos.b2 = '0,9'; // a teammate, so the tile is blocked
  void e.pickTilePrompt('b1', ['1,10'], 1);
  e.emit();
  assert.ok(!engine.privateState('b1').legalMoves.includes('0,9'));
  e.pos.b2 = '0,7';
  e.emit();
  assert.ok(engine.privateState('b1').legalMoves.includes('0,9'));
  engine.stop();
});
