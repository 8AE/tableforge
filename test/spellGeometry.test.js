import assert from 'node:assert/strict';
import test from 'node:test';
import {
  areaSpec, cellsCovered, COVERAGE_RULES, DEFAULT_TEMPLATE_OPTIONS, DIAGONAL_METRICS,
  FEET_PER_SQUARE, formatAreaSize, outline, pointInPolygon, SHAPES, snapAngle, snapOrigin,
  squareOverlapsPolygon, toWorld,
} from '../src/lib/spellGeometry.js';

import { spellById } from '../src/lib/spellLibrary.js';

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
    assert.deepEqual(DIAGONAL_METRICS.map((metric) => cellsCovered(spec, origin, 0, S, { metric }).length), [52, 64, 44]);
    assert.equal(cellsCovered(spec, origin, 0, S).length, 52);
    assert.deepEqual(cellsCovered(spec, origin, 0, S, { metric: '5105', rule: 'touch' }),
      cellsCovered(spec, origin, 0, S, { metric: '5105' }));
  }
});

test('grid distance counts are stable at fractional and integer square sizes', () => {
  for (const squarePx of [33.3, 50, 70]) {
    const unsnapped = { x: 1, y: 69 };
    for (const placement of [snapOrigin(sphere, unsnapped, squarePx), unsnapped]) {
      assert.deepEqual(['555', '5105'].map((metric) =>
        cellsCovered(sphere, placement, 0, squarePx, { metric }).length), [64, 44]);
    }
    // At a cell centre, exact half-step ties round outward on both sides.
    const centre = { x: squarePx / 2, y: squarePx / 2 };
    assert.deepEqual(['555', '5105'].map((metric) =>
      cellsCovered(sphere, centre, 0, squarePx, { metric }).length), [49, 29]);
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

const cardinalAngles = [0, 90, 180, 270];
const rotateCell = ([col, row]) => [-row - 1, col];

// Derived from local centre coordinates: 0 <= x <= length and 2 * |y| <= x.
// For diagonal aims, the width test cancels the common sqrt(2) denominator.
const cornerConeCases = [
  [15, 0, [
    [1, -1], [1, 0], [2, -1], [2, 0],
  ]],
  [15, 45, [
    [0, 0], [0, 1], [1, 0], [1, 1], [1, 2], [2, 1],
  ]],
  [15, 90, [
    [-1, 1], [-1, 2], [0, 1], [0, 2],
  ]],
  [15, 135, [
    [-3, 1], [-2, 0], [-2, 1], [-2, 2], [-1, 0], [-1, 1],
  ]],
  [15, 180, [
    [-3, -1], [-3, 0], [-2, -1], [-2, 0],
  ]],
  [15, 225, [
    [-3, -2], [-2, -3], [-2, -2], [-2, -1], [-1, -2], [-1, -1],
  ]],
  [15, 270, [
    [-1, -3], [-1, -2], [0, -3], [0, -2],
  ]],
  [15, 315, [
    [0, -2], [0, -1], [1, -3], [1, -2], [1, -1], [2, -2],
  ]],
  [30, 0, [
    [1, -1], [1, 0], [2, -1], [2, 0], [3, -2], [3, -1], [3, 0], [3, 1],
    [4, -2], [4, -1], [4, 0], [4, 1], [5, -3], [5, -2], [5, -1], [5, 0],
    [5, 1], [5, 2],
  ]],
  [30, 45, [
    [0, 0], [0, 1], [1, 0], [1, 1], [1, 2], [1, 3], [1, 4], [2, 1],
    [2, 2], [2, 3], [2, 4], [2, 5], [3, 1], [3, 2], [3, 3], [3, 4],
    [4, 1], [4, 2], [4, 3], [5, 2],
  ]],
  [30, 90, [
    [-3, 5], [-2, 3], [-2, 4], [-2, 5], [-1, 1], [-1, 2], [-1, 3], [-1, 4],
    [-1, 5], [0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [1, 3], [1, 4],
    [1, 5], [2, 5],
  ]],
  [30, 135, [
    [-6, 2], [-5, 1], [-5, 2], [-5, 3], [-4, 1], [-4, 2], [-4, 3], [-4, 4],
    [-3, 1], [-3, 2], [-3, 3], [-3, 4], [-3, 5], [-2, 0], [-2, 1], [-2, 2],
    [-2, 3], [-2, 4], [-1, 0], [-1, 1],
  ]],
  [30, 180, [
    [-6, -3], [-6, -2], [-6, -1], [-6, 0], [-6, 1], [-6, 2], [-5, -2], [-5, -1],
    [-5, 0], [-5, 1], [-4, -2], [-4, -1], [-4, 0], [-4, 1], [-3, -1], [-3, 0],
    [-2, -1], [-2, 0],
  ]],
  [30, 225, [
    [-6, -3], [-5, -4], [-5, -3], [-5, -2], [-4, -5], [-4, -4], [-4, -3], [-4, -2],
    [-3, -6], [-3, -5], [-3, -4], [-3, -3], [-3, -2], [-2, -5], [-2, -4], [-2, -3],
    [-2, -2], [-2, -1], [-1, -2], [-1, -1],
  ]],
  [30, 270, [
    [-3, -6], [-2, -6], [-2, -5], [-2, -4], [-1, -6], [-1, -5], [-1, -4], [-1, -3],
    [-1, -2], [0, -6], [0, -5], [0, -4], [0, -3], [0, -2], [1, -6], [1, -5],
    [1, -4], [2, -6],
  ]],
  [30, 315, [
    [0, -2], [0, -1], [1, -5], [1, -4], [1, -3], [1, -2], [1, -1], [2, -6],
    [2, -5], [2, -4], [2, -3], [2, -2], [3, -5], [3, -4], [3, -3], [3, -2],
    [4, -4], [4, -3], [4, -2], [5, -3],
  ]],
  [60, 0, [
    [1, -1], [1, 0], [2, -1], [2, 0], [3, -2], [3, -1], [3, 0], [3, 1],
    [4, -2], [4, -1], [4, 0], [4, 1], [5, -3], [5, -2], [5, -1], [5, 0],
    [5, 1], [5, 2], [6, -3], [6, -2], [6, -1], [6, 0], [6, 1], [6, 2],
    [7, -4], [7, -3], [7, -2], [7, -1], [7, 0], [7, 1], [7, 2], [7, 3],
    [8, -4], [8, -3], [8, -2], [8, -1], [8, 0], [8, 1], [8, 2], [8, 3],
    [9, -5], [9, -4], [9, -3], [9, -2], [9, -1], [9, 0], [9, 1], [9, 2],
    [9, 3], [9, 4], [10, -5], [10, -4], [10, -3], [10, -2], [10, -1], [10, 0],
    [10, 1], [10, 2], [10, 3], [10, 4], [11, -6], [11, -5], [11, -4], [11, -3],
    [11, -2], [11, -1], [11, 0], [11, 1], [11, 2], [11, 3], [11, 4], [11, 5],
  ]],
  [60, 45, [
    [0, 0], [0, 1], [1, 0], [1, 1], [1, 2], [1, 3], [1, 4], [2, 1],
    [2, 2], [2, 3], [2, 4], [2, 5], [2, 6], [2, 7], [3, 1], [3, 2],
    [3, 3], [3, 4], [3, 5], [3, 6], [3, 7], [3, 8], [3, 9], [3, 10],
    [4, 1], [4, 2], [4, 3], [4, 4], [4, 5], [4, 6], [4, 7], [4, 8],
    [4, 9], [4, 10], [4, 11], [5, 2], [5, 3], [5, 4], [5, 5], [5, 6],
    [5, 7], [5, 8], [5, 9], [5, 10], [6, 2], [6, 3], [6, 4], [6, 5],
    [6, 6], [6, 7], [6, 8], [6, 9], [7, 2], [7, 3], [7, 4], [7, 5],
    [7, 6], [7, 7], [7, 8], [8, 3], [8, 4], [8, 5], [8, 6], [8, 7],
    [9, 3], [9, 4], [9, 5], [9, 6], [10, 3], [10, 4], [10, 5], [11, 4],
  ]],
  [60, 90, [
    [-6, 11], [-5, 9], [-5, 10], [-5, 11], [-4, 7], [-4, 8], [-4, 9], [-4, 10],
    [-4, 11], [-3, 5], [-3, 6], [-3, 7], [-3, 8], [-3, 9], [-3, 10], [-3, 11],
    [-2, 3], [-2, 4], [-2, 5], [-2, 6], [-2, 7], [-2, 8], [-2, 9], [-2, 10],
    [-2, 11], [-1, 1], [-1, 2], [-1, 3], [-1, 4], [-1, 5], [-1, 6], [-1, 7],
    [-1, 8], [-1, 9], [-1, 10], [-1, 11], [0, 1], [0, 2], [0, 3], [0, 4],
    [0, 5], [0, 6], [0, 7], [0, 8], [0, 9], [0, 10], [0, 11], [1, 3],
    [1, 4], [1, 5], [1, 6], [1, 7], [1, 8], [1, 9], [1, 10], [1, 11],
    [2, 5], [2, 6], [2, 7], [2, 8], [2, 9], [2, 10], [2, 11], [3, 7],
    [3, 8], [3, 9], [3, 10], [3, 11], [4, 9], [4, 10], [4, 11], [5, 11],
  ]],
  [60, 135, [
    [-12, 4], [-11, 3], [-11, 4], [-11, 5], [-10, 3], [-10, 4], [-10, 5], [-10, 6],
    [-9, 3], [-9, 4], [-9, 5], [-9, 6], [-9, 7], [-8, 2], [-8, 3], [-8, 4],
    [-8, 5], [-8, 6], [-8, 7], [-8, 8], [-7, 2], [-7, 3], [-7, 4], [-7, 5],
    [-7, 6], [-7, 7], [-7, 8], [-7, 9], [-6, 2], [-6, 3], [-6, 4], [-6, 5],
    [-6, 6], [-6, 7], [-6, 8], [-6, 9], [-6, 10], [-5, 1], [-5, 2], [-5, 3],
    [-5, 4], [-5, 5], [-5, 6], [-5, 7], [-5, 8], [-5, 9], [-5, 10], [-5, 11],
    [-4, 1], [-4, 2], [-4, 3], [-4, 4], [-4, 5], [-4, 6], [-4, 7], [-4, 8],
    [-4, 9], [-4, 10], [-3, 1], [-3, 2], [-3, 3], [-3, 4], [-3, 5], [-3, 6],
    [-3, 7], [-2, 0], [-2, 1], [-2, 2], [-2, 3], [-2, 4], [-1, 0], [-1, 1],
  ]],
  [60, 180, [
    [-12, -6], [-12, -5], [-12, -4], [-12, -3], [-12, -2], [-12, -1], [-12, 0], [-12, 1],
    [-12, 2], [-12, 3], [-12, 4], [-12, 5], [-11, -5], [-11, -4], [-11, -3], [-11, -2],
    [-11, -1], [-11, 0], [-11, 1], [-11, 2], [-11, 3], [-11, 4], [-10, -5], [-10, -4],
    [-10, -3], [-10, -2], [-10, -1], [-10, 0], [-10, 1], [-10, 2], [-10, 3], [-10, 4],
    [-9, -4], [-9, -3], [-9, -2], [-9, -1], [-9, 0], [-9, 1], [-9, 2], [-9, 3],
    [-8, -4], [-8, -3], [-8, -2], [-8, -1], [-8, 0], [-8, 1], [-8, 2], [-8, 3],
    [-7, -3], [-7, -2], [-7, -1], [-7, 0], [-7, 1], [-7, 2], [-6, -3], [-6, -2],
    [-6, -1], [-6, 0], [-6, 1], [-6, 2], [-5, -2], [-5, -1], [-5, 0], [-5, 1],
    [-4, -2], [-4, -1], [-4, 0], [-4, 1], [-3, -1], [-3, 0], [-2, -1], [-2, 0],
  ]],
  [60, 225, [
    [-12, -5], [-11, -6], [-11, -5], [-11, -4], [-10, -7], [-10, -6], [-10, -5], [-10, -4],
    [-9, -8], [-9, -7], [-9, -6], [-9, -5], [-9, -4], [-8, -9], [-8, -8], [-8, -7],
    [-8, -6], [-8, -5], [-8, -4], [-8, -3], [-7, -10], [-7, -9], [-7, -8], [-7, -7],
    [-7, -6], [-7, -5], [-7, -4], [-7, -3], [-6, -11], [-6, -10], [-6, -9], [-6, -8],
    [-6, -7], [-6, -6], [-6, -5], [-6, -4], [-6, -3], [-5, -12], [-5, -11], [-5, -10],
    [-5, -9], [-5, -8], [-5, -7], [-5, -6], [-5, -5], [-5, -4], [-5, -3], [-5, -2],
    [-4, -11], [-4, -10], [-4, -9], [-4, -8], [-4, -7], [-4, -6], [-4, -5], [-4, -4],
    [-4, -3], [-4, -2], [-3, -8], [-3, -7], [-3, -6], [-3, -5], [-3, -4], [-3, -3],
    [-3, -2], [-2, -5], [-2, -4], [-2, -3], [-2, -2], [-2, -1], [-1, -2], [-1, -1],
  ]],
  [60, 270, [
    [-6, -12], [-5, -12], [-5, -11], [-5, -10], [-4, -12], [-4, -11], [-4, -10], [-4, -9],
    [-4, -8], [-3, -12], [-3, -11], [-3, -10], [-3, -9], [-3, -8], [-3, -7], [-3, -6],
    [-2, -12], [-2, -11], [-2, -10], [-2, -9], [-2, -8], [-2, -7], [-2, -6], [-2, -5],
    [-2, -4], [-1, -12], [-1, -11], [-1, -10], [-1, -9], [-1, -8], [-1, -7], [-1, -6],
    [-1, -5], [-1, -4], [-1, -3], [-1, -2], [0, -12], [0, -11], [0, -10], [0, -9],
    [0, -8], [0, -7], [0, -6], [0, -5], [0, -4], [0, -3], [0, -2], [1, -12],
    [1, -11], [1, -10], [1, -9], [1, -8], [1, -7], [1, -6], [1, -5], [1, -4],
    [2, -12], [2, -11], [2, -10], [2, -9], [2, -8], [2, -7], [2, -6], [3, -12],
    [3, -11], [3, -10], [3, -9], [3, -8], [4, -12], [4, -11], [4, -10], [5, -12],
  ]],
  [60, 315, [
    [0, -2], [0, -1], [1, -5], [1, -4], [1, -3], [1, -2], [1, -1], [2, -8],
    [2, -7], [2, -6], [2, -5], [2, -4], [2, -3], [2, -2], [3, -11], [3, -10],
    [3, -9], [3, -8], [3, -7], [3, -6], [3, -5], [3, -4], [3, -3], [3, -2],
    [4, -12], [4, -11], [4, -10], [4, -9], [4, -8], [4, -7], [4, -6], [4, -5],
    [4, -4], [4, -3], [4, -2], [5, -11], [5, -10], [5, -9], [5, -8], [5, -7],
    [5, -6], [5, -5], [5, -4], [5, -3], [6, -10], [6, -9], [6, -8], [6, -7],
    [6, -6], [6, -5], [6, -4], [6, -3], [7, -9], [7, -8], [7, -7], [7, -6],
    [7, -5], [7, -4], [7, -3], [8, -8], [8, -7], [8, -6], [8, -5], [8, -4],
    [9, -7], [9, -6], [9, -5], [9, -4], [10, -6], [10, -5], [10, -4], [11, -5],
  ]],
];

test('corner cones include edge ties at all eight angles', () => {
  for (const [length_ft, angle, expected] of cornerConeCases) {
    assert.deepEqual(cellsCovered({ ...cone, length_ft }, origin, angle, S), expected,
      `${length_ft} ft at ${angle}°`);
  }
});

test('world transforms use exact cardinal rotations', () => {
  assert.deepEqual(cardinalAngles.map((angle) => toWorld([[2, 1]], 0, 0, angle)),
    [[[2, 1]], [[-1, 2]], [[-2, -1]], [[1, -2]]]);
});

test('lines and 5 ft walls include both edges at every cardinal angle', () => {
  for (const spec of [line, { shape: 'wall', length_ft: 100, thickness_ft: 5 }]) {
    let expected = Array.from({ length: 20 }, (_, col) => [[col, -1], [col, 0]]).flat();
    for (const angle of cardinalAngles) {
      assert.deepEqual(cellsCovered(spec, origin, angle, S).sort(), [...expected].sort());
      expected = expected.map(rotateCell);
    }
  }
  assert.deepEqual(cellsCovered(line, { x: 0, y: S / 2 }, 0, S),
    Array.from({ length: 20 }, (_, col) => [col, 0]));
});

test('centre coverage includes rectangle, cone, circle and rounded-corner ties', () => {
  const halfCell = { x: S / 2, y: S / 2 };
  assert.equal(cellsCovered(cube, halfCell, 0, S).length, 25);
  assert.deepEqual(cellsCovered({ ...cone, length_ft: 5 }, halfCell, 0, S), [[0, 0], [1, 0]]);
  for (const [spec, placement] of [
    [{ ...sphere, radius_ft: 5 }, halfCell],
    [{ shape: 'cylinder', radius_ft: 5 }, halfCell],
    [{ shape: 'emanation', radius_ft: 5 }, { x: 28, y: -56 }],
  ]) {
    const coversTarget = (x) => cellsCovered(spec, { ...placement, x }, 0, S)
      .some(([col, row]) => col === 1 && row === 0);
    assert.ok(coversTarget(placement.x));
    assert.ok(coversTarget(placement.x - 0.00001));
    assert.ok(!coversTarget(placement.x - 0.001));
  }
});

test('cubes cover their expected grid footprints', () => {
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

test('inset touch footprints rotate consistently around an off-grid origin', () => {
  const placement = { x: 1, y: 69 };
  const expectedCube = [
    [-2, -1], [-2, 0], [-2, 1], [-2, 2],
    [-1, -1], [-1, 0], [-1, 1], [-1, 2],
    [0, -1], [0, 0], [0, 1], [0, 2],
    [1, -1], [1, 0], [1, 1], [1, 2],
  ];
  const expectedLine = Array.from({ length: 20 }, (_, col) => [[col, 0], [col, 1]]).flat();
  for (const [spec, base] of [[cube, expectedCube], [line, expectedLine]]) {
    for (const [turns, angle] of cardinalAngles.entries()) {
      const expected = base.map(([col, row]) => {
        let x = (col + 0.5) * S - placement.x;
        let y = (row + 0.5) * S - placement.y;
        for (let turn = 0; turn < turns; turn++) [x, y] = [-y, x];
        // Rotated centres are slightly off-grid. Round to the nearest grid centre.
        return [Math.round((x + placement.x) / S - 0.5) + 0, Math.round((y + placement.y) / S - 0.5) + 0];
      });
      assert.deepEqual(cellsCovered(spec, placement, angle, S, { rule: 'touch' }).sort(),
        expected.sort(), `${spec.shape} at ${angle}°`);
    }
  }
});

test('touch excludes an oblique line that only meets the inset square at a corner', () => {
  // The line edge passes through (71, 69), the bottom-left corner of inset cell [1, 0].
  const covered = cellsCovered(line, { x: 1, y: 69 }, 30, S, { rule: 'touch' });
  assert.equal(covered.length, 48);
  assert.ok(!covered.some(([col, row]) => col === 1 && row === 0));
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
  for (const size of [0, -1, Infinity, NaN]) {
    assert.throws(() => cellsCovered(sphere, origin, 0, size), /squarePx must be positive and finite/);
  }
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
  assert.deepEqual(cellsCovered(straight, { x: 0, y: 0.5 }, 0, S), Array.from({ length: 20 }, (_, col) => [col, 0]));
  assert.deepEqual(cellsCovered(straight, origin, 0, S).length, 40);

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

test('thin straight and panel walls cover every row with positive overlap', () => {
  for (const rule of COVERAGE_RULES) {
    assert.equal(cellsCovered(thinWall, origin, 0, S, { rule }).length, 24);
  }
  const panels = { shape: 'wall', panels: 10, panel_ft: 10 };
  for (const thickness_ft of [0.02, 1]) {
    const spec = { ...panels, thickness_ft };
    for (const offset of [0, 0.001, -0.001, 0.5, 20, 7, -7]) {
      const half = thickness_ft / 5 * S / 2;
      const rows = offset >= half ? [0] : offset <= -half ? [-1] : [-1, 0];
      let expected = Array.from({ length: 20 }, (_, col) => rows.map((row) => [col, row])).flat();
      const placements = [{ x: 0, y: offset }, { x: -offset, y: 0 },
        { x: 0, y: -offset }, { x: offset, y: 0 }];
      for (const [index, angle] of cardinalAngles.entries()) {
        for (const rule of COVERAGE_RULES) {
          assert.deepEqual(cellsCovered(spec, placements[index], angle, S, { rule }).sort(),
            [...expected].sort(), `${thickness_ft} ft, ${offset} px, ${angle}°, ${rule}`);
        }
        expected = expected.map(rotateCell);
      }
    }
  }
});
test('thin wall excludes corner-only contact', () => {
  // A 45° strip whose upper edge passes through the grid corner at (70, 70).
  const spec = { ...thinWall, length_ft: 15 };
  const placement = { x: 0, y: -7 * Math.SQRT2 };
  const cells = cellsCovered(spec, placement, 45, S);
  assert.ok(cells.some(([col, row]) => col === 1 && row === 0));
  assert.ok(!cells.some(([col, row]) => col === 0 && row === 1));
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

test('rings and shells form a symmetric, connected band with an empty centre', () => {
  for (const [id, shell, intersectionCount, cellCentreCount] of [
    ['wall-of-fire', false, 12, 12],
    ['wall-of-force', true, 12, 12],
    ['wall-of-ice', true, 12, 12],
    ['prismatic-wall', true, 16, 16],
    ['wall-of-thorns', false, 12, 12],
    ['blade-barrier', false, 36, 40],
  ]) {
    const spell = spellById(id);
    const spec = areaSpec(spell, { variant: 'alt' });
    assert.equal(spec.ring, true, id);
    assert.equal(Object.hasOwn(spec, 'enclosesInterior'), shell, id);
    if (shell) assert.equal(spec.enclosesInterior, true, id);
    assert.equal(Object.hasOwn(areaSpec(spell), 'enclosesInterior'), false, id);
    for (const [shift, count] of [[0, intersectionCount], [1, cellCentreCount]]) {
      const placement = { x: shift * S / 2, y: shift * S / 2 };
      const covered = cellsCovered(spec, placement, 0, S);
      assert.equal(covered.length, count, id);
      assert.deepEqual(cellsCovered(spec, placement, 37, S, { rule: 'touch' }), covered, id);
      const indices = shift === 0 ? [-1, 0] : [0];
      const keys = new Set(covered.map(String));
      for (const col of indices) {
        for (const row of indices) assert.ok(!keys.has(String([col, row])), id);
      }
      for (const [col, row] of covered) {
        assert.ok(keys.has(String([shift - 1 - col, row])), id);
        assert.ok(keys.has(String([col, shift - 1 - row])), id);
        const distanceFt = Math.hypot(col + 0.5 - shift / 2, row + 0.5 - shift / 2) * FEET_PER_SQUARE;
        const halfBandFt = (spec.thickness_ft <= 1 ? FEET_PER_SQUARE : spec.thickness_ft) / 2;
        assert.ok(Math.abs(distanceFt - spec.ring_radius_ft) <= halfBandFt, id);
      }

      // Walk the 8-connected component from a covered square.
      const pending = [covered[0]];
      keys.delete(String(covered[0]));
      for (const [col, row] of pending) {
        for (const dx of [-1, 0, 1]) {
          for (const dy of [-1, 0, 1]) {
            const neighbour = [col + dx, row + dy];
            if (keys.delete(String(neighbour))) pending.push(neighbour);
          }
        }
      }
      assert.equal(keys.size, 0, id);
    }
  }
});

test('ring bands include both boundary radii under either rule', () => {
  const ring = { ...thinWall, ring: true, ring_radius_ft: 12.5 };
  for (const rule of COVERAGE_RULES) {
    const covered = cellsCovered(ring, { x: S / 2, y: S / 2 }, 0, S, { rule });
    assert.deepEqual(covered.filter(([, row]) => row === 0), [[-3, 0], [-2, 0], [2, 0], [3, 0]]);
  }
});

test('thicker walls follow the coverage rule and thicker rings use their true band', () => {
  const straight = { ...thinWall, thickness_ft: 5 };
  const placement = { x: 0, y: 20 };
  assert.equal(cellsCovered(straight, placement, 0, S).length, 12);
  assert.equal(cellsCovered(straight, placement, 0, S, { rule: 'touch' }).length, 24);
  const ring = { ...straight, thickness_ft: 2, ring: true, ring_radius_ft: 10 };
  for (const rule of COVERAGE_RULES) {
    assert.deepEqual(cellsCovered(ring, { x: 35, y: 35 }, 0, S, { rule }),
      [[-2, 0], [0, -2], [0, 2], [2, 0]]);
  }
});

test('size text supports counted areas and main size overrides', () => {
  assert.equal(formatAreaSize(sphere), '20 ft radius');
  assert.equal(formatAreaSize(line), '100 × 5 ft line');
  assert.equal(formatAreaSize({ ...sphere, count: 4, radius_ft: 40 }), '4 × 40 ft radius');
  assert.equal(formatAreaSize({ shape: 'cylinder', radius_ft: 10, height_ft: 40 }), '10 ft radius, 40 ft high');
  assert.equal(formatAreaSize(areaSpec({ area: line }, { sizeOverrideFt: 60 })), '60 × 5 ft line');
  assert.equal(SHAPES.length, 7);
});
