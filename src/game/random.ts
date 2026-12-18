/** All randomness used by the rules and the CPU players lives here, so it is easy to find (and to seed in tests). */

export function shuffle<T>(a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = a[i];
    a[i] = a[j];
    a[j] = t;
  }
  return a;
}

export function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

/** Cryptographically random coin flip, so the outcome can't be predicted. `pRun` is only ever changed by the Blitz/Scout modifiers. */
export function coinFlip(pRun = 0.5): 'RUN' | 'CARD' {
  const a = new Uint32Array(1);
  globalThis.crypto.getRandomValues(a);
  return a[0] / 4294967296 < pRun ? 'RUN' : 'CARD';
}
