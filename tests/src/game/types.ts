export type CardType = 'atk' | 'def' | 'en' | 'mid' | 'run' | 'yel' | 'red';

export interface Card {
  id: number;
  t: CardType;
  r: number;
}

export type Team = 'B' | 'T';
export type Difficulty = 'easy' | 'med' | 'hard';
export type Pace = 'Live' | 'Turns';
export type ThemeMode = 'light' | 'dark';
export type Role = 'atk' | 'def';
export type CoinOutcome = 'RUN' | 'CARD';

export interface PlayerMeta {
  id: string;
  team: Team;
  human: boolean;
  n: string;
  f: string;
  color: string;
  connected?: boolean;
}

export interface Pile {
  deck: Card[];
  disc: Card[];
}

export interface HexTile {
  c: number;
  y: number;
  col: 'red' | 'orange' | 'green' | 'lime' | 'yellow';
  goal: 0 | 1 | 2;
}

export type DockView =
  | {
      kind: 'message';
      big: string;
      sub?: string;
      subDelayMs?: number;
      subKey?: string;
      cards?: Card[];
      tone?: '' | 'run' | 'card' | 'ch' | 'atk' | 'def' | 'yel';
      timerMs?: number;
      timerKey?: string;
      buttons?: { label: string; value: string; alt?: boolean; disabled?: boolean }[];
      onPick?: (value: string) => void;
    }
  | { kind: 'coin'; outcome: CoinOutcome; spinKey: number }
  | { kind: 'countdown'; count: number }
  | { kind: 'reveal'; title: string; oppName: string; oppCards: Card[]; oppTotal: number; myCards: Card[]; myTotal: number }
  | { kind: 'tradeResult'; count: number; received: Card[] };

/** How many card types a player can flag as needed at once. */
export const MAX_REQUESTS = 2;
export const CARD_TYPE_NAMES: Record<CardType, string> = {
  atk: 'Attack', def: 'Defense', mid: 'Midfielder', en: 'Energy', run: 'Run', yel: 'Yellow', red: 'Red',
};

/** Online room limits. */
export const MAX_TEAM = 3;
export const MAX_PLAYERS = MAX_TEAM * 2;
