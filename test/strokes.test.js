import assert from 'node:assert/strict';
import test from 'node:test';
import { shouldKeepStrokePoint, simplifyStroke } from '../src/lib/strokes.js';

test('stroke sampling measures from the last retained point', () => {
  const last = { x: 0, y: 0 };
  assert.equal(shouldKeepStrokePoint(undefined, last), true);
  assert.equal(shouldKeepStrokePoint(last, { x: 0.08, y: 0 }), false);
  assert.equal(shouldKeepStrokePoint(last, { x: 0.12, y: 0 }), true);
});

test('simplification preserves endpoints and corners while removing small deviations', () => {
  const points = [{ x: 0, y: 0 }, { x: 0.5, y: 0.02 }, { x: 1, y: 0 }, { x: 1, y: 0.5 }, { x: 1, y: 1 }];
  assert.deepEqual(simplifyStroke(points), [points[0], points[2], points[4]]);
  assert.equal(points.length, 5);
  assert.deepEqual(simplifyStroke([]), []);
  assert.deepEqual(simplifyStroke(points.slice(0, 2)), points.slice(0, 2));
});

test('simplification retains a reversal even when endpoints coincide', () => {
  const points = [{ x: 0, y: 0 }, { x: 0.5, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 0 }];
  assert.deepEqual(simplifyStroke(points), [points[0], points[2], points[3]]);
});
