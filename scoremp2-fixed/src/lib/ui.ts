import type { ThemeMode } from '../game/types';

export type Screen = 'menu' | 'playing' | 'mpLobby' | 'mpPlaying';

export const REDUCED_MOTION =
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const ROLL_MS = REDUCED_MOTION ? 150 : 800;

export function spawnConfetti() {
  const colors = ['#ff3131', '#fd9150', '#fddc5c', '#5ec164', '#38b6ff', '#8e5cf0'];
  for (let i = 0; i < 48; i++) {
    const e = document.createElement('i');
    e.className = 'cf';
    e.style.left = `${Math.random() * 100}%`;
    e.style.background = colors[i % 6];
    e.style.setProperty('--dx', `${Math.random() * 160 - 80}px`);
    e.style.animationDelay = `${Math.random() * 0.5}s`;
    e.style.animationDuration = `${1.8 + Math.random() * 1.4}s`;
    document.body.appendChild(e);
    window.setTimeout(() => e.remove(), 3800);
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

export function getInitialRoomCode(): string {
  if (typeof window === 'undefined') return '';
  return (new URLSearchParams(window.location.search).get('room') || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4);
}
