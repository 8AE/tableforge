import assert from 'node:assert/strict';
import test from 'node:test';
import {
  areaSpec, cellsCovered, COVERAGE_RULES, DEFAULT_TEMPLATE_OPTIONS, DIAGONAL_METRICS,
  FEET_PER_SQUARE, formatAreaSize, outline, pointInPolygon, SHAPES, snapAngle, snapOrigin,
  squareOverlapsPolygon, toWorld,
} from '../src/lib/spellGeometry.js';

const S = 70;
const origin = { x: 0, y: 0 };
const sphere = { shape: 'sphere', radius_ft: 20 };
const cone = { shape: 'cone', length_ft: 15 };
const cube = { shape: 'cube', size_ft: 20 };
const line = { shape: 'line', length_ft: 100, width_ft: 5 };

test('20 ft sphere and cylinder use the selected diagonal metric', () => {
  assert.equal(FEET_PER_SQUARE, 5);
  assert.deepEqual(COVERAGE_RULES, ['center', 'touch']);
  assert.deepEqual(DEFAULT_TEMPLATE_OPTIONS, { metric: 'euclid', rule: 'center' });
  assert.deepEqual(DIAGONAL_METRICS, ['euclid', '555', '5105']);
  for (const spec of [sphere, { ...sphere, shape: 'cylinder', height_ft: 30 }]) {
    assert.equal(outline(spec, S).pts.length, 72);
    assert.deepEqual(DIAGONAL_METRICS.map((metric) => cellsCovered(spec, origin, 0, S, { metric }).length), [52, 64, 44]);
    assert.equal(cellsCovered(spec, origin, 0, S).length, 52);
    assert.deepEqual(cellsCovered(spec, origin, 0, S, { metric: '5105', rule: 'touch' }),
      cellsCovered(spec, origin, 0, S, { metric: '5105' }));
  }
});

test('circle coverage uses the exact radius between outline vertices', () => {
  const radius = 4.999;
  const spec = { shape: 'sphere', radius_ft: radius * 5 };
  const shifted = { x: 0.5 - 3, y: 0.5 - 3.998 };
  assert.equal(pointInPolygon(0.5, 0.5, toWorld(outline(spec, 1).pts, shifted.x, shifted.y, 0)), false);
  assert.ok(cellsCovered(spec, shifted, 0, 1).some(([col, row]) => col === 0 && row === 0));
});

test('2024 cone width equals distance from the origin', () => {
  for (const length_ft of [15, 30, 60]) {
    const { pts } = outline({ ...cone, length_ft }, S);
    const [tip, upper, lower] = pts;
    const length = length_ft / FEET_PER_SQUARE * S;
    assert.deepEqual(tip, [0, 0]);
    assert.equal(upper[0], length);
    assert.equal(lower[0], length);
    for (const distance of [length / 4, length / 2, length * 3 / 4, length]) {
      const upperY = tip[1] + (upper[1] - tip[1]) * distance / upper[0];
      const lowerY = tip[1] + (lower[1] - tip[1]) * distance / lower[0];
      assert.equal(lowerY - upperY, distance);
    }
  }
});

test('15 ft cone covers four symmetric squares and rotates with its origin', () => {
  // At x = 0.5 cells the half-width is 0.25. At x = 1.5 and 2.5 it reaches the two centres at y = ±0.5.
  const expected = [[1, -1], [1, 0], [2, -1], [2, 0]];
  const covered = cellsCovered(cone, origin, 0, S);
  assert.deepEqual(covered, expected);
  assert.deepEqual(covered.map(([col, row]) => [col, -row - 1]).sort(), [...covered].sort());
  const rotated = covered.map(([col, row]) => [-row - 1, col]);
  assert.deepEqual(cellsCovered(cone, origin, 90, S).sort(), rotated.sort());
  assert.deepEqual(toWorld([[2, 1]], 10, 20, 90), [[9, 22]]);
});

test('line and cubes cover their expected grid footprints', () => {
  assert.deepEqual(cellsCovered(line, origin, 0, S), Array.from({ length: 20 }, (_, col) => [col, -1]));
  assert.equal(cellsCovered(cube, origin, 0, S).length, 16);
  const odd = { ...cube, size_ft: 15 };
  assert.deepEqual(snapOrigin(odd, origin, S), { x: S / 2, y: S / 2 });
  assert.equal(cellsCovered(odd, snapOrigin(odd, origin, S), 0, S).length, 9);

  const self = areaSpec({ area: odd, origin: 'self' });
  assert.equal(self.selfOrigin, true);
  assert.deepEqual(outline(self, S).bbox, [0, -105, 210, 105]);
  const casterEdge = { x: 0, y: S / 2 };
  assert.deepEqual(cellsCovered(self, casterEdge, 0, S),
    [0, 1, 2].flatMap((col) => [-1, 0, 1].map((row) => [col, row])));
  assert.equal(areaSpec({ area: odd, origin: 'self' }, { selfOrigin: false }).selfOrigin, false);
});

