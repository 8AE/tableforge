import assert from 'node:assert/strict';
import test from 'node:test';
import { GRID_HEX_50FT, makeBoard, normalizeBoard, normalizeSpellEffect } from '../src/lib/board.js';
import { effectGeometry, spellGeometryCacheKey, spellSideHint } from '../src/lib/spellEffects.js';
import { areaSpec } from '../src/lib/spellGeometry.js';
import { rotatePlacedEffect } from '../src/lib/spellInspector.js';
import { spellById } from '../src/lib/spellLibrary.js';
import {
  addRecentSpell, casterEdge, casterPerimeterPoints, placementGeometryInput, placementKey, rotateSpellAngle, snapSpellAngle, snapSpellOrigin,
} from '../src/lib/spellPlacement.js';

const point = (x, y) => ({ x, y });
const spec = (id, options) => areaSpec(spellById(id), options);
const settings = (spellId, extra) => ({ spellId, variant: 'main', snap: '15', ...extra });

test('origin snaps by shape, amount and grid type', () => {
  const pointer = point(6.25, 5.8);
  for (const area of [
    spec('fireball'), { shape: 'cylinder' }, spec('cone-of-cold'), spec('lightning-bolt'),
    spec('thunderwave'), spec('wall-of-fire'), spec('wall-of-fire', { variant: 'alt' }),
    { shape: 'cube', size_ft: 10 },
  ]) assert.deepEqual(snapSpellOrigin(area, pointer), point(6, 6), area.shape);
  assert.deepEqual(snapSpellOrigin({ shape: 'cube', size_ft: 15 }, pointer), point(6.5, 5.5));
  const square = makeBoard();
  assert.deepEqual(snapSpellOrigin({ shape: 'cube', size_ft: 15 }, point(square.columns, square.rows), { board: square }),
    point(square.columns - 0.5, square.rows - 0.5));
  const board = makeBoard('Hex', GRID_HEX_50FT);
  assert.deepEqual(snapSpellOrigin(spec('fireball'), pointer, { board }), pointer);
  assert.deepEqual(effectGeometry({ spellId: 'fireball', ...pointer }, board, 42).cells, []);
});

test('emanation needs a caster, grows around its footprint and follows it after placement', () => {
  const board = makeBoard();
  const caster = { id: 'caster', x: 4, y: 5, size: 2 };
  board.tokens = [caster];
  assert.equal(placementGeometryInput(settings('spirit-guardians'), board, point(1, 1)), null);
  const { effect } = placementGeometryInput(settings('spirit-guardians', { casterId: caster.id }), board, point(8, 8));
  assert.deepEqual([effect.x, effect.y], [5, 6]);
  const before = effectGeometry(effect, board, 42);
  assert.equal(before.spec.source_width_cells, 2);
  const moved = { ...board, tokens: [{ ...caster, x: 8 }] };
  const after = effectGeometry(effect, moved, 42);
  assert.deepEqual(after.origin, point(9 * 42, 6 * 42));
  assert.notEqual(before, after);
});

test('caster perimeter includes each grid intersection and cell-edge midpoint once', () => {
  for (const [width, height, count] of [[1, 1, 8], [2, 2, 16], [3, 3, 24], [2, 3, 20]]) {
    const points = casterPerimeterPoints({ width, height });
    assert.equal(points.length, count);
    assert.equal(new Set(points.map(String)).size, count);
    for (const [x, y] of points) {
      assert.ok(Math.abs(x) <= width / 2 && Math.abs(y) <= height / 2);
      assert.ok(Math.abs(x) === width / 2 || Math.abs(y) === height / 2);
      assert.ok(Number.isInteger(x * 2) && Number.isInteger(y * 2));
    }
  }
});

test('caster edge follows the exit ray on square footprints and preserves hex snapping', () => {
  const center = point(6, 7);
  const footprint = { width: 2, height: 2 };
  for (const [angle, x, y] of [[0, 7, 7], [30, 7, 7.5], [45, 7, 8], [90, 6, 8], [330, 7, 6.5]]) {
    assert.deepEqual(casterEdge(center, footprint, angle), point(x, y));
  }
  assert.deepEqual(casterEdge(center, { width: 1, height: 1 }, 30), point(6.5, 7.5));
  assert.deepEqual(casterEdge(center, footprint, 30, true), point(7, 8));
});

