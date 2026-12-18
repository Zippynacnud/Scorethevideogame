export type CardType = 'atk' | 'def' | 'en' | 'mid' | 'run' | 'yel' | 'red';

export interface Card {
  id: number;
  t: CardType;
  r: number;
}

export type Team = 'B' | 'T';
export type GameFormat = '1v1' | '1v2' | '2v1' | '2v2';
export const FORMAT_DESC: Record<GameFormat, string> = {
  '1v1': 'Classic duel: you vs one CPU opponent',
  '1v2': 'You solo vs two CPU opponents',
  '2v1': 'You and a CPU teammate vs one opponent',
  '2v2': 'Two teams of two · swap cards with your teammate',
};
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
