import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MatchEngine, type MatchHost } from '../src/game/match/MatchEngine.ts';
import { sanitizeModifiers } from '../src/game/modifiers.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function host(): MatchHost {
  return {
    isConnected: () => true,
    stateChanged: () => {},
    meta: () => ({ code: 'T', hostId: 'h0' }),
    sound: () => {},
    toast: () => {},
    chipFlash: () => {},
    confetti: () => {},
  };
}

const FOUR = [
  { id: 'h0', team: 'B' as const, human: true, name: 'Me', color: '#38b6ff' },
  { id: 'b1', team: 'B' as const, human: false, name: 'Mate', color: '#38b6ff' },
  { id: 't0', team: 'T' as const, human: false, name: 'Foe', color: '#ff6fb1' },
  { id: 't1', team: 'T' as const, human: false, name: 'Foe2', color: '#ff6fb1' },
];

/** h0 (human) attacks t0 while their teammate b1 is free to score. Returns once h0 is choosing challenge cards. */
async function startChallengeThenScore(scorer: string) {
  // Some random hands have nothing playable in a challenge, so the human never gets to choose; deal again if so.
  for (let attempt = 0; attempt < 10; attempt++) {
    const engine = new MatchEngine(host(), { timeScale: 0.05, rollMs: 1 });
    const e: any = engine;
    e.botLiveStep = async () => sleep(5); // keep the bots out of the way so only the staged challenge runs
    engine.start({ players: FOUR, pace: 'Live', dif: 'easy', mods: sanitizeModifiers({}) });
    e.runChallenge('h0', 't0', e.gid).catch(() => {}); // a rematch interrupting it throws, as it does in the real loops

    const t0 = Date.now();
    while (Date.now() - t0 < 4000 && engine.privateState('h0').pickMode?.kind !== 'challengePick') {
      const s = engine.privateState('h0');
      if (s.dock.kind === 'message' && s.dock.promptId && s.dock.buttons?.length) {
        const no = s.dock.buttons.find((b) => b.value === 'n') ?? s.dock.buttons[0];
        engine.handle('h0', { type: 'game:dockPick', promptId: s.dock.promptId, value: no.value });
      }
      await sleep(5);
    }
    if (engine.privateState('h0').pickMode?.kind === 'challengePick') {
      e.winGame(scorer);
      return engine;
    }
    engine.stop();
  }
  throw new Error('could not stage a challenge');
}

test('a goal scored mid-challenge keeps the score announcement on screen', async () => {
  const engine = await startChallengeThenScore('b1');
  const final = engine.privateState('h0').dock as any;
  assert.equal(final.big, 'Your team scores!');
  assert.equal(final.sub, 'Your team wins the game');

  // Let the unfinished challenge unwind completely.
  await sleep(1500);
  const after = engine.privateState('h0');
  assert.equal((after.dock as any).big, 'Your team scores!', 'the challenge did not overwrite the result');
  assert.equal((after.dock as any).sub, 'Your team wins the game');
  assert.equal(after.pickMode, null, 'nothing left to tap');
  assert.equal(after.idle, false);
  assert.deepEqual(after.legalMoves, []);

  const pub = engine.publicState();
  assert.equal(pub.over, true);
  assert.equal(pub.winnerId, 'b1');
  assert.deepEqual(pub.trophies, { h0: 0, b1: 0, t0: 0, t1: 0 }, `no trophy handed out after the game ended: ${JSON.stringify(pub.trophies)} pos=${JSON.stringify(pub.pos)}`);
  engine.stop();
});

test('the losing side also keeps the right message, and a second goal cannot change the winner', async () => {
  const engine = await startChallengeThenScore('t1');
  const e: any = engine;
  const loserBig = (engine.privateState('h0').dock as any).big as string;
  assert.match(loserBig, /^CPU \d scores$/, 'names the opposing scorer');
  e.winGame('b1'); // a second goal at the same moment
  await sleep(1500);
  const pub = engine.publicState();
  assert.equal(pub.winnerId, 't1', 'the first goal stands');
  assert.equal((engine.privateState('h0').dock as any).big, loserBig, 'unchanged by the second goal and the unwinding challenge');
  assert.equal((engine.privateState('h0').dock as any).sub, 'Better luck next time');
  engine.stop();
});

test('after a rematch starts, the old result no longer sticks', async () => {
  const engine = await startChallengeThenScore('b1');
  engine.start({
    players: [FOUR[0], FOUR[2]],
    pace: 'Live',
    dif: 'easy',
    mods: sanitizeModifiers({}),
  });
  assert.equal(engine.publicState().over, false);
  assert.notEqual((engine.privateState('h0').dock as any).big, 'Your team scores!');
  engine.stop();
});