test('inspector rotation and placement agree on the snapped origin of a large caster', () => {
  const board = makeBoard();
  board.tokens = [{ id: 'large', x: 5, y: 6, size: 2 }];
  const draft = settings('cone-of-cold', { casterId: 'large' });
  const { effect } = placementGeometryInput(draft, board, point(9, 5));
  assert.equal(effect.angle, 330);
  const rotated = rotatePlacedEffect(effect, board, false);
  const { effect: placed } = placementGeometryInput(draft, board, point(9, 8));
  assert.deepEqual([rotated.x, rotated.y, rotated.angle], [7, 7.5, 15]);
  assert.deepEqual([rotated.x, rotated.y, rotated.angle], [placed.x, placed.y, placed.angle]);
});

test('directional placement aims from the caster or the locked drag start', () => {
  const board = makeBoard();
  board.tokens = [{ id: 'm', x: 4, y: 5, size: 1 }];
  for (const [id, angle] of [['cone-of-cold', 45], ['lightning-bolt', 45], ['thunderwave', 90]]) {
    const { effect } = placementGeometryInput(settings(id, { casterId: 'm' }), board, point(8.5, 9.5));
    assert.deepEqual([effect.x, effect.y, effect.angle], [id === 'thunderwave' ? 4.5 : 5, 6, angle]);
  }
  const start = { pointer: point(4.1, 5.2), origin: point(4, 5) };
  for (const spellId of ['lightning-bolt', 'wall-of-fire']) {
    const input = placementGeometryInput(settings(spellId), board, point(4, 9), { start });
    assert.deepEqual([input.effect.x, input.effect.y, input.effect.angle], [4, 5, 90]);
    assert.deepEqual(input.pointerHint, start.pointer);
    assert.equal(placementGeometryInput(settings(spellId), board, start.pointer, { start }).effect.angle, 0);
  }
});

test('pointer snap modifiers follow the selected mode', () => {
  const cone = spec('cone-of-cold');
  assert.equal(snapSpellAngle(32, cone, { snap: '15' }), 30);
  assert.equal(snapSpellAngle(32, cone, { snap: '15', altKey: true }), 32);
  assert.equal(snapSpellAngle(32, cone, { snap: 'free' }), 32);
  assert.equal(snapSpellAngle(32, cone, { snap: 'free', shiftKey: true }), 30);
  assert.equal(snapSpellAngle(62, spec('thunderwave'), { snap: '15' }), 90);
  assert.equal(snapSpellAngle(62, spec('thunderwave'), { snap: '15', hex: true }), 60);
});

test('a persisted midpoint hint matches ghost clipping and yields to a caster', () => {
  const board = makeBoard();
  board.lighting.walls = [{ id: 'wall', freeform: true, start: point(1, 6), end: point(21, 6) }];
  const input = placementGeometryInput(settings('fireball'), board, point(8.2, 5.85));
  const sideHint = spellSideHint(input.effect, board, 42, input.pointerHint);
  const ghost = effectGeometry(input.effect, board, 42, { pointerHint: sideHint, preview: true });
  assert.deepEqual(sideHint, point(8.2, 5.85));
  assert.ok(ghost.cells.length > 0 && ghost.cells.every(([, row]) => row < 6));
  const saved = normalizeSpellEffect({ id: 'saved', ...input.effect, sideHint });
  assert.deepEqual(saved.sideHint, sideHint);
  assert.deepEqual(effectGeometry(saved, board, 42).cells, ghost.cells);
  assert.equal(normalizeSpellEffect({ ...saved, sideHint: point(NaN, 5) }).sideHint, undefined);
  assert.equal(spellSideHint({ ...saved, x: 1 }, board, 42, input.pointerHint), undefined);
  assert.equal(spellSideHint({ ...saved, y: 7 }, board, 42, input.pointerHint), undefined);
  board.tokens = [{ id: 'm', x: 8, y: 7 }];
  const lower = effectGeometry({ ...saved, casterId: 'm' }, board, 42);
  assert.ok(lower.cells.length > 0 && lower.cells.every(([, row]) => row >= 6));
});

