import type { CardType } from './types.ts';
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
  /** A CPU's own level. */
  dif?: Difficulty;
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

/** What a Subs participant sees: their teammate's whole hand, both offers, and who has marked what. */
export interface SubsView {
  windowId: number;
  leftMs: number;
  totalMs: number;
  mateId: string;
  mateName: string;
  mateHand: Card[];
  /** Card ids from my own hand that I'm offering. */
  myOffer: number[];
  /** Card ids from my teammate's hand that they're offering. */
  mateOffer: number[];
  /** Cards in my teammate's hand that I'd like to get. */
  myWant: number[];
  /** Cards in my hand that my teammate would like to get. */
  mateWant: number[];
  ready: boolean;
  mateReady: boolean;
  canReady: boolean;
  note?: string;
}

export interface PlayerPrivateState {
  myId: string;
  myTeam: Team;
  hand: Card[];
  legalMoves: string[];
  /** Card requests within this player's team. Never includes anything about opponents. */
  team: {
    requests: CardType[];
    mates: Record<string, CardType[]>;
    /** Set while a teammate's card is waiting to be paid back. */
    owe: null | { toId: string; gotCardId: number };
    /** The teammate who still has to send a card back to this player. */
    waitingOn: string | null;
  };
  tilePromptId?: string;
  dock: ServerDockView;
  pickMode: null | {
    promptId: string;
    kind: 'discard' | 'challengePick' | 'tradeOffer' | 'tradeRespond';
    role?: 'atk' | 'def';
    /** Dread: Energy cards can't be picked for this Challenge. */
    noEnergy?: boolean;
    requiredCount?: number;
    fromName?: string;
  };
  idle: boolean;
  /** Set only during a Subs window, and only for the two teammates swapping. */
  subs: SubsView | null;
}

export type ClientMessage =
  | { type: 'room:create'; name: string; color?: string; mods?: Modifiers }
  | { type: 'room:join'; code: string; name: string; token?: string; color?: string }
  | { type: 'room:leave' }
  | { type: 'lobby:switchTeam'; team: Team }
  | { type: 'lobby:setColor'; color: string }
  | { type: 'lobby:addCpu'; team: Team }
  | { type: 'lobby:removeCpu'; cpuId: string }
  | { type: 'lobby:setCpuLevel'; cpuId: string; dif: Difficulty }
  | { type: 'lobby:setName'; name: string }
  | { type: 'lobby:setConfig'; pace?: Pace; dif?: Difficulty; mods?: Modifiers }
  | { type: 'lobby:start' }
  | { type: 'lobby:rematch' }
  | { type: 'lobby:backToLobby' }
  | { type: 'game:dockPick'; promptId: string; value: string }
  | { type: 'game:tilePick'; promptId: string; tileKey: string }
  | { type: 'game:cardPick'; promptId: string; cardIds: number[] }
  | { type: 'game:playRunCard'; cardId?: number }
  | { type: 'game:request'; cardTypes: CardType[] }
  | { type: 'game:send'; toId: string; cardId: number }
  | { type: 'game:sendBack'; cardId: number }
  | { type: 'game:tradeRespond'; promptId: string; accept: boolean; cardIds: number[] }
  | { type: 'game:subsOffer'; cardIds: number[] }
  | { type: 'game:subsWant'; cardIds: number[] }
  | { type: 'game:subsReady'; ready: boolean };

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
