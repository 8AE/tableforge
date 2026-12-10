/** @typedef {'sphere'|'cube'|'cone'|'line'|'cylinder'|'emanation'|'wall'} Shape */
/**
 * @typedef {object} Area
 * @property {Shape} shape
 * @property {number} [radius_ft]
 * @property {number} [size_ft]
 * @property {number} [length_ft]
 * @property {number} [width_ft]
 * @property {number} [height_ft]
 * @property {number} [thickness_ft]
 * @property {number} [diameter_ft]
 * @property {number} [panels]
 * @property {number} [panel_ft]
 * @property {number} [count]
 * @property {number} [source_size_cells]
 * @property {boolean} [ring]
 * @property {number} [ring_radius_ft]
 * @property {boolean} [selfOrigin]
 */
/**
 * @typedef {object} Spell
 * @property {string} id
 * @property {string} origin
 * @property {Area & {alt?: Partial<Omit<Area, 'shape'>> & {shape?: Shape|'wall_ring'}}} area
 */
/** @typedef {{variant?: 'main'|'alt', sizeOverrideFt?: number, selfOrigin?: boolean}} AreaOptions */
/** @typedef {{metric?: 'euclid'|'555'|'5105', rule?: 'center'|'touch'}} TemplateOptions */
/** @typedef {[number, number]} Vertex */
/** @typedef {{x: number, y: number}} Point */
/**
 * @typedef {object} Outline
 * @property {Vertex[]} pts
 * @property {boolean} radial
 * @property {number} [r]
 * @property {[number, number, number, number]} bbox Min x, min y, max x, max y.
 * @property {number} [thicknessPx] True wall thickness, in board pixels.
 */

export const SHAPES = Object.freeze(['sphere', 'cube', 'cone', 'line', 'cylinder', 'emanation', 'wall']);
export const FEET_PER_SQUARE = 5;
export const DIAGONAL_METRICS = Object.freeze(['euclid', '555', '5105']);
export const COVERAGE_RULES = Object.freeze(['center', 'touch']);
/** @type {Readonly<TemplateOptions>} */
export const DEFAULT_TEMPLATE_OPTIONS = Object.freeze({ metric: 'euclid', rule: 'center' });

const sizeFields = {
  sphere: 'radius_ft',
  cylinder: 'radius_ft',
  emanation: 'radius_ft',
  cube: 'size_ft',
  cone: 'length_ft',
  line: 'length_ft',
  wall: 'length_ft',
};

const radians = (degrees) => degrees * Math.PI / 180;
const toPixels = (feet, squarePx) => feet / FEET_PER_SQUARE * squarePx;
const wallLength = (spec) => spec.length_ft ?? spec.panels * spec.panel_ft;

/** @param {Spell} spell @param {AreaOptions} [options] @returns {Area} */
export function areaSpec(spell, { variant = 'main', sizeOverrideFt, selfOrigin } = {}) {
  const { alt, ...main } = spell.area;
  const spec = variant === 'alt' ? { ...main, ...alt } : main;
  if (spec.shape === 'wall_ring' || (spec.shape === 'wall' && spec.ring)) {
    spec.shape = 'wall';
    spec.ring = true;
    spec.ring_radius_ft = sizeOverrideFt ?? spec.ring_radius_ft ?? spec.radius_ft ?? spec.diameter_ft / 2;
  } else if (sizeOverrideFt !== undefined) {
    spec[sizeFields[spec.shape]] = sizeOverrideFt;
    if (spec.shape === 'wall') {
      delete spec.panels;
      delete spec.panel_ft;
    }
  }
  if (spec.shape === 'wall') spec.thickness_ft ??= 1;
  if (spec.shape === 'cube') spec.selfOrigin = selfOrigin ?? (spell.origin === 'self');
  return spec;
}

