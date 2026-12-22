import React, { useState } from 'react';
import { Moon, RotateCcw, Sun, Users, Vibrate, VibrateOff, Volume2, VolumeX, X } from 'lucide-react';
import { LOGO_SRC } from '../game/assets';
import { activeModNames, type Modifiers } from '../game/modifiers';
import { FORMAT_DESC, type Difficulty, type GameFormat, type Pace, type ThemeMode } from '../game/types';
import { getInitialName, savePlayerName, type SavedMpSession } from '../lib/ui';
import { ColorPicker } from './ColorPicker';
import { ModifiersModal } from './ModifiersModal';

interface StartMenuProps {
  fmt: GameFormat;
  pace: Pace;
  dif: Difficulty;
  mods: Modifiers;
  playerColor: string;
  theme: ThemeMode;
  soundOn: boolean;
  hapticOn: boolean;
  initialRoomCode?: string;
  mpConnecting?: boolean;
  mpError?: string | null;
  savedSession?: SavedMpSession | null;
  onChangeFmt: (f: GameFormat) => void;
  onChangePace: (p: Pace) => void;
  onChangeDif: (d: Difficulty) => void;
  onChangeMods: (m: Modifiers) => void;
  onChangeColor: (c: string) => void;
  onToggleTheme: () => void;
  onToggleSound: () => void;
  onToggleHaptic: () => void;
  onPlay: () => void;
  onHowToPlay: () => void;
  onCreateRoom: (name: string) => void;
  onJoinRoom: (code: string, name: string) => void;
  onRejoinSession?: () => void;
  onDismissSavedSession?: () => void;
}

export const StartMenu: React.FC<StartMenuProps> = ({
  fmt,
  pace,
  dif,
  mods,
  playerColor,
  theme,
  soundOn,
  hapticOn,
  initialRoomCode = '',
  mpConnecting = false,
  mpError = null,
  savedSession = null,
  onChangeFmt,
  onChangePace,
  onChangeDif,
  onChangeMods,
  onChangeColor,
  onToggleTheme,
  onToggleSound,
  onToggleHaptic,
  onPlay,
  onHowToPlay,
  onCreateRoom,
  onJoinRoom,
  onRejoinSession,
  onDismissSavedSession,
}) => {
  const [tab, setTab] = useState<'solo' | 'mp'>(initialRoomCode ? 'mp' : 'solo');
  const [playerName, setPlayerName] = useState(getInitialName);
  const [roomCode, setRoomCode] = useState(initialRoomCode);
  const [modsOpen, setModsOpen] = useState(false);
  const modCount = activeModNames(mods).length;

  const effectiveName = playerName.trim() || 'Player';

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

            <div className="seg">
              <button type="button" className={tab === 'solo' ? 'on' : ''} onClick={() => setTab('solo')}>
                Solo / CPU
              </button>
              <button
                type="button"
                className={`${tab === 'mp' ? 'on' : ''} flex items-center justify-center gap-1.5`}
                onClick={() => setTab('mp')}
              >
                <Users size={15} />
                <span>Room (2–4)</span>
              </button>
            </div>

            <div>
              <span className="sheet-label" style={{ marginTop: 2 }}>
                Your color
              </span>
              <ColorPicker value={playerColor} onChange={onChangeColor} compact />
            </div>
          </div>

          <div className="menu-card-body flex flex-col gap-3">
            {tab === 'solo' ? (
              <>
                <div>
                  <span className="sheet-label" style={{ marginTop: 2 }}>
                    Game format
                  </span>
                  <div className="seg">
                    {(['1v1', '1v2', '2v1', '2v2'] as const).map((v) => (
                      <button
                        key={v}
                        type="button"
                        className={fmt === v ? 'on' : ''}
                        onClick={() => onChangeFmt(v)}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                  <p className="menu-fmt-desc m-0 mt-1.5 text-xs font-bold" style={{ color: 'var(--ink2)' }}>
                    {FORMAT_DESC[fmt]}
                  </p>
                </div>

                <div>
                  <span className="sheet-label" style={{ marginTop: 2 }}>
                    Pace
                  </span>
                  <div className="seg">
                    {(['Live', 'Turns'] as const).map((v) => (
                      <button
                        key={v}
                        type="button"
                        className={pace === v ? 'on' : ''}
                        onClick={() => onChangePace(v)}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="sheet-label" style={{ marginTop: 2 }}>
                    CPU level
                  </span>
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
                  <span className="sheet-label" style={{ marginTop: 2 }}>
                    Modifiers
                  </span>
                  <div className="seg">
                    <button type="button" className={modCount ? 'on' : ''} onClick={() => setModsOpen(true)}>
                      {modCount ? `${modCount} on · Edit` : 'Off · Edit'}
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="flex flex-col gap-2.5">
                <div>
                  <span className="sheet-label" style={{ marginTop: 2 }}>
                    Your name
                  </span>
                  <input
                    type="text"
                    maxLength={14}
                    value={playerName}
                    onChange={(e) => {
                      setPlayerName(e.target.value);
                      savePlayerName(e.target.value);
                    }}
                    placeholder="Player"
                    className="w-full rounded-xl px-3 py-2 text-base font-extrabold outline-none"
                    style={{
                      background: 'var(--bg)',
                      border: '2px solid var(--line)',
                      color: 'var(--ink)',
                    }}
                  />
                </div>

                <div className="h-px my-0.5" style={{ background: 'var(--line)' }} />

                <div className="flex flex-col gap-2">
                  <span className="sheet-label" style={{ marginTop: 0 }}>
                    Create or join a room
                  </span>

                  <div>
                    <span className="sheet-label" style={{ marginTop: 0 }}>
                      Room modifiers
                    </span>
                    <div className="seg">
                      <button type="button" className={modCount ? 'on' : ''} onClick={() => setModsOpen(true)}>
                        {modCount ? `${modCount} on · Edit` : 'Off · Edit'}
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="flip w-full menu-create-btn"
                    style={{ minHeight: 48, fontSize: 17 }}
                    disabled={mpConnecting}
                    onClick={() => onCreateRoom(effectiveName)}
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
                      onClick={() => onJoinRoom(roomCode.trim(), effectiveName)}
                    >
                      Join Room
                    </button>
                  </div>
                </div>

                {mpError && (
                  <p className="m-0 text-xs font-extrabold" style={{ color: 'var(--red)' }}>
                    {mpError}
                  </p>
                )}

                <p className="m-0 text-xs font-bold" style={{ color: 'var(--ink2)' }}>
                  Up to 4 players · pick your team &amp; add CPUs inside the room.
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="menu-actions mb-auto flex flex-col gap-2.5">
          {tab === 'solo' && (
            <button
              type="button"
              className="flip w-full menu-play-btn"
              style={{ minHeight: 54, fontSize: 20 }}
              onClick={onPlay}
            >
              Play Match
            </button>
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

      {modsOpen && <ModifiersModal mods={mods} onChange={onChangeMods} live={tab === 'solo' ? pace === 'Live' : true} onClose={() => setModsOpen(false)} />}
    </div>
  );
};
