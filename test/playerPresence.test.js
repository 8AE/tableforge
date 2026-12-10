import assert from 'node:assert/strict';
import test from 'node:test';
import { createPlayerPresence, playerLocationsHeader, PLAYER_TTL_MS } from '../server/playerPresence.js';
import { parsePlayerLocations, playerAction, playerAckTiming, restorePlayerBoard, sameLocations } from '../src/lib/playerPresence.js';

const projectId = 'campaign';
const boardId = 'target';
const previous = [[projectId, 'previous']];
const target = [[projectId, boardId]];

test('location equality ignores ordering and duplicate displays at the same location', () => {
  assert.equal(sameLocations([], []), true);
  assert.equal(sameLocations([...previous, ...target], [...target, ...previous, ...target]), true);
  assert.equal(sameLocations(previous, target), false);
  assert.equal(sameLocations(target, [...target, ['other', boardId]]), false);
  assert.equal(sameLocations([['a,b', 'c']], [['a', 'b,c']]), false);
  assert.equal(sameLocations([[null, null]], []), false);
});

test('the player locations header decodes escaped IDs and distinguishes empty from invalid', () => {
  const locations = [['campaign', 'room,[%]" 🐉'], [null, null]];
  assert.deepEqual(parsePlayerLocations(encodeURIComponent(JSON.stringify(locations))), locations);
  assert.deepEqual(parsePlayerLocations('%5B%5D'), []);
  for (const invalid of [null, '', '%', '%7B%7D', '[[1,2]]', '[[null,"board"]]', '[["campaign"]]']) {
    assert.equal(parsePlayerLocations(invalid), null);
  }
});

test('the player action scopes attempts to the viewed board and accepts late confirmation', () => {
  const pending = { boardId, status: 'pending' };
  const timedOut = { boardId, status: 'timed-out' };
  assert.equal(playerAction(previous, projectId, boardId, pending), 'pending');
  assert.equal(playerAction(previous, projectId, boardId, timedOut), 'failed');
  assert.equal(playerAction(previous, projectId, 'other', timedOut), 'ready');
  assert.equal(playerAction(target, projectId, boardId, timedOut), 'confirmed');
  assert.equal(playerAction([...previous, ...target], projectId, boardId, timedOut), 'failed');
  assert.equal(playerAction([['other-campaign', boardId]], projectId, boardId), 'ready');
});

test('the locations header keeps the two newest distinct locations and the GM sees mixed presence', () => {
  let now = 100;
  const presence = createPlayerPresence({ now: () => now++ });
  for (let i = 0; i < 28; i++) presence.report(`window-${i}`, projectId, `room-${i}`, 1);
  presence.report('previous', projectId, 'previous', 1);
  presence.report('target-one', projectId, boardId, 1);
  presence.report('target-two', projectId, boardId, 1);

  const locations = parsePlayerLocations(playerLocationsHeader(presence.read()));
  assert.deepEqual(locations, [...previous, ...target]);
  assert.equal(playerAction(locations, projectId, boardId, null, boardId), 'ready');
  assert.equal(playerAction(locations, projectId, 'room-27', null, 'room-27'), 'ready');
});

test('a saved board is a neutral starting location until players confirm it', () => {
  assert.equal(playerAction([], projectId, boardId, null, boardId), 'will-start');
  assert.equal(playerAction([], projectId, 'another', null, boardId), 'ready');
  assert.equal(playerAction(previous, projectId, boardId, null, boardId), 'ready');
  assert.equal(playerAction(target, projectId, boardId, null, boardId), 'confirmed');
});

test('a failed save restores the previous player board while preserving later edits', () => {
  const state = { playerBoardId: boardId, activeBoardId: 'edited-board' };
  const restored = restorePlayerBoard(state, boardId, 'previous');
  assert.deepEqual(restored, { ...state, playerBoardId: 'previous' });
  assert.equal(restorePlayerBoard(restored, boardId, 'older'), restored);
  assert.equal(playerAction([], projectId, boardId, { boardId, status: 'save-failed' }, restored.playerBoardId), 'failed');
  assert.equal(playerAction(target, projectId, boardId, { boardId, status: 'save-failed' }), 'failed');
  assert.equal(playerAction([], projectId, 'previous', { boardId, status: 'save-failed' }, restored.playerBoardId), 'will-start');
});

test('acknowledgement timing clamps overrides and falls back for non-finite values', () => {
  assert.deepEqual(playerAckTiming(), { timeoutMs: 10000, pollMs: 400 });
  assert.deepEqual(playerAckTiming({ timeoutMs: 5, pollMs: 10 }), { timeoutMs: 1000, pollMs: 50 });
  assert.deepEqual(playerAckTiming({ timeoutMs: 90000, pollMs: 75 }), { timeoutMs: 30000, pollMs: 75 });
  assert.deepEqual(playerAckTiming({ timeoutMs: NaN, pollMs: Infinity }), playerAckTiming());
});

test('departure removes only its client immediately and rejects stale heartbeats', () => {
  const presence = createPlayerPresence({ now: () => 100 });
  presence.report('first', projectId, boardId, 1);
  presence.report('second', projectId, boardId, 1);
  presence.remove('first', 2);
  presence.report('first', projectId, boardId, 1);
  assert.equal(presence.read().length, 1);
  presence.report('first', projectId, boardId, 3);
  presence.remove('first', 2);
  assert.equal(presence.read().length, 2);
});

test('presence refreshes, follows clients across projects and prunes expired entries on read', () => {
  let now = 100;
  const presence = createPlayerPresence({ now: () => now });
  presence.report('first', projectId, 'previous', 1);
  presence.report('second', projectId, boardId, 1);
  now += PLAYER_TTL_MS - 1;
  assert.equal(presence.read().length, 2);
  presence.report('first', 'another-campaign', 'another-board', 2);
  presence.report('first', projectId, 'previous', 1);
  now += 1;
  assert.deepEqual(presence.read(), [
    { projectId: 'another-campaign', boardId: 'another-board', seenAt: now - 1 },
  ]);
  now += PLAYER_TTL_MS;
  assert.deepEqual(presence.read(), []);
});

test('presence is bounded and stores only independent snapshots of display locations', () => {
  const presence = createPlayerPresence({ now: () => 100, capacity: 2 });
  const project = Object.freeze({ id: projectId, updatedAt: 'stored stamp', state: Object.freeze({ playerBoardId: boardId }) });
  const savedProject = JSON.stringify(project);
  presence.report('first', project.id, project.state.playerBoardId, 1);
  presence.report('second', project.id, 'previous', 1);
  presence.report('third', 'other', 'their-board', 1);
  const snapshot = presence.read();
  assert.deepEqual(snapshot, [
    { projectId, boardId: 'previous', seenAt: 100 },
    { projectId: 'other', boardId: 'their-board', seenAt: 100 },
  ]);
  snapshot[0].boardId = 'mutated';
  assert.equal(presence.read()[0].boardId, 'previous');
  assert.equal(JSON.stringify(project), savedProject);
});
