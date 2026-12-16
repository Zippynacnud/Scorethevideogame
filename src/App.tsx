import { useEffect, useState } from 'react';
import { HowToPlayModal } from './components/HowToPlayModal';
import { MultiplayerGame } from './components/MultiplayerGame';
import { MultiplayerLobby } from './components/MultiplayerLobby';
import { SettingsModal } from './components/SettingsModal';
import { StartMenu } from './components/StartMenu';
import { fx } from './game/sound';
import type { Difficulty, GameFormat, Pace, ThemeMode } from './game/types';
import { useMultiplayerClient } from './hooks/useMultiplayerClient';
import { useSoloMatch } from './hooks/useSoloMatch';
import { useToast } from './hooks/useToast';
import { ROLL_MS, getInitialRoomCode, getInitialTheme, type Screen } from './lib/ui';

export default function App() {
  const [screen, setScreen] = useState<Screen>('menu');
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [fmt, setFmt] = useState<GameFormat>('1v1');
  const [pace, setPace] = useState<Pace>('Live');
  const [dif, setDif] = useState<Difficulty>('med');
  const [soundOn, setSoundOn] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [initialRoomCode] = useState(getInitialRoomCode);

  const { toastMsg, showToast } = useToast();
  const mp = useMultiplayerClient({ showToast, setScreen });

  const [gameKey, setGameKey] = useState(0);

  const solo = useSoloMatch({
    showToast,
    dif,
    onExit: () => setScreen('menu'),
    onStarted: (nextFmt, nextLive) => {
      setFmt(nextFmt);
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
    fx.on = soundOn;
  }, [soundOn]);

  // Unlock Web Audio on first user interaction
  useEffect(() => {
    const unlock = () => {
      fx.ac();
    };
    document.addEventListener('pointerdown', unlock, { once: true });
    return () => document.removeEventListener('pointerdown', unlock);
  }, []);

  // Pause the single-player match while Settings / How to Play is open
  const { setPaused } = solo;
  useEffect(() => {
    setPaused(screen === 'playing' && (settingsOpen || guideOpen));
  }, [setPaused, screen, settingsOpen, guideOpen]);

  const toggleTheme = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'));
  const toggleSound = () => {
    setSoundOn((prev) => !prev);
    fx.ac();
  };

  const handleReturnToMenu = () => {
    solo.stop();
    setSettingsOpen(false);
    setGuideOpen(false);
    setScreen('menu');
  };

  return (
    <>
      {screen === 'menu' ? (
        <StartMenu
          fmt={fmt}
          pace={pace}
          dif={dif}
          theme={theme}
          soundOn={soundOn}
          initialRoomCode={initialRoomCode}
          mpConnecting={mp.connecting}
          mpError={mp.error}
          onChangeFmt={setFmt}
          onChangePace={setPace}
          onChangeDif={setDif}
          onToggleTheme={toggleTheme}
          onToggleSound={toggleSound}
          onPlay={() => solo.start(fmt, pace === 'Live')}
          onHowToPlay={() => setGuideOpen(true)}
          onCreateRoom={(name) => {
            fx.ac();
            mp.createRoom(name);
          }}
          onJoinRoom={(code, name) => {
            fx.ac();
            mp.joinRoom(code, name);
          }}
        />
      ) : screen === 'mpLobby' && mp.lobby ? (
        <MultiplayerLobby
          lobby={mp.lobby}
          myId={mp.myId}
          theme={theme}
          soundOn={soundOn}
          copied={mp.copied}
          errorMsg={mp.error}
          onCopyLink={mp.copyInvite}
          onSwitchTeam={(team) => mp.send({ type: 'lobby:switchTeam', team })}
          onAddCpu={(team) => mp.send({ type: 'lobby:addCpu', team })}
          onRemoveCpu={(cpuId) => mp.send({ type: 'lobby:removeCpu', cpuId })}
          onSetConfig={(cfg) => mp.send({ type: 'lobby:setConfig', ...cfg })}
          onStart={() => mp.send({ type: 'lobby:start' })}
          onLeave={mp.leaveRoom}
          onToggleTheme={toggleTheme}
          onToggleSound={toggleSound}
        />
      ) : screen === 'mpPlaying' && mp.match && mp.self ? (
        <MultiplayerGame
          match={mp.match}
          self={mp.self}
          rollMs={ROLL_MS}
          theme={theme}
          soundOn={soundOn}
          chipFlash={mp.chipFlash}
          onSend={mp.send}
          onOpenGuide={() => setGuideOpen(true)}
          onToggleTheme={toggleTheme}
          onToggleSound={toggleSound}
          onLeaveRoom={mp.leaveRoom}
        />
      ) : screen === 'playing' && solo.match && solo.self ? (
        <MultiplayerGame
          key={gameKey}
          solo
          match={solo.match}
          self={solo.self}
          rollMs={ROLL_MS}
          theme={theme}
          soundOn={soundOn}
          chipFlash={solo.chipFlash}
          onSend={solo.send}
          onOpenGuide={() => setGuideOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          onToggleTheme={toggleTheme}
          onToggleSound={toggleSound}
          onLeaveRoom={handleReturnToMenu}
        />
      ) : null}

      <HowToPlayModal open={guideOpen} onClose={() => setGuideOpen(false)} />

      <SettingsModal
        open={settingsOpen}
        fmt={fmt}
        pace={pace}
        dif={dif}
        theme={theme}
        soundOn={soundOn}
        onChangeDif={setDif}
        onChangeTheme={setTheme}
        onChangeSound={(on) => {
          setSoundOn(on);
          fx.ac();
        }}
        onClose={() => setSettingsOpen(false)}
        onNewGame={(newFmt, newPace) => solo.start(newFmt, newPace === 'Live')}
        onMainMenu={handleReturnToMenu}
      />

      <div id="toast" className={toastMsg ? 'show' : ''}>
        {toastMsg || ''}
      </div>
    </>
  );
}
