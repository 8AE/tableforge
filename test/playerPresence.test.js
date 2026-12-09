import assert from 'node:assert/strict';
import test from 'node:test';
import { createPlayerPresence, PLAYER_TTL_MS } from '../server/playerPresence.js';
import { playerAction, playerAttemptStatus } from '../src/lib/playerPresence.js';

const projectId = 'campaign';
const boardId = 'target';
const previous = [[projectId, 'previous']];
const target = [[projectId, boardId]];

test('the GM action distinguishes disconnected, ready, pending, failed and confirmed', () => {
  assert.equal(playerAction([], projectId, boardId), 'no-player-view');
  assert.equal(playerAction(previous, projectId, boardId), 'ready');
  assert.equal(playerAction([...previous, ...target], projectId, boardId), 'ready');
  assert.equal(playerAction([['other-campaign', boardId]], projectId, boardId), 'ready');
  assert.equal(playerAction(previous, projectId, boardId, { status: 'pending' }), 'pending');
  assert.equal(playerAction(target, projectId, boardId, { status: 'failed' }), 'failed');
  assert.equal(playerAction(target, projectId, boardId), 'confirmed');
});

test('a saved player board alone does not confirm the top bar action', () => {
  const state = { playerBoardId: boardId };
  assert.equal(playerAction([], projectId, state.playerBoardId), 'no-player-view');
  assert.equal(playerAction(previous, projectId, state.playerBoardId), 'ready');
  assert.equal(playerAction(target, projectId, state.playerBoardId), 'confirmed');
});

test('a failed attempt can succeed on retry once every live player reports the target', () => {
  const attempt = { projectId, boardId, now: 5, deadline: 10 };
  assert.equal(playerAttemptStatus({ ...attempt, locations: [...previous, ...target] }), 'pending');
  assert.equal(playerAttemptStatus({ ...attempt, locations: target, publishFailed: true }), 'failed');
  assert.equal(playerAttemptStatus({ ...attempt, locations: target }), 'confirmed');
});

test('a disappearing player can unblock the remaining player, but an empty display still times out', () => {
  const attempt = { projectId, boardId, now: 5, deadline: 10 };
  assert.equal(playerAttemptStatus({ ...attempt, locations: [...target, ...previous] }), 'pending');
  assert.equal(playerAttemptStatus({ ...attempt, locations: target }), 'confirmed');
  assert.equal(playerAttemptStatus({ ...attempt, locations: [] }), 'pending');
  assert.equal(playerAttemptStatus({ ...attempt, locations: [], now: 10 }), 'failed');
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
