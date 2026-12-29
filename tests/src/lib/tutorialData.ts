import { getLegalMoves, passPaths } from '../game/board';
import type { Card, CoinOutcome, DockView, PlayerMeta } from '../game/types';

export type TutorialMode = 'classic' | 'special' | 'soccer';

export interface TutorialOverviewItem {
  label: string;
  text: string;
}

export interface TutorialOverview {
  title: string;
  items: TutorialOverviewItem[];
  startLabel: string;
}

export type TutorialTarget =
  | { kind: 'dock-btn'; value: string; tip: string }
  | { kind: 'tile'; tileKey: string; tip: string }
  | { kind: 'card'; cardId: number | 'any'; tip: string }
  | { kind: 'pass'; playerId: string; tip: string }
  | { kind: 'continue'; label?: string };

export interface TutorialCardSlot {
  card: Card;
  selected?: boolean;
  runReady?: boolean;
  dimmed?: boolean;
  pop?: boolean;
  badge?: string;
}

export interface TutorialScene {
  pos: Record<string, string>;
  legalMoves?: string[];
  trophies?: Record<string, number>;
  ball?: string;
  passFrom?: string;
  passToIds?: string[];
  soccerTrophies?: { opp: number; mine: number };
  dock: DockView;
  hand: TutorialCardSlot[];
  /** One short sentence shown in the fixed-height instruction bar (zero layout shift). */
  prompt?: string;
  /** Short section label shown subtly beside the step counter (e.g. "1. Moving"). */
  section?: string;
  /** Optionally dim hand or board slightly when another area is the focus. */
  dimHand?: boolean;
  confetti?: boolean;
}

export interface TutorialTransition {
  durationMs: number;
  scene: TutorialScene;
}

export interface GuidedStep {
  id: string;
  scene: TutorialScene;
  target: TutorialTarget;
  /** Short animation beat(s) played right after the player taps the target. */
  onTap?: (pickedCardId?: number) => TutorialTransition[];
}

export const TUTORIAL_OVERVIEWS: Record<TutorialMode, TutorialOverview> = {
  classic: {
    title: 'Classic 1v1',
    items: [
      { label: 'Goal', text: 'Win 3 Challenges, then reach the yellow goal.' },
      { label: 'Your turn', text: 'Flip the coin. Run moves you, Card improves your hand.' },
      { label: 'Challenge', text: 'Move onto a rival, play cards, and the higher total wins.' },
    ],
    startLabel: 'Start tutorial',
  },
  special: {
    title: 'Special cards',
    items: [
      { label: 'Ace (A)', text: 'Worth 1 alone, or doubles the card it is paired with.' },
      { label: 'Yellow', text: 'Swaps Attacker and Defender roles before you lock in.' },
      { label: 'Midfielder', text: 'Works as either Attack or Defense.' },
      { label: 'Red', text: 'Clears both hands and resets both players with no trophy.' },
    ],
    startLabel: 'Start Special cards',
  },
  soccer: {
    title: 'Soccer 2v2',
    items: [
      { label: 'Goal', text: 'Score 3 goals as a team. Only the ball carrier can score.' },
      { label: 'Your turn', text: 'Flip to move or draw. Pass straight to an open teammate.' },
      { label: 'Steal & Reset', text: 'Challenges steal the ball (no trophy). Goals reset kickoff.' },
    ],
    startLabel: 'Start Soccer tutorial',
  },
};

export const CLASSIC_PLAYERS: Record<string, PlayerMeta> = {
  me: { id: 'me', team: 'B', human: true, n: 'You', f: 'You', color: '#38b6ff' },
  cpu: { id: 'cpu', team: 'T', human: false, n: 'Rival', f: 'Rival', color: '#ff3131' },
};

export const SOCCER_PLAYERS: Record<string, PlayerMeta> = {
  me: { id: 'me', team: 'B', human: true, n: 'You', f: 'You', color: '#38b6ff' },
  ally: { id: 'ally', team: 'B', human: false, n: 'Mate', f: 'Mate', color: '#5ec164' },
  opp: { id: 'opp', team: 'T', human: false, n: 'Rival', f: 'Rival', color: '#ff3131' },
  opp2: { id: 'opp2', team: 'T', human: false, n: 'CPU 2', f: 'CPU 2', color: '#fd9150' },
};

export function tutorialPlayers(mode: TutorialMode): Record<string, PlayerMeta> {
  return mode === 'soccer' ? SOCCER_PLAYERS : CLASSIC_PLAYERS;
}

export function tutorialOrder(mode: TutorialMode): string[] {
  return mode === 'soccer' ? ['me', 'ally', 'opp', 'opp2'] : ['me', 'cpu'];
}

export function buildPassTargets(
  scene: TutorialScene,
  players: Record<string, PlayerMeta>,
): { id: string; path: string[] }[] {
  if (!scene.passFrom || !scene.passToIds?.length) return [];
  const fromTile = scene.pos[scene.passFrom];
  if (!fromTile) return [];
  const out: { id: string; path: string[] }[] = [];
  for (const id of scene.passToIds) {
    const toTile = scene.pos[id];
    if (!toTile) continue;
    const paths = passPaths(fromTile, toTile, false, false);
    if (paths[0]) {
      out.push({ id, path: paths[0] });
    } else if (players[id]) {
      out.push({ id, path: [fromTile, toTile] });
    }
  }
  return out;
}

function classicMoves(pos: Record<string, string>, range: number, trophies: Record<string, number>) {
  return getLegalMoves('me', range, CLASSIC_PLAYERS, ['me', 'cpu'], pos, trophies, {}, false, false);
}

function soccerMoves(pos: Record<string, string>, range: number, goalOpen = false) {
  const trophies = { me: goalOpen ? 3 : 0, ally: 0, opp: 0, opp2: 0 };
  return getLegalMoves('me', range, SOCCER_PLAYERS, ['me', 'ally', 'opp', 'opp2'], pos, trophies, {}, false, false);
}

export const TUT_CARDS = {
  atk7: { id: -201, t: 'atk' as const, r: 7 },
  atk10: { id: -202, t: 'atk' as const, r: 10 },
  atk11: { id: -203, t: 'atk' as const, r: 11 },
  atk13: { id: -214, t: 'atk' as const, r: 13 },
  def6: { id: -204, t: 'def' as const, r: 6 },
  def7: { id: -215, t: 'def' as const, r: 7 },
  def8: { id: -205, t: 'def' as const, r: 8 },
  def9: { id: -206, t: 'def' as const, r: 9 },
  def10: { id: -216, t: 'def' as const, r: 10 },
  def12: { id: -207, t: 'def' as const, r: 12 },
  mid11: { id: -208, t: 'mid' as const, r: 11 },
  mid12: { id: -217, t: 'mid' as const, r: 12 },
  en1: { id: -209, t: 'en' as const, r: 1 },
  en3: { id: -218, t: 'en' as const, r: 3 },
  en4: { id: -210, t: 'en' as const, r: 4 },
  run: { id: -211, t: 'run' as const, r: 0 },
  yel: { id: -212, t: 'yel' as const, r: 0 },
  red: { id: -213, t: 'red' as const, r: 0 },
};

const C = TUT_CARDS;

const coinDock = (outcome: CoinOutcome, spinKey: number): DockView => ({
  kind: 'coin',
  outcome,
  spinKey,
});

const dimAll = (cards: Card[], activeIds: number[] = []): TutorialCardSlot[] =>
  cards.map((card) => ({ card, dimmed: !activeIds.includes(card.id) }));

const plain = (cards: Card[]): TutorialCardSlot[] => cards.map((card) => ({ card }));

/* -------------------------------------------------------------------------- */
/* PART 1 — CLASSIC 1v1 (5 parts, exact order, calm pace, no Ace yet)         */
/* -------------------------------------------------------------------------- */

const cH1 = [C.atk10, C.def12, C.en4, C.atk11, C.run];
const cH2 = [C.atk10, C.def12, C.en4, C.atk11, C.en3];
const cH3 = [C.def12, C.en4, C.atk11, C.en3, C.run];
const cH4 = [C.atk11, C.en3, C.def9, C.atk7, C.run];
const cH5 = [C.def9, C.atk7, C.atk10, C.def8, C.run];

