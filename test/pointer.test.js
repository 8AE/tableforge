import assert from 'node:assert/strict';
import test from 'node:test';
import { LIVE_LASER_STALE_MS, shouldAcceptLiveEvent } from '../src/lib/liveEvent.js';
import { applyPointer, classifyPointer, pointerBoardId, prunePointers } from '../src/lib/pointer.js';

test('a click includes six screen pixels, a hold starts at 250 ms regardless of movement', () => {
  assert.equal(classifyPointer(249, 6), 'ping');
  assert.equal(classifyPointer(249, 6.01), null);
  assert.equal(classifyPointer(250, 0), 'laser');
  assert.equal(classifyPointer(300, 50), 'laser');
});

test('sixth ping evicts the oldest ping, leaving lasers and independent deadlines intact', () => {
  let items = applyPointer([], { kind: 'laser', id: 'a' }, 0);
  for (let i = 0; i < 6; i++) items = applyPointer(items, { kind: 'ping', id: String(i) }, i);
  assert.deepEqual(items.map(({ id }) => id), ['a', '1', '2', '3', '4', '5']);
  assert.equal(prunePointers(items, 2000).length, 5);
  assert.equal(prunePointers(items, 2001).length, 4);
  assert.deepEqual(prunePointers(items, 2005), []);
});

test('laser refresh uses local time, end and stale pruning affect only the matching laser', () => {
  const laser = { id: 'a', kind: 'laser', t: 999999 };
  let items = applyPointer([], laser, 0);
  items = applyPointer(items, { ...laser, id: 'b' }, 50);
  items = applyPointer(items, { ...laser, x: 8 }, 500);
  assert.equal(items.length, 2);
  assert.deepEqual(applyPointer(items, { kind: 'laser-end', id: 'a' }, 600).map(({ id }) => id), ['b']);
  assert.deepEqual(prunePointers(items, LIVE_LASER_STALE_MS + 499).map(({ x }) => x), [8]);
  assert.deepEqual(prunePointers(items, LIVE_LASER_STALE_MS + 500), []);
});

test('only the visible TV board accepts live pointers', () => {
  const accepts = (stage, hidden = false, id = 'b') =>
    shouldAcceptLiveEvent({ boardId: id }, pointerBoardId(stage, 'b', hidden));
  for (const stage of ['blackout', 'splash', 'handout', 'loading']) assert.equal(accepts(stage), false);
  assert.equal(accepts('board', true), false);
  assert.equal(accepts('board', false, 'other'), false);
  assert.equal(accepts('board'), true);
});
