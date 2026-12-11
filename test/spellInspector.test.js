import assert from 'node:assert/strict';
import test from 'node:test';
import { makeBoard, normalizeBoard, normalizeSpellEffect } from '../src/lib/board.js';
import { effectGeometry, formatSpellEffectLabel } from '../src/lib/spellEffects.js';
import {
  advanceSpellRound, changePlacedSpell, duplicateSpellEffect, editSpellEffect, effectsAfterDelete,
  hitSpellEffects, moveSpellEffect, nextHitEffect, nudgeSpellEffect, placedSpellSpec, rotatePlacedEffect,
} from '../src/lib/spellInspector.js';
import { spellById } from '../src/lib/spellLibrary.js';
import { roundsRemaining, spellFamily, spellVisible } from '../src/lib/spellState.js';
import { spellEntries } from '../src/hooks/useSpellMotion.js';

const placed = (spellId = 'fireball', fields = {}) => ({ id: spellId, spellId, x: 8, y: 8, angle: 0, ...fields });
const boardWith = (...effects) => ({ ...makeBoard(), tokens: [], effects });
const defaultBoard = boardWith();
const squareCube = placed('grease');

test('hit tests use cached outlines and cycle top-first at the same spot', () => {
  const hitsBoard = boardWith(placed(), placed('magic-circle'), placed('zone-of-truth'));
  const point = { x: 8.6, y: 8.6 };
  const hits = hitSpellEffects(hitsBoard, hitsBoard.tileSize, point);
  assert.deepEqual(hits.map(({ id }) => id), ['zone-of-truth', 'magic-circle', 'fireball']);
  assert.equal(nextHitEffect(hits, point, null, .1).id, 'zone-of-truth');
  assert.equal(nextHitEffect(hits, point, { ...point, id: hits[0].id }, .1).id, 'magic-circle');
  assert.equal(nextHitEffect(hits, point, { ...point, id: hits[2].id }, .1).id, 'zone-of-truth');
  assert.deepEqual(hitSpellEffects(hitsBoard, hitsBoard.tileSize, { x: 0, y: 0 }), []);
  const ringBoard = boardWith(placed('wall-of-fire', { variant: 'alt' }));
  assert.deepEqual(hitSpellEffects(ringBoard, ringBoard.tileSize, { x: 8, y: 8 }), []);
  const radius = placedSpellSpec(ringBoard.effects[0]).ring_radius_ft / 5;
  assert.equal(hitSpellEffects(ringBoard, ringBoard.tileSize, { x: 8 + radius, y: 8 }).length, 1);
});

test('spell replacement uses data defaults and snaps the new origin and angle', () => {
  const patch = changePlacedSpell(placed('fireball', {
    x: 8.5, angle: 46, sizeFt: 55, widthFt: 10, family: 'cold', pinned: true, visibleToPlayers: false,
  }), defaultBoard, 'grease', 'main');
  assert.equal(patch.x, 9);
  assert.equal(patch.angle, 90);
  assert.equal(patch.sizeFt, undefined);
  assert.equal(patch.widthFt, undefined);
  assert.equal(patch.family, undefined);
  assert.equal(patch.pinned, false);
  assert.equal(patch.visibleToPlayers, true);
  assert.equal(patch.roundsLeft, spellById('grease').duration.rounds);
  assert.equal(patch.concentration, spellById('grease').concentration);
  assert.equal(changePlacedSpell(placed(), defaultBoard, 'wall-of-fire', 'alt').variant, 'alt');
});