test('board template metrics invalidate placed geometry and Touch is normalized', () => {
  const board = makeBoard();
  const effect = { id: 'saved', spellId: 'fireball', x: 8, y: 6 };
  assert.deepEqual(normalizeBoard({}).spellTemplates, { metric: 'euclid', rule: 'center' });
  for (const [metric, count] of [['euclid', 52], ['555', 64], ['5105', 44]]) {
    const changed = { ...board, spellTemplates: { metric, rule: 'center' } };
    const geometry = effectGeometry(effect, changed, 42);
    assert.equal(geometry.cells.length, count);
    assert.equal(effectGeometry(effect, changed, 42), geometry);
    if (metric !== 'euclid') assert.notEqual(spellGeometryCacheKey(effect, board, 42), spellGeometryCacheKey(effect, changed, 42));
  }
  const remoteWall = { id: 'remote', freeform: true, start: point(20, 0), end: point(20, 12) };
  const boardWithWall = { ...board, lighting: { ...board.lighting, walls: [remoteWall] }, spellTemplates: { metric: '555' } };
  assert.equal(effectGeometry(effect, boardWithWall, 42).cells.length, 64);
  const touched = normalizeBoard({ ...board, spellTemplates: { metric: 'oops', rule: 'touch' } });
  assert.deepEqual(touched.spellTemplates, { metric: 'euclid', rule: 'touch' });
  assert.ok(effectGeometry(effect, touched, 42).cells.length > 52);
});

test('preview cache churn preserves the placed geometry cache', () => {
  const board = makeBoard();
  const placed = { id: 'placed', spellId: 'fireball', x: 8, y: 6 };
  const initial = effectGeometry(placed, board, 42);
  for (let i = 0; i < 260; i++) {
    effectGeometry({ spellId: 'fireball', x: i / 100, y: 6 }, board, 42, { preview: true });
  }
  assert.equal(effectGeometry(placed, board, 42), initial);
});

test('recents dedupe spell and variant together and keep six entries', () => {
  const picks = [
    settings('wall-of-fire'), settings('wall-of-fire', { variant: 'alt' }),
    ...['fireball', 'lightning-bolt', 'cone-of-cold', 'thunderwave', 'spirit-guardians'].map((id) => settings(id)),
  ];
  const recent = picks.reduce(addRecentSpell, []);
  assert.equal(recent.length, 6);
  assert.deepEqual(recent.at(-1), { spellId: 'wall-of-fire', variant: 'alt' });
  const withBoth = addRecentSpell(recent, picks[0]);
  assert.deepEqual(withBoth[0], { spellId: 'wall-of-fire', variant: 'main' });
  assert.deepEqual(addRecentSpell(withBoth, picks[0]), withBoth);
  assert.equal(addRecentSpell(recent.slice(0, 2), picks[1]).length, 3);
});

test('the last placed spell becomes the first repeat-cast choice', () => {
  const fireball = settings('fireball');
  const bolt = settings('lightning-bolt');
  const recents = [fireball, bolt, fireball].reduce(addRecentSpell, []);
  assert.deepEqual(recents, [
    { spellId: 'fireball', variant: 'main' },
    { spellId: 'lightning-bolt', variant: 'main' },
  ]);
});

test('placement keyboard actions preserve editable, dialog and modified shortcuts', () => {
  for (const [key, action] of [['ArrowDown', 'move'], ['r', 'rotate'], ['Enter', 'place']]) {
    assert.equal(placementKey({ key }), action);
    assert.equal(placementKey({ key, target: { closest: (selector) => selector.includes('input') } }), null);
    assert.equal(placementKey({ key, target: { isContentEditable: true } }), null);
    assert.equal(placementKey({ key, target: { closest: (selector) => selector.includes('[role=dialog]') } }), null);
    assert.equal(placementKey({ key, ctrlKey: true }), null);
  }
  for (const key of ['e', 'v', 'h', 't', 'd', 'l', 'm', '?', 'z']) assert.equal(placementKey({ key }), null);
  assert.equal(placementKey({ key: 'Enter', repeat: true }), null);
});

