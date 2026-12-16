import React, { useEffect, useState } from 'react';
import type { Difficulty, GameFormat, Pace, ThemeMode } from '../game/types';

interface SettingsModalProps {
  open: boolean;
  fmt: GameFormat;
  pace: Pace;
  dif: Difficulty;
  theme: ThemeMode;
  soundOn: boolean;
  onChangeDif: (d: Difficulty) => void;
  onChangeTheme: (t: ThemeMode) => void;
  onChangeSound: (on: boolean) => void;
  onClose: () => void;
  onNewGame: (newFmt: GameFormat, newPace: Pace) => void;
  onMainMenu: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  fmt,
  pace,
  dif,
  theme,
  soundOn,
  onChangeDif,
  onChangeTheme,
  onChangeSound,
  onClose,
  onNewGame,
  onMainMenu,
}) => {
  const [pendFmt, setPendFmt] = useState<GameFormat>(fmt);
  const [pendPace, setPendPace] = useState<Pace>(pace);

  useEffect(() => {
    if (open) {
      setPendFmt(fmt);
      setPendPace(pace);
    }
  }, [open, fmt, pace]);

  if (!open) return null;

  return (
    <div
      className="sheet"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="box">
        <h2>Settings</h2>

        <span className="sheet-label">Game format</span>
        <div className="seg">
          {(['1v1', '1v2', '2v1', '2v2'] as const).map((v) => (
            <button
              key={v}
              type="button"
              className={pendFmt === v ? 'on' : ''}
              onClick={() => setPendFmt(v)}
            >
              {v}
            </button>
          ))}
        </div>
        <p className="note">
          1v2: you solo vs two CPUs · 2v1: you and a CPU teammate vs one · 2v2: two teams of two
        </p>

        <span className="sheet-label">Pace</span>
        <div className="seg">
          {(['Live', 'Turns'] as const).map((v) => (
            <button
              key={v}
              type="button"
              className={pendPace === v ? 'on' : ''}
              onClick={() => setPendPace(v)}
            >
              {v}
            </button>
          ))}
        </div>

        <span className="sheet-label">CPU level</span>
        <div className="seg">
          {(['easy', 'med', 'hard'] as const).map((v) => (
            <button
              key={v}
              type="button"
              className={dif === v ? 'on' : ''}
              onClick={() => onChangeDif(v)}
            >
              {v === 'easy' ? 'Easy' : v === 'med' ? 'Med' : 'Hard'}
            </button>
          ))}
        </div>

        <span className="sheet-label">Appearance &amp; Sound</span>
        <div className="flex gap-2">
          <div className="seg flex-1">
            {(['light', 'dark'] as const).map((v) => (
              <button
                key={v}
                type="button"
                className={theme === v ? 'on' : ''}
                onClick={() => onChangeTheme(v)}
              >
                {v === 'light' ? 'Light' : 'Dark'}
              </button>
            ))}
          </div>
          <div className="seg flex-1">
            {(['On', 'Off'] as const).map((v) => (
              <button
                key={v}
                type="button"
                className={(soundOn ? 'On' : 'Off') === v ? 'on' : ''}
                onClick={() => onChangeSound(v === 'On')}
              >
                {v === 'On' ? 'Sound On' : 'Muted'}
              </button>
            ))}
          </div>
        </div>

        <p className="note">
          Format and pace apply when you start a new game. The game is paused while this is open.
        </p>

        <div className="row-btns" style={{ marginTop: 16 }}>
          <button type="button" className="flip alt" onClick={onClose}>
            Close
          </button>
          <button type="button" className="flip" onClick={() => onNewGame(pendFmt, pendPace)}>
            New game
          </button>
        </div>

        <button
          type="button"
          className="w-full mt-2.5 py-2 text-sm font-extrabold uppercase tracking-wider"
          style={{ color: 'var(--ink2)' }}
          onClick={onMainMenu}
        >
          Back to Start Menu
        </button>
      </div>
    </div>
  );
};