test('inspector edits validate numbers, families and toggles', () => {
  const edit = (effect, field, value) => editSpellEffect(effect, defaultBoard, field, value);
  assert.equal(edit(placed(), 'sizeFt', 35).sizeFt, 35);
  assert.deepEqual(edit(placed(), 'sizeFt', '35'), {});
  assert.equal(edit(placed('lightning-bolt'), 'widthFt', 10).widthFt, 10);
  assert.deepEqual(edit(placed(), 'widthFt', 10), {});
  assert.equal(edit(squareCube, 'angle', 44).angle, 0);
  assert.equal(edit(squareCube, 'angle', 46).angle, 90);
  assert.equal(edit(placed(), 'x', 9.3).x, 9);
  assert.equal(edit(placed('cloud-of-daggers'), 'y', 9.3).y, 9.5);
  assert.deepEqual(edit(placed(), 'y', 99), {});
  assert.deepEqual(edit(placed(), 'family', 'cold'), { family: 'cold' });
  assert.deepEqual(edit(placed(), 'family', ''), { family: undefined });
  assert.deepEqual(edit(placed(), 'family', 'unknown'), {});
  assert.deepEqual(edit(placed('darkness'), 'family', 'fire'), {});
  assert.deepEqual(edit(placed('fog-cloud'), 'family', 'fire'), {});
  assert.deepEqual(edit(placed('magic-circle'), 'roundsLeft', 0), { roundsLeft: 0 });
  assert.deepEqual(edit(placed('magic-circle'), 'roundsLeft', 601), {});
  assert.deepEqual(edit(placed(), 'roundsLeft', 1), {});
  assert.deepEqual(edit(placed(), 'pinned', true), { pinned: true });
  assert.deepEqual(edit(placed('magic-circle'), 'pinned', true), {});
  assert.deepEqual(edit(placed('magic-circle'), 'concentration', true), { concentration: true });
  assert.deepEqual(edit(placed(), 'concentration', true), {});
  assert.deepEqual(edit(placed(), 'visibleToPlayers', false), { visibleToPlayers: false });
  assert.deepEqual(edit(placed(), 'wallsBlock', false), { wallsBlock: false });
});

test('attachment aligns with caster geometry and deletion freezes an emanation at the last caster centre', () => {
  const caster = { id: 'caster', x: 5, y: 5, size: 1 };
  const effect = placed('spirit-guardians', { casterId: caster.id });
  const cone = placed('cone-of-cold');
  const board = { ...boardWith(effect, cone, placed()), tokens: [caster] };
  assert.deepEqual(editSpellEffect(effect, board, 'casterId', ''), {});
  const attached = editSpellEffect(cone, board, 'casterId', caster.id);
  assert.deepEqual([attached.x, attached.y], [6, 5.5]);
  assert.deepEqual(editSpellEffect({ ...cone, ...attached }, board, 'casterId', ''), { casterId: undefined });
  assert.deepEqual(editSpellEffect(placed(), board, 'casterId', caster.id), { casterId: caster.id });
  const rotated = rotatePlacedEffect({ ...cone, ...attached }, board, false);
  assert.deepEqual([rotated.x, rotated.y, rotated.angle], [6, 6, 45]);
  const moved = moveSpellEffect({ ...cone, ...attached }, board, { x: 2, y: 5.5 });
  assert.deepEqual([moved.x, moved.y], [5, 5.5]);
  assert.equal(nudgeSpellEffect(effect, board, 1, 0), effect);
  assert.deepEqual(moveSpellEffect(effect, board, { x: 9, y: 9 }), {});
  const remaining = effectsAfterDelete(board, new Set([cone.id]), new Set([caster.id]));
  assert.deepEqual(remaining.map(({ id, x, y, casterId }) => [id, x, y, casterId]), [
    [effect.id, 5.5, 5.5, undefined], ['fireball', 8, 8, undefined],
  ]);
  assert.equal(effectGeometry(remaining[0], { ...board, tokens: [] }, board.tileSize).origin.x, 5.5 * board.tileSize);
});

