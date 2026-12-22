import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MatchEngine, type MatchHost } from '../src/game/match/MatchEngine.ts';
import { cardScore } from '../src/game/match/bots.ts';
import { sanitizeModifiers } from '../src/game/modifiers.ts';
import { parseClientMessage } from '../server/validate.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function makeHost(hostId: string, toasts: string[] = []): MatchHost {
  return {
    isConnected: () => true,
    stateChanged: () => {},
    meta: () => ({ code: 'T', hostId }),
    sound: () => {},
    toast: (_id: string, text: string) => void toasts.push(text),
    chipFlash: () => {},
    confetti: () => {},
  };
}

type Slot = { id: string; team: 'B' | 'T'; human: boolean };
const slot = (s: Slot) => ({ ...s, name: s.id, color: s.team === 'B' ? '#38b6ff' : '#ff6fb1' });

/** Plays a human seat on autopilot: flips, picks random tiles, discards, answers prompts. */
function autopilot(engine: MatchEngine, id: string) {
  return setInterval(() => {
    const s = engine.privateState(id);
    if (s.subs) return;
    const pm = s.pickMode;
    if (pm?.kind === 'discard') {
      engine.handle(id, { type: 'game:cardPick', promptId: pm.promptId, cardIds: [s.hand[0].id] });
    } else if (s.tilePromptId && s.legalMoves.length) {
      const pick = s.legalMoves[Math.floor(Math.random() * s.legalMoves.length)];
      engine.handle(id, { type: 'game:tilePick', promptId: s.tilePromptId, tileKey: pick });
    } else if (s.dock.kind === 'message' && s.dock.promptId && s.dock.buttons?.length) {
      const flip = s.dock.buttons.find((b) => b.value === 'f') ?? s.dock.buttons[0];
      engine.handle(id, { type: 'game:dockPick', promptId: s.dock.promptId, value: flip.value });
    }
  }, 5);
}

async function until(cond: () => boolean, ms = 20000) {
  const t0 = Date.now();
  while (!cond() && Date.now() - t0 < ms) await sleep(10);
  return cond();
}

const ids = (cards: { id: number }[]) => cards.map((c) => c.id);

test('Subs messages are validated', () => {
  assert.deepEqual(parseClientMessage({ type: 'game:subsOffer', cardIds: [1, 2] }), { type: 'game:subsOffer', cardIds: [1, 2] });
  assert.deepEqual(parseClientMessage({ type: 'game:subsWant', cardIds: [] }), { type: 'game:subsWant', cardIds: [] });
  assert.deepEqual(parseClientMessage({ type: 'game:subsReady', ready: true }), { type: 'game:subsReady', ready: true });
  assert.equal(parseClientMessage({ type: 'game:subsOffer', cardIds: 'x' }), null);
  assert.equal(parseClientMessage({ type: 'game:subsOffer', cardIds: [1, 2, 3, 4, 5, 6] }), null);
  assert.equal(parseClientMessage({ type: 'game:subsReady', ready: 'yes' }), null);
});

test('Subs: two human teammates swap, opponents never see their hands, trading is off meanwhile', async () => {
  const toasts: string[] = [];
  const engine = new MatchEngine(makeHost('h0', toasts), { timeScale: 0.02, rollMs: 1 });
  engine.start({
    players: [
      slot({ id: 'h0', team: 'B', human: true }),
      slot({ id: 'h1', team: 'B', human: true }),
      slot({ id: 't0', team: 'T', human: false }),
      slot({ id: 't1', team: 'T', human: false }),
    ],
    pace: 'Live',
    dif: 'easy',
    mods: sanitizeModifiers({ subs: true, subsSecsIdx: 4, scout: true }),
  });
  const e: any = engine;
  assert.ok(await until(() => !!engine.privateState('h0').subs && !!engine.privateState('h1').subs), 'window opens for both teammates');

  const a = engine.privateState('h0').subs!;
  const b = engine.privateState('h1').subs!;
  assert.equal(a.mateId, 'h1');
  assert.equal(b.mateId, 'h0');
  assert.deepEqual(ids(a.mateHand), ids(e.hands['h1']), 'you see your teammate\'s whole hand');

  // Privacy: opponents get no Subs view at all, so no teammate hand reaches them.
  for (const opp of ['t0', 't1']) {
    const st = engine.privateState(opp);
    assert.equal(st.subs, null);
    assert.ok(!JSON.stringify(st).includes('mateHand'));
    assert.deepEqual(ids(st.hand), ids(e.hands[opp]), 'opponents only get their own hand');
  }

  // Normal trading is replaced by Subs.
  engine.handle('h0', { type: 'game:tradeRequest' });
  assert.ok(toasts.includes('Trading happens during Subs'));

  const [a1, a2] = ids(e.hands['h0']);
  const [b1, b2] = ids(e.hands['h1']);

  // Bad input is ignored: a card that isn't in your hand, or someone else's card.
  engine.handle('h0', { type: 'game:subsOffer', cardIds: [b1] });
  assert.deepEqual(engine.privateState('h0').subs!.myOffer, []);
  engine.handle('h0', { type: 'game:subsWant', cardIds: [a1] });
  assert.deepEqual(engine.privateState('h0').subs!.myWant, []);

  // Offers show on the teammate's screen, and Ready needs matching counts.
  engine.handle('h0', { type: 'game:subsOffer', cardIds: [a1] });
  assert.deepEqual(engine.privateState('h1').subs!.mateOffer, [a1]);
  engine.handle('h0', { type: 'game:subsReady', ready: true });
  assert.equal(engine.privateState('h0').subs!.ready, false, 'cannot be ready until the counts match');

  // "I'd like that card": the highlight reaches the teammate's own hand.
  engine.handle('h0', { type: 'game:subsWant', cardIds: [b1] });
  assert.deepEqual(engine.privateState('h0').subs!.myWant, [b1]);
  assert.deepEqual(engine.privateState('h1').subs!.mateWant, [b1]);

  engine.handle('h1', { type: 'game:subsOffer', cardIds: [b1] });
  assert.equal(engine.privateState('h0').subs!.canReady, true);
  engine.handle('h0', { type: 'game:subsReady', ready: true });
  assert.equal(engine.privateState('h0').subs!.ready, true);

  // Changing what's on the table cancels the other side's agreement.
  engine.handle('h1', { type: 'game:subsOffer', cardIds: [b1, b2] });
  assert.equal(engine.privateState('h0').subs!.ready, false);
  assert.equal(engine.privateState('h0').subs!.canReady, false);
  engine.handle('h1', { type: 'game:subsOffer', cardIds: [b1] });

  // Both ready with matching counts: the cards swap.
  engine.handle('h0', { type: 'game:subsReady', ready: true });
  engine.handle('h1', { type: 'game:subsReady', ready: true });
  assert.ok(ids(e.hands['h0']).includes(b1) && !ids(e.hands['h0']).includes(a1));
  assert.ok(ids(e.hands['h1']).includes(a1) && !ids(e.hands['h1']).includes(b1));
  assert.equal(e.hands['h0'].length, 5);
  assert.equal(e.hands['h1'].length, 5);
  const after = engine.privateState('h0').subs!;
  assert.deepEqual([after.myOffer, after.mateOffer, after.myWant, after.ready], [[], [], [], false], 'table is cleared for another swap');
  void a2;

  // The window closes by itself and play resumes.
  assert.ok(await until(() => engine.privateState('h0').subs === null), 'window ends');
  assert.ok(await until(() => engine.privateState('h0').idle && engine.privateState('h1').idle), 'players can flip again');
  engine.stop();
});