export const CLASSIC_GUIDED_STEPS: GuidedStep[] = [
  // 1. MOVING
  {
    id: 'c-flip1',
    scene: {
      section: '1. Moving',
      pos: { me: '3,10', cpu: '3,2' },
      trophies: { me: 0, cpu: 0 },
      prompt: 'Flip the coin to start your turn.',
      dimHand: true,
      dock: {
        kind: 'message',
        big: 'Your turn',
        buttons: [{ label: 'Flip coin', value: 'f' }],
      },
      hand: dimAll(cH1),
    },
    target: { kind: 'dock-btn', value: 'f', tip: 'Flip coin' },
    onTap: () => [
      {
        durationMs: 780,
        scene: {
          section: '1. Moving',
          pos: { me: '3,10', cpu: '3,2' },
          trophies: { me: 0, cpu: 0 },
          prompt: 'Flipping the coin…',
          dimHand: true,
          dock: coinDock('RUN', 1),
          hand: dimAll(cH1),
        },
      },
    ],
  },
  {
    id: 'c-move1',
    scene: {
      section: '1. Moving',
      pos: { me: '3,10', cpu: '3,2' },
      trophies: { me: 0, cpu: 0 },
      prompt: 'You flipped Run. Tap the highlighted tile to move 1 step.',
      dimHand: true,
      legalMoves: classicMoves({ me: '3,10', cpu: '3,2' }, 1, { me: 0, cpu: 0 }),
      dock: { kind: 'message', big: 'RUN!', tone: 'run' },
      hand: dimAll(cH1),
    },
    target: { kind: 'tile', tileKey: '3,8', tip: 'Move 1' },
    onTap: () => [
      {
        durationMs: 360,
        scene: {
          section: '1. Moving',
          pos: { me: '3,8', cpu: '3,2' },
          trophies: { me: 0, cpu: 0 },
          prompt: 'You moved 1 tile forward. Now try a Run card.',
          dimHand: true,
          dock: { kind: 'message', big: 'Moved 1 tile', tone: 'run' },
          hand: dimAll(cH1),
        },
      },
    ],
  },
  {
    id: 'c-run-card',
    scene: {
      section: '1. Moving',
      pos: { me: '3,8', cpu: '3,2' },
      trophies: { me: 0, cpu: 0 },
      prompt: 'A Run card lets you move 1 or 2 tiles and refills your hand to 5.',
      dock: { kind: 'message', big: 'Play Run', tone: 'run' },
      hand: [
        { card: C.atk10, dimmed: true },
        { card: C.def12, dimmed: true },
        { card: C.en4, dimmed: true },
        { card: C.atk11, dimmed: true },
        { card: C.run, runReady: true, pop: true },
      ],
    },
    target: { kind: 'card', cardId: C.run.id, tip: 'Tap Run' },
  },
  {
    id: 'c-run-move',
    scene: {
      section: '1. Moving',
      pos: { me: '3,8', cpu: '3,2' },
      trophies: { me: 0, cpu: 0 },
      prompt: 'Tap 2 tiles ahead to dash forward.',
      legalMoves: classicMoves({ me: '3,8', cpu: '3,2' }, 2, { me: 0, cpu: 0 }),
      dock: { kind: 'message', big: 'Dash 2 tiles', tone: 'run' },
      hand: [
        { card: C.atk10, dimmed: true },
        { card: C.def12, dimmed: true },
        { card: C.en4, dimmed: true },
        { card: C.atk11, dimmed: true },
        { card: C.run, selected: true },
      ],
    },
    target: { kind: 'tile', tileKey: '3,4', tip: 'Dash here' },
    onTap: () => [
      {
        durationMs: 380,
        scene: {
          section: '1. Moving',
          pos: { me: '3,4', cpu: '3,2' },
          trophies: { me: 0, cpu: 0 },
          prompt: 'Run moved you 2 tiles and drew Energy 3 to keep 5 cards.',
          dock: { kind: 'message', big: 'Refilled to 5', tone: 'run' },
          hand: plain(cH2),
        },
      },
    ],
  },

  // 2. CARDS
  {
    id: 'c-flip-card',
    scene: {
      section: '2. Cards',
      pos: { me: '3,4', cpu: '3,2' },
      trophies: { me: 0, cpu: 0 },
      prompt: 'Flip again to see how drawing cards works.',
      dimHand: true,
      dock: {
        kind: 'message',
        big: 'Flip again',
        buttons: [{ label: 'Flip coin', value: 'f' }],
      },
      hand: dimAll(cH2),
    },
    target: { kind: 'dock-btn', value: 'f', tip: 'Flip coin' },
    onTap: () => [
      {
        durationMs: 780,
        scene: {
          section: '2. Cards',
          pos: { me: '3,4', cpu: '3,2' },
          trophies: { me: 0, cpu: 0 },
          prompt: 'Flipping the coin…',
          dimHand: true,
          dock: coinDock('CARD', 2),
          hand: dimAll(cH2),
        },
      },
    ],
  },
  {
    id: 'c-discard',
    scene: {
      section: '2. Cards',
      pos: { me: '3,4', cpu: '3,2' },
      trophies: { me: 0, cpu: 0 },
      prompt: 'Card drew a 6. Tap it to discard and keep your best 5.',
      dock: { kind: 'message', big: 'CARD!', tone: 'card' },
      hand: [
        { card: C.atk10, dimmed: true },
        { card: C.def12, dimmed: true },
        { card: C.en4, dimmed: true },
        { card: C.atk11, dimmed: true },
        { card: C.en3, dimmed: true },
        { card: C.def6, pop: true, badge: 'NEW' },
      ],
    },
    target: { kind: 'card', cardId: C.def6.id, tip: 'Discard 6' },
    onTap: () => [
      {
        durationMs: 360,
        scene: {
          section: '2. Cards',
          pos: { me: '3,4', cpu: '3,2' },
          trophies: { me: 0, cpu: 0 },
          prompt: 'You discarded 6. Now you are ready for your first Challenge.',
          dock: { kind: 'message', big: 'Kept best 5', tone: 'card' },
          hand: plain(cH2),
        },
      },
    ],
  },

  // 3. CHALLENGE #1 (Simple Attack vs Defense + card values)
  {
    id: 'c-values',
    scene: {
      section: '3. Challenge',
      pos: { me: '3,4', cpu: '3,2' },
      trophies: { me: 0, cpu: 0 },
      prompt: 'Card values: A = 1 (alone), J = 11, Q = 12, K = 13.',
      dock: { kind: 'message', big: 'Card values', tone: 'ch' },
      hand: [
        { card: C.atk10 },
        { card: C.def12, badge: '12' },
        { card: C.en4, dimmed: true },
        { card: C.atk11, badge: '11' },
        { card: C.en3, dimmed: true },
      ],
    },
    target: { kind: 'continue', label: 'Got it' },
  },
  {
    id: 'c-flip-ch1',
    scene: {
      section: '3. Challenge',
      pos: { me: '3,4', cpu: '3,2' },
      trophies: { me: 0, cpu: 0 },
      prompt: 'Flip to try to move onto Rival and start a Challenge.',
      dimHand: true,
      dock: {
        kind: 'message',
        big: 'Flip to attack',
        buttons: [{ label: 'Flip coin', value: 'f' }],
      },
      hand: dimAll(cH2),
    },
    target: { kind: 'dock-btn', value: 'f', tip: 'Flip coin' },
    onTap: () => [
      {
        durationMs: 740,
        scene: {
          section: '3. Challenge',
          pos: { me: '3,4', cpu: '3,2' },
          trophies: { me: 0, cpu: 0 },
          prompt: 'Flipping the coin…',
          dimHand: true,
          dock: coinDock('RUN', 3),
          hand: dimAll(cH2),
        },
      },
    ],
  },
  {
    id: 'c-ch1',
    scene: {
      section: '3. Challenge',
      pos: { me: '3,4', cpu: '3,2' },
      trophies: { me: 0, cpu: 0 },
      prompt: 'Tap Rival to start a Challenge.',
      dimHand: true,
      legalMoves: classicMoves({ me: '3,4', cpu: '3,2' }, 1, { me: 0, cpu: 0 }),
      dock: { kind: 'message', big: 'Challenge!', tone: 'ch' },
      hand: dimAll(cH2),
    },
    target: { kind: 'tile', tileKey: '3,2', tip: 'Challenge!' },
  },
  {
    id: 'c-ch1-atk',
    scene: {
      section: '3. Challenge',
      pos: { me: '3,2', cpu: '3,2' },
      trophies: { me: 0, cpu: 0 },
      prompt: 'You moved onto Rival, so you Attack. Tap Attack 10.',
      dock: { kind: 'message', big: 'You Attack', tone: 'ch' },
      hand: [
        { card: C.atk10, pop: true },
        { card: C.def12, dimmed: true },
        { card: C.en4, dimmed: true },
        { card: C.atk11, dimmed: true },
        { card: C.en3, dimmed: true },
      ],
    },
    target: { kind: 'card', cardId: C.atk10.id, tip: 'Tap Attack 10' },
  },
  {
    id: 'c-ch1-play',
    scene: {
      section: '3. Challenge',
      pos: { me: '3,2', cpu: '3,2' },
      trophies: { me: 0, cpu: 0 },
      prompt: 'Tap Play to reveal both cards.',
      dock: {
        kind: 'message',
        big: 'Attack: 10',
        tone: 'ch',
        buttons: [{ label: 'Play', value: 'play' }],
      },
      hand: [
        { card: C.atk10, selected: true },
        { card: C.def12, dimmed: true },
        { card: C.en4, dimmed: true },
        { card: C.atk11, dimmed: true },
        { card: C.en3, dimmed: true },
      ],
    },
    target: { kind: 'dock-btn', value: 'play', tip: 'Tap Play' },
  },
  {
    id: 'c-ch1-reveal',
    scene: {
      section: '3. Challenge',
      pos: { me: '3,2', cpu: '3,2' },
      trophies: { me: 0, cpu: 0 },
      prompt: "Your 10 beat their 8. That's 1 trophy!",
      dock: {
        kind: 'reveal',
        title: 'You win 10 to 8!',
        oppName: 'Rival',
        oppCards: [C.def8],
        oppTotal: 8,
        myCards: [C.atk10],
        myTotal: 10,
      },
      hand: dimAll(cH2),
    },
    target: { kind: 'continue', label: 'Next' },
    onTap: () => [
      {
        durationMs: 420,
        scene: {
          section: '4. Stronger cards',
          pos: { me: '3,2', cpu: '0,1' },
          trophies: { me: 1, cpu: 0 },
          prompt: 'Trophies show inside your name pill. Losers return to a corner.',
          dimHand: true,
          dock: { kind: 'message', big: '1 Trophy!', tone: 'run' },
          hand: dimAll(cH3),
        },
      },
    ],
  },
  {
    id: 'c-flip3',
    scene: {
      section: '4. Stronger cards',
      pos: { me: '3,2', cpu: '0,1' },
      trophies: { me: 1, cpu: 0 },
      prompt: 'Flip again to keep moving.',
      dimHand: true,
      dock: {
        kind: 'message',
        big: 'Flip again',
        buttons: [{ label: 'Flip coin', value: 'f' }],
      },
      hand: dimAll(cH3),
    },
    target: { kind: 'dock-btn', value: 'f', tip: 'Flip coin' },
    onTap: () => [
      {
        durationMs: 740,
        scene: {
          section: '4. Stronger cards',
          pos: { me: '3,2', cpu: '1,2' },
          trophies: { me: 1, cpu: 0 },
          prompt: 'Flipping the coin…',
          dimHand: true,
          dock: coinDock('RUN', 4),
          hand: dimAll(cH3),
        },
      },
    ],
  },
  {
    id: 'c-move2',
    scene: {
      section: '4. Stronger cards',
      pos: { me: '3,2', cpu: '1,2' },
      trophies: { me: 1, cpu: 0 },
      prompt: 'Step left to get back into position.',
      dimHand: true,
      legalMoves: classicMoves({ me: '3,2', cpu: '1,2' }, 1, { me: 1, cpu: 0 }),
      dock: { kind: 'message', big: 'RUN!', tone: 'run' },
      hand: dimAll(cH3),
    },
    target: { kind: 'tile', tileKey: '2,3', tip: 'Step here' },
    onTap: () => [
      {
        durationMs: 650,
        scene: {
          section: '4. Stronger cards',
          pos: { me: '2,3', cpu: '1,2' },
          trophies: { me: 1, cpu: 0 },
          prompt: 'Now watch Rival take their turn…',
          dimHand: true,
          dock: { kind: 'message', big: 'Rival flips!', tone: 'ch' },
          hand: dimAll(cH3),
        },
      },
      {
        durationMs: 650,
        scene: {
          section: '4. Stronger cards',
          pos: { me: '2,3', cpu: '2,3' },
          trophies: { me: 1, cpu: 0 },
          prompt: 'Rival attacked you, so this time you must Defend.',
          dock: { kind: 'message', big: 'You Defend', tone: 'def' },
          hand: [
            { card: C.def12, pop: true, badge: '12' },
            { card: C.en4, dimmed: true },
            { card: C.atk11, dimmed: true },
            { card: C.en3, dimmed: true },
            { card: C.run, dimmed: true },
          ],
        },
      },
    ],
  },
  {
    id: 'c-pick-def',
    scene: {
      section: '4. Stronger cards',
      pos: { me: '2,3', cpu: '2,3' },
      trophies: { me: 1, cpu: 0 },
      prompt: 'Remember Q = 12. Tap Defense Q.',
      dock: { kind: 'message', big: 'Pick Defense', tone: 'def' },
      hand: [
        { card: C.def12, pop: true, badge: '12' },
        { card: C.en4, dimmed: true },
        { card: C.atk11, dimmed: true },
        { card: C.en3, dimmed: true },
        { card: C.run, dimmed: true },
      ],
    },
    target: { kind: 'card', cardId: C.def12.id, tip: 'Tap Def Q' },
  },
  {
    id: 'c-pick-en4',
    scene: {
      section: '4. Stronger cards',
      pos: { me: '2,3', cpu: '2,3' },
      trophies: { me: 1, cpu: 0 },
      prompt: 'Add an Energy card to boost your total. Tap Energy 4.',
      dock: { kind: 'message', big: 'Add Energy', tone: 'def' },
      hand: [
        { card: C.def12, selected: true, badge: '12' },
        { card: C.en4, pop: true, badge: '+4' },
        { card: C.atk11, dimmed: true },
        { card: C.en3, dimmed: true },
        { card: C.run, dimmed: true },
      ],
    },
    target: { kind: 'card', cardId: C.en4.id, tip: 'Add +4' },
  },
  {
    id: 'c-ch2-play',
    scene: {
      section: '4. Stronger cards',
      pos: { me: '2,3', cpu: '2,3' },
      trophies: { me: 1, cpu: 0 },
      prompt: 'Energy 4 adds +4 for 16 total. Tap Play.',
      dock: {
        kind: 'message',
        big: '12 + 4 = 16',
        tone: 'def',
        buttons: [{ label: 'Play', value: 'play' }],
      },
      hand: [
        { card: C.def12, selected: true, badge: '12' },
        { card: C.en4, selected: true, badge: '+4' },
        { card: C.atk11, dimmed: true },
        { card: C.en3, dimmed: true },
        { card: C.run, dimmed: true },
      ],
    },
    target: { kind: 'dock-btn', value: 'play', tip: 'Tap Play' },
  },
  {
    id: 'c-ch2-reveal',
    scene: {
      section: '4. Stronger cards',
      pos: { me: '2,3', cpu: '2,3' },
      trophies: { me: 1, cpu: 0 },
      prompt: "Your 16 beat their K (13). That's 2 trophies!",
      dock: {
        kind: 'reveal',
        title: 'You win 16 to 13!',
        oppName: 'Rival',
        oppCards: [C.atk13],
        oppTotal: 13,
        myCards: [C.def12, C.en4],
        myTotal: 16,
      },
      hand: dimAll(cH3),
    },
    target: { kind: 'continue', label: 'Next' },
    onTap: () => [
      {
        durationMs: 420,
        scene: {
          section: '5. Winning',
          pos: { me: '2,3', cpu: '6,1' },
          trophies: { me: 2, cpu: 0 },
          prompt: 'One more trophy unlocks the yellow goal. (Aces come next in Special cards!)',
          dimHand: true,
          dock: { kind: 'message', big: '2 Trophies!', tone: 'run' },
          hand: dimAll(cH4),
        },
      },
    ],
  },
  {
    id: 'c-flip4',
    scene: {
      section: '5. Winning',
      pos: { me: '2,3', cpu: '6,1' },
      trophies: { me: 2, cpu: 0 },
      prompt: 'Flip to move toward Rival.',
      dimHand: true,
      dock: {
        kind: 'message',
        big: 'Flip again',
        buttons: [{ label: 'Flip coin', value: 'f' }],
      },
      hand: dimAll(cH4),
    },
    target: { kind: 'dock-btn', value: 'f', tip: 'Flip coin' },
    onTap: () => [
      {
        durationMs: 740,
        scene: {
          section: '5. Winning',
          pos: { me: '2,3', cpu: '5,2' },
          trophies: { me: 2, cpu: 0 },
          prompt: 'Flipping the coin…',
          dimHand: true,
          dock: coinDock('RUN', 5),
          hand: dimAll(cH4),
        },
      },
    ],
  },
  {
    id: 'c-move3',
    scene: {
      section: '5. Winning',
      pos: { me: '2,3', cpu: '5,2' },
      trophies: { me: 2, cpu: 0 },
      prompt: 'Step closer to the center.',
      dimHand: true,
      legalMoves: classicMoves({ me: '2,3', cpu: '5,2' }, 1, { me: 2, cpu: 0 }),
      dock: { kind: 'message', big: 'RUN!', tone: 'run' },
      hand: dimAll(cH4),
    },
    target: { kind: 'tile', tileKey: '3,2', tip: 'Step here' },
    onTap: () => [
      {
        durationMs: 360,
        scene: {
          section: '5. Winning',
          pos: { me: '3,2', cpu: '5,2' },
          trophies: { me: 2, cpu: 0 },
          prompt: 'You stepped 1 tile closer.',
          dimHand: true,
          dock: { kind: 'message', big: 'Moved!', tone: 'run' },
          hand: dimAll(cH4),
        },
      },
    ],
  },
  {
    id: 'c-flip5',
    scene: {
      section: '5. Winning',
      pos: { me: '3,2', cpu: '5,2' },
      trophies: { me: 2, cpu: 0 },
      prompt: 'Flip again to line up your final Challenge.',
      dimHand: true,
      dock: {
        kind: 'message',
        big: 'Flip again',
        buttons: [{ label: 'Flip coin', value: 'f' }],
      },
      hand: dimAll(cH4),
    },
    target: { kind: 'dock-btn', value: 'f', tip: 'Flip coin' },
    onTap: () => [
      {
        durationMs: 740,
        scene: {
          section: '5. Winning',
          pos: { me: '3,2', cpu: '5,2' },
          trophies: { me: 2, cpu: 0 },
          prompt: 'Flipping the coin…',
          dimHand: true,
          dock: coinDock('RUN', 6),
          hand: dimAll(cH4),
        },
      },
    ],
  },
  {
    id: 'c-move4',
    scene: {
      section: '5. Winning',
      pos: { me: '3,2', cpu: '5,2' },
      trophies: { me: 2, cpu: 0 },
      prompt: 'Step right next to Rival.',
      dimHand: true,
      legalMoves: classicMoves({ me: '3,2', cpu: '5,2' }, 1, { me: 2, cpu: 0 }),
      dock: { kind: 'message', big: 'RUN!', tone: 'run' },
      hand: dimAll(cH4),
    },
    target: { kind: 'tile', tileKey: '4,3', tip: 'Step here' },
    onTap: () => [
      {
        durationMs: 360,
        scene: {
          section: '5. Winning',
          pos: { me: '4,3', cpu: '5,2' },
          trophies: { me: 2, cpu: 0 },
          prompt: 'You are right next to Rival.',
          dimHand: true,
          dock: { kind: 'message', big: 'In range!', tone: 'run' },
          hand: dimAll(cH4),
        },
      },
    ],
  },
  {
    id: 'c-flip6',
    scene: {
      section: '5. Winning',
      pos: { me: '4,3', cpu: '5,2' },
      trophies: { me: 2, cpu: 0 },
      prompt: 'Flip to attack for your 3rd trophy.',
      dimHand: true,
      dock: {
        kind: 'message',
        big: 'Flip to attack',
        buttons: [{ label: 'Flip coin', value: 'f' }],
      },
      hand: dimAll(cH4),
    },
    target: { kind: 'dock-btn', value: 'f', tip: 'Flip coin' },
    onTap: () => [
      {
        durationMs: 740,
        scene: {
          section: '5. Winning',
          pos: { me: '4,3', cpu: '5,2' },
          trophies: { me: 2, cpu: 0 },
          prompt: 'Flipping the coin…',
          dimHand: true,
          dock: coinDock('RUN', 7),
          hand: dimAll(cH4),
        },
      },
    ],
  },
  {
    id: 'c-ch3',
    scene: {
      section: '5. Winning',
      pos: { me: '4,3', cpu: '5,2' },
      trophies: { me: 2, cpu: 0 },
      prompt: 'Tap Rival to start your 3rd Challenge.',
      dimHand: true,
      legalMoves: classicMoves({ me: '4,3', cpu: '5,2' }, 1, { me: 2, cpu: 0 }),
      dock: { kind: 'message', big: 'Challenge 3!', tone: 'ch' },
      hand: dimAll(cH4),
    },
    target: { kind: 'tile', tileKey: '5,2', tip: 'Challenge!' },
  },
  {
    id: 'c-ch3-atk',
    scene: {
      section: '5. Winning',
      pos: { me: '5,2', cpu: '5,2' },
      trophies: { me: 2, cpu: 0 },
      prompt: 'J = 11. Tap Attack J.',
      dock: { kind: 'message', big: 'Pick Attack', tone: 'ch' },
      hand: [
        { card: C.atk11, pop: true, badge: '11' },
        { card: C.en3, dimmed: true },
        { card: C.def9, dimmed: true },
        { card: C.atk7, dimmed: true },
        { card: C.run, dimmed: true },
      ],
    },
    target: { kind: 'card', cardId: C.atk11.id, tip: 'Tap Attack J' },
  },
  {
    id: 'c-ch3-en',
    scene: {
      section: '5. Winning',
      pos: { me: '5,2', cpu: '5,2' },
      trophies: { me: 2, cpu: 0 },
      prompt: 'Boost it with Energy 3 (+3 = 14).',
      dock: { kind: 'message', big: 'Add Energy', tone: 'ch' },
      hand: [
        { card: C.atk11, selected: true, badge: '11' },
        { card: C.en3, pop: true, badge: '+3' },
        { card: C.def9, dimmed: true },
        { card: C.atk7, dimmed: true },
        { card: C.run, dimmed: true },
      ],
    },
    target: { kind: 'card', cardId: C.en3.id, tip: 'Add +3' },
  },
  {
    id: 'c-ch3-play',
    scene: {
      section: '5. Winning',
      pos: { me: '5,2', cpu: '5,2' },
      trophies: { me: 2, cpu: 0 },
      prompt: 'Tap Play to lock in 14.',
      dock: {
        kind: 'message',
        big: '11 + 3 = 14',
        tone: 'ch',
        buttons: [{ label: 'Play', value: 'play' }],
      },
      hand: [
        { card: C.atk11, selected: true, badge: '11' },
        { card: C.en3, selected: true, badge: '+3' },
        { card: C.def9, dimmed: true },
        { card: C.atk7, dimmed: true },
        { card: C.run, dimmed: true },
      ],
    },
    target: { kind: 'dock-btn', value: 'play', tip: 'Tap Play' },
  },
  {
    id: 'c-ch3-reveal',
    scene: {
      section: '5. Winning',
      pos: { me: '5,2', cpu: '5,2' },
      trophies: { me: 2, cpu: 0 },
      prompt: "Your 14 beat their 10. That's 3 trophies!",
      dock: {
        kind: 'reveal',
        title: 'You win 14 to 10!',
        oppName: 'Rival',
        oppCards: [C.def10],
        oppTotal: 10,
        myCards: [C.atk11, C.en3],
        myTotal: 14,
      },
      hand: dimAll(cH4),
    },
    target: { kind: 'continue', label: 'Next' },
    onTap: () => [
      {
        durationMs: 450,
        scene: {
          section: '5. Winning',
          pos: { me: '5,2', cpu: '0,1' },
          trophies: { me: 3, cpu: 0 },
          prompt: 'Rainbow ring unlocked!',
          dock: { kind: 'message', big: '3 Trophies!', tone: 'yel' },
          hand: plain(cH5),
        },
      },
    ],
  },
  {
    id: 'c-goal-recap',
    scene: {
      section: '5. Winning',
      pos: { me: '5,2', cpu: '0,1' },
      trophies: { me: 3, cpu: 0 },
      prompt: 'Your rainbow ring means the yellow goal is open. Play Run to reach it!',
      dock: { kind: 'message', big: 'Goal unlocked!', tone: 'yel' },
      hand: [
        { card: C.def9, dimmed: true },
        { card: C.atk7, dimmed: true },
        { card: C.atk10, dimmed: true },
        { card: C.def8, dimmed: true },
        { card: C.run, runReady: true, pop: true },
      ],
    },
    target: { kind: 'card', cardId: C.run.id, tip: 'Tap Run' },
  },
  {
    id: 'c-goal',
    scene: {
      section: '5. Winning',
      pos: { me: '5,2', cpu: '0,1' },
      trophies: { me: 3, cpu: 0 },
      prompt: 'Tap the yellow goal tile to win!',
      legalMoves: classicMoves({ me: '5,2', cpu: '0,1' }, 2, { me: 3, cpu: 0 }),
      dock: { kind: 'message', big: 'Score to win!', tone: 'yel' },
      hand: [
        { card: C.def9, dimmed: true },
        { card: C.atk7, dimmed: true },
        { card: C.atk10, dimmed: true },
        { card: C.def8, dimmed: true },
        { card: C.run, selected: true },
      ],
    },
    target: { kind: 'tile', tileKey: '3,0', tip: 'Score!' },
    onTap: () => [
      {
        durationMs: 700,
        scene: {
          section: '5. Winning',
          pos: { me: '3,0', cpu: '0,1' },
          trophies: { me: 3, cpu: 0 },
          confetti: true,
          prompt: 'You reached the yellow goal with 3 trophies. You win!',
          dock: { kind: 'message', big: 'You win!', tone: 'run' },
          hand: plain(cH5),
        },
      },
    ],
  },
];

