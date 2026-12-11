export const originHitEpsilon = (tile) => 1e-6 * tile;

export function polygonArea(points) {
  let twice = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    twice += points[j][0] * points[i][1] - points[j][1] * points[i][0];
  }
  return Math.abs(twice) / 2;
}

export function clipPolygonHalfPlane(points, side, epsilon = 0) {
  if (points.every((point) => side(point) >= -epsilon)) return points;
  const result = [];
  let previous = points.at(-1);
  let before = side(previous);
  for (const point of points) {
    const after = side(point);
    if ((before < 0) !== (after < 0)) {
      const t = before / (before - after);
      result.push([previous[0] + t * (point[0] - previous[0]), previous[1] + t * (point[1] - previous[1])]);
    }
    if (after >= 0) result.push(point);
    previous = point;
    before = after;
  }
  return result;
}

function wallsAtOrigin(segments, origin, tile) {
  const eps = originHitEpsilon(tile);
  const touching = [];
  for (const { x1, y1, x2, y2 } of segments) {
    if (origin.x < Math.min(x1, x2) - eps || origin.x > Math.max(x1, x2) + eps
      || origin.y < Math.min(y1, y2) - eps || origin.y > Math.max(y1, y2) + eps) continue;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const length = Math.hypot(dx, dy);
    if (!length) continue;
    // In y-down coordinates, +90 degrees takes (dx, dy) to (-dy, dx).
    const nx = -dy / length;
    const ny = dx / length;
    const x = origin.x - x1;
    const y = origin.y - y1;
    const side = x * nx + y * ny;
    const along = x * ny - y * nx;
    if (Math.abs(side) <= eps && along >= -eps && along <= length + eps) {
      touching.push({ nx, ny, side, x1, y1, interior: along > eps && along < length - eps });
    }
  }
  return touching;
}

export function isWallInterior(segments, origin, tile) {
  return wallsAtOrigin(segments, origin, tile).some(({ interior }) => interior);
}

export function castFromWallOrigin(segments, origin, tile, preferredPoints, cast, score) {
  const eps = originHitEpsilon(tile);
  const touching = wallsAtOrigin(segments, origin, tile);
  const wall = touching.find((segment) => segment.interior);
  if (!wall) return cast(origin);

  // Use the first interior segment at a junction. Collinear segments share
  // its normal. If the step follows or crosses another wall, turn within the
  // same half-plane and take the first clear step.
  const nearby = segments.filter(({ x1, y1, x2, y2 }) =>
    Math.min(x1, x2) <= origin.x + 0.5 && Math.max(x1, x2) >= origin.x - 0.5
    && Math.min(y1, y2) <= origin.y + 0.5 && Math.max(y1, y2) >= origin.y - 0.5);
  const crosses = (dx, dy, { x1, y1, x2, y2 }) => {
    const wx = x2 - x1;
    const wy = y2 - y1;
    const det = dx * wy - dy * wx;
    if (!det) return false;
    const ox = x1 - origin.x;
    const oy = y1 - origin.y;
    const t = (ox * wy - oy * wx) / det;
    const along = (ox * dy - oy * dx) / det;
    return t > eps * 2 && t <= 1 && along >= 0 && along <= 1;
  };
  const candidate = (sign) => {
    for (let step = 0; step <= nearby.length * 2; step++) {
      const angle = (step % 2 ? 1 : -1) * Math.ceil(step / 2) * (Math.PI / 3) / (nearby.length + 1);
      const dx = sign * 0.5 * (wall.nx * Math.cos(angle) - wall.ny * Math.sin(angle));
      const dy = sign * 0.5 * (wall.ny * Math.cos(angle) + wall.nx * Math.sin(angle));
      if (touching.every(({ nx, ny, side }) => Math.abs(side + dx * nx + dy * ny) > eps)
        && !nearby.some((segment) => crosses(dx, dy, segment))) {
        return { x: origin.x + dx, y: origin.y + dy };
      }
    }
    return null;
  };
  // Hold the cast to the chosen side even when it can reach past an end.
  const castSide = (point, sign) => cast(point, (points) => clipPolygonHalfPlane(points,
    ([x, y]) => sign * ((x - wall.x1) * wall.nx + (y - wall.y1) * wall.ny), eps));
  for (const point of preferredPoints) {
    if (!point) continue;
    const side = (point.x - wall.x1) * wall.nx + (point.y - wall.y1) * wall.ny;
    if (Math.abs(side) < eps) continue;
    const preferred = candidate(Math.sign(side));
    if (preferred) return castSide(preferred, Math.sign(side));
  }
  const positive = candidate(1);
  const negative = candidate(-1);
  if (positive && !negative) return castSide(positive, 1);
  if (negative && !positive) return castSide(negative, -1);
  // If nearby walls block both steps, keep the origin and still clip to one side.
  const a = castSide(positive || origin, 1);
  const b = castSide(negative || origin, -1);
  return score(b) > score(a) + eps * tile ? b : a;
}
