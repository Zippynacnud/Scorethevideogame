import React from 'react';
import { DX, DY, R, TILE_COLORS, TILES, hexPoints, tileCenter } from '../game/board';
import type { PlayerMeta, Team } from '../game/types';

interface HexBoardProps {
  order: string[];
  players: Record<string, PlayerMeta>;
  pos: Record<string, string>;
  legalMoves: string[];
  myTeam?: Team;
  onTileClick: (tileKey: string) => void;
}

const VIEW_W = 6 * DX + 2 * R + 6;
const VIEW_H = 12 * DY + 2 * R + 4;

function orientTileKey(k: string, mirror: boolean): string {
  if (!mirror) return k;
  const parts = k.split(',');
  if (parts.length !== 2) return k;
  return `${6 - Number(parts[0])},${12 - Number(parts[1])}`;
}

export const HexBoard: React.FC<HexBoardProps> = ({
  order,
  players,
  pos,
  legalMoves,
  myTeam = 'B',
  onTileClick,
}) => {
  const mirror = myTeam === 'T';
  const occ = (k: string) => order.filter((p) => pos[p] === k);

  return (
    <div className="boardwrap">
      <svg id="board" viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} xmlns="http://www.w3.org/2000/svg">
        <g>
          {Object.entries(TILES).map(([k, t]) => {
            const dispTile = TILES[orientTileKey(k, mirror)] || t;
            const p = tileCenter(dispTile);
            const isOk = legalMoves.includes(k);
            const isChallenge = isOk && occ(k).some((id) => players[id]?.team !== myTeam);
            const cls = ['hex', isOk ? 'ok' : '', isChallenge ? 'ch' : ''].filter(Boolean).join(' ');
            return (
              <polygon
                key={k}
                points={hexPoints(p[0] + 3, p[1] + 2, R - 2.5)}
                className={cls}
                fill={TILE_COLORS[t.col]}
                stroke={TILE_COLORS[t.col]}
                onClick={() => {
                  if (isOk) onTileClick(k);
                }}
              />
            );
          })}
        </g>
        <g>
          {order.map((id) => {
            const k = pos[id];
            const dispTile = TILES[orientTileKey(k, mirror)];
            if (!dispTile || !players[id]) return null;
            const p = tileCenter(dispTile);
            const sh = occ(k);
            const offset = sh.length > 1 ? sh.indexOf(id) * 22 - 11 * (sh.length - 1) : 0;
            return (
              <g
                key={id}
                className="pc"
                style={{ transform: `translate(${p[0] + 3 + offset}px, ${p[1] + 2}px)` }}
              >
                <circle r="17" fill="#fff" />
                <circle r="11" fill={players[id].color} />
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
};
