import { useCallback, useEffect, useRef, useState } from 'react';
import { MatchEngine, type MatchPlayerInit } from '../game/match/MatchEngine';
import type { ChipFlash, ClientMessage, MatchPublicState, PlayerPrivateState } from '../game/mpTypes';
import type { Difficulty, GameFormat, Team } from '../game/types';
import { playMatchSound } from '../lib/matchSound';
import { ROLL_MS, spawnConfetti } from '../lib/ui';

const ME = 'me';

const TEAM_COLORS: Record<Team, [string, string]> = {
  B: ['#38b6ff', '#8e5cf0'],
  T: ['#555555', '#ff6fb1'],
};

function buildPlayers(fmt: GameFormat): MatchPlayerInit[] {
  const mine = fmt === '2v1' || fmt === '2v2' ? 2 : 1;
  const theirs = fmt === '1v2' || fmt === '2v2' ? 2 : 1;
  const players: MatchPlayerInit[] = [{ id: ME, team: 'B', human: true, name: 'You', color: TEAM_COLORS.B[0] }];
  if (mine > 1) players.push({ id: 'm1', team: 'B', human: false, name: 'CPU', color: TEAM_COLORS.B[1] });
  for (let i = 0; i < theirs; i++) {
    players.push({ id: `t${i + 1}`, team: 'T', human: false, name: 'CPU', color: TEAM_COLORS.T[i] });
  }
  return players;
}

interface Options {
  showToast: (text: string) => void;
  dif: Difficulty;
  /** Called when the player leaves the finished game ("Menu"). */
  onExit: () => void;
  /** Called whenever a game (re)starts. */
  onStarted: (fmt: GameFormat, live: boolean) => void;
}

/** Single-player: the same MatchEngine the server uses, running locally with CPU opponents. */
export function useSoloMatch({ showToast, dif, onExit, onStarted }: Options) {
  const [snapshot, setSnapshot] = useState<{ match: MatchPublicState; self: PlayerPrivateState } | null>(null);
  const [chipFlash, setChipFlash] = useState<Record<string, ChipFlash | null>>({});
  const engineRef = useRef<MatchEngine | null>(null);
  const lastConfig = useRef<{ fmt: GameFormat; live: boolean }>({ fmt: '1v1', live: true });
  const cbRef = useRef({ showToast, onExit, onStarted });
  cbRef.current = { showToast, onExit, onStarted };

  const getEngine = useCallback((): MatchEngine => {
    if (!engineRef.current) {
      const engine: MatchEngine = new MatchEngine(
        {
          isConnected: () => true,
          stateChanged: () => setSnapshot({ match: engine.publicState(), self: engine.privateState(ME) }),
          meta: () => ({ code: 'SOLO', hostId: ME }),
          sound: (_id, sound) => playMatchSound(sound),
          toast: (_id, message) => cbRef.current.showToast(message),
          chipFlash: (_id, f) => {
            setChipFlash((prev) => ({ ...prev, [f.playerId]: { color: f.color, label: f.label } }));
            window.setTimeout(() => setChipFlash((prev) => ({ ...prev, [f.playerId]: null })), f.durationMs || 1400);
          },
          confetti: () => spawnConfetti(),
        },
        { rollMs: ROLL_MS }
      );
      engineRef.current = engine;
    }
    return engineRef.current;
  }, []);

  // Keep difficulty live-adjustable during a game
  useEffect(() => {
    engineRef.current?.setDifficulty(dif);
  }, [dif]);

  useEffect(() => () => engineRef.current?.stop(), []);

  const start = useCallback(
    (fmt: GameFormat, live: boolean) => {
      const engine = getEngine();
      lastConfig.current = { fmt, live };
      setChipFlash({});
      setSnapshot(null);
      cbRef.current.onStarted(fmt, live);
      engine.start({ players: buildPlayers(fmt), pace: live ? 'Live' : 'Turns', dif });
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
        start(lastConfig.current.fmt, lastConfig.current.live);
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