test('rotation steps by grid, nudges one square and duplicates within the board', () => {
  assert.equal(rotatePlacedEffect(squareCube, defaultBoard, false).angle, 90);
  assert.equal(rotatePlacedEffect(squareCube, defaultBoard, true).angle, 270);
  assert.equal(rotatePlacedEffect(squareCube, { ...defaultBoard, ...makeBoard('Hex', 'hex-50ft') }, false).angle, 45);
  assert.equal(rotatePlacedEffect(placed('lightning-bolt'), defaultBoard, false).angle, 45);
  const source = placed('magic-circle', { roundsLeft: 7, family: 'force', x: 8.5 });
  assert.equal(nudgeSpellEffect(source, defaultBoard, 1, 0).x, 9.5);
  const copy = duplicateSpellEffect(source, defaultBoard, 'new');
  assert.deepEqual([copy.id, copy.x, copy.y, copy.roundsLeft, copy.family], ['new', 9.5, 9, 7, 'force']);
  const edge = duplicateSpellEffect(placed('magic-circle', { x: 22, y: 14 }), defaultBoard, 'edge');
  assert.deepEqual([edge.x, edge.y], [21, 13]);
  const caster = { id: 'brom', x: 4, y: 4, size: 1 };
  const emanation = placed('spirit-guardians', { casterId: caster.id });
  const following = duplicateSpellEffect(emanation, { ...defaultBoard, tokens: [caster] }, 'new');
  assert.deepEqual([following.x, following.y, following.casterId], [8, 8, caster.id]);
});

test('Next round decrements all timed effects, keeps ended effects and leaves instants alone', () => {
  const instant = placed();
  const board = boardWith(instant, placed('magic-circle'), placed('zone-of-truth', { roundsLeft: 1 }), placed('antimagic-field', { roundsLeft: 0 }));
  const next = advanceSpellRound(board);
  assert.equal(next.round, 2);
  assert.equal(next.effects[0], instant);
  assert.deepEqual(next.effects.map(({ roundsLeft }) => roundsLeft), [undefined, 599, 0, 0]);
  assert.equal(roundsRemaining(board.effects[1], spellById('magic-circle')), 600);
  assert.equal(board.effects[1].roundsLeft, undefined);
});

test('visibility uses ward data defaults and excludes hidden effects from both TV layers', () => {
  const ids = ['magic-circle', 'antimagic-field', 'zone-of-truth'];
  assert.deepEqual(ids.map((id) => spellVisible(placed(id), spellById(id))), [true, false, false]);
  const board = boardWith(...ids.map((id) => placed(id)), placed('darkness', { visibleToPlayers: false }));
  assert.deepEqual(spellEntries(board, board.tileSize, false).map(({ effect }) => effect.spellId), ['magic-circle']);
  assert.deepEqual(spellEntries(board, board.tileSize, false, true), []);
  board.effects[2].visibleToPlayers = true;
  board.effects[3].visibleToPlayers = true;
  assert.deepEqual(spellEntries(board, board.tileSize, false).map(({ effect }) => effect.spellId), ['magic-circle', 'zone-of-truth']);
  assert.deepEqual(spellEntries(board, board.tileSize, false, true).map(({ effect }) => effect.spellId), ['darkness']);
  assert.equal(spellFamily({ family: 'fire' }, spellById('darkness')), 'darkness');
});

test('inspector metadata shares cached geometry and changes GM label and aria text', () => {
  const effect = placed('magic-circle');
  const changed = { ...effect, family: 'cold', roundsLeft: 0, concentration: true, visibleToPlayers: false };
  const geometry = effectGeometry(effect, defaultBoard, defaultBoard.tileSize);
  assert.equal(effectGeometry(changed, defaultBoard, defaultBoard.tileSize), geometry);
  const label = formatSpellEffectLabel(geometry.spell, geometry.spec, changed);
  assert.equal(label.family, 'cold');
  assert.match(label.ariaLabel, /Cold, hidden from players, ended$/);
});

test('board and effect normalization retain valid fields and strip invalid values', () => {
  const fields = { family: 'ward', roundsLeft: 0, concentration: false };
  const board = normalizeBoard({ ...boardWith(placed('magic-circle', fields)), round: 3 });
  assert.equal(board.round, 3);
  assert.deepEqual(Object.fromEntries(Object.keys(fields).map((key) => [key, board.effects[0][key]])), fields);
  for (const bad of [-1, NaN, 0.5, '3']) {
    assert.equal(normalizeBoard({ round: bad }).round, 1);
    const effect = normalizeSpellEffect(placed('magic-circle', { family: 'bogus', roundsLeft: bad, concentration: 'true' }));
    for (const name of Object.keys(fields)) assert.equal(Object.hasOwn(effect, name), false);
  }
  assert.equal(makeBoard().round, 1);
});