test('rounded emanations grow from the entire token space', () => {
  for (const [source_size_cells, center, count] of [[1, S / 2, 21], [2, S, 32]]) {
    const spec = areaSpec({ area: { shape: 'emanation', radius_ft: 10, source_size_cells }, origin: 'self' });
    const half = source_size_cells * S / 2;
    const extent = half + 2 * S;
    const result = outline(spec, S);
    assert.deepEqual(result.bbox, [-extent, -extent, extent, extent]);
    assert.equal(result.radial, false);
    assert.equal(result.pts.length, 52);
    assert.equal(pointInPolygon(extent - S / 2, extent - S / 2, result.pts), false);
    assert.equal(pointInPolygon(extent - S / 2, half, result.pts), true);
    assert.equal(cellsCovered(spec, { x: center, y: center }, 0, S).length, count);
  }
  assert.deepEqual(outline({ shape: 'emanation', radius_ft: 10 }, S).bbox, [-175, -175, 175, 175]);
});

test('emanation coverage follows the exact arc and ignores rotation', () => {
  const spec = { shape: 'emanation', radius_ft: 10 };
  const angle = Math.PI / 48;
  const dx = 35 + 139.9 * Math.cos(angle);
  const dy = 35 + 139.9 * Math.sin(angle);
  const shifted = { x: 35 - dx, y: 35 - dy };
  const shiftedForTouch = { x: shifted.x - 34, y: shifted.y - 34 };
  const coversFirstCell = (cells) => cells.some(([col, row]) => col === 0 && row === 0);
  const polygon = toWorld(outline(spec, S).pts, shifted.x, shifted.y);
  assert.equal(pointInPolygon(35, 35, polygon), false);
  assert.ok(coversFirstCell(cellsCovered(spec, shifted, 0, S)));
  assert.ok(coversFirstCell(cellsCovered(spec, shiftedForTouch, 0, S, { rule: 'touch' })));
  for (const rule of COVERAGE_RULES) {
    assert.deepEqual(cellsCovered(spec, shifted, 45, S, { rule }), cellsCovered(spec, shifted, 0, S, { rule }));
  }
  assert.equal(coversFirstCell(cellsCovered(spec, { x: -174, y: 35 }, 0, S, { rule: 'touch' })), false);
});

test('touch covers overlaps and excludes edge-only contact', () => {
  for (const spec of [sphere, cube, cone, line, { shape: 'emanation', radius_ft: 10 }]) {
    const center = cellsCovered(spec, origin, 0, S);
    const touch = cellsCovered(spec, origin, 0, S, { rule: 'touch' });
    assert.ok(center.every(([col, row]) => touch.some(([c, r]) => c === col && r === row)), spec.shape);
  }
  assert.deepEqual(cellsCovered(cube, origin, 0, S, { rule: 'touch' }), cellsCovered(cube, origin, 0, S));
  const square = [[0, 0], [70, 0], [70, 70], [0, 70]];
  assert.equal(squareOverlapsPolygon(70, 0, 140, 70, square), false);
  assert.equal(squareOverlapsPolygon(69.5, 0, 139.5, 70, square), false);
  assert.equal(squareOverlapsPolygon(68, 0, 138, 70, square), true);
  const strip = [[-10, 30], [80, 30], [80, 40], [-10, 40]];
  assert.equal(squareOverlapsPolygon(0, 0, 70, 70, strip), true);
});

test('origins and angles snap by shape and step', () => {
  const point = { x: 37, y: -21 };
  for (const spec of [sphere, { ...sphere, shape: 'cylinder' }, cube]) {
    assert.deepEqual(snapOrigin(spec, point, S), { x: 70, y: 0 });
  }
  assert.deepEqual(snapOrigin({ ...cube, size_ft: 15 }, point, S), { x: 35, y: -35 });
  for (const spec of [cone, line, { ...cube, selfOrigin: true }, { shape: 'emanation' }, { shape: 'wall' }]) {
    assert.equal(snapOrigin(spec, point, S), point);
  }
  assert.equal(snapAngle(7), 0);
  assert.equal(snapAngle(8), 15);
  assert.equal(snapAngle(-23), -30);
  assert.equal(snapAngle(-1), 0);
  assert.equal(snapAngle(134, 90), 90);
  assert.equal(snapAngle(135, 90), 180);
});

test('unknown template options throw', () => {
  assert.throws(() => cellsCovered(sphere, origin, 0, S, { metric: 'taxicab' }), /Unknown diagonal metric/);
  assert.throws(() => cellsCovered(sphere, origin, 0, S, { rule: 'anything' }), /Unknown coverage rule/);
  assert.throws(() => cellsCovered(sphere, origin, 0, S, { metric: '' }), /Unknown diagonal metric/);
});

