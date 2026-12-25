/**
 * Game modifiers, ported from the companion app. Pure data + helpers, shared by the
 * engine, the server (validation) and the client (menu), so the rules live in one place.
 */

export type ModKey = 'blitz' | 'scout' | 'burst' | 'greed' | 'flop' | 'rspeed' | 'portals' | 'equalizer' | 'dread' | 'bigboard' | 'freedom' | 'trading';

/** Dread depth: which of the opponent's tiles block Energy. */
export const DREAD_ZONES = ['red and orange', 'red'] as const;

/** The speed-style modifiers cycle through these (index 0 = normal = off). */
export const SPEED_LABELS = ['Normal', 'Fast', 'Faster', 'Slower', 'Slow'] as const;
/** Coin roll length relative to normal. Same ratios as the companion app (800, 400, 600, 1100, 1500 ms). */
export const ROLL_FACTORS = [1, 0.5, 0.75, 1.375, 1.875] as const;
export const FLOP_TYPES = ['cards', 'runs', 'cards or runs'] as const;
export const FLOP_SECS = [2, 3, 5, 8, 12] as const;
export const FLOP_STREAK = 5;

export interface Modifiers {
  blitz: boolean;
  scout: boolean;
  burst: boolean;
  greed: boolean;
  flop: boolean;
  /** The far-left and far-right tiles of each row link to each other (never up or down). */
  portals: boolean;
  /** Each player's flips alternate Run, Card, Run, Card. No chance involved. */
  equalizer: boolean;
  /** No Energy cards for a player challenging in enemy territory. */
  dread: boolean;
  /** One extra ring of tiles (69 instead of 41). */
  bigboard: boolean;
  /** Each flip, the player chooses Run or Card. */
  freedom: boolean;
  /** Index into DREAD_ZONES. */
  dreadZoneIdx: number;
  /** Index into SPEED_LABELS / ROLL_FACTORS. 0 = off. */
  rspeedIdx: number;
  /** Index into TRADING_LABELS: whenever, only at breaks, or never. */
  tradingIdx: number;
  /** Soccer mode (picked on the setup screen, not a modifier card). */
  soccer: boolean;
  /** Index into FLOP_TYPES. */
  flopType: number;
  /** Index into FLOP_SECS. */
  flopSecsIdx: number;
}

export const DEFAULT_MODIFIERS: Modifiers = {
  blitz: false,
  scout: false,
  burst: false,
  greed: false,
  flop: false,
  portals: false,
  equalizer: false,
  dread: false,
  bigboard: false,
  freedom: false,
  dreadZoneIdx: 0,
  rspeedIdx: 0,
  tradingIdx: 0,
  soccer: false,
  flopType: 0,
  flopSecsIdx: 2,
};

/** Modifiers that only mean something with the Live pace's real-time flipping. */
export const LIVE_ONLY: ReadonlySet<ModKey> = new Set<ModKey>(['flop']);

/** Modifiers whose rules are built. The menu shows the rest as "Coming soon" and the server forces them off. */
export const BREAK_EVERY = 30;
export const BREAK_SECS = 30;
export const TRADING_LABELS = ['Whenever', `Every ${BREAK_EVERY} flips`, 'Off'] as const;

export const IMPLEMENTED: ReadonlySet<ModKey> = new Set<ModKey>(['blitz', 'scout', 'burst', 'greed', 'flop', 'rspeed', 'portals', 'equalizer', 'dread', 'bigboard', 'freedom', 'trading']);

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
  { key: 'equalizer', name: 'Equalizer', desc: 'Flips alternate Run, Card, Run, Card. No luck' },
  { key: 'freedom', name: 'Freedom', desc: 'Choose Run or Card on every flip' },
  { key: 'trading', name: 'Trading', desc: 'When teammates can trade cards. Breaks last 30 seconds' },
  { key: 'rspeed', name: 'Roll speed', desc: 'Adjust roll speed' },
  { key: 'portals', name: 'Portals', desc: 'From a side edge, jump to the same row on the opposite edge' },
  { key: 'dread', name: 'Dread', desc: 'No Energy for you on enemy {zone} tiles' },
  { key: 'bigboard', name: 'Big Board', desc: 'An extra ring of tiles: 69 instead of 41' },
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
    portals: on('portals'),
    equalizer: on('equalizer'),
    dread: on('dread'),
    bigboard: on('bigboard'),
    freedom: on('freedom'),
    dreadZoneIdx: int(r.dreadZoneIdx, DREAD_ZONES.length, d.dreadZoneIdx),
    rspeedIdx: IMPLEMENTED.has('rspeed') ? int(r.rspeedIdx, SPEED_LABELS.length, 0) : 0,
    flopType: int(r.flopType, FLOP_TYPES.length, d.flopType),
    soccer: r.soccer === true,
    tradingIdx: int(r.tradingIdx, TRADING_LABELS.length, 0),
    flopSecsIdx: int(r.flopSecsIdx, FLOP_SECS.length, d.flopSecsIdx),
  };
  if (m.blitz && m.scout) m.scout = false; // opposite ends of the same dial
  // Freedom replaces the flip with a choice, so the coin-odds modifiers do nothing and Flop could be forced.
  if (m.freedom) m.blitz = m.scout = m.equalizer = m.flop = false;
  // Equalizer replaces the coin's randomness, so anything that leans on chance is switched off.
  if (m.equalizer) {
    m.blitz = false;
    m.scout = false;
    m.flop = false; // five identical flips in a row can never happen when flips alternate
  }
  return m;
}

export function isModOn(m: Modifiers, k: ModKey): boolean {
  if (k === 'rspeed') return m.rspeedIdx !== 0;
  if (k === 'trading') return m.tradingIdx !== 0;
  return m[k];
}

export function activeModNames(m: Modifiers): string[] {
  return MOD_DEFS.filter((d) => isModOn(m, d.key)).map((d) => d.name);
}

/** Does a streak of this coin outcome count towards Flop under the chosen type? */
export function flopCounts(m: Modifiers, out: 'RUN' | 'CARD'): boolean {
  return m.flopType === 2 || (m.flopType === 0 && out === 'CARD') || (m.flopType === 1 && out === 'RUN');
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
  if (k === 'trading') next.tradingIdx = (m.tradingIdx + 1) % TRADING_LABELS.length;
  else if (k === 'rspeed') next.rspeedIdx = (m.rspeedIdx + 1) % SPEED_LABELS.length;
  else next[k] = !m[k];
  if (k === 'blitz' && next.blitz) next.scout = false;
  if (k === 'scout' && next.scout) next.blitz = false;
  // Turning on something that conflicts with Equalizer turns Equalizer off; turning Equalizer on clears them (sanitize).
  if ((k === 'blitz' || k === 'scout' || k === 'flop') && next[k]) next.equalizer = false;
  if ((k === 'blitz' || k === 'scout' || k === 'flop' || k === 'equalizer') && next[k]) next.freedom = false;
  if (k === 'freedom' && next.freedom) next.blitz = next.scout = next.equalizer = next.flop = false;
  return sanitizeModifiers(next);
}
