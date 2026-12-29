import { DEFAULT_PLAYER_COLOR, isValidPlayerColor } from '../game/colors';
import type { ThemeMode } from '../game/types';

export type Screen = 'menu' | 'playing' | 'mpLobby' | 'mpPlaying' | 'tutorial';

export const REDUCED_MOTION =
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const ROLL_MS = REDUCED_MOTION ? 130 : 680;

export function spawnConfetti() {
  const colors = ['#ff3131', '#fd9150', '#fddc5c', '#5ec164', '#38b6ff', '#8e5cf0'];
  for (let i = 0; i < 48; i++) {
    const e = document.createElement('i');
    e.className = 'cf';
    e.style.left = `${Math.random() * 100}%`;
    e.style.background = colors[i % 6];
    e.style.setProperty('--dx', `${Math.random() * 160 - 80}px`);
    e.style.animationDelay = `${Math.random() * 0.42}s`;
    e.style.animationDuration = `${1.53 + Math.random() * 1.19}s`;
    document.body.appendChild(e);
    window.setTimeout(() => e.remove(), 3300);
  }
}

export function getInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem('score-theme');
    if (saved === 'light' || saved === 'dark') return saved;
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
  } catch {
    // ignore
  }
  return 'light';
}

export function getInitialColor(): string {
  try {
    const saved = localStorage.getItem('score-color');
    if (isValidPlayerColor(saved)) return saved;
  } catch {
    // ignore
  }
  return DEFAULT_PLAYER_COLOR;
}

export function getInitialHaptic(): boolean {
  try {
    const saved = localStorage.getItem('score-haptic');
    if (saved === 'off') return false;
    if (saved === 'on') return true;
  } catch {
    // ignore
  }
  return true;
}

export interface SavedMpSession {
  code: string;
  name: string;
  token: string;
  color?: string;
}

const MP_SESSION_KEY = 'score-mp-session';
const PLAYER_NAME_KEY = 'score-name';

export function getSavedMpSession(): SavedMpSession | null {
  try {
    const raw = localStorage.getItem(MP_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedMpSession>;
    if (
      typeof parsed?.code === 'string' &&
      parsed.code.length === 4 &&
      typeof parsed?.name === 'string' &&
      typeof parsed?.token === 'string' &&
      parsed.token.length > 0
    ) {
      return {
        code: parsed.code.toUpperCase(),
        name: parsed.name,
        token: parsed.token,
        ...(typeof parsed.color === 'string' ? { color: parsed.color } : undefined),
      };
    }
  } catch {
    // ignore
  }
  return null;
}

export function saveMpSession(sess: SavedMpSession) {
  try {
    localStorage.setItem(MP_SESSION_KEY, JSON.stringify(sess));
  } catch {
    // ignore
  }
}

export function clearMpSession() {
  try {
    localStorage.removeItem(MP_SESSION_KEY);
  } catch {
    // ignore
  }
}

export function getInitialName(): string {
  try {
    return localStorage.getItem(PLAYER_NAME_KEY) || '';
  } catch {
    return '';
  }
}

export function savePlayerName(name: string) {
  try {
    localStorage.setItem(PLAYER_NAME_KEY, name);
  } catch {
    // ignore
  }
}

export function getInitialRoomCode(): string {
  if (typeof window === 'undefined') return '';
  return (new URLSearchParams(window.location.search).get('room') || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4);
}
