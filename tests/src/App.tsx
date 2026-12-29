import { lazy, Suspense, useEffect, useState } from 'react';
import { StartMenu } from './components/StartMenu';
import { fx } from './game/sound';
import type { Pace, ThemeMode } from './game/types';
import { useMultiplayerClient } from './hooks/useMultiplayerClient';
import { useSoloMatch } from './hooks/useSoloMatch';
import { useBackLayer } from './hooks/useBackLayer';
import { SOLO_ID, useSoloSetup } from './hooks/useSoloSetup';
import { useToast } from './hooks/useToast';
import {
  ROLL_MS,
  getInitialColor,
  getInitialHaptic,
  getInitialName,
  getInitialRoomCode,
  getInitialTheme,
  type Screen,
} from './lib/ui';

// Only the start menu is needed for first paint; the rest loads on demand (and is prefetched once idle).
const loadGameScreen = () => import('./components/GameScreen');
const loadLobby = () => import('./components/MultiplayerLobby');
const loadHowTo = () => import('./components/HowToPlayModal');
const loadSettings = () => import('./components/SettingsModal');
const loadTutorial = () => import('./components/TutorialScreen');
const GameScreen = lazy(() => loadGameScreen().then((m) => ({ default: m.GameScreen })));
const MultiplayerLobby = lazy(() => loadLobby().then((m) => ({ default: m.MultiplayerLobby })));
const HowToPlayModal = lazy(() => loadHowTo().then((m) => ({ default: m.HowToPlayModal })));
const SettingsModal = lazy(() => loadSettings().then((m) => ({ default: m.SettingsModal })));
const TutorialScreen = lazy(() => loadTutorial().then((m) => ({ default: m.TutorialScreen })));

