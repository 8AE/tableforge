import assert from 'node:assert/strict';
import test from 'node:test';
import { hasProjectBoards, normalizeProjectSpells } from '../server/projectSpells.js';

test('board validation rejects malformed entries and spell normalization preserves them for validation', () => {
  const good = { id: 'valid' };
  assert.equal(hasProjectBoards({ boards: [good] }), true);
  for (const boards of [[null], [[]], ['board'], [good, null]]) {
    const state = { boards };
    assert.equal(hasProjectBoards(state), false);
    assert.deepEqual(normalizeProjectSpells(state), state);
  }
});

test('project persistence defaults invalid template fields and drops malformed side hints', () => {
  const validEffect = { id: 'valid', spellId: 'fireball', sideHint: { x: 0, y: -0.5 } };
  const invalidEffects = [null, [], { x: '1', y: 2 }, { x: 1 }, { x: Infinity, y: 2 }]
    .map((sideHint, id) => ({ id, spellId: 'fireball', sideHint }));
  const boards = [
    { spellTemplates: { metric: 'bogus', rule: 7 }, effects: [validEffect, ...invalidEffects] },
    { spellTemplates: { metric: '555', rule: 'touch' } },
    { spellTemplates: { metric: '5105', rule: 'bogus' } },
    { id: 'legacy', effects: [{ id: 'old', spellId: 'fireball' }] },
  ];
  const result = normalizeProjectSpells({ boards, activeBoardId: 'legacy' });
  assert.deepEqual(result, {
    activeBoardId: 'legacy',
    boards: [
      { spellTemplates: { metric: 'euclid', rule: 'center' }, effects: [
        validEffect, ...invalidEffects.map(({ id, spellId }) => ({ id, spellId })),
      ] },
      boards[1],
      { spellTemplates: { metric: '5105', rule: 'center' } },
      boards[3],
    ],
  });
  assert.equal(boards[0].spellTemplates.metric, 'bogus');
  assert.equal(boards[0].effects[1].sideHint, null);
});
