import type { Team } from './types.ts';

export interface PlayerColorOption {
  id: string;
  name: string;
  hex: string;
}

export const PLAYER_COLORS: PlayerColorOption[] = [
  { id: 'blue', name: 'Blue', hex: '#38b6ff' },
  { id: 'pink', name: 'Pink', hex: '#ff6fb1' },
  { id: 'purple', name: 'Purple', hex: '#8e5cf0' },
  { id: 'charcoal', name: 'Charcoal', hex: '#555555' },
  { id: 'red', name: 'Red', hex: '#ff3131' },
  { id: 'orange', name: 'Orange', hex: '#fd9150' },
  { id: 'green', name: 'Green', hex: '#27ae60' },
  { id: 'gold', name: 'Gold', hex: '#eab308' },
];

export const DEFAULT_PLAYER_COLOR = '#38b6ff';

export function isValidPlayerColor(color: unknown): color is string {
  return typeof color === 'string' && PLAYER_COLORS.some((c) => c.hex === color);
}

export function pickUnusedColor(used: Iterable<string>, preferredOrder: string[]): string {
  const taken = new Set(used);
  for (const hex of preferredOrder) {
    if (!taken.has(hex)) return hex;
  }
  for (const opt of PLAYER_COLORS) {
    if (!taken.has(opt.hex)) return opt.hex;
  }
  return PLAYER_COLORS[0].hex;
}

/** Preferred colors per team, in order, when a CPU (or a newcomer) needs a color nobody is using. */
export const TEAM_COLOR_ORDER: Record<Team, string[]> = {
  B: ['#38b6ff', '#8e5cf0', '#27ae60', '#eab308'],
  T: ['#555555', '#ff6fb1', '#ff3131', '#fd9150'],
};

export function pickTeamColor(team: Team, used: Iterable<string>): string {
  return pickUnusedColor(used, TEAM_COLOR_ORDER[team]);
}