export default function App() {
  const [screen, setScreen] = useState<Screen>('menu');
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [pace, setPace] = useState<Pace>('Live');
  const [playerColor, setPlayerColor] = useState<string>(getInitialColor);
  const [soundOn, setSoundOn] = useState(true);
  const [hapticOn, setHapticOn] = useState<boolean>(getInitialHaptic);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [initialRoomCode] = useState(getInitialRoomCode);

  const { toastMsg, showToast } = useToast();
  const mp = useMultiplayerClient({ showToast, setScreen });

  const [gameKey, setGameKey] = useState(0);
  const [setupOpen, setSetupOpen] = useState(false);
  const [soloName, setSoloName] = useState(getInitialName);
  const setup = useSoloSetup(soloName, playerColor);

  const solo = useSoloMatch({
    showToast,
    playerColor,
    onExit: () => setScreen('menu'),
    onStarted: (nextLive) => {
      setPace(nextLive ? 'Live' : 'Turns');
      setSettingsOpen(false);
      setGuideOpen(false);
      setGameKey((k) => k + 1); // remount the game view so hand animations reset
      setScreen('playing');
    },
  });

  // Theme -> document root (+ persist)
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem('score-theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem('score-color', playerColor);
    } catch {
      // ignore
    }
  }, [playerColor]);

  useEffect(() => {
    fx.on = soundOn;
  }, [soundOn]);

  useEffect(() => {
    fx.hapticOn = hapticOn;
    try {
      localStorage.setItem('score-haptic', hapticOn ? 'on' : 'off');
    } catch {
      // ignore
    }
  }, [hapticOn]);

  // Global tap haptic on all enabled button clicks (unless suppressed via data-no-tap-haptic)
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const btn = target?.closest('button');
      if (!btn) return;
      if (btn.disabled || btn.getAttribute('aria-disabled') === 'true') return;
      if (btn.dataset.noTapHaptic === '1') return;
      fx.tap();
    };
    document.addEventListener('click', onDocClick);
    return () => document.removeEventListener('click', onDocClick);
  }, []);

  // Unlock Web Audio on first user interaction
  useEffect(() => {
    const unlock = () => {
      fx.ac();
    };
    document.addEventListener('pointerdown', unlock, { once: true });
    return () => document.removeEventListener('pointerdown', unlock);
  }, []);

  // Warm the lazy chunks once the menu is idle so starting a game doesn't wait on the network.
  useEffect(() => {
    const warm = () => {
      void loadGameScreen();
      void loadHowTo();
      void loadSettings();
      void loadLobby();
      void loadTutorial();
    };
    const w = window as Partial<Pick<Window, 'requestIdleCallback' | 'cancelIdleCallback'>>;
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(warm, { timeout: 3000 });
      return () => w.cancelIdleCallback?.(id);
    }
    const id = window.setTimeout(warm, 1200);
    return () => window.clearTimeout(id);
  }, []);

  // Android Back: step out one level at a time. Leaving a match or a room asks first.
  const [confirmLeave, setConfirmLeave] = useState(false);
  const inRoom = screen === 'mpLobby' || screen === 'mpPlaying';
  const askLeave = () => setConfirmLeave(true);
  useBackLayer(screen === 'menu' && setupOpen, () => setSetupOpen(false));
  useBackLayer(screen === 'tutorial', () => setScreen('menu'));
  useBackLayer(screen === 'playing' || inRoom, askLeave);
  useBackLayer(settingsOpen, () => setSettingsOpen(false));
  useBackLayer(guideOpen, () => setGuideOpen(false));
  useBackLayer(confirmLeave, () => setConfirmLeave(false));
  useEffect(() => setConfirmLeave(false), [screen]);

  // Pause the single-player match while Settings, How to Play or the leave question is open
  const { setPaused } = solo;
  useEffect(() => {
    setPaused(screen === 'playing' && (settingsOpen || guideOpen || confirmLeave));
  }, [setPaused, screen, settingsOpen, guideOpen, confirmLeave]);

  const toggleTheme = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'));
  const toggleSound = () => {
    setSoundOn((prev) => !prev);
    fx.ac();
  };
  const setHaptic = (next: boolean) => {
    fx.hapticOn = next;
    setHapticOn(next);
    if (next) fx.tap();
  };
  const toggleHaptic = () => setHaptic(!hapticOn);

  const handleReturnToMenu = () => {
    solo.stop();
    setSettingsOpen(false);
    setGuideOpen(false);
    setScreen('menu');
  };

  return (
    <>
      <Suspense fallback={null}>
        {screen === 'menu' ? (
          setupOpen ? (
            <MultiplayerLobby
              solo
              lobby={setup.lobby}
              myId={SOLO_ID}
              theme={theme}
              soundOn={soundOn}
              hapticOn={hapticOn}
              copied={false}
              errorMsg={null}
              onCopyLink={() => {}}
              onSwitchTeam={setup.switchTeam}
              onSetColor={setPlayerColor}
              onSetName={setSoloName}
              onAddCpu={setup.addCpu}
              onRemoveCpu={setup.removeCpu}
              onSetCpuLevel={setup.setCpuLevel}
              onSetConfig={setup.setConfig}
              onStart={() => solo.start(setup.players, setup.live, setup.mods)}
              onLeave={() => setSetupOpen(false)}
              onToggleTheme={toggleTheme}
              onToggleSound={toggleSound}
              onToggleHaptic={toggleHaptic}
            />
          ) : (
            <StartMenu
              theme={theme}
              soundOn={soundOn}
              hapticOn={hapticOn}
              initialRoomCode={initialRoomCode}
              mpConnecting={mp.connecting}
              mpError={mp.error}
              savedSession={mp.savedSession}
              onToggleTheme={toggleTheme}
              onToggleSound={toggleSound}
              onToggleHaptic={toggleHaptic}
              onPlaySolo={() => setSetupOpen(true)}
              onTutorial={() => setScreen('tutorial')}
              onHowToPlay={() => setGuideOpen(true)}
              onCreateRoom={(name) => {
                fx.ac();
                mp.createRoom(name, playerColor, setup.mods);
              }}
              onJoinRoom={(code, name) => {
                fx.ac();
                mp.joinRoom(code, name, playerColor);
              }}
              onRejoinSession={() => {
                fx.ac();
                mp.rejoinSavedSession();
              }}
              onDismissSavedSession={mp.dismissSavedSession}
            />
          )
        ) : screen === 'mpLobby' && mp.lobby ? (
          <MultiplayerLobby
            lobby={mp.lobby}
            myId={mp.myId}
            theme={theme}
            soundOn={soundOn}
            hapticOn={hapticOn}
            copied={mp.copied}
            errorMsg={mp.error}
            onCopyLink={mp.copyInvite}
            onSwitchTeam={(team) => mp.send({ type: 'lobby:switchTeam', team })}
            onSetColor={(color) => {
              setPlayerColor(color);
              mp.send({ type: 'lobby:setColor', color });
            }}
            onAddCpu={(team) => mp.send({ type: 'lobby:addCpu', team })}
            onRemoveCpu={(cpuId) => mp.send({ type: 'lobby:removeCpu', cpuId })}
            onSetConfig={(cfg) => mp.send({ type: 'lobby:setConfig', ...cfg })}
            onStart={() => mp.send({ type: 'lobby:start' })}
            onSetName={(name) => mp.send({ type: 'lobby:setName', name })}
            onSetCpuLevel={(cpuId, dif) => mp.send({ type: 'lobby:setCpuLevel', cpuId, dif })}
            onLeave={mp.leaveRoom}
            onToggleTheme={toggleTheme}
            onToggleSound={toggleSound}
            onToggleHaptic={toggleHaptic}
          />
        ) : screen === 'mpPlaying' && mp.match && mp.self ? (
          <GameScreen
            match={mp.match}
            self={mp.self}
            rollMs={ROLL_MS}
            theme={theme}
            soundOn={soundOn}
            hapticOn={hapticOn}
            chipFlash={mp.chipFlash}
            onSend={mp.send}
            onOpenGuide={() => setGuideOpen(true)}
            onToggleTheme={toggleTheme}
            onToggleSound={toggleSound}
            onToggleHaptic={toggleHaptic}
            onLeaveRoom={mp.leaveRoom}
          />
        ) : screen === 'playing' && solo.match && solo.self ? (
          <GameScreen
            key={gameKey}
            solo
            paused={settingsOpen || guideOpen || confirmLeave}
            match={solo.match}
            self={solo.self}
            rollMs={ROLL_MS}
            theme={theme}
            soundOn={soundOn}
            hapticOn={hapticOn}
            chipFlash={solo.chipFlash}
            onSend={solo.send}
            onOpenGuide={() => setGuideOpen(true)}
            onOpenSettings={() => setSettingsOpen(true)}
            onToggleTheme={toggleTheme}
            onToggleSound={toggleSound}
            onToggleHaptic={toggleHaptic}
            onLeaveRoom={handleReturnToMenu}
          />
        ) : screen === 'tutorial' ? (
          <TutorialScreen
            theme={theme}
            soundOn={soundOn}
            onToggleTheme={toggleTheme}
            onToggleSound={toggleSound}
            onPlaySolo={() => {
              setSetupOpen(true);
              setScreen('menu');
            }}
            onExit={() => setScreen('menu')}
          />
        ) : null}

      </Suspense>

      <Suspense fallback={null}>
        {guideOpen && <HowToPlayModal open onClose={() => setGuideOpen(false)} />}
      </Suspense>

      <Suspense fallback={null}>
        {settingsOpen && (
          <SettingsModal
            open
            pace={pace}
            playerColor={playerColor}
            theme={theme}
            soundOn={soundOn}
            hapticOn={hapticOn}
            onChangeColor={setPlayerColor}
            onChangeTheme={setTheme}
            onChangeSound={(on) => {
              setSoundOn(on);
              fx.ac();
            }}
            onChangeHaptic={setHaptic}
            onClose={() => setSettingsOpen(false)}
            onNewGame={(newPace) => solo.restart(newPace === 'Live')}
            onMainMenu={handleReturnToMenu}
          />
        )}
      </Suspense>

      {confirmLeave && (
        <div className="sheet" style={{ zIndex: 200 }} onClick={(e) => e.target === e.currentTarget && setConfirmLeave(false)}>
          <div className="box" role="alertdialog" aria-label="Leave?">
            <h2>{screen === 'mpLobby' ? 'Leave the room?' : 'Leave the game?'}</h2>
            <div className="flex flex-col gap-3 mt-3">
            <button type="button" className="flip w-full" onClick={() => setConfirmLeave(false)}>
              Stay
            </button>
            <button
              type="button"
              className="flip alt w-full"
              onClick={() => {
                setConfirmLeave(false);
                if (inRoom) mp.leaveRoom();
                else handleReturnToMenu();
              }}
            >
              Leave
            </button>
            </div>
          </div>
        </div>
      )}

      <div id="toast" className={toastMsg ? 'show' : ''} role="status" aria-live="polite">
        {toastMsg || ''}
      </div>
    </>
  );
}
