import assert from 'node:assert/strict';
import test from 'node:test';
import { makeBoard, normalizeBoard, normalizeSpellEffect } from '../src/lib/board.js';
import { effectGeometry, formatSpellEffectLabel } from '../src/lib/spellEffects.js';
import {
  advanceSpellRound, aimPlacedEffect, changePlacedSpell, duplicateSpellEffect, editSpellEffect, effectsAfterDelete, endedSpellNotices,
  hitSpellEffects, isEffectEditShortcutTarget, moveSpellEffect, nextHitEffect, nudgeSpellEffect, pasteSpellEffect, placedSpellSpec, previousSpellRound, resetSpellRound, rotatePlacedEffect, summarizeEndedSpellNotices,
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
  const moved = aimPlacedEffect({ ...cone, ...attached }, board, { x: 2, y: 5.5 });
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
  for (const bad of [-1, NaN, 0.5, '3', null, undefined]) {
    assert.equal(normalizeBoard({ round: bad }).round, 1);
    const effect = normalizeSpellEffect(placed('magic-circle', { family: 'bogus', roundsLeft: bad, concentration: 'true' }));
    assert.equal(effect.roundsLeft, 0);
    assert.equal(Object.hasOwn(effect, 'family'), false);
    assert.equal(Object.hasOwn(effect, 'concentration'), false);
  }
  const legacy = normalizeSpellEffect(placed('magic-circle'));
  assert.equal(Object.hasOwn(legacy, 'roundsLeft'), false);
  assert.equal(roundsRemaining(legacy, spellById(legacy.spellId)), 600);
  for (const spellId of ['darkness', 'fog-cloud']) {
    const effect = normalizeSpellEffect(placed(spellId, { family: 'fire' }));
    const spell = spellById(spellId);
    assert.equal(effect.family, 'fire');
    assert.equal(spellFamily(effect, spell), spell.effect.family);
  }
  assert.equal(makeBoard().round, 1);
});

test('typed origins and arrows leave caster-aimed and following effects in place', () => {
  const board = { ...defaultBoard, tokens: [{ id: 'brom', x: 5, y: 5, size: 1 }] };
  for (const spellId of ['cone-of-cold', 'lightning-bolt', 'thunderwave', 'spirit-guardians']) {
    const effect = placed(spellId, { casterId: 'brom', angle: 45 });
    assert.deepEqual(moveSpellEffect(effect, board, { x: 3, y: 4 }), {});
    assert.deepEqual(editSpellEffect(effect, board, 'x', 3), {});
    assert.deepEqual(editSpellEffect(effect, board, 'y', 4), {});
    assert.equal(nudgeSpellEffect(effect, board, 1, 0), effect);
  }
  const cone = placed('cone-of-cold', { casterId: 'brom', angle: 45 });
  const detached = { ...cone, ...editSpellEffect(cone, board, 'casterId', '') };
  assert.equal(editSpellEffect(detached, board, 'x', 3).x, 3);
  assert.equal(editSpellEffect(detached, board, 'x', 3).angle, undefined);
  assert.equal(editSpellEffect(cone, defaultBoard, 'x', 3).x, 3);
  assert.equal(editSpellEffect(placed('wall-of-fire', { casterId: 'brom' }), board, 'x', 3).x, 3);
  const fireball = placed();
  assert.equal(moveSpellEffect(fireball, board, { x: 3, y: 4 }).x, 3);
  assert.deepEqual(nudgeSpellEffect(fireball, board, 1, 0), { ...fireball, x: 9, sideHint: undefined });
});

