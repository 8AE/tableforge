import test from 'node:test';
import assert from 'node:assert/strict';
import { makeBoard } from '../src/lib/board.js';
import { createRateLimit } from '../server/liveChannel.js';
import { doorVisibleToPlayer } from '../server/playerDoor.js';

test('door checks use the TV scene including the viewer, lighting and spell occlusion', () => {
  const board = makeBoard();
  board.doors = [{ id: 'gate', position: { x: 9, y: 7 }, state: 'closed' }];
  board.tokens = [{ ...board.tokens[0], lightingRules: '5e', controlledBy: 'Sam' }];
  const visible = (player) => doorVisibleToPlayer(board, 'gate', player);
  assert.ok(visible());
  board.lighting = { ...board.lighting, enabled: true, partyVision: 'per-player' };
  assert.equal(visible(), false);
  board.lighting.ambient = 'bright';
  assert.ok(visible('Sam'));
  assert.equal(visible('Other'), false);
  board.effects = [{ id: 'fog', spellId: 'fog-cloud', x: 9, y: 7, roundsLeft: 5, visibleToPlayers: true }];
  assert.equal(visible('Sam'), false);
});

test('the sliding window limits one client and expires after one second', () => {
  let now = 0;
  const allow = createRateLimit(2, () => now);
  assert.ok(allow('a'));
  now = 500;
  assert.ok(allow('a'));
  assert.equal(allow('a'), false);
  assert.ok(allow('b'));
  now = 1000;
  assert.ok(allow('a'));
  assert.equal(allow('a'), false);
});
