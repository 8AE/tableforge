import test from 'node:test';
import assert from 'node:assert/strict';
import { makeProject } from '../src/lib/board.js';
import { isProjectPayload, mergeProjects, pollRequestEtag, projectForPlayer } from '../src/lib/projectSync.js';

test('only project lists are accepted as sync payloads', () => {
  for (const payload of [undefined, null, { ok: true, updatedAt: new Date().toISOString() }, { projects: null }, { projects: {} }]) {
    assert.equal(isProjectPayload(payload), false);
  }
  assert.equal(isProjectPayload({ projects: [], openProjectId: null }), true);
  assert.equal(isProjectPayload({ projects: [makeProject('Player')], openProjectId: 'player' }), true);
});

test('an unchanged payload preserves the projects array and skips migrating its contents', () => {
  const first = makeProject('First');
  const second = makeProject('Second');
  const current = [first, second];
  const incoming = [first, second].map(({ id, updatedAt }) => ({
    id,
    updatedAt,
    get state() { throw new Error('Unchanged project state was accessed'); },
  }));
  assert.equal(mergeProjects(current, incoming, null), current);
});

test('merge migrates changed projects and reuses unchanged ones in server order', () => {
  const first = makeProject('First');
  const second = makeProject('Second');
  const changed = { ...first, updatedAt: '2020-01-01T00:00:00.000Z', state: {} };
  const merged = mergeProjects([first, second], [{ ...second }, changed], null);
  assert.equal(merged[0], second);
  assert.equal(merged[1].updatedAt, changed.updatedAt);
  assert.ok(merged[1].state.boards.length);
  assert.deepEqual(mergeProjects(merged, [{ ...second }], null), [second]);
});

test('merge preserves a newer pending local save', () => {
  const local = makeProject('Pending');
  const current = [local];
  const older = { ...local, updatedAt: '2020-01-01T00:00:00.000Z' };
  assert.equal(mergeProjects(current, [older], local.id), current);
  assert.notEqual(mergeProjects(current, [older], null), current);
});

test('merge refreshes projects without timestamps', () => {
  const local = makeProject('Before');
  delete local.updatedAt;
  const [merged] = mergeProjects([local], [{ ...local, name: 'After', state: {} }], null);
  assert.equal(merged.name, 'After');
  assert.ok(merged.state.boards.length);
});

test('polls reuse the validator only for the same pending save', () => {
  const etag = 'W/"projects"';
  const settled = { etag, pendingProjectId: null };
  const pending = { etag, pendingProjectId: 'a' };
  assert.equal(pollRequestEtag(null, null), null);
  assert.equal(pollRequestEtag(settled, null), etag);
  assert.equal(pollRequestEtag(pending, 'a'), etag);
  assert.equal(pollRequestEtag(settled, 'a'), null);
  assert.equal(pollRequestEtag(pending, 'b'), null);
  assert.equal(pollRequestEtag(pending, null), null);
});

test('merge returns a new project after an asset upload bumps updatedAt', () => {
  const local = { id: 'p1', name: 'Campaign', updatedAt: '2026-12-06T10:00:00.000Z', assets: [], state: makeProject('Campaign').state };
  const current = [local];
  const uploaded = { ...local, updatedAt: '2026-12-06T10:00:01.000Z', assets: [{ id: 'asset-1', path: '/api/projects/p1/assets/images/a.png' }] };
  const next = mergeProjects(current, [uploaded], null);
  assert.notEqual(next, current);
  assert.notEqual(next[0], local);
  assert.deepEqual(next[0].assets, uploaded.assets);
  assert.equal(next[0].updatedAt, uploaded.updatedAt);
});

test('merge keeps a pending local edit when an upload bumps the server stamp', () => {
  const base = makeProject('Campaign');
  const local = {
    ...base,
    updatedAt: '2026-12-06T10:00:00.000Z',
    assets: [],
    state: { ...base.state, boards: [{ ...base.state.boards[0], name: 'Edited board' }] },
  };
  const incoming = {
    ...base,
    updatedAt: '2026-12-06T10:00:01.000Z',
    assets: [{ id: 'asset-1', path: '/api/projects/p1/assets/images/a.png' }],
  };
  const [merged] = mergeProjects([local], [incoming], local.id);
  assert.equal(merged.state, local.state);
  assert.equal(merged.state.boards[0].name, 'Edited board');
  assert.deepEqual(merged.assets, incoming.assets);
  assert.equal(merged.updatedAt, incoming.updatedAt);
  const [replaced] = mergeProjects([local], [incoming], null);
  assert.equal(replaced.state.boards[0].name, base.state.boards[0].name);
  assert.deepEqual(replaced.assets, incoming.assets);
});

test('player projection strips tracker rows on all boards and preserves token turns through migration', () => {
  const project = makeProject();
  const tokens = [{ id: 'a', visible: false }, { id: 'b', layer: 'dm' }];
  const order = [{ combatantId: 'private' }, { tokenId: 'a' }, { tokenId: 'b', initiative: 5 }];
  const combatants = [{ id: 'private', name: 'Mage', hp: { cur: 3721, max: 9353 }, conditions: ['stunned'] }];
  project.state.boards = [0, 2].map((turn) => ({
    id: String(turn), tokens, combat: { active: true, turn, order, combatants },
  }));
  project.state.board = project.state.boards[0];
  const original = structuredClone(project);
  const projected = projectForPlayer(project);
  assert.deepEqual(project, original);
  assert.deepEqual(projected.state.boards[0].tokens, tokens);
  assert.deepEqual(projected.state.boards[1].combat.order, order.slice(1));
  assert.deepEqual(projectForPlayer(projected), projected);

  // Both a full broadcast from an older tab and a filtered poll reach the same state.
  for (const input of [project, projected]) {
    const [merged] = mergeProjects([], [input], null, 'player');
    for (const value of [projected, merged]) {
      assert.doesNotMatch(JSON.stringify(value), /combatants|combatantId|private|Mage|\b3721\b|\b9353\b|stunned/);
      const [hidden, visible] = value.state.boards;
      assert.equal(hidden.combat.active, true);
      assert.equal(hidden.combat.turn, -1);
      assert.equal(visible.combat.turn, 1);
      assert.equal(visible.combat.order[visible.combat.turn].tokenId, 'b');
    }
  }
  assert.equal(mergeProjects([], [project], null)[0].state.boards[0].combat.combatants[0].name, 'Mage');
});