/** @param {Spell|Area} spellOrSpec */
export function formatAreaSize(spellOrSpec) {
  const spec = 'area' in spellOrSpec ? areaSpec(spellOrSpec) : spellOrSpec;
  let size;
  switch (spec.shape) {
    case 'sphere': size = `${spec.radius_ft} ft radius`; break;
    case 'cylinder':
      size = `${spec.radius_ft} ft radius`;
      if (spec.height_ft) size += `, ${spec.height_ft} ft high`;
      break;
    case 'cube': size = `${spec.size_ft} ft cube`; break;
    case 'cone': size = `${spec.length_ft} ft cone`; break;
    case 'line': size = `${spec.length_ft} × ${spec.width_ft} ft line`; break;
    case 'emanation': size = `${spec.radius_ft} ft emanation`; break;
    case 'wall':
      if (spec.ring) size = `${spec.ring_radius_ft} ft radius`;
      else if (spec.panels) size = `${spec.panels} × ${spec.panel_ft} ft panels`;
      else size = `${wallLength(spec)} ft long`;
      if (!spec.panels || spec.ring) {
        if (spec.height_ft) size += `, ${spec.height_ft} ft high`;
      }
      break;
  }
  return spec.count > 1 ? `${spec.count} × ${size}` : size;
}

function bounds(pts) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of pts) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return [minX, minY, maxX, maxY];
}

function rectangle(left, right, height) {
  const half = height / 2;
  return [[left, -half], [right, -half], [right, half], [left, half]];
}

/** @param {Area} spec @param {number} squarePx @returns {Outline} */
export function outline(spec, squarePx) {
  const px = (feet) => toPixels(feet, squarePx);
  const { shape } = spec;
  const thicknessPx = shape === 'wall' ? px(spec.thickness_ft ?? 1) : undefined;
  if (shape === 'sphere' || shape === 'cylinder' || spec.ring) {
    const r = px(spec.ring ? spec.ring_radius_ft : spec.radius_ft);
    const pts = Array.from({ length: 72 }, (_, i) => {
      const angle = radians(i * 5);
      return [r * Math.cos(angle), r * Math.sin(angle)];
    });
    const circle = { pts, radial: true, r, bbox: [-r, -r, r, r] };
    return spec.ring ? { ...circle, thicknessPx } : circle;
  }
  if (shape === 'emanation') {
    const half = (spec.source_size_cells ?? 1) * squarePx / 2;
    const radius = px(spec.radius_ft);
    const extent = half + radius;
    const pts = [];
    for (const [x, y, start] of [[half, -half, -90], [half, half, 0], [-half, half, 90], [-half, -half, 180]]) {
      for (let i = 0; i <= 12; i++) {
        const angle = radians(start + i * 7.5);
        pts.push([x + radius * Math.cos(angle), y + radius * Math.sin(angle)]);
      }
    }
    return { pts, radial: false, bbox: [-extent, -extent, extent, extent] };
  }

  let pts;
  switch (shape) {
    case 'cube': {
      const size = px(spec.size_ft);
      const left = spec.selfOrigin ? 0 : -size / 2;
      pts = rectangle(left, left + size, size);
      break;
    }
    case 'cone': {
      const length = px(spec.length_ft);
      pts = [[0, 0], [length, -length / 2], [length, length / 2]];
      break;
    }
    case 'line': pts = rectangle(0, px(spec.length_ft), px(spec.width_ft)); break;
    case 'wall': pts = rectangle(0, px(wallLength(spec)), Math.max(thicknessPx, 6)); break;
    default: throw new RangeError(`Unknown area shape: ${shape}`);
  }
  const polygon = { pts, radial: false, bbox: bounds(pts) };
  return shape === 'wall' ? { ...polygon, thicknessPx } : polygon;
}

