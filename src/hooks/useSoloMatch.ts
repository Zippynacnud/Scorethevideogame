import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_PLAYER_COLOR, pickTeamColor } from '../game/colors';
import { MatchEngine, type MatchPlayerInit } from '../game/match/MatchEngine';
import { DEFAULT_MODIFIERS, type Modifiers } from '../game/modifiers';
import type { ChipFlash, ClientMessage, MatchPublicState, PlayerPrivateState } from '../game/mpTypes';
import type { Difficulty, GameFormat } from '../game/types';
import { playMatchSound } from '../lib/matchSound';
import { reuse } from '../lib/share';
import { ROLL_MS, spawnConfetti } from '../lib/ui';

const ME = 'me';

function buildPlayers(fmt: GameFormat, playerColor: string): MatchPlayerInit[] {
  const mine = fmt === '2v1' || fmt === '2v2' ? 2 : 1;
  const theirs = fmt === '1v2' || fmt === '2v2' ? 2 : 1;
  const used = new Set<string>([playerColor]);
  const players: MatchPlayerInit[] = [{ id: ME, team: 'B', human: true, name: 'You', color: playerColor }];
  if (mine > 1) {
    const c = pickTeamColor('B', used);
    used.add(c);
    players.push({ id: 'm1', team: 'B', human: false, name: 'CPU', color: c });
  }
  for (let i = 0; i < theirs; i++) {
    const c = pickTeamColor('T', used);
    used.add(c);
    players.push({ id: `t${i + 1}`, team: 'T', human: false, name: 'CPU', color: c });
  }
  return players;
}

interface Options {
  showToast: (text: string) => void;
  dif: Difficulty;
  playerColor?: string;
  /** Called when the player leaves the finished game ("Menu"). */
  onExit: () => void;
  /** Called whenever a game (re)starts. */
  onStarted: (fmt: GameFormat, live: boolean) => void;
}

/** Single-player: the same MatchEngine the server uses, running locally with CPU opponents. */
export function useSoloMatch({ showToast, dif, playerColor = DEFAULT_PLAYER_COLOR, onExit, onStarted }: Options) {
  const [snapshot, setSnapshot] = useState<{ match: MatchPublicState; self: PlayerPrivateState } | null>(null);
  const [chipFlash, setChipFlash] = useState<Record<string, ChipFlash | null>>({});
  const engineRef = useRef<MatchEngine | null>(null);
  const lastConfig = useRef<{ fmt: GameFormat; live: boolean; mods: Modifiers }>({
    fmt: '1v1',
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

  // Keep difficulty & player color live-adjustable during a game
  useEffect(() => {
    engineRef.current?.setDifficulty(dif);
  }, [dif]);

  useEffect(() => {
    engineRef.current?.setPlayerColor(ME, playerColor);
  }, [playerColor]);

  useEffect(() => () => engineRef.current?.stop(), []);

  const start = useCallback(
    (fmt: GameFormat, live: boolean, mods: Modifiers = DEFAULT_MODIFIERS) => {
      const engine = getEngine();
      lastConfig.current = { fmt, live, mods };
      setChipFlash({});
      setSnapshot(null);
      cbRef.current.onStarted(fmt, live);
      engine.start({ players: buildPlayers(fmt, colorRef.current), pace: live ? 'Live' : 'Turns', dif, mods });
    },
    [getEngine, dif]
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
        start(lastConfig.current.fmt, lastConfig.current.live, lastConfig.current.mods);
      } else if (msg.type === 'lobby:backToLobby') {
        stop();
        cbRef.current.onExit();
      } else {
        engineRef.current?.handle(ME, msg);
      }
    },
    [start, stop]
  );

  return { match: snapshot?.match ?? null, self: snapshot?.self ?? null, chipFlash, start, stop, setPaused, send };
}
