import React, { useState } from 'react';
import type { ThemeMode } from '../game/types';
import { QuickToggles } from './QuickToggles';

interface RoomMenuSheetProps {
  code: string;
  theme: ThemeMode;
  soundOn: boolean;
  hapticOn: boolean;
  isHost: boolean;
  onToggleTheme: () => void;
  onToggleSound: () => void;
  onToggleHaptic: () => void;
  onResume: () => void;
  onLeave: () => void;
  onReturnToLobby: () => void;
}

/** In-game menu for online rooms. Mounted only while open, so the leave confirmation resets itself. */
export const RoomMenuSheet: React.FC<RoomMenuSheetProps> = ({
  code,
  theme,
  soundOn,
  hapticOn,
  isHost,
  onToggleTheme,
  onToggleSound,
  onToggleHaptic,
  onResume,
  onLeave,
  onReturnToLobby,
}) => {
  const [confirmLeave, setConfirmLeave] = useState(false);

  return (
    <div
      className="sheet sheet-center"
      onClick={(e) => {
        if (e.target === e.currentTarget) onResume();
      }}
    >
      <div className="box">
        <h2>Room {code}</h2>

        <span className="sheet-label">Appearance, Sound &amp; Haptics</span>
        <QuickToggles
          theme={theme}
          soundOn={soundOn}
          hapticOn={hapticOn}
          onToggleTheme={onToggleTheme}
          onToggleSound={onToggleSound}
          onToggleHaptic={onToggleHaptic}
        />

        <div className="row-btns" style={{ marginTop: 16 }}>
          <button type="button" className="flip alt" onClick={onResume}>
            Resume
          </button>
          <button
            type="button"
            className="flip"
            style={{ background: confirmLeave ? '#b91c1c' : 'var(--red)', boxShadow: '0 4px 0 #8a1414' }}
            onClick={() => {
              if (!confirmLeave) {
                setConfirmLeave(true);
                return;
              }
              onLeave();
            }}
          >
            {confirmLeave ? 'Confirm Leave' : 'Leave Room'}
          </button>
        </div>

        {isHost && (
          <button
            type="button"
            className="w-full mt-2.5 py-2 text-sm font-extrabold uppercase tracking-wider"
            style={{ color: 'var(--ink2)' }}
            onClick={onReturnToLobby}
          >
            Return Room to Lobby
          </button>
        )}
      </div>
    </div>
  );
};
