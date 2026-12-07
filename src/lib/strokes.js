export const STROKE_SIMPLIFICATION_EPSILON = 0.025;

export function shouldKeepStrokePoint(last, point, minimumDistance = 0.1) {
  return !last || Math.hypot(point.x - last.x, point.y - last.y) >= minimumDistance;
}

function segmentDistanceSquared(point, start, end) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  const projection = lengthSquared
    ? Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared))
    : 0;
  return (point.x - start.x - projection * dx) ** 2 + (point.y - start.y - projection * dy) ** 2;
}

export function simplifyStroke(points, epsilon = STROKE_SIMPLIFICATION_EPSILON) {
  if (points.length <= 2) return points.slice();
  const last = points.length - 1;
  const keep = new Set([0, last]);
  const segments = [[0, last]];
  while (segments.length) {
    const [start, end] = segments.pop();
    let farthest = -1;
    let maxDistance = epsilon ** 2;
    for (let index = start + 1; index < end; index += 1) {
      const distance = segmentDistanceSquared(points[index], points[start], points[end]);
      if (distance <= maxDistance) continue;
      maxDistance = distance;
      farthest = index;
    }
    if (farthest !== -1) {
      keep.add(farthest);
      segments.push([start, farthest], [farthest, end]);
    }
  }
  return points.filter((_, index) => keep.has(index));
}