test('wall outlines retain physical thickness and normalize panel and ring variants', () => {
  const spell = {
    origin: 'point_in_range',
    area: { shape: 'wall', panels: 10, panel_ft: 10, thickness_ft: 0.02, alt: { shape: 'wall_ring', diameter_ft: 20 } },
  };
  const straight = areaSpec(spell);
  const visual = outline(straight, S);
  assert.deepEqual(visual.bbox, [0, -3, 1400, 3]);
  assert.equal(visual.thicknessPx, 0.28);
  assert.deepEqual(cellsCovered(straight, { x: 0, y: 0.5 }, 0, S), []);
  assert.deepEqual(cellsCovered(straight, origin, 0, S), Array.from({ length: 20 }, (_, col) => [col, 0]));

  const ring = areaSpec(spell, { variant: 'alt' });
  assert.equal(ring.shape, 'wall');
  assert.equal(ring.ring, true);
  assert.equal(ring.ring_radius_ft, 10);
  assert.equal(outline(ring, S).r, 140);
  const radiusAlt = { ...spell, area: { ...spell.area, alt: { shape: 'wall_ring', radius_ft: 15 } } };
  assert.equal(areaSpec(radiusAlt, { variant: 'alt' }).ring_radius_ft, 15);
  assert.equal(areaSpec(radiusAlt, { variant: 'alt', sizeOverrideFt: 25 }).ring_radius_ft, 25);
  assert.equal(formatAreaSize(ring), '10 ft radius');
  assert.equal(formatAreaSize(spell), '10 × 10 ft panels');
  assert.equal(formatAreaSize(areaSpec(spell, { sizeOverrideFt: 50 })), '50 ft long');
});

const thinWall = { shape: 'wall', length_ft: 60, thickness_ft: 1 };

test('thin straight and panel walls use one row along a shared grid edge', () => {
  const panels = { shape: 'wall', panels: 10, panel_ft: 10, thickness_ft: 1 };
  for (const rule of COVERAGE_RULES) {
    assert.deepEqual(cellsCovered(thinWall, origin, 0, S, { rule }), Array.from({ length: 12 }, (_, col) => [col, 0]));
    assert.deepEqual(cellsCovered(panels, origin, 0, S, { rule }), Array.from({ length: 20 }, (_, col) => [col, 0]));
  }
});

test('a diagonal thin wall covers a contiguous staircase', () => {
  const expected = [[-1, 0]];
  for (let col = 0; col < 8; col++) {
    for (const row of [col - 1, col, col + 1]) expected.push([col, row]);
  }
  expected.push([8, 7], [8, 8]);
  for (const rule of COVERAGE_RULES) {
    assert.deepEqual(cellsCovered(thinWall, origin, 45, S, { rule }), expected);
  }
});

test('Wall of Fire covers a closed band around the four centre squares', () => {
  const ring = areaSpec({ area: { ...thinWall, alt: { shape: 'wall_ring', diameter_ft: 20 } } }, { variant: 'alt' });
  const expected = [[-1, 0], [-2, -1, 0, 1], [-3, -2, 1, 2], [-3, -2, 1, 2], [-2, -1, 0, 1], [-1, 0]]
    .flatMap((rows, index) => rows.map((row) => [index - 3, row]));
  for (const rule of COVERAGE_RULES) {
    assert.deepEqual(cellsCovered(ring, origin, 0, S, { rule }), expected);
  }
});

test('walls at least one square thick follow the selected coverage rule', () => {
  const straight = { ...thinWall, thickness_ft: 5 };
  const ring = { ...straight, ring: true, ring_radius_ft: 10 };
  assert.deepEqual(cellsCovered(straight, origin, 0, S), Array.from({ length: 12 }, (_, col) => [col, -1]));
  assert.equal(cellsCovered(straight, origin, 0, S, { rule: 'touch' }).length, 24);
  assert.equal(cellsCovered(ring, origin, 0, S).length, 12);
  assert.equal(cellsCovered(ring, origin, 0, S, { rule: 'touch' }).length, 28);
});

test('size text supports counted areas and main size overrides', () => {
  assert.equal(formatAreaSize(sphere), '20 ft radius');
  assert.equal(formatAreaSize(line), '100 × 5 ft line');
  assert.equal(formatAreaSize({ ...sphere, count: 4, radius_ft: 40 }), '4 × 40 ft radius');
  assert.equal(formatAreaSize({ shape: 'cylinder', radius_ft: 10, height_ft: 40 }), '10 ft radius, 40 ft high');
  assert.equal(formatAreaSize(areaSpec({ area: line }, { sizeOverrideFt: 60 })), '60 × 5 ft line');
  assert.equal(SHAPES.length, 7);
});
