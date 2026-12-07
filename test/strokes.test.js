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

const circlePoints = (radius, steps) => {
  const points = Array.from({ length: steps }, (_, i) => {
    const angle = 2 * Math.PI * i / steps;
    return { x: radius * Math.cos(angle), y: radius * Math.sin(angle) };
  });
  return [...points, { ...points[0] }];
};

function maxDeviation(points, polyline) {
  return Math.max(...points.map((point) => {
    let minDistance = Infinity;
    for (let i = 1; i < polyline.length; i += 1) {
      const a = polyline[i - 1];
      const b = polyline[i];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const fraction = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy)));
      minDistance = Math.min(minDistance, Math.hypot(point.x - a.x - fraction * dx, point.y - a.y - fraction * dy));
    }
    return minDistance;
  }));
}

test('simplification preserves both endpoints of a closed loop', () => {
  const points = circlePoints(1, 128);
  const simplified = simplifyStroke(points);
  assert.ok(simplified.length > 4 && simplified.length < points.length);
  assert.strictEqual(simplified[0], points[0]);
  assert.strictEqual(simplified.at(-1), points.at(-1));
  assert.deepEqual(simplified[0], simplified.at(-1));
});

test('a dense stroke shrinks substantially while staying within epsilon', () => {
  const points = Array.from({ length: 6001 }, (_, i) => {
    const x = i / 200;
    return { x, y: Math.sin(x) + 0.004 * Math.sin(i) };
  });
  const simplified = simplifyStroke(points);
  assert.ok(simplified.length < points.length / 40);
  assert.ok(maxDeviation(points, simplified) <= 0.025);
});

test('simplified circles retain subpixel fidelity at tile size 42', () => {
  const tile = 42;
  const epsilon = 1 / tile;
  for (const radius of [1, 2, 3]) {
    const points = circlePoints(radius, 1024);
    const simplified = simplifyStroke(points, epsilon);
    assert.ok(simplified.length >= 16 && simplified.length < points.length);
    assert.ok(maxDeviation(points, simplified) <= epsilon);

    // The greatest radial error on each chord is at its midpoint.
    const maxRadialError = Math.max(...simplified.slice(1).map((b, i) => {
      const a = simplified[i];
      return radius - Math.hypot((a.x + b.x) / 2, (a.y + b.y) / 2);
    }));
    assert.ok(maxRadialError * tile < 1);
  }
});
