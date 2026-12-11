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
 * @property {number} [source_width_cells]
 * @property {number} [source_height_cells]
 * @property {boolean} [ring]
 * @property {boolean} [enclosesInterior] Render-only shell flag. PR 2 draws a static enclosed fill at 8% of the family tint. Coverage is unaffected.
 * @property {number} [ring_radius_ft]
 * @property {boolean} [selfOrigin]
 */
/**
 * @typedef {object} Spell
 * @property {string} id
 * @property {string} origin
 * @property {Area & {alt?: Partial<Omit<Area, 'shape'>> & {shape?: Shape|'wall_ring', role?: string}}} area
 */
/** @typedef {{variant?: 'main'|'alt', sizeOverrideFt?: number, widthOverrideFt?: number, selfOrigin?: boolean}} AreaOptions */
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

const EPS = 1e-6; // Cell units.
const THIN_WALL_MAX_FT = 1;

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
export function areaSpec(spell, { variant = 'main', sizeOverrideFt, widthOverrideFt, selfOrigin } = {}) {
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
  if (spec.enclosesInterior !== true) delete spec.enclosesInterior;
  if (spec.shape === 'wall') spec.thickness_ft = widthOverrideFt ?? spec.thickness_ft ?? 1;
  if (spec.shape === 'line' && widthOverrideFt !== undefined) spec.width_ft = widthOverrideFt;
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
    const halfWidth = (spec.source_width_cells ?? spec.source_size_cells ?? 1) * squarePx / 2;
    const halfHeight = (spec.source_height_cells ?? spec.source_size_cells ?? 1) * squarePx / 2;
    const radius = px(spec.radius_ft);
    const extentX = halfWidth + radius;
    const extentY = halfHeight + radius;
    const pts = [];
    for (const [x, y, start] of [[halfWidth, -halfHeight, -90], [halfWidth, halfHeight, 0], [-halfWidth, halfHeight, 90], [-halfWidth, -halfHeight, 180]]) {
      for (let i = 0; i <= 12; i++) {
        const angle = radians(start + i * 7.5);
        pts.push([x + radius * Math.cos(angle), y + radius * Math.sin(angle)]);
      }
    }
    return { pts, radial: false, bbox: [-extentX, -extentY, extentX, extentY] };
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
  const cardinal = angleDeg % 90 === 0;
  const cos = cardinal ? Math.round(Math.cos(angle)) : Math.cos(angle);
  const sin = cardinal ? Math.round(Math.sin(angle)) : Math.sin(angle);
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

/** Ray crossing with inclusive edges and a tolerance scaled to the grid. */
export function pointInPolygon(x, y, polygon, squarePx = 1) {
  const epsilon = EPS * squarePx;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    const dx = xj - xi;
    const dy = yj - yi;
    if (x >= Math.min(xi, xj) - epsilon && x <= Math.max(xi, xj) + epsilon
      && y >= Math.min(yi, yj) - epsilon && y <= Math.max(yi, yj) + epsilon) {
      const length = Math.hypot(dx, dy);
      const along = (x - xi) * dx + (y - yi) * dy;
      const across = (x - xi) * dy - (y - yi) * dx;
      const tolerance = epsilon * length;
      if (length > 0 && along >= -tolerance && along <= length ** 2 + tolerance
        && Math.abs(across) <= tolerance) return true;
    }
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
export function squareOverlapsPolygon(x0, y0, x1, y1, polygon, minArea = 0) {
  return rectangleOverlapsPolygon(x0 + 1, y0 + 1, x1 - 1, y1 - 1, polygon, minArea);
}

function rectangleOverlapsPolygon(x0, y0, x1, y1, polygon, minArea = 0) {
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
  return Math.abs(area) / 2 > minArea;
}

/** Validate coverage options and resolve defaults. */
function templateOptions(options, squarePx) {
  const { metric = DEFAULT_TEMPLATE_OPTIONS.metric, rule = DEFAULT_TEMPLATE_OPTIONS.rule } = options;
  if (!DIAGONAL_METRICS.includes(metric)) throw new RangeError(`Unknown diagonal metric: ${metric}`);
  if (!COVERAGE_RULES.includes(rule)) throw new RangeError(`Unknown coverage rule: ${rule}`);
  if (!Number.isFinite(squarePx) || squarePx <= 0) throw new RangeError('squarePx must be positive and finite');
  return { metric, rule };
}

/** Count outward from an intersection, starting at 1 in each adjacent square. */
function gridDistancePredicate(radiusCells, squarePx, metric) {
  return (dx, dy) => {
    const sx = Math.round(Math.abs(dx) / squarePx + 0.5 + 1e-9);
    const sy = Math.round(Math.abs(dy) / squarePx + 0.5 + 1e-9);
    const extra = metric === '5105' ? Math.floor(Math.min(sx, sy) / 2) : 0;
    return Math.max(sx, sy) + extra <= radiusCells + EPS;
  };
}

/** Test squared distances with a linear tolerance on each band boundary. */
function circlePredicate(outer, inner, epsilon) {
  const outerSquared = (outer + epsilon) ** 2;
  const innerSquared = Math.max(0, inner - epsilon) ** 2;
  return (dx, dy) => {
    const distance = dx ** 2 + dy ** 2;
    return distance <= outerSquared && distance >= innerSquared;
  };
}

/** Test the exact distance to the source rectangle, optionally from the inset square. */
function roundedRectanglePredicate(radius, halfWidth, halfHeight, squarePx, rule) {
  const touch = rule === 'touch';
  const halfInset = squarePx / 2 - 1;
  if (touch && halfInset <= 0) return () => false;
  const inset = touch ? halfInset : 0;
  const limit = (radius + (touch ? 0 : EPS * squarePx)) ** 2;
  return (dx, dy) => {
    const distance = Math.max(0, Math.abs(dx) - halfWidth - inset) ** 2 + Math.max(0, Math.abs(dy) - halfHeight - inset) ** 2;
    return touch ? distance < limit : distance <= limit;
  };
}

/** Inverse-rotate the centre and test the rectangle or cone in local space. */
function localFramePredicate(shape, local, angleDeg, epsilon) {
  const [minX, minY, maxX] = bounds(local);
  const angle = radians(angleDeg % 360);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return (dx, dy) => {
    const x = dx * cos + dy * sin;
    const y = Math.abs(dy * cos - dx * sin);
    const halfWidth = shape === 'cone' ? x / 2 : -minY;
    return x >= minX - epsilon && x <= maxX + epsilon && y <= halfWidth + epsilon;
  };
}

/** Clip the true wall rectangle against the whole square, ignoring zero-area contact. */
function thinWallPredicate(polygon, squarePx) {
  const minArea = EPS * squarePx ** 2;
  return (_dx, _dy, x0, y0, x1, y1) => rectangleOverlapsPolygon(x0, y0, x1, y1, polygon, minArea);
}

/** Scan candidate squares in column-major order. */
function scanCells([minX, minY, maxX, maxY], { x, y }, squarePx, hits, [left, top, right, bottom]) {
  const covered = [];
  const endCol = Math.min(right, Math.ceil(maxX / squarePx));
  const endRow = Math.min(bottom, Math.ceil(maxY / squarePx));
  for (let col = Math.max(left, Math.floor(minX / squarePx)); col < endCol; col++) {
    for (let row = Math.max(top, Math.floor(minY / squarePx)); row < endRow; row++) {
      const dx = (col + 0.5) * squarePx - x;
      const dy = (row + 0.5) * squarePx - y;
      if (hits(dx, dy, col * squarePx, row * squarePx, (col + 1) * squarePx, (row + 1) * squarePx)) {
        covered.push([col, row]);
      }
    }
  }
  return covered;
}

/** Build the scan bounds and predicate for circles, bands and emanations. */
function radialCoverage(spec, origin, squarePx, { metric, rule }) {
  const { x, y } = origin;
  const epsilon = EPS * squarePx;
  const radius = toPixels(spec.ring ? spec.ring_radius_ft : spec.radius_ft, squarePx);
  const emanation = spec.shape === 'emanation';
  const halfWidth = emanation ? (spec.source_width_cells ?? spec.source_size_cells ?? 1) * squarePx / 2 : 0;
  const halfHeight = emanation ? (spec.source_height_cells ?? spec.source_size_cells ?? 1) * squarePx / 2 : 0;
  let extent = radius;
  let hits;
  if (spec.ring) {
    const thickness = spec.thickness_ft ?? THIN_WALL_MAX_FT;
    const halfBand = thickness <= THIN_WALL_MAX_FT ? squarePx / 2 : toPixels(thickness, squarePx) / 2;
    extent += halfBand;
    hits = circlePredicate(extent, radius - halfBand, epsilon);
  } else if (spec.shape !== 'emanation' && metric !== 'euclid') {
    hits = gridDistancePredicate(radius / squarePx, squarePx, metric);
  } else if (spec.shape === 'emanation' || rule === 'touch') {
    hits = roundedRectanglePredicate(radius, halfWidth, halfHeight, squarePx, rule);
  } else {
    hits = circlePredicate(radius, 0, epsilon);
  }
  extent += epsilon;
  return { bbox: [x - extent - halfWidth, y - extent - halfHeight, x + extent + halfWidth, y + extent + halfHeight], hits };
}

/** Build polygon bounds and select whole-cell overlap, inset overlap or centre coverage. */
function convexCoverage(spec, origin, angleDeg, squarePx, rule) {
  const { pts, thicknessPx } = outline(spec, squarePx);
  const wall = spec.shape === 'wall';
  const local = wall ? rectangle(0, pts[1][0], thicknessPx) : pts;
  const polygon = toWorld(local, origin.x, origin.y, angleDeg);
  const bbox = bounds(polygon);
  const epsilon = EPS * squarePx;
  let hits;
  if (wall && (spec.thickness_ft ?? THIN_WALL_MAX_FT) <= THIN_WALL_MAX_FT) {
    hits = thinWallPredicate(polygon, squarePx);
  } else if (rule === 'touch') {
    const minArea = EPS * squarePx ** 2;
    hits = (_dx, _dy, x0, y0, x1, y1) => squareOverlapsPolygon(x0, y0, x1, y1, polygon, minArea);
  } else {
    // A cone's lateral tolerance is measured against y = ±x/2 in local space.
    const padding = 2 * epsilon;
    bbox[0] -= padding;
    bbox[1] -= padding;
    bbox[2] += padding;
    bbox[3] += padding;
    hits = localFramePredicate(spec.shape, local, angleDeg, epsilon);
  }
  return { bbox, hits };
}

/**
 * Centre coverage includes edge ties. Touch uses positive-area overlap with a 1 px inset.
 * Straight walls at most 1 ft thick use true-thickness overlap with the whole cell.
 * Rings, domes and globes always use centre coverage of the band. The touch option
 * and the render-only enclosesInterior flag have no effect on ring coverage.
 * @param {Area} spec @param {Point} origin @param {number} angleDeg
 * @param {number} squarePx @param {TemplateOptions} [options]
 * @param {number[]} [cellBounds] Optional grid bounds, with exclusive upper limits.
 * @returns {Vertex[]}
 */
export function cellsCovered(spec, origin, angleDeg, squarePx, options = DEFAULT_TEMPLATE_OPTIONS, cellBounds = [-Infinity, -Infinity, Infinity, Infinity]) {
  const resolved = templateOptions(options, squarePx);
  const radial = spec.ring || ['sphere', 'cylinder', 'emanation'].includes(spec.shape);
  const { bbox, hits } = radial
    ? radialCoverage(spec, origin, squarePx, resolved)
    : convexCoverage(spec, origin, angleDeg, squarePx, resolved.rule);
  return scanCells(bbox, origin, squarePx, hits, cellBounds);
}
