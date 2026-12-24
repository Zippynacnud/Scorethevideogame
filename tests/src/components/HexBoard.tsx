import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DX, DY, PORTAL_TILES, R, TILE_COLORS, TILES, hexPoints, portalTwin, tileCenter } from '../game/board';
import { fx } from '../game/sound';
import type { PlayerMeta, Team } from '../game/types';

interface HexBoardProps {
  order: string[];
  players: Record<string, PlayerMeta>;
  pos: Record<string, string>;
  trophies?: Record<string, number>;
  legalMoves: string[];
  myTeam?: Team;
  /** Portals modifier: mark the linked edge tiles, and make a hop vanish-and-appear instead of sliding. */
  portals?: boolean;
  onTileClick: (tileKey: string) => void;
}

/** Tiles and tokens are drawn offset by this much from a tile's stored centre; anything centred on a tile must match. */
const TILE_DX = 3;
const TILE_DY = 2;
const VIEW_W = 6 * DX + 2 * R + 6;
const VIEW_H = 12 * DY + 2 * R + 4;

function orientTileKey(k: string, mirror: boolean): string {
  if (!mirror) return k;
  const parts = k.split(',');
  if (parts.length !== 2) return k;
  return `${6 - Number(parts[0])},${12 - Number(parts[1])}`;
}

interface TileGeometry {
  key: string;
  points: string;
  innerPoints: string;
  color: string;
  center: [number, number];
}

/** Tile outlines never change; only the mirroring (which side you play from) does. Build each once. */
const GEOMETRY: Record<'normal' | 'mirror', { tiles: TileGeometry[]; byKey: Map<string, TileGeometry> }> = (() => {
  const build = (mirror: boolean) => {
    const tiles = Object.entries(TILES).map(([key, t]): TileGeometry => {
      const disp = TILES[orientTileKey(key, mirror)] || t;
      const c = tileCenter(disp);
      return {
        key,
        points: hexPoints(c[0] + TILE_DX, c[1] + TILE_DY, R - 2.5),
        innerPoints: hexPoints(c[0] + TILE_DX, c[1] + TILE_DY, R - 7.5),
        color: TILE_COLORS[t.col],
        center: c,
      };
    });
    return { tiles, byKey: new Map(tiles.map((g) => [g.key, g])) };
  };
  return { normal: build(false), mirror: build(true) };
})();

/** Short mark drawn on a token so players differ by more than color: a trailing number ("CPU 2" -> 2) or an initial. */
function tokenMark(name: string): string {
  const trimmed = name.trim();
  const digits = trimmed.match(/(\d+)\s*$/);
  return (digits ? digits[1] : trimmed.charAt(0) || '?').toUpperCase();
}

/** Black or white, whichever reads better on the given #rrggbb background. */
function inkOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.6 ? '#1b1d26' : '#ffffff';
}

