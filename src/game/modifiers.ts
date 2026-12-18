/**
 * Game modifiers, ported from the companion app. Pure data + helpers, shared by the
 * engine, the server (validation) and the client (menu), so the rules live in one place.
 */

export type ModKey = 'blitz' | 'scout' | 'burst' | 'greed' | 'flop' | 'subs' | 'rspeed' | 'cool';

/** The speed-style modifiers cycle through these (index 0 = normal = off). */
export const SPEED_LABELS = ['Normal', 'Fast', 'Faster', 'Slower', 'Slow'] as const;
/** Coin roll length relative to normal. Same ratios as the companion app (800, 400, 600, 1100, 1500 ms). */
export const ROLL_FACTORS = [1, 0.5, 0.75, 1.375, 1.875] as const;
/** Minimum gap between a player's flips, in seconds (Live pace). */
export const COOL_SECS = [1, 0.3, 0.6, 1.6, 2.4] as const;
export const FLOP_TYPES = ['cards', 'runs', 'cards/runs'] as const;
export const FLOP_SECS = [2, 3, 5, 8, 12] as const;
export const FLOP_STREAK = 5;
export const SUBS_EVERY = [25, 50, 75, 100] as const;
export const SUBS_SECS = [5, 10, 15, 20, 25] as const;

export interface Modifiers {
  blitz: boolean;
  scout: boolean;
  burst: boolean;
  greed: boolean;
  flop: boolean;
  subs: boolean;
  /** Index into SPEED_LABELS / ROLL_FACTORS. 0 = off. */
  rspeedIdx: number;
  /** Index into SPEED_LABELS / COOL_SECS. 0 = off. */
  coolIdx: number;
  /** Index into FLOP_TYPES. */
  flopType: number;
  /** Index into FLOP_SECS. */
  flopSecsIdx: number;
  /** Index into SUBS_EVERY. */
  subsEveryIdx: number;
  /** Index into SUBS_SECS. */
  subsSecsIdx: number;
}

export const DEFAULT_MODIFIERS: Modifiers = {
  blitz: false,
  scout: false,
  burst: false,
  greed: false,
  flop: false,
  subs: false,
  rspeedIdx: 0,
  coolIdx: 0,
  flopType: 0,
  flopSecsIdx: 2,
  subsEveryIdx: 0,
  subsSecsIdx: 1,
};

/** Modifiers whose rules are built. The menu shows the rest as "Coming soon" and the server forces them off. */
export const IMPLEMENTED: ReadonlySet<ModKey> = new Set<ModKey>(['blitz', 'scout', 'burst', 'rspeed']);

export interface ModDef {
  key: ModKey;
  name: string;
  /** Plain description; `{…}` blanks are filled in by the menu for the configurable ones. */
  desc: string;
}

export const MOD_DEFS: readonly ModDef[] = [
  { key: 'blitz', name: 'Blitz', desc: 'Runs twice as likely' },
  { key: 'scout', name: 'Scout', desc: 'Cards twice as likely' },
  { key: 'burst', name: 'Burst', desc: 'Run becomes 1 or 2 spaces' },
  { key: 'greed', name: 'Greed', desc: 'Card becomes draw 2, then discard 2' },
  { key: 'flop', name: 'Flop', desc: 'Every 5 {type} in a row, block opponents for {secs} seconds' },
  { key: 'subs', name: 'Subs', desc: 'Every {every} rolls, teammates trade cards for {secs} seconds' },
  { key: 'rspeed', name: 'Roll speed', desc: 'Adjust roll speed' },
  { key: 'cool', name: 'Cooldown', desc: 'Adjust cooldown length' },
];

const int = (v: unknown, len: number, fallback: number): number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < len ? v : fallback;

/** Turn anything (a network payload, saved state, undefined) into a valid, fully-populated Modifiers. */
export function sanitizeModifiers(raw: unknown): Modifiers {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const d = DEFAULT_MODIFIERS;
  const on = (k: ModKey) => IMPLEMENTED.has(k) && r[k] === true;
  const m: Modifiers = {
    blitz: on('blitz'),
    scout: on('scout'),
    burst: on('burst'),
    greed: on('greed'),
    flop: on('flop'),
    subs: on('subs'),
    rspeedIdx: IMPLEMENTED.has('rspeed') ? int(r.rspeedIdx, SPEED_LABELS.length, 0) : 0,
    coolIdx: IMPLEMENTED.has('cool') ? int(r.coolIdx, SPEED_LABELS.length, 0) : 0,
    flopType: int(r.flopType, FLOP_TYPES.length, d.flopType),
    flopSecsIdx: int(r.flopSecsIdx, FLOP_SECS.length, d.flopSecsIdx),
    subsEveryIdx: int(r.subsEveryIdx, SUBS_EVERY.length, d.subsEveryIdx),
    subsSecsIdx: int(r.subsSecsIdx, SUBS_SECS.length, d.subsSecsIdx),
  };
  if (m.blitz && m.scout) m.scout = false; // opposite ends of the same dial
  return m;
}

export function isModOn(m: Modifiers, k: ModKey): boolean {
  if (k === 'rspeed') return m.rspeedIdx !== 0;
  if (k === 'cool') return m.coolIdx !== 0;
  return m[k];
}

export function activeModNames(m: Modifiers): string[] {
  return MOD_DEFS.filter((d) => isModOn(m, d.key)).map((d) => d.name);
}

/** Chance that a coin flip lands on RUN. */
export function pRun(m: Modifiers): number {
  return m.blitz ? 2 / 3 : m.scout ? 1 / 3 : 0.5;
}

export function rollFactor(m: Modifiers | undefined): number {
  return ROLL_FACTORS[m?.rspeedIdx ?? 0] ?? 1;
}

/** Tapping a modifier card: speed-style ones cycle, the rest toggle. Blitz and Scout switch each other off. */
export function toggleModifier(m: Modifiers, k: ModKey): Modifiers {
  const next = { ...m };
  if (k === 'rspeed') next.rspeedIdx = (m.rspeedIdx + 1) % SPEED_LABELS.length;
  else if (k === 'cool') next.coolIdx = (m.coolIdx + 1) % SPEED_LABELS.length;
  else next[k] = !m[k];
  if (k === 'blitz' && next.blitz) next.scout = false;
  if (k === 'scout' && next.scout) next.blitz = false;
  return sanitizeModifiers(next);
}
