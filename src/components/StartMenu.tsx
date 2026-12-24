import React, { useState } from 'react';
import { Moon, RotateCcw, Sun, Vibrate, VibrateOff, Volume2, VolumeX, X } from 'lucide-react';
import { LOGO_SRC } from '../game/assets';
import type { ThemeMode } from '../game/types';
import { getInitialName, type SavedMpSession } from '../lib/ui';

interface StartMenuProps {
  theme: ThemeMode;
  soundOn: boolean;
  hapticOn: boolean;
  initialRoomCode?: string;
  mpConnecting?: boolean;
  mpError?: string | null;
  savedSession?: SavedMpSession | null;
  onToggleTheme: () => void;
  onToggleSound: () => void;
  onToggleHaptic: () => void;
  onPlaySolo: () => void;
  onHowToPlay: () => void;
  onCreateRoom: (name: string) => void;
  onJoinRoom: (code: string, name: string) => void;
  onRejoinSession?: () => void;
  onDismissSavedSession?: () => void;
}

export const StartMenu: React.FC<StartMenuProps> = ({
  theme,
  soundOn,
  hapticOn,
  initialRoomCode = '',
  mpConnecting = false,
  mpError = null,
  savedSession = null,
  onToggleTheme,
  onToggleSound,
  onToggleHaptic,
  onPlaySolo,
  onHowToPlay,
  onCreateRoom,
  onJoinRoom,
  onRejoinSession,
  onDismissSavedSession,
}) => {
  const [friends, setFriends] = useState(Boolean(initialRoomCode));
  const [roomCode, setRoomCode] = useState(initialRoomCode);
  const effectiveName = () => getInitialName().trim() || 'Player';

  return (
    <div className="app-shell menu-shell justify-between py-4">
      <header className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <img src={LOGO_SRC} alt="Score" className="brand-logo" />
          <span className="font-extrabold text-2xl tracking-tight" style={{ color: 'var(--ink)' }}>
            Score
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="pill"
            onClick={onToggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
          >
            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          </button>
          <button
            type="button"
            className="pill"
            data-no-tap-haptic="1"
            onClick={onToggleHaptic}
            aria-label={hapticOn ? 'Turn off haptic feedback' : 'Turn on haptic feedback'}
            title={hapticOn ? 'Haptics On' : 'Haptics Off'}
          >
            {hapticOn ? <Vibrate size={16} /> : <VibrateOff size={16} />}
          </button>
          <button
            type="button"
            className="pill"
            onClick={onToggleSound}
            aria-label={soundOn ? 'Mute sound' : 'Unmute sound'}
          >
            {soundOn ? <Volume2 size={16} /> : <VolumeX size={16} />}
          </button>
        </div>
      </header>

      <main className="menu-main flex-1 flex flex-col gap-3 min-h-0 overflow-auto py-2">
        <div
          className="menu-card mt-auto rounded-2xl p-4 flex flex-col gap-3"
          style={{ background: 'var(--panel)', border: '2px solid var(--line)' }}
        >
          <div className="menu-card-intro flex flex-col gap-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h1
                  className="m-0 font-extrabold uppercase tracking-wider"
                  style={{ fontSize: 'clamp(26px, min(8vw, 6.5dvh), 36px)', lineHeight: 1.05, color: 'var(--ink)' }}
                >
                  Score
                </h1>
                <p className="m-0 mt-1 text-sm font-bold" style={{ color: 'var(--ink2)' }}>
                  Win 3 Challenges for trophies, then reach the yellow goal.
                </p>
              </div>
            </div>

            {savedSession && onRejoinSession && (
              <div
                className="flex items-center gap-2 rounded-xl px-2.5 py-2"
                style={{ background: 'var(--bg)', border: '2px solid var(--blue)' }}
              >
                <button
                  type="button"
                  className="flex-1 flex items-center justify-center gap-2 text-sm font-extrabold uppercase tracking-wider"
                  style={{ color: 'var(--blue)' }}
                  disabled={mpConnecting}
                  onClick={onRejoinSession}
                >
                  <RotateCcw size={15} />
                  <span>
                    {mpConnecting
                      ? `Rejoining ${savedSession.code}…`
                      : `Rejoin Room ${savedSession.code} (${savedSession.name})`}
                  </span>
                </button>
                {onDismissSavedSession && (
                  <button
                    type="button"
                    aria-label="Dismiss rejoin"
                    className="p-1 rounded-full"
                    style={{ color: 'var(--ink2)' }}
                    onClick={onDismissSavedSession}
                  >
                    <X size={15} />
                  </button>
                )}
              </div>
            )}

          </div>
        </div>

        <div className="menu-actions mb-auto flex flex-col gap-2.5">
          <button type="button" className="flip w-full menu-play-btn" style={{ minHeight: 54, fontSize: 20 }} onClick={onPlaySolo}>
            Play solo
          </button>
          <button
            type="button"
            className="flip alt w-full"
            style={{ minHeight: 50, fontSize: 18 }}
            aria-expanded={friends}
            onClick={() => setFriends(!friends)}
          >
            Play with friends
          </button>
          {friends && (
            <div className="flex flex-col gap-2">
              <button
                type="button"
                className="flip w-full menu-create-btn"
                style={{ minHeight: 48, fontSize: 17 }}
                disabled={mpConnecting}
                onClick={() => onCreateRoom(effectiveName())}
              >
                {mpConnecting ? 'Connecting…' : 'Create Room'}
              </button>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      maxLength={4}
                      value={roomCode}
                      onChange={(e) => setRoomCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                      placeholder="CODE"
                      aria-label="Room code"
                      className="w-28 rounded-xl px-3 py-2 text-center text-lg font-extrabold tracking-widest uppercase outline-none"
                      style={{
                        background: 'var(--bg)',
                        border: '2px solid var(--line)',
                        color: 'var(--ink)',
                      }}
                    />
                    <button
                      type="button"
                      className="flip alt flex-1"
                      style={{ minHeight: 44, fontSize: 16, border: '2px solid var(--line)' }}
                      disabled={mpConnecting || roomCode.trim().length < 4}
                      onClick={() => onJoinRoom(roomCode.trim(), effectiveName())}
                    >
                      Join Room
                    </button>
                  </div>
              {mpError && (
                <p className="m-0 text-xs font-extrabold" style={{ color: 'var(--red)' }}>
                  {mpError}
                </p>
              )}
            </div>
          )}
          <button
            type="button"
            className="flip alt w-full menu-guide-btn"
            style={{ minHeight: 46, fontSize: 17 }}
            onClick={onHowToPlay}
          >
            How to Play
          </button>
        </div>
      </main>

    </div>
  );
};
