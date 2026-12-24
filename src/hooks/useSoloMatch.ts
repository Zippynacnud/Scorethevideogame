import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_PLAYER_COLOR } from '../game/colors';
import { MatchEngine, type MatchPlayerInit } from '../game/match/MatchEngine';
import { DEFAULT_MODIFIERS, type Modifiers } from '../game/modifiers';
import type { ChipFlash, ClientMessage, MatchPublicState, PlayerPrivateState } from '../game/mpTypes';
import { playMatchSound } from '../lib/matchSound';
import { reuse } from '../lib/share';
import { ROLL_MS, spawnConfetti } from '../lib/ui';

const ME = 'me';

interface Options {
  showToast: (text: string) => void;
  playerColor?: string;
  /** Called when the player leaves the finished game ("Menu"). */
  onExit: () => void;
  /** Called whenever a game (re)starts. */
  onStarted: (live: boolean) => void;
}

/** Single-player: the same MatchEngine the server uses, running locally with CPU opponents. */
export function useSoloMatch({ showToast, playerColor = DEFAULT_PLAYER_COLOR, onExit, onStarted }: Options) {
  const [snapshot, setSnapshot] = useState<{ match: MatchPublicState; self: PlayerPrivateState } | null>(null);
  const [chipFlash, setChipFlash] = useState<Record<string, ChipFlash | null>>({});
  const engineRef = useRef<MatchEngine | null>(null);
  const lastConfig = useRef<{ players: MatchPlayerInit[]; live: boolean; mods: Modifiers }>({
    players: [],
    live: true,
    mods: DEFAULT_MODIFIERS,
  });
  const colorRef = useRef(playerColor);
  colorRef.current = playerColor;
  const cbRef = useRef({ showToast, onExit, onStarted });
  cbRef.current = { showToast, onExit, onStarted };

  const getEngine = useCallback((): MatchEngine => {
    if (!engineRef.current) {
      const engine: MatchEngine = new MatchEngine(
        {
          isConnected: () => true,
          stateChanged: () => {
            const next = { match: engine.publicState(), self: engine.privateState(ME) };
            setSnapshot((prev) => (prev ? reuse(prev, next) : next));
          },
          meta: () => ({ code: 'SOLO', hostId: ME }),
          sound: (_id, sound) => playMatchSound(sound),
          toast: (_id, message) => cbRef.current.showToast(message),
          chipFlash: (_id, f) => {
            setChipFlash((prev) => ({ ...prev, [f.playerId]: { color: f.color, label: f.label } }));
            window.setTimeout(() => setChipFlash((prev) => ({ ...prev, [f.playerId]: null })), f.durationMs || 1200);
          },
          confetti: () => spawnConfetti(),
        },
        { rollMs: ROLL_MS }
      );
      engineRef.current = engine;
    }
    return engineRef.current;
  }, []);

  // Keep the player color live-adjustable during a game
  useEffect(() => {
    engineRef.current?.setPlayerColor(ME, playerColor);
  }, [playerColor]);

  useEffect(() => () => engineRef.current?.stop(), []);

  const start = useCallback(
    (players: MatchPlayerInit[], live: boolean, mods: Modifiers = DEFAULT_MODIFIERS) => {
      const engine = getEngine();
      lastConfig.current = { players, live, mods };
      setChipFlash({});
      setSnapshot(null);
      cbRef.current.onStarted(live);
      const withColor = players.map((p) => (p.id === ME ? { ...p, color: colorRef.current } : p));
      engine.start({ players: withColor, pace: live ? 'Live' : 'Turns', dif: 'med', mods });
    },
    [getEngine]
  );

  /** Start the last game again, with the same teams. */
  const restart = useCallback(
    (live: boolean = lastConfig.current.live) => start(lastConfig.current.players, live, lastConfig.current.mods),
    [start]
  );

  const stop = useCallback(() => {
    engineRef.current?.stop();
    setSnapshot(null);
    setChipFlash({});
  }, []);

  const setPaused = useCallback((paused: boolean) => engineRef.current?.setPaused(paused), []);

  /** Same message protocol as an online room, handled locally. */
  const send = useCallback(
    (msg: ClientMessage) => {
      if (msg.type === 'lobby:rematch') {
        restart();
      } else if (msg.type === 'lobby:backToLobby') {
        stop();
        cbRef.current.onExit();
      } else {
        engineRef.current?.handle(ME, msg);
      }
    },
    [restart, stop]
  );

  return { match: snapshot?.match ?? null, self: snapshot?.self ?? null, chipFlash, start, restart, stop, setPaused, send };
}
