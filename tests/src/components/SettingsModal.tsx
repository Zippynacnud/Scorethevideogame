import React, { useEffect, useState } from 'react';
import type { Pace, ThemeMode } from '../game/types';
import { ColorPicker } from './ColorPicker';
import { QuickToggles } from './QuickToggles';

interface SettingsModalProps {
  open: boolean;
  pace: Pace;
  playerColor: string;
  theme: ThemeMode;
  soundOn: boolean;
  hapticOn: boolean;
  onChangeColor: (c: string) => void;
  onChangeTheme: (t: ThemeMode) => void;
  onChangeSound: (on: boolean) => void;
  onChangeHaptic: (on: boolean) => void;
  onClose: () => void;
  onNewGame: (newPace: Pace) => void;
  onMainMenu: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  pace,
  playerColor,
  theme,
  soundOn,
  hapticOn,
  onChangeColor,
  onChangeTheme,
  onChangeSound,
  onChangeHaptic,
  onClose,
  onNewGame,
  onMainMenu,
}) => {
  const [pendPace, setPendPace] = useState<Pace>(pace);

  useEffect(() => {
    if (open) {
      setPendPace(pace);
    }
  }, [open, pace]);

  if (!open) return null;

  return (
    <div
      className="sheet sheet-center"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="box sheet-wide settings-box">
        <h2>Settings</h2>

        <div className="settings-grid">
          <div className="settings-col">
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
              <span className="sheet-label">Appearance, Sound &amp; Haptics</span>
              <QuickToggles
                theme={theme}
                soundOn={soundOn}
                hapticOn={hapticOn}
                onToggleTheme={() => onChangeTheme(theme === 'dark' ? 'light' : 'dark')}
                onToggleSound={() => onChangeSound(!soundOn)}
                onToggleHaptic={() => onChangeHaptic(!hapticOn)}
              />
            </div>
          </div>

          <div className="settings-col">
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
            <button type="button" className="flip" onClick={() => onNewGame(pendPace)}>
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
