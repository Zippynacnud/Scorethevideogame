import type { HexTile, PlayerMeta, Team } from './types.ts';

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

/**
 * Portals (modifier): the far-left and far-right tiles of each row are linked. A tile's twin is always in the
 * SAME row (same y) on the opposite side, so a portal only ever moves you left or right, never up or down.
 * Only columns 0 and 6 have twins; the goal tiles (column 3) never do.
 */
export function portalTwin(key: string): string | null {
  const t = TILES[key];
  if (!t || (t.c !== 0 && t.c !== 6)) return null;
  const twin = `${t.c === 0 ? 6 : 0},${t.y}`;
  return TILES[twin] ? twin : null;
}

/** Every portal tile, left side first. */
export const PORTAL_TILES: string[] = Object.keys(TILES).filter((k) => portalTwin(k) !== null);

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

/** Distance in moves when Portals are on: the shorter of walking, or walking to an edge, hopping, and walking on. */
export function portalDist(a: string, b: string): number {
  let best = hexDist(a, b);
  for (const edge of PORTAL_TILES) {
    const twin = portalTwin(edge)!;
    best = Math.min(best, hexDist(a, edge) + 1 + hexDist(twin, b));
  }
  return best;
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

/**
 * Dread (modifier): is a player of `team` standing on this tile barred from playing Energy? Only on the
 * opponent's side, on red tiles, plus orange ones at depth 0. Green and lime are neutral.
 */
export function dreadBlocks(team: Team, tileKey: string, zoneIdx: number): boolean {
  const t = TILES[tileKey];
  if (!t || isOwnHalf(team, tileKey)) return false;
  return t.col === 'red' || (zoneIdx === 0 && t.col === 'orange');
}

/** No tile ever holds more players than this. */
export const MAX_PER_TILE = 2;

/**
 * Where a player sent back may land: an open corner, else a corner with room, else (both full) an empty
 * tile next to either corner. `others` are the tiles everyone else is standing on.
 */
export function returnTiles(team: Team, others: string[]): string[] {
  const count = (k: string) => others.filter((o) => o === k).length;
  const corners = CORNERS[team];
  const open = corners.filter((k) => count(k) === 0);
  if (open.length) return open;
  const room = corners.filter((k) => count(k) < MAX_PER_TILE);
  if (room.length) return room;
  return Object.keys(TILES).filter(
    (k) => !TILES[k].goal && count(k) === 0 && corners.some((c) => hexDist(c, k) === 1)
  );
}

export function getLegalMoves(
  w: string,
  range: number,
  players: Record<string, PlayerMeta>,
  order: string[],
  pos: Record<string, string>,
  trophies: Record<string, number>,
  busy: Record<string, boolean>,
  portals = false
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
    if (os.length >= MAX_PER_TILE) return false;
    for (const o of os) {
      if (players[o].team === team || busy[o] || players[o].connected === false) return false;
    }
    return true;
  };

  const neighbors = (k: string) => {
    const t = TILES[k];
    const next = NB.map(([dc, dy]) => `${t.c + dc},${t.y + dy}`);
    // A portal is just one more neighbour: from an edge tile you may choose the twin across the board.
    // It is never taken automatically, and it keeps your row.
    const twin = portals ? portalTwin(k) : null;
    if (twin) next.push(twin);
    return next.filter(okTile);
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