test('independent size and width overrides survive effect normalization', () => {
  const board = makeBoard();
  const input = placementGeometryInput(settings('lightning-bolt', { sizeFt: 35, widthFt: 10 }), board, point(5, 5));
  const saved = normalizeSpellEffect({ id: 'sized', ...input.effect });
  assert.deepEqual([saved.sizeFt, saved.widthFt], [35, 10]);
  const { spec: area } = effectGeometry(saved, board, 42);
  assert.deepEqual([area.length_ft, area.width_ft], [35, 10]);
  assert.equal(normalizeSpellEffect({ ...saved, widthFt: -2 }).widthFt, undefined);
});

test('caster edge agrees with snapped facing throughout a full pointer sweep', () => {
  const board = makeBoard();
  board.tokens = [{ id: 'm', x: 8, y: 8, size: 1 }];
  const thunderwave = settings('thunderwave', { casterId: 'm' });
  const cone = settings('cone-of-cold', { casterId: 'm' });
  const midpoints = [[9, 8.5], [8.5, 9], [8, 8.5], [8.5, 8]];
  const coneOrigins = new Map();
  for (let degrees = 0; degrees < 360; degrees++) {
    const radians = degrees * Math.PI / 180;
    const pointer = point(8.5 + 4 * Math.cos(radians), 8.5 + 4 * Math.sin(radians));
    const { effect: cube } = placementGeometryInput(thunderwave, board, pointer);
    assert.deepEqual([cube.x, cube.y], midpoints[cube.angle / 90], `Thunderwave at ${degrees}°`);
    assert.equal(effectGeometry(cube, board, 42).cells.length, 9, `Thunderwave at ${degrees}°`);
    const { effect } = placementGeometryInput(cone, board, pointer);
    const origin = [effect.x, effect.y];
    if (!coneOrigins.has(effect.angle)) coneOrigins.set(effect.angle, origin);
    assert.deepEqual(origin, coneOrigins.get(effect.angle), `Cone of Cold at ${degrees}°`);
  }
  assert.equal(coneOrigins.size, 24);
});

test('keyboard rotation steps by grid and shape and reverses with Shift', () => {
  const cone = spec('cone-of-cold');
  const cube = spec('thunderwave');
  assert.equal(rotateSpellAngle(345, false, cone, false), 30);
  assert.equal(rotateSpellAngle(0, true, cone, false), 315);
  assert.equal(rotateSpellAngle(0, false, cube, false), 90);
  assert.equal(rotateSpellAngle(0, true, cube, false), 270);
  assert.equal(rotateSpellAngle(0, false, cube, true), 45);
  assert.equal(rotateSpellAngle(0, true, cube, true), 315);
});

test('explicit angles snap for square cubes and respect snap modes for other areas', () => {
  const board = makeBoard();
  board.tokens = [{ id: 'm', x: 8, y: 8, size: 1 }];
  const pointer = point(9, 9);
  for (const snap of ['15', 'free']) {
    const placement = settings('thunderwave', { casterId: 'm', snap });
    for (const [angle, expected] of [[44, 0], [46, 90], [-91, 270], [360, 0]]) {
      const { effect } = placementGeometryInput(placement, board, pointer, { angle, altKey: true, shiftKey: true });
      assert.equal(effect.angle, expected);
      assert.equal(effectGeometry(effect, board, 42).cells.length, 9);
    }
    const cube = spec('thunderwave');
    for (const [backwards, expected] of [[false, 90], [true, 270]]) {
      const angle = rotateSpellAngle(0, backwards, cube, false);
      const { effect } = placementGeometryInput(placement, board, pointer, { angle });
      assert.equal(effect.angle, expected);
      assert.equal(effectGeometry(effect, board, 42).cells.length, 9);
    }
    const cone = settings('cone-of-cold', { casterId: 'm', snap });
    assert.equal(placementGeometryInput(cone, board, pointer, { angle: 32 }).effect.angle, snap === '15' ? 30 : 32);
  }
  const hex = makeBoard('Hex', GRID_HEX_50FT);
  assert.equal(placementGeometryInput(settings('thunderwave'), hex, pointer, { angle: 46 }).effect.angle, 45);
});
