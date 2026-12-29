import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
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
  onTutorial: () => void;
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
  onTutorial,
  onHowToPlay,
  onCreateRoom,
  onJoinRoom,
  onRejoinSession,
  onDismissSavedSession,
}) => {
  const [friends, setFriends] = useState(Boolean(initialRoomCode));
  const [roomCode, setRoomCode] = useState(initialRoomCode);
  const friendsRef = useRef<HTMLDivElement | null>(null);
  const actionsRef = useRef<HTMLDivElement | null>(null);
  const playSoloBtnRef = useRef<HTMLButtonElement | null>(null);
  const swallowClickRef = useRef(false);
  const cleanupSwallowRef = useRef<(() => void) | null>(null);
  const [scoreSlide, setScoreSlide] = useState(64);
  const effectiveName = () => getInitialName().trim() || 'Player';

  useEffect(() => {
    return () => {
      cleanupSwallowRef.current?.();
      cleanupSwallowRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    const updateSlide = () => {
      const btn = playSoloBtnRef.current;
      const actions = actionsRef.current;
      if (!btn || !actions) return;
      const gap = parseFloat(window.getComputedStyle(actions).rowGap || '10') || 10;
      setScoreSlide(btn.offsetHeight + gap);
    };
    updateSlide();
    window.addEventListener('resize', updateSlide);
    return () => window.removeEventListener('resize', updateSlide);
  }, []);

  useEffect(() => {
    if (!friends) return;
    const onPointerDown = (e: PointerEvent) => {
      if (friendsRef.current && !friendsRef.current.contains(e.target as Node)) {
        // Swallow the synthetic click fired on pointerup so closing the drawer
        // never clicks through to a button that fades back in at the same spot.
        cleanupSwallowRef.current?.();
        swallowClickRef.current = true;
        let timerId: number | null = null;
        const remove = () => {
          if (timerId !== null) {
            window.clearTimeout(timerId);
            timerId = null;
          }
          document.removeEventListener('click', onCaptureClick, true);
          document.removeEventListener('pointerup', onPointerEnd, true);
          document.removeEventListener('pointercancel', onPointerEnd, true);
          swallowClickRef.current = false;
          if (cleanupSwallowRef.current === remove) {
            cleanupSwallowRef.current = null;
          }
        };
        const onCaptureClick = (ev: MouseEvent) => {
          ev.preventDefault();
          ev.stopPropagation();
          remove();
        };
        const onPointerEnd = () => {
          timerId = window.setTimeout(remove, 80);
        };
        cleanupSwallowRef.current = remove;
        document.addEventListener('click', onCaptureClick, true);
        document.addEventListener('pointerup', onPointerEnd, true);
        document.addEventListener('pointercancel', onPointerEnd, true);
        setFriends(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [friends]);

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
          className={`menu-card-slot mt-auto${friends ? ' friends-open' : ''}`}
          style={{ '--score-slide': `${scoreSlide}px` } as React.CSSProperties}
        >
          <div
            className="menu-card rounded-2xl p-4 flex flex-col gap-3"
            style={{ background: 'var(--panel)', border: '2px solid var(--line)' }}
          >
          <div className="menu-card-intro flex flex-col items-center text-center gap-3 w-full">
            <div className="flex flex-col items-center justify-center gap-1 w-full">
              <h1
                className="m-0 font-extrabold uppercase tracking-wider"
                style={{ fontSize: 'clamp(26px, min(8vw, 6.5dvh), 36px)', lineHeight: 1.05, color: 'var(--ink)' }}
              >
                Score
              </h1>
              <p className="m-0 mt-1 text-sm font-bold tracking-wide" style={{ color: 'var(--ink2)' }}>
                A FAST-PACED, SOCCER-THEMED VIDEO GAME
              </p>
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
        </div>

        <div ref={actionsRef} className="menu-actions mb-auto flex flex-col gap-2.5">
          <button
            ref={playSoloBtnRef}
            type="button"
            className={`flip w-full menu-play-btn menu-fade-btn menu-fade-up${friends ? ' menu-btn-dimmed' : ''}`}
            style={{ minHeight: 54, fontSize: 20 }}
            disabled={friends}
            aria-hidden={friends}
            tabIndex={friends ? -1 : 0}
            onClick={() => {
              if (friends || swallowClickRef.current) return;
              onPlaySolo();
            }}
          >
            Play solo
          </button>
          <div ref={friendsRef} className="friends-drawer-wrap flex flex-col w-full">
            <button
              type="button"
              className="flip alt w-full friends-toggle-btn"
              style={{ minHeight: 50, fontSize: 18 }}
              aria-expanded={friends}
              onClick={() => setFriends((open) => !open)}
            >
              <span>Play with friends</span>
              <span className={`drawer-caret${friends ? ' open' : ''}`} aria-hidden="true" />
            </button>
            <div className={`friends-drawer${friends ? ' open' : ''}`} aria-hidden={!friends}>
              <div className="friends-drawer-inner">
                <button
                  type="button"
                  className="flip w-full menu-create-btn"
                  style={{ minHeight: 48, fontSize: 17 }}
                  disabled={!friends || mpConnecting}
                  tabIndex={friends ? 0 : -1}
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
                    disabled={!friends}
                    tabIndex={friends ? 0 : -1}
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
                    disabled={!friends || mpConnecting || roomCode.trim().length < 4}
                    tabIndex={friends ? 0 : -1}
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
            </div>
          </div>
          <div className="menu-secondary-row flex gap-2.5 w-full">
            <button
              type="button"
              className={`flip alt flex-1 menu-guide-btn menu-fade-btn menu-fade-down${friends ? ' menu-btn-dimmed' : ''}`}
              style={{ minHeight: 46, fontSize: 16 }}
              disabled={friends}
              aria-hidden={friends}
              tabIndex={friends ? -1 : 0}
              onClick={() => {
                if (friends || swallowClickRef.current) return;
                onTutorial();
              }}
            >
              Tutorial
            </button>
            <button
              type="button"
              className={`flip alt flex-1 menu-guide-btn menu-fade-btn menu-fade-down${friends ? ' menu-btn-dimmed' : ''}`}
              style={{ minHeight: 46, fontSize: 16 }}
              disabled={friends}
              aria-hidden={friends}
              tabIndex={friends ? -1 : 0}
              onClick={() => {
                if (friends || swallowClickRef.current) return;
                onHowToPlay();
              }}
            >
              How to Play
            </button>
          </div>
        </div>
      </main>

    </div>
  );
};