/* -------------------------------------------------------------------------- */
/* PART 2 — SPECIAL CARDS (Ace doubling, Yellow, Midfielder, Red)             */
/* -------------------------------------------------------------------------- */

const spH1 = [C.atk10, C.en1, C.yel, C.mid12, C.red];
const spH2 = [C.atk11, C.yel, C.mid12, C.red, C.run];
const spH3 = [C.mid12, C.red, C.run, C.def9, C.atk7];
const spH4 = [C.red, C.run, C.def9, C.atk7, C.en4];
const spHFresh = [C.atk10, C.def9, C.mid11, C.en4, C.run];

export const SPECIAL_GUIDED_STEPS: GuidedStep[] = [
  // 1. ACE (DOUBLING)
  {
    id: 'sp-ace-flip',
    scene: {
      section: '1. Ace (×2)',
      pos: { me: '3,6', cpu: '3,4' },
      trophies: { me: 0, cpu: 0 },
      prompt: 'Flip to challenge Rival and try an Ace.',
      dimHand: true,
      dock: {
        kind: 'message',
        big: 'Flip to attack',
        buttons: [{ label: 'Flip coin', value: 'f' }],
      },
      hand: dimAll(spH1),
    },
    target: { kind: 'dock-btn', value: 'f', tip: 'Flip coin' },
    onTap: () => [
      {
        durationMs: 740,
        scene: {
          section: '1. Ace (×2)',
          pos: { me: '3,6', cpu: '3,4' },
          trophies: { me: 0, cpu: 0 },
          prompt: 'Flipping the coin…',
          dimHand: true,
          dock: coinDock('RUN', 1),
          hand: dimAll(spH1),
        },
      },
    ],
  },
  {
    id: 'sp-ace-move',
    scene: {
      section: '1. Ace (×2)',
      pos: { me: '3,6', cpu: '3,4' },
      trophies: { me: 0, cpu: 0 },
      prompt: 'Tap Rival to start a Challenge.',
      dimHand: true,
      legalMoves: classicMoves({ me: '3,6', cpu: '3,4' }, 1, { me: 0, cpu: 0 }),
      dock: { kind: 'message', big: 'Challenge!', tone: 'ch' },
      hand: dimAll(spH1),
    },
    target: { kind: 'tile', tileKey: '3,4', tip: 'Challenge!' },
  },
  {
    id: 'sp-ace-atk',
    scene: {
      section: '1. Ace (×2)',
      pos: { me: '3,4', cpu: '3,4' },
      trophies: { me: 0, cpu: 0 },
      prompt: 'First pick Attack 10.',
      dock: { kind: 'message', big: 'Pick Attack', tone: 'ch' },
      hand: [
        { card: C.atk10, pop: true },
        { card: C.en1, dimmed: true },
        { card: C.yel, dimmed: true },
        { card: C.mid12, dimmed: true },
        { card: C.red, dimmed: true },
      ],
    },
    target: { kind: 'card', cardId: C.atk10.id, tip: 'Tap Attack 10' },
  },
  {
    id: 'sp-ace-pick',
    scene: {
      section: '1. Ace (×2)',
      pos: { me: '3,4', cpu: '3,4' },
      trophies: { me: 0, cpu: 0 },
      prompt: 'Alone, A = 1. Paired with another card, any Ace doubles it!',
      dock: { kind: 'message', big: 'Add Ace (×2)', tone: 'ch' },
      hand: [
        { card: C.atk10, selected: true },
        { card: C.en1, pop: true, badge: '×2' },
        { card: C.yel, dimmed: true },
        { card: C.mid12, dimmed: true },
        { card: C.red, dimmed: true },
      ],
    },
    target: { kind: 'card', cardId: C.en1.id, tip: 'Double to 20' },
  },
  {
    id: 'sp-ace-play',
    scene: {
      section: '1. Ace (×2)',
      pos: { me: '3,4', cpu: '3,4' },
      trophies: { me: 0, cpu: 0 },
      prompt: 'Tap Play to reveal 10 × 2 = 20.',
      dock: {
        kind: 'message',
        big: '10 × 2 = 20',
        tone: 'ch',
        buttons: [{ label: 'Play', value: 'play' }],
      },
      hand: [
        { card: C.atk10, selected: true },
        { card: C.en1, selected: true, badge: '×2' },
        { card: C.yel, dimmed: true },
        { card: C.mid12, dimmed: true },
        { card: C.red, dimmed: true },
      ],
    },
    target: { kind: 'dock-btn', value: 'play', tip: 'Tap Play' },
  },
  {
    id: 'sp-ace-reveal',
    scene: {
      section: '1. Ace (×2)',
      pos: { me: '3,4', cpu: '3,4' },
      trophies: { me: 0, cpu: 0 },
      prompt: 'Your 20 beat their 16. Any Ace doubles its partner (two Aces = 2).',
      dock: {
        kind: 'reveal',
        title: 'You win 20 to 16!',
        oppName: 'Rival',
        oppCards: [C.def12, C.en4],
        oppTotal: 16,
        myCards: [C.atk10, C.en1],
        myTotal: 20,
      },
      hand: dimAll(spH1),
    },
    target: { kind: 'continue', label: 'Next' },
    onTap: () => [
      {
        durationMs: 420,
        scene: {
          section: '2. Yellow card',
          pos: { me: '3,4', cpu: '0,1' },
          trophies: { me: 1, cpu: 0 },
          prompt: 'Next up: the Yellow card.',
          dock: { kind: 'message', big: '1 Trophy!', tone: 'run' },
          hand: plain(spH2),
        },
      },
    ],
  },

  // 2. YELLOW CARD (Role swap)
  {
    id: 'sp-yel-flip',
    scene: {
      section: '2. Yellow card',
      pos: { me: '3,4', cpu: '0,1' },
      trophies: { me: 1, cpu: 0 },
      prompt: 'Flip and step closer to see Yellow in action.',
      dimHand: true,
      dock: {
        kind: 'message',
        big: 'Flip coin',
        buttons: [{ label: 'Flip coin', value: 'f' }],
      },
      hand: dimAll(spH2),
    },
    target: { kind: 'dock-btn', value: 'f', tip: 'Flip coin' },
    onTap: () => [
      {
        durationMs: 740,
        scene: {
          section: '2. Yellow card',
          pos: { me: '3,4', cpu: '1,2' },
          trophies: { me: 1, cpu: 0 },
          prompt: 'Flipping the coin…',
          dimHand: true,
          dock: coinDock('RUN', 2),
          hand: dimAll(spH2),
        },
      },
    ],
  },
  {
    id: 'sp-yel-step',
    scene: {
      section: '2. Yellow card',
      pos: { me: '3,4', cpu: '1,2' },
      trophies: { me: 1, cpu: 0 },
      prompt: 'Step left to tile 2,3.',
      dimHand: true,
      legalMoves: classicMoves({ me: '3,4', cpu: '1,2' }, 1, { me: 1, cpu: 0 }),
      dock: { kind: 'message', big: 'RUN!', tone: 'run' },
      hand: dimAll(spH2),
    },
    target: { kind: 'tile', tileKey: '2,3', tip: 'Step here' },
    onTap: () => [
      {
        durationMs: 650,
        scene: {
          section: '2. Yellow card',
          pos: { me: '2,3', cpu: '2,3' },
          trophies: { me: 1, cpu: 0 },
          prompt: 'Rival attacked you!',
          dimHand: true,
          dock: { kind: 'message', big: 'Under attack!', tone: 'ch' },
          hand: dimAll(spH2),
        },
      },
    ],
  },
  {
    id: 'sp-yel-play',
    scene: {
      section: '2. Yellow card',
      pos: { me: '2,3', cpu: '2,3' },
      trophies: { me: 1, cpu: 0 },
      prompt: 'Normally you must defend. Tap Yellow to swap roles instead!',
      dock: { kind: 'message', big: 'Swap roles', tone: 'yel' },
      hand: [
        { card: C.atk11, dimmed: true },
        { card: C.yel, pop: true, badge: 'SWAP' },
        { card: C.mid12, dimmed: true },
        { card: C.red, dimmed: true },
        { card: C.run, dimmed: true },
      ],
    },
    target: { kind: 'card', cardId: C.yel.id, tip: 'Tap Yellow' },
    onTap: () => [
      {
        durationMs: 420,
        scene: {
          section: '2. Yellow card',
          pos: { me: '2,3', cpu: '2,3' },
          trophies: { me: 1, cpu: 0 },
          prompt: 'Roles swapped! Now you attack and Rival defends.',
          dock: { kind: 'message', big: 'Swapped!', tone: 'yel' },
          hand: dimAll(spH2, [C.atk11.id]),
        },
      },
    ],
  },
  {
    id: 'sp-yel-atk',
    scene: {
      section: '2. Yellow card',
      pos: { me: '2,3', cpu: '2,3' },
      trophies: { me: 1, cpu: 0 },
      prompt: 'Roles swapped! Now you Attack. Tap Attack J (11).',
      dock: { kind: 'message', big: 'You Attack', tone: 'ch' },
      hand: [
        { card: C.atk11, pop: true, badge: '11' },
        { card: C.yel, dimmed: true },
        { card: C.mid12, dimmed: true },
        { card: C.red, dimmed: true },
        { card: C.run, dimmed: true },
      ],
    },
    target: { kind: 'card', cardId: C.atk11.id, tip: 'Tap Attack J' },
  },
  {
    id: 'sp-yel-lock',
    scene: {
      section: '2. Yellow card',
      pos: { me: '2,3', cpu: '2,3' },
      trophies: { me: 1, cpu: 0 },
      prompt: 'Tap Play to reveal both cards.',
      dock: {
        kind: 'message',
        big: 'Attack: 11',
        tone: 'ch',
        buttons: [{ label: 'Play', value: 'play' }],
      },
      hand: [
        { card: C.atk11, selected: true, badge: '11' },
        { card: C.yel, dimmed: true },
        { card: C.mid12, dimmed: true },
        { card: C.red, dimmed: true },
        { card: C.run, dimmed: true },
      ],
    },
    target: { kind: 'dock-btn', value: 'play', tip: 'Tap Play' },
  },
  {
    id: 'sp-yel-reveal',
    scene: {
      section: '2. Yellow card',
      pos: { me: '2,3', cpu: '2,3' },
      trophies: { me: 1, cpu: 0 },
      prompt: 'Your 11 beat their 7 after Yellow flipped the roles.',
      dock: {
        kind: 'reveal',
        title: 'You win 11 to 7!',
        oppName: 'Rival',
        oppCards: [C.def7],
        oppTotal: 7,
        myCards: [C.atk11],
        myTotal: 11,
      },
      hand: dimAll(spH2),
    },
    target: { kind: 'continue', label: 'Next' },
    onTap: () => [
      {
        durationMs: 420,
        scene: {
          section: '3. Midfielder',
          pos: { me: '2,3', cpu: '6,1' },
          trophies: { me: 2, cpu: 0 },
          prompt: 'Next up: the Midfielder card.',
          dock: { kind: 'message', big: '2 Trophies!', tone: 'run' },
          hand: plain(spH3),
        },
      },
    ],
  },

  // 3. MIDFIELDER CARD (Attack OR Defense)
  {
    id: 'sp-mid-run',
    scene: {
      section: '3. Midfielder',
      pos: { me: '2,3', cpu: '6,1' },
      trophies: { me: 2, cpu: 0 },
      prompt: 'Play Run to reach Rival quickly.',
      dock: { kind: 'message', big: 'Play Run', tone: 'run' },
      hand: [
        { card: C.mid12, dimmed: true },
        { card: C.red, dimmed: true },
        { card: C.run, runReady: true, pop: true },
        { card: C.def9, dimmed: true },
        { card: C.atk7, dimmed: true },
      ],
    },
    target: { kind: 'card', cardId: C.run.id, tip: 'Tap Run' },
  },
  {
    id: 'sp-mid-dash',
    scene: {
      section: '3. Midfielder',
      pos: { me: '2,3', cpu: '6,1' },
      trophies: { me: 2, cpu: 0 },
      prompt: 'Dash 2 tiles right to line up with Rival.',
      legalMoves: classicMoves({ me: '2,3', cpu: '6,1' }, 2, { me: 2, cpu: 0 }),
      dock: { kind: 'message', big: 'Dash 2 tiles', tone: 'run' },
      hand: [
        { card: C.mid12, dimmed: true },
        { card: C.red, dimmed: true },
        { card: C.run, selected: true },
        { card: C.def9, dimmed: true },
        { card: C.atk7, dimmed: true },
      ],
    },
    target: { kind: 'tile', tileKey: '4,3', tip: 'Dash here' },
    onTap: () => [
      {
        durationMs: 420,
        scene: {
          section: '3. Midfielder',
          pos: { me: '4,3', cpu: '5,2' },
          trophies: { me: 2, cpu: 0 },
          prompt: 'Rival stepped next to you.',
          dock: { kind: 'message', big: 'In range!', tone: 'run' },
          hand: plain(spH3),
        },
      },
    ],
  },
  {
    id: 'sp-mid-flip',
    scene: {
      section: '3. Midfielder',
      pos: { me: '4,3', cpu: '5,2' },
      trophies: { me: 2, cpu: 0 },
      prompt: 'Flip to challenge Rival with a Midfielder.',
      dimHand: true,
      dock: {
        kind: 'message',
        big: 'Flip to attack',
        buttons: [{ label: 'Flip coin', value: 'f' }],
      },
      hand: dimAll(spH3),
    },
    target: { kind: 'dock-btn', value: 'f', tip: 'Flip coin' },
    onTap: () => [
      {
        durationMs: 740,
        scene: {
          section: '3. Midfielder',
          pos: { me: '4,3', cpu: '5,2' },
          trophies: { me: 2, cpu: 0 },
          prompt: 'Flipping the coin…',
          dimHand: true,
          dock: coinDock('RUN', 3),
          hand: dimAll(spH3),
        },
      },
    ],
  },
  {
    id: 'sp-mid-ch',
    scene: {
      section: '3. Midfielder',
      pos: { me: '4,3', cpu: '5,2' },
      trophies: { me: 2, cpu: 0 },
      prompt: 'Tap Rival to start a Challenge.',
      dimHand: true,
      legalMoves: classicMoves({ me: '4,3', cpu: '5,2' }, 1, { me: 2, cpu: 0 }),
      dock: { kind: 'message', big: 'Challenge!', tone: 'ch' },
      hand: dimAll(spH3),
    },
    target: { kind: 'tile', tileKey: '5,2', tip: 'Challenge!' },
  },
  {
    id: 'sp-mid-pick',
    scene: {
      section: '3. Midfielder',
      pos: { me: '5,2', cpu: '5,2' },
      trophies: { me: 2, cpu: 0 },
      prompt: 'Midfielder works as either Attack or Defense. Tap Midfielder Q (12).',
      dock: { kind: 'message', big: 'Pick Midfielder', tone: 'ch' },
      hand: [
        { card: C.mid12, pop: true, badge: 'ANY' },
        { card: C.red, dimmed: true },
        { card: C.run, dimmed: true },
        { card: C.def9, dimmed: true },
        { card: C.atk7, dimmed: true },
      ],
    },
    target: { kind: 'card', cardId: C.mid12.id, tip: 'Tap Mid Q' },
  },
  {
    id: 'sp-mid-lock',
    scene: {
      section: '3. Midfielder',
      pos: { me: '5,2', cpu: '5,2' },
      trophies: { me: 2, cpu: 0 },
      prompt: 'Tap Play to reveal your Midfielder Q.',
      dock: {
        kind: 'message',
        big: 'Midfielder: 12',
        tone: 'ch',
        buttons: [{ label: 'Play', value: 'play' }],
      },
      hand: [
        { card: C.mid12, selected: true, badge: 'ANY' },
        { card: C.red, dimmed: true },
        { card: C.run, dimmed: true },
        { card: C.def9, dimmed: true },
        { card: C.atk7, dimmed: true },
      ],
    },
    target: { kind: 'dock-btn', value: 'play', tip: 'Tap Play' },
  },
  {
    id: 'sp-mid-reveal',
    scene: {
      section: '3. Midfielder',
      pos: { me: '5,2', cpu: '5,2' },
      trophies: { me: 2, cpu: 0 },
      prompt: 'Midfielder Q (12) beat their 8. It fills whichever role you need.',
      dock: {
        kind: 'reveal',
        title: 'You win 12 to 8!',
        oppName: 'Rival',
        oppCards: [C.def8],
        oppTotal: 8,
        myCards: [C.mid12],
        myTotal: 12,
      },
      hand: dimAll(spH3),
    },
    target: { kind: 'continue', label: 'Next' },
    onTap: () => [
      {
        durationMs: 420,
        scene: {
          section: '4. Red card',
          pos: { me: '5,2', cpu: '0,1' },
          trophies: { me: 2, cpu: 0 },
          prompt: 'Last special card: the Red card.',
          dock: { kind: 'message', big: 'Red card next', tone: 'card' },
          hand: plain(spH4),
        },
      },
    ],
  },

  // 4. RED CARD (Kamikaze reset)
  {
    id: 'sp-red-run',
    scene: {
      section: '4. Red card',
      pos: { me: '5,2', cpu: '0,1' },
      trophies: { me: 2, cpu: 0 },
      prompt: 'Play Run to cross toward Rival.',
      dock: { kind: 'message', big: 'Play Run', tone: 'run' },
      hand: [
        { card: C.red, dimmed: true },
        { card: C.run, runReady: true, pop: true },
        { card: C.def9, dimmed: true },
        { card: C.atk7, dimmed: true },
        { card: C.en4, dimmed: true },
      ],
    },
    target: { kind: 'card', cardId: C.run.id, tip: 'Tap Run' },
  },
  {
    id: 'sp-red-dash',
    scene: {
      section: '4. Red card',
      pos: { me: '5,2', cpu: '0,1' },
      trophies: { me: 2, cpu: 0 },
      prompt: 'Dash 2 tiles to center.',
      legalMoves: classicMoves({ me: '5,2', cpu: '0,1' }, 2, { me: 2, cpu: 0 }),
      dock: { kind: 'message', big: 'Dash 2 tiles', tone: 'run' },
      hand: [
        { card: C.red, dimmed: true },
        { card: C.run, selected: true },
        { card: C.def9, dimmed: true },
        { card: C.atk7, dimmed: true },
        { card: C.en4, dimmed: true },
      ],
    },
    target: { kind: 'tile', tileKey: '3,2', tip: 'Dash here' },
    onTap: () => [
      {
        durationMs: 420,
        scene: {
          section: '4. Red card',
          pos: { me: '3,2', cpu: '1,2' },
          trophies: { me: 2, cpu: 0 },
          prompt: 'Rival stepped into range.',
          dock: { kind: 'message', big: 'In range!', tone: 'run' },
          hand: plain(spH4),
        },
      },
    ],
  },
  {
    id: 'sp-red-flip',
    scene: {
      section: '4. Red card',
      pos: { me: '3,2', cpu: '1,2' },
      trophies: { me: 2, cpu: 0 },
      prompt: 'Flip to start a Challenge and test Red.',
      dimHand: true,
      dock: {
        kind: 'message',
        big: 'Flip to attack',
        buttons: [{ label: 'Flip coin', value: 'f' }],
      },
      hand: dimAll(spH4),
    },
    target: { kind: 'dock-btn', value: 'f', tip: 'Flip coin' },
    onTap: () => [
      {
        durationMs: 740,
        scene: {
          section: '4. Red card',
          pos: { me: '3,2', cpu: '2,3' },
          trophies: { me: 2, cpu: 0 },
          prompt: 'Flipping the coin…',
          dimHand: true,
          dock: coinDock('RUN', 4),
          hand: dimAll(spH4),
        },
      },
    ],
  },
  {
    id: 'sp-red-ch',
    scene: {
      section: '4. Red card',
      pos: { me: '3,2', cpu: '2,3' },
      trophies: { me: 2, cpu: 0 },
      prompt: 'Tap Rival to start a Challenge.',
      dimHand: true,
      legalMoves: classicMoves({ me: '3,2', cpu: '2,3' }, 1, { me: 2, cpu: 0 }),
      dock: { kind: 'message', big: 'Challenge!', tone: 'ch' },
      hand: dimAll(spH4),
    },
    target: { kind: 'tile', tileKey: '2,3', tip: 'Challenge!' },
  },
  {
    id: 'sp-red-pick',
    scene: {
      section: '4. Red card',
      pos: { me: '2,3', cpu: '2,3' },
      trophies: { me: 2, cpu: 0 },
      prompt: 'Tap Red to clear both hands and reset both players.',
      dock: { kind: 'message', big: 'Play Red', tone: 'card' },
      hand: [
        { card: C.red, pop: true, badge: 'RESET' },
        { card: C.run, dimmed: true },
        { card: C.def9, dimmed: true },
        { card: C.atk7, dimmed: true },
        { card: C.en4, dimmed: true },
      ],
    },
    target: { kind: 'card', cardId: C.red.id, tip: 'Tap Red' },
    onTap: () => [
      {
        durationMs: 700,
        scene: {
          section: '4. Red card',
          pos: { me: '2,3', cpu: '2,3' },
          trophies: { me: 2, cpu: 0 },
          prompt: 'Both hands discarded!',
          dock: { kind: 'message', big: 'Kamikaze!', tone: 'card' },
          hand: [],
        },
      },
      {
        durationMs: 650,
        scene: {
          section: '4. Red card',
          pos: { me: '0,11', cpu: '0,1' },
          trophies: { me: 2, cpu: 0 },
          prompt: 'Red cleared both hands and reset both players with no trophy. (In Soccer, the ball drops loose!)',
          dock: { kind: 'message', big: 'Fresh 5 cards', tone: 'card' },
          hand: plain(spHFresh),
        },
      },
    ],
  },
];

