import { useEffect, useState } from 'react';
import { isValidPlayerColor, pickTeamColor } from '../game/colors';
import type { MatchPlayerInit } from '../game/match/MatchEngine';
import { DEFAULT_MODIFIERS, sanitizeModifiers, type Modifiers } from '../game/modifiers';
import type { RoomLobbyState } from '../game/mpTypes';
import { MAX_PLAYERS, MAX_TEAM, type Difficulty, type Pace, type Team } from '../game/types';

const KEY = 'score-solo';
export const SOLO_ID = 'me';

interface Seat {
  id: string;
  team: Team;
  dif: Difficulty;
}
interface Setup {
  pace: Pace;
  mods: Modifiers;
  /** Everyone in the match, including the player (id "me"). */
  seats: Seat[];
}

const FIRST: Setup = {
  pace: 'Live',
  mods: DEFAULT_MODIFIERS,
  seats: [
    { id: SOLO_ID, team: 'B', dif: 'med' },
    { id: 'c1', team: 'T', dif: 'med' },
  ],
};

function load(): Setup {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || '') as Setup;
    const ok =
      s.seats.some((x) => x.id === SOLO_ID) &&
      s.seats.length <= MAX_PLAYERS &&
      (['B', 'T'] as const).every((t) => s.seats.filter((x) => x.team === t).length <= MAX_TEAM) &&
      s.seats.every((x) => (x.team === 'B' || x.team === 'T') && ['easy', 'med', 'hard'].includes(x.dif));
    if (ok) return { pace: s.pace === 'Turns' ? 'Turns' : 'Live', mods: sanitizeModifiers(s.mods), seats: s.seats };
  } catch {
    // nothing saved yet, or unreadable
  }
  return FIRST;
}

/** The solo match setup: the same team cards as an online room, kept on this device. */
export function useSoloSetup(name: string, color: string) {
  const [setup, setSetup] = useState<Setup>(load);
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(setup));
    } catch {
      // ignore
    }
  }, [setup]);

  const used = new Set<string>([isValidPlayerColor(color) ? color : '']);
  const players: MatchPlayerInit[] = setup.seats.map((s) => {
    if (s.id === SOLO_ID) return { id: s.id, team: s.team, human: true, name: name.trim() || 'You', color };
    const c = pickTeamColor(s.team, used);
    used.add(c);
    return { id: s.id, team: s.team, human: false, name: 'CPU', color: c, dif: s.dif };
  });
  const lobby: RoomLobbyState = {
    code: 'SOLO',
    hostId: SOLO_ID,
    pace: setup.pace,
    dif: 'med',
    mods: setup.mods,
    players: players.map((p) => ({ ...p, connected: true, isHost: p.id === SOLO_ID })),
    started: false,
  };
  const count = (seats: Seat[], team: Team) => seats.filter((s) => s.team === team).length;
  const seatsAs = (f: (seats: Seat[]) => Seat[]) => setSetup((p) => ({ ...p, seats: f(p.seats) }));

  return {
    lobby,
    players,
    live: setup.pace === 'Live',
    mods: setup.mods,
    addCpu: (team: Team) =>
      seatsAs((seats) => {
        if (seats.length >= MAX_PLAYERS || count(seats, team) >= MAX_TEAM) return seats;
        let n = 1;
        while (seats.some((s) => s.id === `c${n}`)) n++;
        return [...seats, { id: `c${n}`, team, dif: 'med' }];
      }),
    removeCpu: (id: string) => seatsAs((seats) => seats.filter((s) => s.id !== id || id === SOLO_ID)),
    setCpuLevel: (id: string, dif: Difficulty) =>
      seatsAs((seats) => seats.map((s) => (s.id === id ? { ...s, dif } : s))),
    switchTeam: (team: Team) =>
      seatsAs((seats) => {
        const me = seats.find((s) => s.id === SOLO_ID)!;
        if (me.team === team) return seats;
        // A full side trades places with one of its CPUs.
        const swap = count(seats, team) >= MAX_TEAM ? seats.find((s) => s.team === team) : undefined;
        return seats.map((s) => (s === me ? { ...s, team } : s === swap ? { ...s, team: me.team } : s));
      }),
    setConfig: (cfg: { pace?: Pace; mods?: Modifiers }) =>
      setSetup((p) => ({ ...p, pace: cfg.pace ?? p.pace, mods: cfg.mods ?? p.mods })),
  };
}
