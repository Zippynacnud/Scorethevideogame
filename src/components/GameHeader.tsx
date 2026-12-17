import React from 'react';
import { HelpCircle, LogOut, Settings } from 'lucide-react';
import { LOGO_SRC } from '../game/assets';

export interface TurnInfo {
  label: string;
  mine: boolean;
}

interface GameHeaderProps {
  solo: boolean;
  code: string;
  turn: TurnInfo | null;
  onOpenGuide: () => void;
  /** Solo: opens Settings. Online: opens the room menu. */
  onOpenMenu: () => void;
}

const RoomBadge: React.FC<{ code: string; shrink?: boolean }> = ({ code, shrink }) => (
  <span
    className={`text-[11px] font-extrabold uppercase px-2 py-0.5 rounded-full${shrink ? ' shrink-0' : ''}`}
    style={{ background: 'var(--panel)', border: '2px solid var(--line)', color: 'var(--ink2)' }}
  >
    {code}
  </span>
);

const TurnPill: React.FC<{ turn: TurnInfo; maxWidth: number }> = ({ turn, maxWidth }) => (
  <span className={`pill ${turn.mine ? 'me' : 'ai'}`} style={{ maxWidth }}>
    <span className="truncate">{turn.label}</span>
  </span>
);

const HeaderButtons: React.FC<{
  solo: boolean;
  compact: boolean;
  onOpenGuide: () => void;
  onOpenMenu: () => void;
}> = ({ solo, compact, onOpenGuide, onOpenMenu }) => {
  const size = compact ? 15 : 16;
  return (
    <>
      <button
        type="button"
        className="pill"
        aria-label="How to Play"
        onClick={onOpenGuide}
        style={{ padding: compact ? '3px 8px' : '4px 9px' }}
      >
        <HelpCircle size={size} />
      </button>
      <button
        type="button"
        className="pill"
        aria-label={solo ? 'Settings' : 'Room Menu'}
        onClick={onOpenMenu}
        style={{ padding: compact ? '3px 9px' : '4px 10px' }}
      >
        {solo ? <Settings size={size} /> : <LogOut size={size - 1} />}
      </button>
    </>
  );
};

/**
 * Renders both header layouts; CSS shows the full header in portrait and the slim bar in landscape.
 */
export const GameHeader: React.FC<GameHeaderProps> = React.memo(({ solo, code, turn, onOpenGuide, onOpenMenu }) => (
  <>
    <header className="game-header flex items-center justify-between">
      <div className="flex items-center gap-2">
        <img src={LOGO_SRC} alt="Score" className="brand-logo" />
        <span className="font-extrabold text-lg tracking-tight" style={{ color: 'var(--ink)' }}>
          Score
        </span>
        {!solo && <RoomBadge code={code} />}
      </div>
      {turn && <TurnPill turn={turn} maxWidth={112} />}
      <div className="flex items-center gap-1.5">
        <HeaderButtons solo={solo} compact={false} onOpenGuide={onOpenGuide} onOpenMenu={onOpenMenu} />
      </div>
    </header>

    <div className="landscape-bar">
      <div className="flex items-center gap-1.5 min-w-0">
        {!solo && <RoomBadge code={code} shrink />}
        {turn && <TurnPill turn={turn} maxWidth={120} />}
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <HeaderButtons solo={solo} compact onOpenGuide={onOpenGuide} onOpenMenu={onOpenMenu} />
      </div>
    </div>
  </>
));
GameHeader.displayName = 'GameHeader';
