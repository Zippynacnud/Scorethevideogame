import type { Card, Difficulty, PlayerMeta, Role } from './types.ts';

const RK: Record<number, string> = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' };

export const DIFFICULTY_CFG: Record<
  Difficulty,
  { spd: number; best: number; hit: number; near: number; thr: number; red: number; yel: number; run: number }
> = {
  easy: { spd: 1.5, best: 0.3, hit: 0.3, near: 0.5, thr: 0.5, red: 0.5, yel: 0.3, run: 0.6 },
  med: { spd: 1, best: 0.55, hit: 0.6, near: 0.7, thr: 1, red: 0.92, yel: 0.5, run: 1 },
  hard: { spd: 0.75, best: 0.85, hit: 0.8, near: 0.9, thr: 1, red: 1, yel: 0.8, run: 1.3 },
};

export function rankLabel(c: Card): string {
  return RK[c.r] || String(c.r);
}

export function mkDeck(): Card[] {
  const d: Card[] = [];
  let id = 0;
  const add = (t: Card['t'], r: number) => d.push({ id: id++, t, r });
  for (let k = 0; k < 2; k++) {
    for (let r = 1; r <= 13; r++) {
      add('atk', r);
      add('def', r);
      add('en', r);
    }
    [11, 12, 13].forEach((r) => add('mid', r));
  }
  for (let k = 0; k < 8; k++) add('run', 0);
  for (let k = 0; k < 6; k++) add('yel', 0);
  for (let k = 0; k < 2; k++) add('red', 0);
  return d;
}

export function shuffle<T>(a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = a[i];
    a[i] = a[j];
    a[j] = t;
  }
  return a;
}

export function calcTotal(p: Card, e: Card | null): number {
  if (!e) return p.r;
  if (p.r === 1 && e.r === 1) return 2;
  if (p.r === 1) return 2 * e.r;
  if (e.r === 1) return 2 * p.r;
  return p.r + e.r;
}

export function canPlayRole(c: Card, role: Role): boolean {
  return c.t === 'mid' || c.t === role;
}

export function firstOfType(hand: Card[], t: Card['t']): Card | undefined {
  return hand.find((c) => c.t === t);
}

export function combos(hand: Card[], role: Role): { p: Card; e: Card | null; v: number }[] {
  const ps = hand.filter((c) => canPlayRole(c, role));
  const es = hand.filter((c) => c.t === 'en');
  const cs: { p: Card; e: Card | null; v: number }[] = [];
  ps.forEach((c) => {
    cs.push({ p: c, e: null, v: calcTotal(c, null) });
    es.forEach((e) => cs.push({ p: c, e, v: calcTotal(c, e) }));
  });
  return cs.sort((a, b) => b.v - a.v);
}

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
