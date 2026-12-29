import type { Card, Role } from './types.ts';

const RK: Record<number, string> = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' };

export function rankLabel(c: Card): string {
  return RK[c.r] || String(c.r);
}

export function mkDeck(idOffset = 0): Card[] {
  const d: Card[] = [];
  let id = idOffset;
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
