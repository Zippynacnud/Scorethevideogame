/**
 * Structural sharing: returns `prev` (same reference) wherever `next` is deeply equal to it.
 * Server/engine state arrives as brand-new objects on every update; running it through this
 * keeps unchanged slices (players, hand, board positions...) referentially stable so
 * React.memo'd components can skip re-rendering.
 */
export function reuse<T>(prev: T, next: T): T {
  if (prev === next) return prev;
  if (!prev || !next || typeof prev !== 'object' || typeof next !== 'object') return next;

  if (Array.isArray(prev) || Array.isArray(next)) {
    if (!Array.isArray(prev) || !Array.isArray(next)) return next;
    let same = prev.length === next.length;
    const out = next.map((n, i) => {
      const r = reuse(prev[i], n);
      if (r !== prev[i]) same = false;
      return r;
    });
    return (same ? prev : out) as T;
  }

  const p = prev as Record<string, unknown>;
  const n = next as Record<string, unknown>;
  const nKeys = Object.keys(n);
  let same = Object.keys(p).length === nKeys.length;
  const out: Record<string, unknown> = {};
  for (const k of nKeys) {
    const r = reuse(p[k], n[k]);
    if (r !== p[k] || !(k in p)) same = false;
    out[k] = r;
  }
  return (same ? prev : out) as T;
}
