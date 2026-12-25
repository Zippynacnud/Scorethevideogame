import React from 'react';
import { Moon, Sun, Vibrate, VibrateOff, Volume2, VolumeX } from 'lucide-react';
import type { ThemeMode } from '../game/types';

interface QuickTogglesProps {
  theme: ThemeMode;
  soundOn: boolean;
  hapticOn: boolean;
  onToggleTheme: () => void;
  onToggleSound: () => void;
  onToggleHaptic: () => void;
}

/** Shared row of 3 toggleable buttons for Light/Dark theme, Volume, and Haptics. */
export const QuickToggles: React.FC<QuickTogglesProps> = ({
  theme,
  soundOn,
  hapticOn,
  onToggleTheme,
  onToggleSound,
  onToggleHaptic,
}) => (
  <div className="flex flex-wrap gap-2">
    <button
      type="button"
      className="pill flex-1 justify-center py-2.5 gap-1.5 whitespace-nowrap"
      aria-pressed={theme === 'dark'}
      onClick={onToggleTheme}
    >
      {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
      <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
    </button>
    <button
      type="button"
      className="pill flex-1 justify-center py-2.5 gap-1.5 whitespace-nowrap"
      aria-pressed={soundOn}
      onClick={onToggleSound}
    >
      {soundOn ? <Volume2 size={15} /> : <VolumeX size={15} />}
      <span>{soundOn ? 'Sound On' : 'Muted'}</span>
    </button>
    <button
      type="button"
      className="pill flex-1 justify-center py-2.5 gap-1.5 whitespace-nowrap"
      data-no-tap-haptic="1"
      aria-pressed={hapticOn}
      onClick={onToggleHaptic}
    >
      {hapticOn ? <Vibrate size={15} /> : <VibrateOff size={15} />}
      <span>{hapticOn ? 'Haptics On' : 'Haptics Off'}</span>
    </button>
  </div>
);