export function toWorld(pts, x, y, angleDeg = 0) {
  const angle = radians(angleDeg % 360);
  // Keep cardinal rotations exact so grid-centre boundary ties stay deterministic.
  const cos = angleDeg % 90 === 0 ? Math.round(Math.cos(angle)) : Math.cos(angle);
  const sin = angleDeg % 90 === 0 ? Math.round(Math.sin(angle)) : Math.sin(angle);
  return pts.map(([px, py]) => [x + px * cos - py * sin, y + px * sin + py * cos]);
}

/** @param {Area} spec @param {Point} point @param {number} squarePx */
export function snapOrigin(spec, point, squarePx) {
  let offset = 0;
  if (spec.shape === 'cube' && !spec.selfOrigin) {
    if (spec.size_ft / FEET_PER_SQUARE % 2 !== 0) offset = squarePx / 2;
  } else if (spec.shape !== 'sphere' && spec.shape !== 'cylinder') {
    return point;
  }
  const snap = (value) => Math.round((value - offset) / squarePx) * squarePx + offset;
  return { x: snap(point.x), y: snap(point.y) };
}

export function snapAngle(angleDeg, stepDeg = 15) {
  return Math.round(angleDeg / stepDeg) * stepDeg + 0;
}

/** Ray crossing with half-open boundaries, so a centre on a shared edge counts on one side. */
export function pointInPolygon(x, y, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function clipEdge(polygon, axis, limit, direction) {
  const clipped = [];
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const current = polygon[i];
    const previous = polygon[j];
    const inside = direction * (current[axis] - limit) >= 0;
    const wasInside = direction * (previous[axis] - limit) >= 0;
    if (inside !== wasInside) {
      const t = (limit - previous[axis]) / (current[axis] - previous[axis]);
      const other = 1 - axis;
      const intersection = [0, 0];
      intersection[axis] = limit;
      intersection[other] = previous[other] + t * (current[other] - previous[other]);
      clipped.push(intersection);
    }
    if (inside) clipped.push(current);
  }
  return clipped;
}

/** Test positive-area overlap with a square inset by one board pixel on each side. */
export function squareOverlapsPolygon(x0, y0, x1, y1, polygon) {
  return rectangleOverlapsPolygon(x0 + 1, y0 + 1, x1 - 1, y1 - 1, polygon);
}

function rectangleOverlapsPolygon(x0, y0, x1, y1, polygon) {
  if (x1 <= x0 || y1 <= y0) return false;
  let clipped = clipEdge(polygon, 0, x0, 1);
  clipped = clipEdge(clipped, 0, x1, -1);
  clipped = clipEdge(clipped, 1, y0, 1);
  clipped = clipEdge(clipped, 1, y1, -1);
  if (clipped.length < 3) return false;

  const [x, y] = clipped[0];
  let area = 0;
  for (let i = 1; i < clipped.length - 1; i++) {
    const [ax, ay] = clipped[i];
    const [bx, by] = clipped[i + 1];
    area += (ax - x) * (by - y) - (ay - y) * (bx - x);
  }
  return Math.abs(area) > 0;
}

/**
 * Walls thinner than a square use positive-area overlap at their true thickness
 * regardless of rule. A straight wall on a grid line belongs to the row or
 * column on the positive side. The shared-edge inset is waived if the wall
 * would otherwise fit entirely inside the inset gap.
 * Ring walls cover their stroke band.
 * @param {Area} spec @param {Point} origin @param {number} angleDeg
 * @param {number} squarePx @param {TemplateOptions} [options]
 * @returns {Vertex[]}
 */
