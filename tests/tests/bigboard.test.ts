import test from 'node:test';
import assert from 'node:assert/strict';
import { BIG_TILES, TILES, cornerTiles, getLegalMoves, portalTiles, portalTwin, returnTiles, startTiles, targetGoal, hexDist } from '../src/game/board.ts';

test('Big Board has 69 tiles, contains the normal board, and keeps goals at the ends', () => {
  assert.equal(Object.keys(BIG_TILES).length, 69);
  for (const k of Object.keys(TILES)) assert.ok(BIG_TILES[k]);
  assert.equal(BIG_TILES[targetGoal('B', true)].goal, 1);
  assert.equal(BIG_TILES[targetGoal('T', true)].goal, 2);
  assert.equal(BIG_TILES['3,0'].goal, 0);
  assert.equal(BIG_TILES['3,6'].col, 'lime');
});

test('Big Board corners, starts and Portals are on the new side columns', () => {
  assert.deepEqual(startTiles('B', 3, true), ['-1,12', '7,12', '3,12']);
  assert.equal(portalTiles(true).length, 14);
  assert.equal(portalTwin('-1,12', true), '7,12');
  assert.equal(portalTwin('0,11', true), null);
  for (const k of cornerTiles('T', true)) assert.ok(BIG_TILES[k]);
  assert.equal(hexDist('-1,12', targetGoal('T', true)), 4);
});

test('Big Board moves and send-backs use the big shape', () => {
  const players = { a: { team: 'B' } } as any;
  const moves = getLegalMoves('a', 1, players, ['a'], { a: '0,11' }, { a: 0 }, {}, false, true);
  assert.ok(moves.includes('-1,12'));
  assert.deepEqual(returnTiles('B', [], true), ['-1,12', '7,12']);
});
