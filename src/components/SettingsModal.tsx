import React, { useEffect, useState } from 'react';
import type { Difficulty, GameFormat, Pace, ThemeMode } from '../game/types';
import { ColorPicker } from './ColorPicker';

interface SettingsModalProps {
  open: boolean;
  fmt: GameFormat;
  pace: Pace;
  dif: Difficulty;
  playerColor: string;
  theme: ThemeMode;
  soundOn: boolean;
  hapticOn: boolean;
  onChangeDif: (d: Difficulty) => void;
  onChangeColor: (c: string) => void;
  onChangeTheme: (t: ThemeMode) => void;
  onChangeSound: (on: boolean) => void;
  onChangeHaptic: (on: boolean) => void;
  onClose: () => void;
  onNewGame: (newFmt: GameFormat, newPace: Pace) => void;
  onMainMenu: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  fmt,
  pace,
  dif,
  playerColor,
  theme,
  soundOn,
  hapticOn,
  onChangeDif,
  onChangeColor,
  onChangeTheme,
  onChangeSound,
  onChangeHaptic,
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
      <div className="box sheet-wide settings-box">
        <h2>Settings</h2>

        <div className="settings-grid">
          <div className="settings-col">
            <div>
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
            </div>

            <div>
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
            </div>

            <div>
              <span className="sheet-label">Haptics</span>
              <div className="seg">
                {(['On', 'Off'] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    data-no-tap-haptic="1"
                    className={(hapticOn ? 'On' : 'Off') === v ? 'on' : ''}
                    onClick={() => onChangeHaptic(v === 'On')}
                  >
                    {v === 'On' ? 'Haptics On' : 'Haptics Off'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="settings-col">
            <div>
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
            </div>

            <div>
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
            </div>

            <div>
              <span className="sheet-label">Your color</span>
              <ColorPicker value={playerColor} onChange={onChangeColor} compact />
            </div>
          </div>
        </div>

        <p className="note">
          Format and pace apply when you start a new game. The game is paused while this is open.
        </p>

        <div className="settings-actions">
          <div className="row-btns">
            <button type="button" className="flip alt" onClick={onClose}>
              Close
            </button>
            <button type="button" className="flip" onClick={() => onNewGame(pendFmt, pendPace)}>
              New game
            </button>
          </div>

          <button
            type="button"
            className="settings-menu-btn w-full mt-2.5 py-2 text-sm font-extrabold uppercase tracking-wider"
            style={{ color: 'var(--ink2)' }}
            onClick={onMainMenu}
          >
            Back to Start Menu
          </button>
        </div>
      </div>
    </div>
  );
};