export function cellsCovered(spec, origin, angleDeg, squarePx, options = DEFAULT_TEMPLATE_OPTIONS) {
  const { metric = DEFAULT_TEMPLATE_OPTIONS.metric, rule = DEFAULT_TEMPLATE_OPTIONS.rule } = options;
  if (!DIAGONAL_METRICS.includes(metric)) throw new RangeError(`Unknown diagonal metric: ${metric}`);
  if (!COVERAGE_RULES.includes(rule)) throw new RangeError(`Unknown coverage rule: ${rule}`);
  if (!Number.isFinite(squarePx) || squarePx <= 0) throw new RangeError('squarePx must be positive and finite');

  const { x, y } = origin;
  const { pts, radial, r, thicknessPx } = outline(spec, squarePx);
  const gridDistance = (spec.shape === 'sphere' || spec.shape === 'cylinder') && metric !== 'euclid';
  const thinWall = spec.shape === 'wall' && (spec.thickness_ft ?? 1) < FEET_PER_SQUARE;
  const touch = rule === 'touch' || thinWall;
  const straightWall = spec.shape === 'wall' && !spec.ring;
  const emanation = spec.shape === 'emanation';
  const sourceHalf = emanation ? (spec.source_size_cells ?? 1) * squarePx / 2 : 0;
  const radius = emanation ? toPixels(spec.radius_ft, squarePx) : r;
  const outer = spec.ring ? r + thicknessPx / 2 : radius;
  const inner = spec.ring ? Math.max(0, r - thicknessPx / 2) : 0;
  const local = straightWall ? rectangle(0, pts[1][0], thicknessPx) : pts;
  const polygon = radial || emanation ? null : toWorld(local, x, y, angleDeg);
  const extent = outer + sourceHalf;
  const [minX, minY, maxX, maxY] = polygon
    ? bounds(polygon)
    : [x - extent, y - extent, x + extent, y + extent];
  // Assign shared grid lines to the positive side and keep very thin walls out of the inset gap.
  const sharedRow = thinWall && straightWall && angleDeg % 180 === 0 && y % squarePx === 0;
  const sharedCol = thinWall && straightWall && angleDeg % 180 !== 0
    && angleDeg % 90 === 0 && x % squarePx === 0;
  const sharedEdgeInset = thicknessPx <= 2 ? 0 : 1;
  const halfInset = squarePx / 2 - 1;
  const radiusCells = r / squarePx;
  const covered = [];

  for (let col = Math.floor((sharedCol ? x : minX) / squarePx); col < Math.ceil(maxX / squarePx); col++) {
    for (let row = Math.floor((sharedRow ? y : minY) / squarePx); row < Math.ceil(maxY / squarePx); row++) {
      const dx = Math.abs((col + 0.5) * squarePx - x);
      const dy = Math.abs((row + 0.5) * squarePx - y);
      let hit;
      if (gridDistance) {
        // Count outward from an intersection, starting at 1 in each adjacent square.
        const sx = Math.round(dx / squarePx + 0.5);
        const sy = Math.round(dy / squarePx + 0.5);
        const extra = metric === '5105' ? Math.floor(Math.min(sx, sy) / 2) : 0;
        hit = Math.max(sx, sy) + extra <= radiusCells + 1e-6;
      } else if (radial || emanation) {
        if (touch) {
          const nearest = Math.max(0, dx - halfInset - sourceHalf) ** 2
            + Math.max(0, dy - halfInset - sourceHalf) ** 2;
          const farthest = (dx + halfInset) ** 2 + (dy + halfInset) ** 2;
          hit = halfInset > 0 && nearest < outer ** 2 && (inner === 0 || farthest > inner ** 2);
        } else {
          const distance = Math.max(0, dx - sourceHalf) ** 2 + Math.max(0, dy - sourceHalf) ** 2;
          hit = distance <= outer ** 2 && distance >= inner ** 2;
        }
      } else if (touch) {
        hit = rectangleOverlapsPolygon(
          col * squarePx + (sharedCol ? sharedEdgeInset : 1), row * squarePx + (sharedRow ? sharedEdgeInset : 1),
          (col + 1) * squarePx - 1, (row + 1) * squarePx - 1, polygon,
        );
      } else {
        hit = pointInPolygon((col + 0.5) * squarePx, (row + 0.5) * squarePx, polygon);
      }
      if (hit) covered.push([col, row]);
    }
  }
  return covered;
}
