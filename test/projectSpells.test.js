import assert from 'node:assert/strict';
import test from 'node:test';
import { hasProjectBoards, normalizeProjectSpells } from '../server/projectSpells.js';
import { fixedColourSpellIds, isFixedColourSpell } from '../server/spellCatalog.js';

test('the server catalog identifies magical darkness and occluders as fixed colours', () => {
  assert.ok(fixedColourSpellIds.has('darkness'));
  assert.equal(isFixedColourSpell('fog-cloud'), true);
  assert.equal(isFixedColourSpell('fireball'), false);
  assert.equal(isFixedColourSpell('unknown'), false);
});

test('board validation rejects malformed entries and spell normalization preserves them for validation', () => {
  const good = { id: 'valid' };
  assert.equal(hasProjectBoards({ boards: [good] }), true);
  for (const boards of [[null], [[]], ['board'], [good, null]]) {
    const state = { boards };
    assert.equal(hasProjectBoards(state), false);
    assert.deepEqual(normalizeProjectSpells(state).boards, boards.map((board) => board === good ? { ...good, round: 1 } : board));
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
      { round: 1, spellTemplates: { metric: 'euclid', rule: 'center' }, effects: [
        validEffect, ...invalidEffects.map(({ id, spellId }) => ({ id, spellId })),
      ] },
      { ...boards[1], round: 1 },
      { round: 1, spellTemplates: { metric: '5105', rule: 'center' } },
      { ...boards[3], round: 1 },
    ],
  });
  assert.equal(boards[0].spellTemplates.metric, 'bogus');
  assert.equal(boards[0].effects[1].sideHint, null);
});

test('project persistence validates inspector fields and the board round', () => {
  const fields = { family: 'radiant', roundsLeft: 0, endedRound: 2, concentration: false };
  const invalid = [-1, NaN, 1.5, '3', null, undefined].map((roundsLeft) => ({ family: 'unknown', roundsLeft, endedRound: 2, concentration: 1 }));
  const { boards } = normalizeProjectSpells({
    boards: [{ round: 3, effects: [fields, ...invalid, {}, { spellId: 'darkness', family: 'fire' }, { spellId: 'fog-cloud', family: 'fire' }] }, ...[0, -1, NaN, '3'].map((round) => ({ round }))],
  });
  assert.deepEqual(boards.map(({ round }) => round), [3, 1, 1, 1, 1]);
  assert.deepEqual(boards[0].effects, [fields, ...invalid.map(() => ({ roundsLeft: 0 })), {}, { spellId: 'darkness' }, { spellId: 'fog-cloud' }]);
});

test('project persistence strips invalid expiration rounds and stamps on active effects', () => {
  const invalid = [0, -1, 1.5, '3', NaN, null].map((endedRound) => ({ roundsLeft: 0, endedRound }));
  const { boards } = normalizeProjectSpells({
    boards: [{ effects: [...invalid, { roundsLeft: 1, endedRound: 2 }, { endedRound: 3 }] }],
  });
  assert.deepEqual(boards[0].effects, [...invalid.map(() => ({ roundsLeft: 0 })), { roundsLeft: 1 }, {}]);
});

test('server combat normalization is stable across JSON saves and preserves legacy token fields', () => {
  const legacy = { id: 'hero', meta: { hp: '45' }, invisible: true };
  const board = {
    round: 3, tokens: [legacy, { id: 'npc', hp: { max: 7, cur: -1 }, conditions: ['invisible', 'prone'] }],
    combat: { active: true, turn: 1, order: [{ tokenId: 'hero' }, { tokenId: 'gone' }, { tokenId: 'npc' }] },
  };
  const saved = normalizeProjectSpells({ boards: [board] });
  assert.deepEqual(saved.boards[0], {
    round: 3, tokens: [legacy, { id: 'npc', hp: { max: 7, cur: 0, temp: 0 }, conditions: ['prone'] }],
    combat: { active: true, turn: 1, showOnTv: true, order: [
      { tokenId: 'hero', initiative: null }, { tokenId: 'npc', initiative: null },
    ] },
  });
  assert.deepEqual(normalizeProjectSpells(JSON.parse(JSON.stringify(saved))), saved);
});