test('Subs: a CPU teammate answers an offer, and the swap goes through', async () => {
  const engine = new MatchEngine(makeHost('h0'), { timeScale: 0.02, rollMs: 1 });
  engine.start({
    players: [
      slot({ id: 'h0', team: 'B', human: true }),
      slot({ id: 'c0', team: 'B', human: false }),
      slot({ id: 't0', team: 'T', human: false }),
      slot({ id: 't1', team: 'T', human: false }),
    ],
    pace: 'Live',
    dif: 'med',
    mods: sanitizeModifiers({ subs: true, subsSecsIdx: 4, blitz: true }),
  });
  const e: any = engine;
  const auto = autopilot(engine, 'h0');
  assert.ok(await until(() => !!engine.privateState('h0').subs), 'window opens');
  clearInterval(auto);

  // Offer our most valuable card so the CPU has no reason to refuse.
  const hand = engine.privateState('h0').hand;
  const best = hand.reduce((x, y) => (cardScore(false, y) > cardScore(false, x) ? y : x));
  engine.handle('h0', { type: 'game:subsOffer', cardIds: [best.id] });
  assert.ok(await until(() => {
    const s = engine.privateState('h0').subs;
    return !!s && (s.mateOffer.length === 1 || !!s.note);
  }, 3000), 'the CPU responds');

  const s = engine.privateState('h0').subs!;
  if (s.note) {
    assert.match(s.note, /isn.t interested/);
  } else {
    const gift = s.mateOffer[0];
    assert.ok(await until(() => engine.privateState('h0').subs!.mateReady, 3000), 'the CPU gets ready');
    engine.handle('h0', { type: 'game:subsReady', ready: true });
    assert.ok(ids(e.hands['h0']).includes(gift), 'we received the CPU\'s card');
    assert.ok(!ids(e.hands['h0']).includes(best.id), 'and gave ours away');
    assert.equal(e.hands['h0'].length, 5);
  }
  engine.stop();
});

test('Subs is ignored in Turns pace and when no teammate pair includes a human', async () => {
  // Turns pace with a human on a team of two.
  const turns = new MatchEngine(makeHost('h0'), { timeScale: 0.003, rollMs: 1 });
  turns.start({
    players: [
      slot({ id: 'h0', team: 'B', human: true }),
      slot({ id: 'c0', team: 'B', human: false }),
      slot({ id: 't0', team: 'T', human: false }),
      slot({ id: 't1', team: 'T', human: false }),
    ],
    pace: 'Turns',
    dif: 'easy',
    mods: sanitizeModifiers({ subs: true }),
  });
  const auto = autopilot(turns, 'h0');
  let seen = false;
  const watch = setInterval(() => {
    if (turns.privateState('h0').subs) seen = true;
  }, 5);
  await until(() => turns.isOver, 4000);
  clearInterval(auto);
  clearInterval(watch);
  assert.equal(seen, false);
  assert.equal((turns as any).rollCount, 0, 'flips are not even counted in Turns pace');
  turns.stop();

  // Live, but only CPUs: nothing for anyone to swap, so no freeze.
  const cpus = new MatchEngine(makeHost('b0'), { timeScale: 0.01, rollMs: 1 });
  cpus.start({
    players: [
      slot({ id: 'b0', team: 'B', human: false }),
      slot({ id: 'b1', team: 'B', human: false }),
      slot({ id: 't0', team: 'T', human: false }),
      slot({ id: 't1', team: 'T', human: false }),
    ],
    pace: 'Live',
    dif: 'med',
    mods: sanitizeModifiers({ subs: true }),
  });
  await until(() => (cpus as any).rollCount > 60 || cpus.isOver, 8000);
  assert.equal((cpus as any).subsOn, false);
  assert.equal((cpus as any).subsWindowId, 0, 'no window ever opened');
  cpus.stop();
});