/* -------------------------------------------------------------------------- */
/* SOCCER 2v2 — Big picture first, calm steps, straight pass, Red drop, goal  */
/* -------------------------------------------------------------------------- */

const sH1 = [C.atk11, C.def9, C.en4, C.mid11, C.run];
const sH2 = [C.atk11, C.def9, C.en4, C.mid11, C.red];
const sH3 = [C.atk11, C.def12, C.en4, C.mid11, C.run];
const sH4 = [C.def12, C.mid11, C.en3, C.yel, C.run];

export const SOCCER_GUIDED_STEPS: GuidedStep[] = [
  // 1. Move to center ball
  {
    id: 's-flip1',
    scene: {
      section: '1. Center ball',
      pos: { me: '0,11', ally: '6,11', opp: '0,1', opp2: '6,1' },
      ball: '3,6',
      soccerTrophies: { opp: 0, mine: 0 },
      prompt: 'The ball starts in the center. Flip to start moving.',
      dimHand: true,
      dock: {
        kind: 'message',
        big: 'Soccer 2v2',
        buttons: [{ label: 'Flip coin', value: 'f' }],
      },
      hand: dimAll(sH1),
    },
    target: { kind: 'dock-btn', value: 'f', tip: 'Flip coin' },
    onTap: () => [
      {
        durationMs: 780,
        scene: {
          section: '1. Center ball',
          pos: { me: '0,11', ally: '6,11', opp: '0,1', opp2: '6,1' },
          ball: '3,6',
          soccerTrophies: { opp: 0, mine: 0 },
          prompt: 'Flipping the coin…',
          dimHand: true,
          dock: coinDock('RUN', 1),
          hand: dimAll(sH1),
        },
      },
    ],
  },
  {
    id: 's-move1',
    scene: {
      section: '1. Center ball',
      pos: { me: '0,11', ally: '6,11', opp: '0,1', opp2: '6,1' },
      ball: '3,6',
      legalMoves: soccerMoves({ me: '0,11', ally: '6,11', opp: '0,1', opp2: '6,1' }, 1),
      soccerTrophies: { opp: 0, mine: 0 },
      prompt: 'Move 1 tile toward the ball.',
      dimHand: true,
      dock: { kind: 'message', big: 'RUN!', tone: 'run' },
      hand: dimAll(sH1),
    },
    target: { kind: 'tile', tileKey: '1,10', tip: 'Move here' },
    onTap: () => [
      {
        durationMs: 380,
        scene: {
          section: '1. Center ball',
          pos: { me: '1,10', ally: '5,10', opp: '1,2', opp2: '5,2' },
          ball: '3,6',
          soccerTrophies: { opp: 0, mine: 0 },
          prompt: 'Everyone moved closer to the ball.',
          dimHand: true,
          dock: { kind: 'message', big: 'Moving up!', tone: 'run' },
          hand: dimAll(sH1),
        },
      },
    ],
  },
  {
    id: 's-run-card',
    scene: {
      section: '1. Center ball',
      pos: { me: '1,10', ally: '5,10', opp: '1,2', opp2: '5,2' },
      ball: '3,6',
      soccerTrophies: { opp: 0, mine: 0 },
      prompt: 'Play Run to dash 2 tiles closer to the center.',
      dock: { kind: 'message', big: 'Play Run', tone: 'run' },
      hand: [
        { card: C.atk11, dimmed: true },
        { card: C.def9, dimmed: true },
        { card: C.en4, dimmed: true },
        { card: C.mid11, dimmed: true },
        { card: C.run, runReady: true, pop: true },
      ],
    },
    target: { kind: 'card', cardId: C.run.id, tip: 'Tap Run' },
  },
  {
    id: 's-run-move',
    scene: {
      section: '1. Center ball',
      pos: { me: '1,10', ally: '5,10', opp: '1,2', opp2: '5,2' },
      ball: '3,6',
      legalMoves: soccerMoves({ me: '1,10', ally: '5,10', opp: '1,2', opp2: '5,2' }, 2),
      soccerTrophies: { opp: 0, mine: 0 },
      prompt: 'Tap 2 tiles ahead to close in on the ball.',
      dock: { kind: 'message', big: 'Dash 2 tiles', tone: 'run' },
      hand: [
        { card: C.atk11, dimmed: true },
        { card: C.def9, dimmed: true },
        { card: C.en4, dimmed: true },
        { card: C.mid11, dimmed: true },
        { card: C.run, selected: true },
      ],
    },
    target: { kind: 'tile', tileKey: '3,8', tip: 'Dash here' },
    onTap: () => [
      {
        durationMs: 420,
        scene: {
          section: '1. Center ball',
          pos: { me: '3,8', ally: '5,8', opp: '2,3', opp2: '5,2' },
          ball: '3,6',
          soccerTrophies: { opp: 0, mine: 0 },
          prompt: 'Run moved you 2 tiles and refilled your hand with Red.',
          dock: { kind: 'message', big: 'Drew Red!', tone: 'run' },
          hand: plain(sH2),
        },
      },
    ],
  },
  {
    id: 's-flip-pickup',
    scene: {
      section: '1. Center ball',
      pos: { me: '3,8', ally: '5,8', opp: '2,3', opp2: '5,2' },
      ball: '3,6',
      soccerTrophies: { opp: 0, mine: 0 },
      prompt: 'Flip to step onto the ball and pick it up.',
      dimHand: true,
      dock: {
        kind: 'message',
        big: 'Flip coin',
        buttons: [{ label: 'Flip coin', value: 'f' }],
      },
      hand: dimAll(sH2),
    },
    target: { kind: 'dock-btn', value: 'f', tip: 'Flip coin' },
    onTap: () => [
      {
        durationMs: 740,
        scene: {
          section: '1. Center ball',
          pos: { me: '3,8', ally: '5,4', opp: '3,2', opp2: '5,2' },
          ball: '3,6',
          soccerTrophies: { opp: 0, mine: 0 },
          prompt: 'Flipping the coin…',
          dimHand: true,
          dock: coinDock('RUN', 2),
          hand: dimAll(sH2),
        },
      },
    ],
  },
  {
    id: 's-pickup',
    scene: {
      section: '1. Center ball',
      pos: { me: '3,8', ally: '5,4', opp: '3,2', opp2: '5,2' },
      ball: '3,6',
      legalMoves: soccerMoves({ me: '3,8', ally: '5,4', opp: '3,2', opp2: '5,2' }, 1),
      soccerTrophies: { opp: 0, mine: 0 },
      prompt: 'Only the ball carrier can score. Tap the ball to pick it up.',
      dimHand: true,
      dock: { kind: 'message', big: 'Grab the ball', tone: 'run' },
      hand: dimAll(sH2),
    },
    target: { kind: 'tile', tileKey: '3,6', tip: 'Grab ball' },
    onTap: () => [
      {
        durationMs: 380,
        scene: {
          section: '2. Passing',
          pos: { me: '3,6', ally: '5,4', opp: '3,2', opp2: '5,2' },
          ball: '3,6',
          soccerTrophies: { opp: 0, mine: 0 },
          prompt: 'You have the ball!',
          dimHand: true,
          dock: { kind: 'message', big: 'Got the ball!', tone: 'run' },
          hand: dimAll(sH2),
        },
      },
    ],
  },

  // 2. Straight-line passing
  {
    id: 's-pass',
    scene: {
      section: '2. Passing',
      pos: { me: '3,6', ally: '5,4', opp: '3,2', opp2: '5,2' },
      ball: '3,6',
      passFrom: 'me',
      passToIds: ['ally'],
      soccerTrophies: { opp: 0, mine: 0 },
      prompt: 'Tap your open teammate to pass in a straight line.',
      dimHand: true,
      dock: { kind: 'message', big: 'Pass to Mate', tone: 'run' },
      hand: dimAll(sH2),
    },
    target: { kind: 'pass', playerId: 'ally', tip: 'Pass' },
    onTap: () => [
      {
        durationMs: 650,
        scene: {
          section: '2. Passing',
          pos: { me: '3,6', ally: '5,4', opp: '3,2', opp2: '5,2' },
          ball: '5,4',
          soccerTrophies: { opp: 0, mine: 0 },
          prompt: 'Nice pass!',
          dimHand: true,
          dock: { kind: 'message', big: 'Nice pass!', tone: 'run' },
          hand: dimAll(sH2),
        },
      },
      {
        durationMs: 850,
        scene: {
          section: '2. Passing',
          pos: { me: '3,6', ally: '6,11', opp: '3,2', opp2: '5,4' },
          ball: '5,4',
          soccerTrophies: { opp: 0, mine: 0 },
          prompt: 'CPU 2 tackled your teammate.',
          dimHand: true,
          dock: { kind: 'message', big: 'Intercepted!', tone: 'card' },
          hand: dimAll(sH2),
        },
      },
      {
        durationMs: 750,
        scene: {
          section: '2. Passing',
          pos: { me: '3,6', ally: '6,11', opp: '3,2', opp2: '5,4' },
          ball: '3,2',
          soccerTrophies: { opp: 0, mine: 0 },
          prompt: 'CPU 2 passed straight to Rival.',
          dimHand: true,
          dock: { kind: 'message', big: 'Rival has it', tone: 'ch' },
          hand: dimAll(sH2),
        },
      },
      {
        durationMs: 650,
        scene: {
          section: '3. Red & Stealing',
          pos: { me: '3,6', ally: '6,11', opp: '3,4', opp2: '5,4' },
          ball: '3,4',
          soccerTrophies: { opp: 0, mine: 0 },
          prompt: 'Rival dribbled right in front of you.',
          dimHand: true,
          dock: { kind: 'message', big: 'Steal it back', tone: 'ch' },
          hand: dimAll(sH2),
        },
      },
    ],
  },
  {
    id: 's-pass-recap',
    scene: {
      section: '3. Red & Stealing',
      pos: { me: '3,6', ally: '6,11', opp: '3,4', opp2: '5,4' },
      ball: '3,4',
      soccerTrophies: { opp: 0, mine: 0 },
      prompt: 'Passing is free, as long as no opponent blocks the straight line.',
      dimHand: true,
      dock: { kind: 'message', big: 'Steal it back', tone: 'ch' },
      hand: dimAll(sH2),
    },
    target: { kind: 'continue', label: 'Next' },
  },

  // 3. Red card drops the ball loose, then tackle & steal!
  {
    id: 's-flip-red',
    scene: {
      section: '3. Red & Stealing',
      pos: { me: '3,6', ally: '6,11', opp: '3,4', opp2: '5,4' },
      ball: '3,4',
      soccerTrophies: { opp: 0, mine: 0 },
      prompt: 'Flip to tackle Rival on the tile ahead.',
      dimHand: true,
      dock: {
        kind: 'message',
        big: 'Flip to tackle',
        buttons: [{ label: 'Flip coin', value: 'f' }],
      },
      hand: dimAll(sH2),
    },
    target: { kind: 'dock-btn', value: 'f', tip: 'Flip coin' },
    onTap: () => [
      {
        durationMs: 740,
        scene: {
          section: '3. Red & Stealing',
          pos: { me: '3,6', ally: '6,11', opp: '3,4', opp2: '5,4' },
          ball: '3,4',
          soccerTrophies: { opp: 0, mine: 0 },
          prompt: 'Flipping the coin…',
          dimHand: true,
          dock: coinDock('RUN', 3),
          hand: dimAll(sH2),
        },
      },
    ],
  },
  {
    id: 's-red-ch',
    scene: {
      section: '3. Red & Stealing',
      pos: { me: '3,6', ally: '6,11', opp: '3,4', opp2: '5,4' },
      ball: '3,4',
      legalMoves: soccerMoves({ me: '3,6', ally: '6,11', opp: '3,4', opp2: '5,4' }, 1),
      soccerTrophies: { opp: 0, mine: 0 },
      prompt: 'Tap Rival to start a tackle.',
      dimHand: true,
      dock: { kind: 'message', big: 'Tackle!', tone: 'ch' },
      hand: dimAll(sH2),
    },
    target: { kind: 'tile', tileKey: '3,4', tip: 'Tackle!' },
  },
  {
    id: 's-red',
    scene: {
      section: '3. Red & Stealing',
      pos: { me: '3,4', ally: '6,11', opp: '3,4', opp2: '5,4' },
      ball: '3,4',
      soccerTrophies: { opp: 0, mine: 0 },
      prompt: 'Tap Red to clear both hands and drop the ball loose.',
      dock: { kind: 'message', big: 'Play Red', tone: 'card' },
      hand: [
        { card: C.atk11, dimmed: true },
        { card: C.def9, dimmed: true },
        { card: C.en4, dimmed: true },
        { card: C.mid11, dimmed: true },
        { card: C.red, pop: true, badge: 'DROP' },
      ],
    },
    target: { kind: 'card', cardId: C.red.id, tip: 'Tap Red' },
    onTap: () => [
      {
        durationMs: 700,
        scene: {
          section: '3. Red & Stealing',
          pos: { me: '3,4', ally: '6,11', opp: '3,4', opp2: '5,4' },
          ball: '3,4',
          soccerTrophies: { opp: 0, mine: 0 },
          prompt: 'Both hands discarded!',
          dock: { kind: 'message', big: 'Kamikaze!', tone: 'card' },
          hand: [],
        },
      },
      {
        durationMs: 650,
        scene: {
          section: '3. Red & Stealing',
          pos: { me: '0,11', ally: '6,11', opp: '0,1', opp2: '5,4' },
          ball: '3,4',
          soccerTrophies: { opp: 0, mine: 0 },
          prompt: 'Both players reset to corners. The ball dropped loose!',
          dock: { kind: 'message', big: 'Ball is loose!', tone: 'card' },
          hand: plain(sH3),
        },
      },
    ],
  },
  {
    id: 's-red-recap',
    scene: {
      section: '3. Red & Stealing',
      pos: { me: '0,11', ally: '6,11', opp: '0,1', opp2: '5,4' },
      ball: '3,4',
      soccerTrophies: { opp: 0, mine: 0 },
      prompt: 'Red dropped the ball loose on 3,4. Play Run to rush back.',
      dock: { kind: 'message', big: 'Ball is loose!', tone: 'card' },
      hand: [
        { card: C.atk11, dimmed: true },
        { card: C.def12, dimmed: true },
        { card: C.en4, dimmed: true },
        { card: C.mid11, dimmed: true },
        { card: C.run, runReady: true, pop: true },
      ],
    },
    target: { kind: 'card', cardId: C.run.id, tip: 'Tap Run' },
  },
  {
    id: 's-run-back1-move',
    scene: {
      section: '3. Red & Stealing',
      pos: { me: '0,11', ally: '6,11', opp: '0,1', opp2: '5,4' },
      ball: '3,4',
      legalMoves: soccerMoves({ me: '0,11', ally: '6,11', opp: '0,1', opp2: '5,4' }, 2),
      soccerTrophies: { opp: 0, mine: 0 },
      prompt: 'Dash 2 tiles toward the center.',
      dock: { kind: 'message', big: 'Dash 2 tiles', tone: 'run' },
      hand: [
        { card: C.atk11, dimmed: true },
        { card: C.def12, dimmed: true },
        { card: C.en4, dimmed: true },
        { card: C.mid11, dimmed: true },
        { card: C.run, selected: true },
      ],
    },
    target: { kind: 'tile', tileKey: '2,9', tip: 'Dash here' },
    onTap: () => [
      {
        durationMs: 420,
        scene: {
          section: '3. Red & Stealing',
          pos: { me: '2,9', ally: '6,11', opp: '0,1', opp2: '4,3' },
          ball: '3,4',
          soccerTrophies: { opp: 0, mine: 0 },
          prompt: 'CPU 2 moved toward the loose ball.',
          dock: { kind: 'message', big: 'Moved!', tone: 'run' },
          hand: plain(sH3),
        },
      },
    ],
  },
  {
    id: 's-run-back2',
    scene: {
      section: '3. Red & Stealing',
      pos: { me: '2,9', ally: '6,11', opp: '0,1', opp2: '4,3' },
      ball: '3,4',
      soccerTrophies: { opp: 0, mine: 0 },
      prompt: 'Play Run again to cut off CPU 2.',
      dock: { kind: 'message', big: 'Play Run', tone: 'run' },
      hand: [
        { card: C.atk11, dimmed: true },
        { card: C.def12, dimmed: true },
        { card: C.en4, dimmed: true },
        { card: C.mid11, dimmed: true },
        { card: C.run, runReady: true, pop: true },
      ],
    },
    target: { kind: 'card', cardId: C.run.id, tip: 'Tap Run' },
  },
  {
    id: 's-run-back2-move',
    scene: {
      section: '3. Red & Stealing',
      pos: { me: '2,9', ally: '6,11', opp: '0,1', opp2: '4,3' },
      ball: '3,4',
      legalMoves: soccerMoves({ me: '2,9', ally: '6,11', opp: '0,1', opp2: '4,3' }, 2),
      soccerTrophies: { opp: 0, mine: 0 },
      prompt: 'Dash 2 tiles to the center.',
      dock: { kind: 'message', big: 'Dash 2 tiles', tone: 'run' },
      hand: [
        { card: C.atk11, dimmed: true },
        { card: C.def12, dimmed: true },
        { card: C.en4, dimmed: true },
        { card: C.mid11, dimmed: true },
        { card: C.run, selected: true },
      ],
    },
    target: { kind: 'tile', tileKey: '3,6', tip: 'Dash here' },
    onTap: () => [
      {
        durationMs: 420,
        scene: {
          section: '3. Red & Stealing',
          pos: { me: '3,6', ally: '6,11', opp: '0,1', opp2: '3,4' },
          ball: '3,4',
          soccerTrophies: { opp: 0, mine: 0 },
          prompt: 'CPU 2 picked up the loose ball.',
          dock: { kind: 'message', big: 'CPU 2 has it', tone: 'run' },
          hand: plain(sH3),
        },
      },
    ],
  },
  {
    id: 's-flip-steal',
    scene: {
      section: '3. Red & Stealing',
      pos: { me: '3,6', ally: '6,11', opp: '0,1', opp2: '3,4' },
      ball: '3,4',
      soccerTrophies: { opp: 0, mine: 0 },
      prompt: 'Flip to tackle CPU 2 and steal the ball.',
      dimHand: true,
      dock: {
        kind: 'message',
        big: 'Flip to tackle',
        buttons: [{ label: 'Flip coin', value: 'f' }],
      },
      hand: dimAll(sH3),
    },
    target: { kind: 'dock-btn', value: 'f', tip: 'Flip coin' },
    onTap: () => [
      {
        durationMs: 740,
        scene: {
          section: '3. Red & Stealing',
          pos: { me: '3,6', ally: '6,11', opp: '0,1', opp2: '3,4' },
          ball: '3,4',
          soccerTrophies: { opp: 0, mine: 0 },
          prompt: 'Flipping the coin…',
          dimHand: true,
          dock: coinDock('RUN', 4),
          hand: dimAll(sH3),
        },
      },
    ],
  },
  {
    id: 's-steal',
    scene: {
      section: '3. Red & Stealing',
      pos: { me: '3,6', ally: '6,11', opp: '0,1', opp2: '3,4' },
      ball: '3,4',
      legalMoves: soccerMoves({ me: '3,6', ally: '6,11', opp: '0,1', opp2: '3,4' }, 1),
      soccerTrophies: { opp: 0, mine: 0 },
      prompt: 'Challenges steal the ball and give no trophy. Tap CPU 2.',
      dimHand: true,
      dock: { kind: 'message', big: 'Tackle!', tone: 'ch' },
      hand: dimAll(sH3),
    },
    target: { kind: 'tile', tileKey: '3,4', tip: 'Tackle!' },
  },
  {
    id: 's-steal-atk',
    scene: {
      section: '3. Red & Stealing',
      pos: { me: '3,4', ally: '6,11', opp: '0,1', opp2: '3,4' },
      ball: '3,4',
      soccerTrophies: { opp: 0, mine: 0 },
      prompt: 'Tap Attack J (11).',
      dock: { kind: 'message', big: 'Pick Attack', tone: 'ch' },
      hand: [
        { card: C.atk11, pop: true, badge: '11' },
        { card: C.def12, dimmed: true },
        { card: C.en4, dimmed: true },
        { card: C.mid11, dimmed: true },
        { card: C.run, dimmed: true },
      ],
    },
    target: { kind: 'card', cardId: C.atk11.id, tip: 'Tap Attack J' },
  },
  {
    id: 's-steal-en',
    scene: {
      section: '3. Red & Stealing',
      pos: { me: '3,4', ally: '6,11', opp: '0,1', opp2: '3,4' },
      ball: '3,4',
      soccerTrophies: { opp: 0, mine: 0 },
      prompt: 'Add Energy 4 (+4 = 15).',
      dock: { kind: 'message', big: 'Add Energy', tone: 'ch' },
      hand: [
        { card: C.atk11, selected: true, badge: '11' },
        { card: C.def12, dimmed: true },
        { card: C.en4, pop: true, badge: '+4' },
        { card: C.mid11, dimmed: true },
        { card: C.run, dimmed: true },
      ],
    },
    target: { kind: 'card', cardId: C.en4.id, tip: 'Add +4' },
  },
  {
    id: 's-steal-play',
    scene: {
      section: '3. Red & Stealing',
      pos: { me: '3,4', ally: '6,11', opp: '0,1', opp2: '3,4' },
      ball: '3,4',
      soccerTrophies: { opp: 0, mine: 0 },
      prompt: 'Tap Play to reveal your tackle.',
      dock: {
        kind: 'message',
        big: '11 + 4 = 15',
        tone: 'ch',
        buttons: [{ label: 'Play', value: 'play' }],
      },
      hand: [
        { card: C.atk11, selected: true, badge: '11' },
        { card: C.def12, dimmed: true },
        { card: C.en4, selected: true, badge: '+4' },
        { card: C.mid11, dimmed: true },
        { card: C.run, dimmed: true },
      ],
    },
    target: { kind: 'dock-btn', value: 'play', tip: 'Tap Play' },
  },
  {
    id: 's-steal-reveal',
    scene: {
      section: '3. Red & Stealing',
      pos: { me: '3,4', ally: '6,11', opp: '0,1', opp2: '3,4' },
      ball: '3,4',
      soccerTrophies: { opp: 0, mine: 0 },
      prompt: 'Your 15 beat their 10. You stole the ball (no trophy).',
      dock: {
        kind: 'reveal',
        title: 'Tackle won 15 to 10!',
        oppName: 'CPU 2',
        oppCards: [C.def6, C.en4],
        oppTotal: 10,
        myCards: [C.atk11, C.en4],
        myTotal: 15,
      },
      hand: dimAll(sH3),
    },
    target: { kind: 'continue', label: 'Next' },
    onTap: () => [
      {
        durationMs: 420,
        scene: {
          section: '4. Goal & Kickoff',
          pos: { me: '3,4', ally: '6,11', opp: '0,1', opp2: '6,1' },
          ball: '3,4',
          soccerTrophies: { opp: 0, mine: 0 },
          prompt: 'The path to goal is wide open!',
          dock: { kind: 'message', big: 'Ball stolen!', tone: 'run' },
          hand: plain(sH4),
        },
      },
    ],
  },

  // 4. Score & Kickoff Reset
  {
    id: 's-run-goal',
    scene: {
      section: '4. Goal & Kickoff',
      pos: { me: '3,4', ally: '6,11', opp: '0,1', opp2: '6,1' },
      ball: '3,4',
      soccerTrophies: { opp: 0, mine: 0 },
      prompt: 'Play Run to carry the ball into the yellow goal.',
      dock: { kind: 'message', big: 'Play Run', tone: 'yel' },
      hand: [
        { card: C.def12, dimmed: true },
        { card: C.mid11, dimmed: true },
        { card: C.en3, dimmed: true },
        { card: C.yel, dimmed: true },
        { card: C.run, runReady: true, pop: true },
      ],
    },
    target: { kind: 'card', cardId: C.run.id, tip: 'Tap Run' },
  },
  {
    id: 's-goal',
    scene: {
      section: '4. Goal & Kickoff',
      pos: { me: '3,4', ally: '6,11', opp: '0,1', opp2: '6,1' },
      ball: '3,4',
      legalMoves: soccerMoves({ me: '3,4', ally: '6,11', opp: '0,1', opp2: '6,1' }, 2, true),
      soccerTrophies: { opp: 0, mine: 0 },
      prompt: 'Tap the yellow goal to score for your team!',
      dock: { kind: 'message', big: 'Score goal!', tone: 'yel' },
      hand: [
        { card: C.def12, dimmed: true },
        { card: C.mid11, dimmed: true },
        { card: C.en3, dimmed: true },
        { card: C.yel, dimmed: true },
        { card: C.run, selected: true },
      ],
    },
    target: { kind: 'tile', tileKey: '3,0', tip: 'Score!' },
    onTap: () => [
      {
        durationMs: 700,
        scene: {
          section: '4. Goal & Kickoff',
          pos: { me: '3,0', ally: '6,11', opp: '0,1', opp2: '6,1' },
          ball: '3,0',
          soccerTrophies: { opp: 0, mine: 1 },
          confetti: true,
          prompt: 'Goal! Your team earned 1 goal. First team to 3 wins.',
          dock: { kind: 'message', big: 'Goal! 1 – 0', tone: 'run' },
          hand: plain(sH4),
        },
      },
    ],
  },
  {
    id: 's-kickoff',
    scene: {
      section: '4. Goal & Kickoff',
      pos: { me: '0,11', ally: '6,11', opp: '0,1', opp2: '6,1' },
      ball: '3,6',
      soccerTrophies: { opp: 0, mine: 1 },
      prompt: 'After every goal: corners reset, ball centers, and everyone gets 5 fresh cards.',
      dock: {
        kind: 'message',
        big: 'Kickoff reset',
        tone: 'run',
        buttons: [{ label: 'Finish', value: 'done' }],
      },
      hand: plain([C.atk10, C.def12, C.mid11, C.en4, C.run]),
    },
    target: { kind: 'dock-btn', value: 'done', tip: 'Finish' },
  },
];

export const GUIDED_TUTORIAL_STEPS: Record<TutorialMode, GuidedStep[]> = {
  classic: CLASSIC_GUIDED_STEPS,
  special: SPECIAL_GUIDED_STEPS,
  soccer: SOCCER_GUIDED_STEPS,
};
