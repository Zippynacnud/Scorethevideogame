import { hexDist, isOwnHalf, portalDist, targetGoal } from '../board.ts';
import { combos, firstOfType } from '../cards.ts';
import { pickRandom } from '../random.ts';
import type { Card, Difficulty, PlayerMeta, Role } from '../types.ts';

/** CPU personality per difficulty. `spd` scales think time, the rest are probabilities/weights. */
export const DIFFICULTY_CFG: Record<
  Difficulty,
  { spd: number; best: number; hit: number; near: number; thr: number; red: number; yel: number; run: number }
> = {
  easy: { spd: 1.5, best: 0.3, hit: 0.3, near: 0.5, thr: 0.5, red: 0.5, yel: 0.3, run: 0.6 },
  med: { spd: 1, best: 0.55, hit: 0.6, near: 0.7, thr: 1, red: 0.92, yel: 0.5, run: 1 },
  hard: { spd: 0.75, best: 0.85, hit: 0.8, near: 0.9, thr: 1, red: 1, yel: 0.8, run: 1.3 },
};

export function aiPickCombo(hand: Card[], role: Role, dif: Difficulty): { p: Card; e: Card | null; v: number } | null {
  const cs = combos(hand, role);
  if (!cs.length) return null;
  const best = DIFFICULTY_CFG[dif].best;
  return cs[Math.random() < best ? 0 : Math.min(cs.length - 1, 1 + Math.floor(Math.random() * 3))];
}

export function botReact(
  p: string,
  o: string,
  role: Record<string, Role>,
  hands: Record<string, Card[]>,
  trophies: Record<string, number>,
  players: Record<string, PlayerMeta>,
  dif: Difficulty
): 'y' | 'r' | 'n' {
  const hand = hands[p] || [];
  const y = firstOfType(hand, 'yel');
  const r = firstOfType(hand, 'red');
  if (!y && !r) return 'n';

  const d = DIFFICULTY_CFG[dif];
  const flipRole: Role = role[p] === 'atk' ? 'def' : 'atk';
  const cur = combos(hand, role[p]);
  const alt = combos(hand, flipRole);
  const cv = cur.length ? cur[0].v : -1;
  const av = alt.length ? alt[0].v : -1;

  if (r && trophies[o] >= 3 && players[o].team !== players[p].team && Math.random() < d.red) return 'r';
  if (y && cv < 0 && av >= 0) return 'y';
  if (r && cv < 0 && av < 0 && Math.random() < 0.9) return 'r';
  if (y && av >= 0 && av > cv + (dif === 'hard' ? 1 : 3) && Math.random() < d.yel) return 'y';
  if (r && cv >= 0 && cv <= 4 && Math.random() < 0.2) return 'r';
  return 'n';
}

export function cardScore(handHasThreat: boolean, x: Card): number {
  if (x.t === 'run') return 4;
  if (x.t === 'yel') return 5;
  if (x.t === 'red') return handHasThreat ? 9 : 3;
  return x.r / 13;
}

export function argmin<T>(arr: T[], fn: (x: T) => number): T {
  let best = arr[0];
  let bestVal = fn(best);
  for (let i = 1; i < arr.length; i++) {
    const v = fn(arr[i]);
    if (v < bestVal) {
      bestVal = v;
      best = arr[i];
    }
  }
  return best;
}

/** How much a CPU's hand strength sways its willingness to start a Challenge (Easy CPUs ignore their hand). */
const HAND_AWARENESS: Record<Difficulty, number> = { easy: 0, med: 0.5, hard: 1 };
/** Highest possible Challenge total (an Ace doubles the other card, and a King is worth 13). */
const MAX_TOTAL = 26;

/**
 * Chance of going for a Challenge this move. Starts from the difficulty's base appetite and scales it by the
 * best attack the hand can field: no attacker at all makes a smart CPU shy, a monster hand makes it eager.
 */
export function hitChance(hand: Card[] | undefined, dif: Difficulty): number {
  const base = DIFFICULTY_CFG[dif].hit;
  if (!hand) return base;
  const best = combos(hand, 'atk')[0];
  const strength = best ? Math.min(1, best.v / MAX_TOTAL) : 0; // ~0.5 is a solid hand
  const swing = (strength - 0.5) * 1.6 * HAND_AWARENESS[dif];
  return Math.max(0.05, Math.min(1, base * (1 + swing)));
}

export function botChooseMove(
  w: string,
  legal: string[],
  players: Record<string, PlayerMeta>,
  order: string[],
  pos: Record<string, string>,
  trophies: Record<string, number>,
  busy: Record<string, boolean>,
  dif: Difficulty,
  hand?: Card[],
  portals = false,
  /** Dread: is this player barred from Energy on this tile? */
  noEnergy: (p: string, tile: string) => boolean = () => false,
  big = false
): string {
  const d = DIFFICULTY_CFG[dif];
  const dist = portals ? (a: string, b: string) => portalDist(a, b, big) : hexDist;
  const T = players[w].team;
  const eg = targetGoal(T, big);
  const og = targetGoal(T === 'B' ? 'T' : 'B', big);

  const occ = (k: string) => order.filter((p) => pos[p] === k);
  const foes = order.filter((q) => players[q].team !== T);
  const thr = foes.filter((e) => trophies[e] >= 3 && !busy[e] && players[e].connected !== false);
  const hits = legal.filter((k) =>
    occ(k).some((p) => players[p].team !== T && players[p].connected !== false)
  );

  const chaseTargets = (targets: string[]) => {
    const targetHits = hits.filter((k) => occ(k).some((p) => targets.includes(p)));
    if (targetHits.length) return targetHits[0];
    return argmin(legal, (k) => Math.min(...targets.map((e) => dist(k, pos[e]))) + 0.01 * dist(k, og));
  };

  // Both sides have 3 trophies:
  // - If AI is on opponent's half -> focus on enemy goal regardless of where opponents are.
  // - If AI is on own half (including y=6) and a 3-trophy opponent is on AI's own half -> play defensively & attack them.
  // - Otherwise advance toward enemy goal.
  if (trophies[w] >= 3) {
    const aiOnOwnHalf = isOwnHalf(T, pos[w]);
    const homeThreats = aiOnOwnHalf ? thr.filter((e) => isOwnHalf(T, pos[e])) : [];
    if (homeThreats.length && Math.random() < d.thr) {
      return chaseTargets(homeThreats);
    }
    if (legal.includes(eg)) return eg;
    return argmin(legal, (k) => dist(k, eg) + (hits.includes(k) ? 0.5 : 0));
  }

  // AI has < 3 trophies, opponent has 3 trophies -> defend against the 3-trophy threat
  if (thr.length && Math.random() < d.thr) {
    return chaseTargets(thr);
  }

  // Otherwise hunt Challenges or advance toward foes
  if (hits.length) {
    const k = pickRandom(hits);
    const usable = hand && noEnergy(w, k) ? hand.filter((c) => c.t !== 'en') : hand;
    // Keener when the target would be the one without Energy (Easy CPUs don't notice).
    const exposed = occ(k).some((p) => players[p].team !== T && noEnergy(p, k));
    const edge = exposed ? 1 + 0.3 * HAND_AWARENESS[dif] : 1;
    if (Math.random() < Math.min(1, hitChance(usable, dif) * edge)) return k;
  }
  const activeFoes = foes.filter((e) => !busy[e] && players[e].connected !== false);
  if (activeFoes.length && Math.random() < d.near) {
    return argmin(legal, (k) => Math.min(...activeFoes.map((e) => dist(k, pos[e]))));
  }
  return pickRandom(legal);
}
