import assert from 'node:assert/strict';
import test from 'node:test';
import { makeBoard, normalizeBoard, normalizeSpellEffect } from '../src/lib/board.js';
import { effectGeometry, formatSpellEffectLabel } from '../src/lib/spellEffects.js';
import {
  advanceSpellRound, aimPlacedEffect, changePlacedSpell, duplicateSpellEffect, editSpellEffect, effectsAfterDelete, endedSpellNotices,
  hitSpellEffects, isEffectEditShortcutTarget, moveSpellEffect, nextHitEffect, nudgeSpellEffect, pasteSpellEffect, placedSpellSpec, previousSpellRound, resetSpellRound, rotatePlacedEffect, summarizeEndedSpellNotices,
} from '../src/lib/spellInspector.js';
import { spellById } from '../src/lib/spellLibrary.js';
import { roundsRemaining, spellEnded, spellFamily, spellVisible } from '../src/lib/spellState.js';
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
  assert.equal(edit(placed(), 'y', 99).y, defaultBoard.rows);
  assert.deepEqual(edit(placed(), 'family', 'cold'), { family: 'cold' });
  assert.deepEqual(edit(placed(), 'family', ''), { family: undefined });
  assert.deepEqual(edit(placed(), 'family', 'unknown'), {});
  assert.deepEqual(edit(placed('darkness'), 'family', 'fire'), {});
  assert.deepEqual(edit(placed('fog-cloud'), 'family', 'fire'), {});
  assert.deepEqual(edit(placed('magic-circle'), 'roundsLeft', 0), { roundsLeft: 0, endedRound: undefined });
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
  const fields = { family: 'ward', roundsLeft: 0, endedRound: 3, concentration: false };
  const board = normalizeBoard({ ...boardWith(placed('magic-circle', fields)), round: 3 });
  assert.equal(board.round, 3);
  assert.deepEqual(Object.fromEntries(Object.keys(fields).map((key) => [key, board.effects[0][key]])), fields);
  for (const bad of [-1, NaN, 0.5, '3', null, undefined]) {
    assert.equal(normalizeBoard({ round: bad }).round, 1);
    const effect = normalizeSpellEffect(placed('magic-circle', { family: 'bogus', roundsLeft: bad, endedRound: 3, concentration: 'true' }));
    assert.equal(effect.roundsLeft, 0);
    assert.equal(Object.hasOwn(effect, 'family'), false);
    assert.equal(Object.hasOwn(effect, 'concentration'), false);
    assert.equal(Object.hasOwn(effect, 'endedRound'), false);
    assert.equal(Object.hasOwn(normalizeSpellEffect({ ...effect, endedRound: bad }), 'endedRound'), false);
  }
  for (const roundsLeft of [1, undefined]) {
    assert.equal(Object.hasOwn(normalizeSpellEffect(placed('magic-circle', { roundsLeft, endedRound: 3 })), 'endedRound'), false);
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
  const cone = placed('cone-of-cold', { casterId: 'brom', angle: 45, x: 7.5, y: 3.5 });
  const detached = { ...cone, ...editSpellEffect(cone, board, 'casterId', '') };
  assert.deepEqual(editSpellEffect(detached, board, 'x', 3.2), { x: 3 });
  assert.deepEqual(editSpellEffect(detached, board, 'y', 6.8), { y: 7 });
  assert.deepEqual(editSpellEffect(detached, board, 'x', -2), { x: 0 });
  const hex = makeBoard('Hex', 'hex-50ft');
  assert.deepEqual(editSpellEffect(detached, hex, 'x', 3.2), { x: 3.2 });
  assert.equal(editSpellEffect(cone, defaultBoard, 'x', 3).x, 3);
  assert.equal(editSpellEffect(placed('wall-of-fire', { casterId: 'brom' }), board, 'x', 3).x, 3);
  const fireball = placed();
  assert.equal(moveSpellEffect(fireball, board, { x: 3, y: 4 }).x, 3);
  assert.deepEqual(nudgeSpellEffect(fireball, board, 1, 0), { ...fireball, x: 9 });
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

test('free Fireball keeps its stored keys when nudged, edited or moved', () => {
  const effect = normalizeSpellEffect({ id: 'free', spellId: 'fireball', x: 7.5, y: 3.5 });
  assert.equal(Object.hasOwn(effect, 'angle'), false);
  const nudged = nudgeSpellEffect(effect, defaultBoard, 1, 0);
  const typed = { ...nudged, ...editSpellEffect(nudged, defaultBoard, 'x', 6.2) };
  const moved = { ...typed, ...moveSpellEffect(typed, defaultBoard, { x: 4.3, y: 6.7 }) };
  for (const [result, x, y] of [[nudged, 8.5, 3.5], [typed, 6, 3.5], [moved, 4, 7]]) {
    assert.deepEqual(Object.keys(result).sort(), Object.keys(effect).sort());
    assert.deepEqual(normalizeSpellEffect(result), { ...effect, x, y });
  }
});

test('cross-board paste clamps and snaps the new aim for outward effects', () => {
  const board = { ...defaultBoard, columns: 10, rows: 6 };
  for (const [spellId, y, angle] of [['cone-of-cold', 6, 210], ['lightning-bolt', 5.5, 210], ['grease', 6, 180]]) {
    const outside = placed(spellId, { x: 20, y: 20, sizeFt: 75 });
    const copy = pasteSpellEffect(outside, board, 'copy');
    assert.deepEqual([copy.x, copy.y, copy.angle], [10, y, angle], spellId);
  }
  const inward = placed('cone-of-cold', { x: 20, y: 20, angle: 225 });
  assert.equal(pasteSpellEffect(inward, board, 'copy').angle, 225);
});

test('one to four Next steps reverse exactly on a mixed board', () => {
  const initial = { ...boardWith(
    placed('darkness', { roundsLeft: 0 }), placed('fog-cloud', { roundsLeft: 1 }),
    placed('wall-of-fire', { roundsLeft: 2 }), placed('grease', { roundsLeft: 3 }),
    placed('magic-circle', { roundsLeft: 600 }), placed('fireball'),
  ), round: 4 };
  for (let count = 1; count <= 4; count++) {
    let board = initial;
    for (let i = 0; i < count; i++) board = { ...board, ...advanceSpellRound(board) };
    assert.equal(board.round, initial.round + count);
    assert.deepEqual(board.effects.map(({ endedRound }) => endedRound),
      [undefined, 5, count >= 2 ? 6 : undefined, count >= 3 ? 7 : undefined, undefined, undefined]);
    assert.strictEqual(board.effects[0], initial.effects[0]);
    assert.strictEqual(board.effects[5], initial.effects[5]);
    for (let i = 0; i < count; i++) board = { ...board, ...previousSpellRound(board) };
    assert.deepEqual(board, initial);
  }
});

test('Previous keeps earlier and unrecorded expirations ended on TV and caps active effects', () => {
  const board = { ...boardWith(
    placed('darkness', { roundsLeft: 0, endedRound: 2 }), placed('fog-cloud', { roundsLeft: 0 }),
    placed('wall-of-fire', { roundsLeft: 0, endedRound: 3 }), placed('grease', { roundsLeft: 10 }),
  ), round: 4 };
  const previous = { ...board, ...previousSpellRound(board) };
  assert.equal(previous.round, 3);
  assert.deepEqual(previous.effects, board.effects);
  for (const effect of previous.effects.slice(0, 3)) assert.ok(spellEnded(effect, spellById(effect.spellId)));
  assert.deepEqual(spellEntries(previous, board.tileSize, false, true), []);
  assert.deepEqual(spellEntries(previous, board.tileSize, false).map(({ effect }) => effect.spellId), ['grease']);
  assert.deepEqual(previousSpellRound({ ...board, round: 1 }), {});
  assert.deepEqual(previousSpellRound({ ...board, round: undefined }), {});
});

test('Previous keeps an effect ended after manually setting three rounds left to zero', () => {
  const active = placed('darkness', { roundsLeft: 3 });
  const board = { ...boardWith(active), round: 5 };
  const ended = normalizeSpellEffect({ ...active, ...editSpellEffect(active, board, 'roundsLeft', 0) });
  assert.equal(ended.roundsLeft, 0);
  assert.equal(Object.hasOwn(ended, 'endedRound'), false);
  assert.deepEqual(previousSpellRound({ ...board, effects: [ended] }).effects, [ended]);
});

test('editing rounds left or replacing the spell clears the stamp recorded by Next', () => {
  const active = placed('darkness', { roundsLeft: 1 });
  const board = { ...boardWith(active), round: 5 };
  const { effects: [ended] } = advanceSpellRound(board);
  assert.deepEqual(ended, { ...active, roundsLeft: 0, endedRound: 6 });
  assert.equal(duplicateSpellEffect(ended, board, 'duplicate').endedRound, 6);
  assert.equal(pasteSpellEffect(ended, board, 'paste').endedRound, 6);
  for (const patch of [
    editSpellEffect(ended, board, 'roundsLeft', 0),
    editSpellEffect(ended, board, 'roundsLeft', 2),
    changePlacedSpell(ended, board, 'grease', 'main'),
  ]) {
    assert.equal(Object.hasOwn(normalizeSpellEffect({ ...ended, ...patch }), 'endedRound'), false);
  }
});

test('Reset to 1 keeps effects ended off the TV across Next and Previous', () => {
  const ended = placed('darkness', { roundsLeft: 0, visibleToPlayers: true });
  const unrecorded = placed('fog-cloud', { roundsLeft: 0 });
  const board = { ...boardWith({ ...ended, endedRound: 2 }, unrecorded), round: 2 };
  const reset = { ...board, ...resetSpellRound(board) };
  assert.deepEqual(resetSpellRound({ ...board, round: 1 }), { round: 1, effects: [ended, unrecorded] });
  const next = { ...reset, ...advanceSpellRound(reset) };
  const previous = { ...next, ...previousSpellRound(next) };
  assert.equal(previous.round, 1);
  assert.deepEqual(previous.effects, [ended, unrecorded]);
  assert.ok(previous.effects.every((effect) => spellEnded(effect, spellById(effect.spellId))));
  assert.deepEqual(spellEntries(previous, board.tileSize, false, true), []);
});

test('an active effect keeps its remaining rounds on reset and expires on the new timeline', () => {
  const active = placed('darkness', { roundsLeft: 2 });
  const board = { ...boardWith(active), round: 5 };
  const reset = { ...board, ...resetSpellRound(board) };
  assert.equal(reset.round, 1);
  assert.deepEqual(reset.effects, [active]);
  const next = { ...reset, ...advanceSpellRound(reset) };
  assert.deepEqual(next.effects, [{ ...active, roundsLeft: 1 }]);
  assert.deepEqual(advanceSpellRound(next).effects, [{ ...active, roundsLeft: 0, endedRound: 3 }]);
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

test('ended notices cap the visible stack and count every notice', () => {
  assert.deepEqual(summarizeEndedSpellNotices([]), { visible: [], total: 0 });
  assert.deepEqual(summarizeEndedSpellNotices([1, 2, 3]), { visible: [1, 2, 3], total: 3 });
  assert.deepEqual(summarizeEndedSpellNotices([1, 2, 3, 4, 5]), { visible: [1, 2, 3], total: 5 });
});
