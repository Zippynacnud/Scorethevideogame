import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_MODIFIERS, sanitizeModifiers, toggleModifier } from '../src/game/modifiers.ts';

test('Freedom switches off the coin-odds modifiers and Flop, and they switch it off', () => {
  const m = sanitizeModifiers({ freedom: true, blitz: true, equalizer: true, flop: true, burst: true });
  assert.deepEqual([m.freedom, m.blitz, m.equalizer, m.flop, m.burst], [true, false, false, false, true]);
  for (const k of ['blitz', 'scout', 'equalizer', 'flop'] as const) {
    const next = toggleModifier(m, k);
    assert.equal(next[k], true);
    assert.equal(next.freedom, false);
    assert.equal(toggleModifier(toggleModifier(DEFAULT_MODIFIERS, k), 'freedom')[k], false);
  }
});