test('effect shortcut focus accepts the document, board, and current effect row', () => {
  const target = ({ tag = '', board = false, blocked = '', current = false, focused = true } = {}) => {
    const element = {
      matches: (selectors) => selectors.split(', ').some((selector) =>
        selector === tag || (current && selector === '.spell-inspector-list button.spell-inspector-row[aria-current="true"]')),
      closest: (selectors) => selectors.split(', ').some((selector) =>
        (selector === '.board-shell-gm' && board) || selector === blocked),
    };
    element.ownerDocument = { activeElement: focused ? element : null };
    return element;
  };
  for (const tag of ['body', 'html']) assert.equal(isEffectEditShortcutTarget(target({ tag })), true);
  assert.equal(isEffectEditShortcutTarget(target({ board: true })), true);
  assert.equal(isEffectEditShortcutTarget(target({ current: true, blocked: 'button' })), true);
  assert.equal(isEffectEditShortcutTarget(target({ current: true, focused: false })), false);
  assert.equal(isEffectEditShortcutTarget(target({ blocked: 'button' })), false);
  assert.equal(isEffectEditShortcutTarget(target()), false);
  for (const blocked of ['button', 'a', 'input', 'select', 'textarea', '[role="tab"]', '[role="menu"]', '[role="dialog"]', 'dialog', '.spell-effect-inspector', '.spell-effect-floatbar']) {
    assert.equal(isEffectEditShortcutTarget(target({ board: true, blocked })), false, blocked);
  }
});

test('cross-board paste redirects a mostly outward aim after clamping', () => {
  const board = { ...defaultBoard, columns: 10, rows: 10 };
  for (const spellId of ['cone-of-cold', 'lightning-bolt']) {
    const outside = placed(spellId, { x: 20, y: 20 });
    const copy = pasteSpellEffect(outside, board, 'copy');
    assert.equal(copy.x, 10);
    assert.ok(copy.y <= 10);
    assert.ok(copy.angle > 180 && copy.angle < 270);
  }
  const inward = placed('cone-of-cold', { x: 20, y: 20, angle: 225 });
  assert.equal(pasteSpellEffect(inward, board, 'copy').angle, 225);
});

test('Previous round returns one board patch, restores timed effects up to full duration and leaves instants alone', () => {
  const instant = placed('fireball', { roundsLeft: 0 });
  const board = { ...boardWith(
    instant, placed('darkness', { roundsLeft: 0 }), placed('grease', { roundsLeft: 9 }),
    placed('magic-circle', { roundsLeft: 900 }), placed('fog-cloud'),
  ), round: 2 };
  const patch = previousSpellRound(board);
  assert.deepEqual(Object.keys(patch).sort(), ['effects', 'round']);
  assert.equal(patch.round, 1);
  assert.strictEqual(patch.effects[0], instant);
  assert.deepEqual(patch.effects.slice(1).map(({ roundsLeft }) => roundsLeft), [1, 10, 600, 600]);
  assert.equal(board.effects[1].roundsLeft, 0);
  assert.deepEqual(previousSpellRound({ ...board, round: 1 }), {});
  assert.deepEqual(previousSpellRound({ ...board, round: undefined }), {});
  assert.equal(advanceSpellRound({ ...board, ...patch }).effects[1].roundsLeft, 0);
});

test('Reset to 1 returns one patch and preserves all effects', () => {
  const board = { ...boardWith(placed('fireball'), placed('darkness', { roundsLeft: 0 })), round: 5 };
  const patch = resetSpellRound(board);
  assert.deepEqual(patch, { round: 1 });
  assert.strictEqual(({ ...board, ...patch }).effects, board.effects);
});

test('ended notices detect existing active effects becoming ended and clear on restore or removal', () => {
  const effect = placed('darkness', { roundsLeft: 1 });
  const ended = { ...effect, roundsLeft: 0 };
  const instant = placed('fireball', { roundsLeft: 0 });
  assert.deepEqual(endedSpellNotices([effect, instant], [ended, instant], []), [ended.id]);
  assert.deepEqual(endedSpellNotices([], [ended], []), []);
  assert.deepEqual(endedSpellNotices([ended], [ended], []), []);
  assert.deepEqual(endedSpellNotices([ended], [ended], [ended.id]), [ended.id]);
  assert.deepEqual(endedSpellNotices([ended], [effect], [ended.id]), []);
  assert.deepEqual(endedSpellNotices([ended], [], [ended.id]), []);
});

test('ended notices cap the visible stack and count the remainder', () => {
  assert.deepEqual(summarizeEndedSpellNotices([]), { visible: [], overflow: 0 });
  assert.deepEqual(summarizeEndedSpellNotices([1, 2, 3]), { visible: [1, 2, 3], overflow: 0 });
  assert.deepEqual(summarizeEndedSpellNotices([1, 2, 3, 4, 5]), { visible: [1, 2, 3], overflow: 2 });
});
