import assert from 'node:assert/strict';
import test from 'node:test';
import { spellById } from '../src/lib/spellLibrary.js';
import { spellVisibleOnTv } from '../src/lib/spellState.js';

test('TV visibility excludes spent instants and ended timed effects on load', () => {
  const board = { tokens: [] };
  const fireball = spellById('fireball');
  const circle = spellById('magic-circle');
  assert.equal(spellVisibleOnTv({}, fireball, board), false);
  for (const phase of ['cast', 'loop', 'fade']) {
    assert.equal(spellVisibleOnTv({}, fireball, board, phase), true);
  }
  assert.equal(spellVisibleOnTv({ pinned: true }, fireball, board), true);
  assert.equal(spellVisibleOnTv({ roundsLeft: 1 }, circle, board), true);
  assert.equal(spellVisibleOnTv({ roundsLeft: 0 }, circle, board), false);
  assert.equal(spellVisibleOnTv({ roundsLeft: 0 }, circle, board, 'cast'), false);
});

test('TV visibility follows the anchor token only for caster-attached emanations', () => {
  const guardians = spellById('spirit-guardians');
  const effect = { casterId: 'caster', visibleToPlayers: true };
  const caster = { id: 'caster', layer: 'player', visible: true };
  const board = { tokens: [caster] };
  assert.equal(spellVisibleOnTv(effect, guardians, board), true);
  caster.layer = 'dm';
  assert.equal(spellVisibleOnTv(effect, guardians, board), false);
  caster.layer = 'player';
  caster.visible = false;
  assert.equal(spellVisibleOnTv(effect, guardians, board), false);
  assert.equal(spellVisibleOnTv({ ...effect, pinned: true }, spellById('fireball'), board), true);
  assert.equal(spellVisibleOnTv(effect, guardians, { tokens: [] }), true);
});