const HexBoardImpl: React.FC<HexBoardProps> = ({
  order,
  players,
  pos,
  trophies = {},
  legalMoves,
  myTeam = 'B',
  portals = false,
  onTileClick,
}) => {
  const geo = GEOMETRY[myTeam === 'T' ? 'mirror' : 'normal'];
  const legal = useMemo(() => new Set(legalMoves), [legalMoves]);
  const occupants = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const id of order) {
      const k = pos[id];
      const list = m.get(k);
      if (list) list.push(id);
      else m.set(k, [id]);
    }
    return m;
  }, [order, pos]);

  // A token that just crossed through a portal appears at its twin instead of sliding across the board.
  const prevPos = useRef(pos);
  const [warping, setWarping] = useState<Record<string, number>>({});
  useEffect(() => {
    const prev = prevPos.current;
    prevPos.current = pos;
    if (!portals) return;
    const hopped: Record<string, number> = {};
    for (const id of order) {
      if (prev[id] && prev[id] !== pos[id] && portalTwin(prev[id]) === pos[id]) hopped[id] = Date.now();
    }
    if (!Object.keys(hopped).length) return;
    setWarping((w) => ({ ...w, ...hopped }));
    const t = window.setTimeout(() => {
      setWarping((w) => {
        const next = { ...w };
        for (const id of Object.keys(hopped)) if (next[id] === hopped[id]) delete next[id];
        return next;
      });
    }, 500);
    return () => window.clearTimeout(t);
  }, [pos, order, portals]);

  // Known during the very render where the token's position changes, so the slide is suppressed from the first frame.
  const hopNow = portals
    ? order.filter((id) => prevPos.current[id] && prevPos.current[id] !== pos[id] && portalTwin(prevPos.current[id]) === pos[id])
    : [];

  return (
    <div className="boardwrap">
      <svg
        id="board"
        role="group"
        aria-label="Game board"
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient id="score-rainbow-ring" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#ff3b5c" />
            <stop offset="20%" stopColor="#ff9f1c" />
            <stop offset="40%" stopColor="#ffde59" />
            <stop offset="60%" stopColor="#4ade80" />
            <stop offset="80%" stopColor="#38b6ff" />
            <stop offset="100%" stopColor="#a855f7" />
          </linearGradient>
        </defs>
        <g>
          {geo.tiles.map((g) =>
            legal.has(g.key) ? null : (
              <polygon key={g.key} points={g.points} className="hex" fill={g.color} stroke={g.color} />
            )
          )}
        </g>
        {legal.size > 0 && (
          <g>
            {geo.tiles.map((g) => {
              if (!legal.has(g.key)) return null;
              const foes = (occupants.get(g.key) || []).filter((id) => players[id]?.team !== myTeam);
              const isChallenge = foes.length > 0;
              const cls = isChallenge ? 'hex ok ch' : 'hex ok';
              const choose = () => {
                fx.tap();
                onTileClick(g.key);
              };
              return (
                <React.Fragment key={g.key}>
                  <polygon
                    points={g.points}
                    className={cls}
                    fill={g.color}
                    stroke={g.color}
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={choose}
                    role="button"
                    tabIndex={0}
                    aria-label={
                      isChallenge ? `Challenge ${foes.map((id) => players[id]?.f).join(' and ')}` : 'Move here'
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        choose();
                      }
                    }}
                  />
                  <polygon points={g.innerPoints} className={`hex-ring${isChallenge ? ' ch' : ''}`} />
                </React.Fragment>
              );
            })}
          </g>
        )}
        {portals && (
          <g pointerEvents="none" aria-hidden>
            {PORTAL_TILES.map((k) => {
              const tile = geo.byKey.get(k);
              if (!tile) return null;
              return (
                <g key={k} transform={`translate(${tile.center[0] + TILE_DX} ${tile.center[1] + TILE_DY})`}>
                  <circle r="19" fill="#a855f7" opacity="0.2" />
                  <circle r="25" fill="none" stroke="#a855f7" strokeWidth="3" strokeDasharray="5 5" opacity="0.95" />
                </g>
              );
            })}
          </g>
        )}
        <g>
          {order.map((id) => {
            const k = pos[id];
            const tile = geo.byKey.get(k);
            const player = players[id];
            if (!tile || !player) return null;
            const p = tile.center;
            const sh = occupants.get(k) || [id];
            const offset = sh.length > 1 ? sh.indexOf(id) * 22 - 11 * (sh.length - 1) : 0;
            const isOffline = Boolean(player.human && player.connected === false);
            const hasThree = !isOffline && (trophies[id] || 0) >= 3;
            return (
              <g
                key={id}
                className={`pc${isOffline ? ' offline' : ''}${warping[id] || hopNow.includes(id) ? ' warp' : ''}`}
                style={{ transform: `translate(${p[0] + 3 + offset}px, ${p[1] + 2}px)` }}
              >
                <g className="pc-in">
                {hasThree && (
                  <circle
                    className="pc-rainbow"
                    r="21"
                    fill="none"
                    stroke="url(#score-rainbow-ring)"
                    strokeWidth="4.5"
                    strokeLinecap="round"
                  />
                )}
                <circle
                  r="17"
                  fill={isOffline ? '#cfd4df' : '#fff'}
                  stroke={isOffline ? '#7e8696' : 'none'}
                  strokeWidth={isOffline ? 2 : 0}
                  strokeDasharray={isOffline ? '4 3' : undefined}
                />
                <circle r="11" fill={isOffline ? '#848c9c' : player.color} />
                <text
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize="12"
                  fontWeight="800"
                  fill={inkOn(isOffline ? '#848c9c' : player.color)}
                  pointerEvents="none"
                >
                  {tokenMark(player.f)}
                </text>
                </g>
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
};

export const HexBoard = React.memo(HexBoardImpl);
