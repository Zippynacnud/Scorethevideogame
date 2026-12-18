import type { Modifiers } from './modifiers';
import type { Card, CoinOutcome, Difficulty, DockView, Pace, PlayerMeta, Team } from './types';

export interface LobbyPlayer {
  id: string;
  name: string;
  team: Team;
  human: boolean;
  color: string;
  connected: boolean;
  isHost: boolean;
}

export interface RoomLobbyState {
  code: string;
  hostId: string;
  pace: Pace;
  dif: Difficulty;
  mods: Modifiers;
  players: LobbyPlayer[];
  started: boolean;
}

export type ServerDockView =
  | Omit<Extract<DockView, { kind: 'message' }>, 'onPick'> & { promptId?: string }
  | Extract<DockView, { kind: 'coin' }>
  | Extract<DockView, { kind: 'countdown' }>
  | Extract<DockView, { kind: 'reveal' }>
  | Extract<DockView, { kind: 'tradeResult' }>;

export interface MatchPublicState {
  code: string;
  hostId: string;
  live: boolean;
  dif: Difficulty;
  mods: Modifiers;
  over: boolean;
  winnerTeam: Team | null;
  winnerId: string | null;
  turnPlayerId: string;
  order: string[];
  players: Record<string, PlayerMeta & { connected: boolean; handCount: number }>;
  pos: Record<string, string>;
  trophies: Record<string, number>;
}

export interface PlayerPrivateState {
  myId: string;
  myTeam: Team;
  hand: Card[];
  legalMoves: string[];
  tilePromptId?: string;
  dock: ServerDockView;
  pickMode: null | {
    promptId: string;
    kind: 'discard' | 'challengePick' | 'tradeOffer' | 'tradeRespond';
    role?: 'atk' | 'def';
    requiredCount?: number;
    fromName?: string;
  };
  idle: boolean;
}

export type ClientMessage =
  | { type: 'room:create'; name: string; color?: string }
  | { type: 'room:join'; code: string; name: string; token?: string; color?: string }
  | { type: 'room:leave' }
  | { type: 'lobby:switchTeam'; team: Team }
  | { type: 'lobby:setColor'; color: string }
  | { type: 'lobby:addCpu'; team: Team }
  | { type: 'lobby:removeCpu'; cpuId: string }
  | { type: 'lobby:setConfig'; pace?: Pace; dif?: Difficulty; mods?: Modifiers }
  | { type: 'lobby:start' }
  | { type: 'lobby:rematch' }
  | { type: 'lobby:backToLobby' }
  | { type: 'game:dockPick'; promptId: string; value: string }
  | { type: 'game:tilePick'; promptId: string; tileKey: string }
  | { type: 'game:cardPick'; promptId: string; cardIds: number[] }
  | { type: 'game:playRunCard'; cardId?: number }
  | { type: 'game:tradeRequest' }
  | { type: 'game:tradeRespond'; promptId: string; accept: boolean; cardIds: number[] };

export type MatchSound =
  | 'move'
  | 'coinTick'
  | 'coinOut'
  | 'beepLow'
  | 'beepHigh'
  | 'boom'
  | 'cdGo'
  | 'cdTick'
  | 'trophy'
  | 'win'
  | 'lose';

export interface ChipFlash {
  color: string;
  label?: string;
}

export type ServerMessage =
  | { type: 'room:joined'; code: string; playerId: string; token: string; lobby: RoomLobbyState }
  | { type: 'room:error'; message: string }
  | { type: 'room:left' }
  | { type: 'lobby:state'; lobby: RoomLobbyState }
  | { type: 'game:state'; match: MatchPublicState; self: PlayerPrivateState }
  | { type: 'game:sound'; sound: MatchSound; outcome?: CoinOutcome; progress?: number }
  | { type: 'game:chipFlash'; playerId: string; color: string; label?: string; durationMs?: number }
  | { type: 'game:toast'; message: string }
  | { type: 'game:confetti' };
