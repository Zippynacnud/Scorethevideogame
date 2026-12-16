import { DIFFICULTY_CFG } from './cards.ts';
import type { Difficulty, HexTile, PlayerMeta, Team } from './types.ts';

export const R = 36;
export const DX = 57;
export const DY = 32.9;

export const TILE_COLORS: Record<HexTile['col'], string> = {
  red: '#ff3131',
  orange: '#fd9150',
  green: '#5ec164',
  lime: '#bdff6e',
  yellow: '#fddc5c',
};

export const TILES: Record<string, HexTile> = {};

function addTile(c: number, y: number, col: HexTile['col'], goal: 0 | 1 | 2 = 0) {
  TILES[`${c},${y}`] = { c, y, col, goal };
}

[0, 2, 4, 6].forEach((c) => {
  (['red', 'orange', 'green', 'green', 'orange', 'red'] as const).forEach((k, i) => addTile(c, 1 + 2 * i, k));
});
[1, 5].forEach((c) => {
  (['red', 'orange', 'green', 'orange', 'red'] as const).forEach((k, i) => addTile(c, 2 + 2 * i, k));
});
(['yellow', 'red', 'orange', 'lime', 'orange', 'red', 'yellow'] as const).forEach((k, i) =>
  addTile(3, 2 * i, k, i === 0 ? 1 : i === 6 ? 2 : 0)
);

export const NB: [number, number][] = [
  [0, -2],
  [0, 2],
  [1, -1],
  [1, 1],
  [-1, -1],
  [-1, 1],
];

export const CORNERS: Record<Team, string[]> = {
  B: ['0,11', '6,11'],
  T: ['0,1', '6,1'],
};

export function tileCenter(t: HexTile): [number, number] {
  return [t.c * DX + R, t.y * DY + R];
}

export function hexPoints(x: number, y: number, r: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i;
    pts.push(`${(x + r * Math.cos(a)).toFixed(1)},${(y + r * Math.sin(a)).toFixed(1)}`);
  }
  return pts.join(' ');
}

export function hexDist(a: string, b: string): number {
  const A = TILES[a];
  const B = TILES[b];
  const dx = Math.abs(A.c - B.c);
  const dy = Math.abs(A.y - B.y);
  return dx + Math.max(0, (dy - dx) / 2);
}

/**
 * Center row (y === 6, including the lime center hex) counts as the player's own half.
 * Team B starts at bottom (y=10..12) and attacks top goal (3,0): own half is y >= 6.
 * Team T starts at top (y=0..2) and attacks bottom goal (3,12): own half is y <= 6.
 */
export function isOwnHalf(team: Team, tileKey: string): boolean {
  const t = TILES[tileKey];
  if (!t) return false;
  return team === 'B' ? t.y >= 6 : t.y <= 6;
}

export function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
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

export function getLegalMoves(
  w: string,
  range: number,
  players: Record<string, PlayerMeta>,
  order: string[],
  pos: Record<string, string>,
  trophies: Record<string, number>,
  busy: Record<string, boolean>
): string[] {
  const team = players[w].team;
  const own = team === 'B' ? 2 : 1;
  const enemy = team === 'B' ? 1 : 2;
  const out: string[] = [];

  const occ = (k: string) => order.filter((p) => pos[p] === k);

  const okTile = (k: string) => {
    const t = TILES[k];
    if (!t || t.goal === own) return false;
    if (t.goal === enemy && trophies[w] < 3) return false;
    const os = occ(k).filter((p) => p !== w);
    for (const o of os) {
      if (players[o].team === team || busy[o]) return false;
    }
    return true;
  };

  const neighbors = (k: string) => {
    const t = TILES[k];
    return NB.map(([dc, dy]) => `${t.c + dc},${t.y + dy}`).filter(okTile);
  };

  const put = (k: string) => {
    if (!out.includes(k)) out.push(k);
  };

  neighbors(pos[w]).forEach((a) => {
    put(a);
    if (range > 1 && !TILES[a].goal && !occ(a).some((p) => p !== w)) {
      neighbors(a).forEach((b) => {
        if (b !== pos[w]) put(b);
      });
    }
  });

  return out;
}

export function botChooseMove(
  w: string,
  legal: string[],
  players: Record<string, PlayerMeta>,
  order: string[],
  pos: Record<string, string>,
  trophies: Record<string, number>,
  busy: Record<string, boolean>,
  dif: Difficulty
): string {
  const d = DIFFICULTY_CFG[dif];
  const T = players[w].team;
  const eg = T === 'B' ? '3,0' : '3,12';
  const og = T === 'B' ? '3,12' : '3,0';

  const occ = (k: string) => order.filter((p) => pos[p] === k);
  const foes = order.filter((q) => players[q].team !== T);
  const thr = foes.filter((e) => trophies[e] >= 3 && !busy[e]);
  const hits = legal.filter((k) => occ(k).some((p) => players[p].team !== T));

  const chaseTargets = (targets: string[]) => {
    const targetHits = hits.filter((k) => occ(k).some((p) => targets.includes(p)));
    if (targetHits.length) return targetHits[0];
    return argmin(legal, (k) => Math.min(...targets.map((e) => hexDist(k, pos[e]))) + 0.01 * hexDist(k, og));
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
    return argmin(legal, (k) => hexDist(k, eg) + (hits.includes(k) ? 0.5 : 0));
  }

  // AI has < 3 trophies, opponent has 3 trophies -> defend against the 3-trophy threat
  if (thr.length && Math.random() < d.thr) {
    return chaseTargets(thr);
  }

  // Otherwise hunt Challenges or advance toward foes
  if (hits.length && Math.random() < d.hit) return pickRandom(hits);
  const activeFoes = foes.filter((e) => !busy[e]);
  if (activeFoes.length && Math.random() < d.near) {
    return argmin(legal, (k) => Math.min(...activeFoes.map((e) => hexDist(k, pos[e]))));
  }
  return pickRandom(legal);
}
