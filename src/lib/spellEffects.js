import { familyLabel, roundsRemaining, spellFamily, spellVisible } from './spellState.js';
import { createBoundedVisionCaster, normalizeGrid, normalizeSpellTemplates, tokenFootprint, wallEndpoints } from './board.js';
import { castFromWallOrigin, clipPolygonHalfPlane, isWallInterior, polygonArea } from './originNudge.js';
import { lightBlockingWalls } from './lighting5e.js';
import { areaSpec, cellsCovered, formatAreaSize, outline, toWorld } from './spellGeometry.js';
import { placementCaster, spellTokenCenter } from './spellPlacement.js';
import { spellById } from './spellLibrary.js';
import { MAX_DRIFT_PX, spellLoop } from './spellMotion.js';
import { wallHash, wallSignature } from './wallSignature.js';

export { wallSignature as spellWallSignature } from './wallSignature.js';

const geometryCache = new Map();
const previewGeometryCache = new Map();
const geometryCacheLimit = 256;
let wallContext;
const emptyWalls = [];
const wallHashes = new WeakMap();

function spellWalls(board, tile) {
  const { id, doors, lighting } = board;
  const base = lighting?.walls;
  if (wallContext?.base !== base || wallContext?.doors !== doors
    || wallContext?.id !== id || wallContext?.tile !== tile) {
    const walls = lightBlockingWalls(board);
    let doorHashes = wallHashes.get(base || emptyWalls);
    if (!doorHashes) wallHashes.set(base || emptyWalls, doorHashes = new WeakMap());
    const doorKey = doors || emptyWalls;
    if (!doorHashes.has(doorKey)) doorHashes.set(doorKey, wallHash(wallSignature(walls)));
    wallContext = {
      id, base, doors, tile, hash: doorHashes.get(doorKey),
      segments: walls.map((wall) => wallEndpoints(wall, tile)),
      cast: walls.length ? createBoundedVisionCaster(walls, tile, board) : null,
    };
  }
  return wallContext;
}

export function spellSideHint(effect, board, tile, pointerHint) {
  const origin = { x: effect.x * tile, y: effect.y * tile };
  return isWallInterior(spellWalls(board, tile).segments, origin, tile) ? pointerHint : undefined;
}

function geometryInputs(effect, board, tile, { pointerHint = effect.sideHint } = {}) {
  const { id, spellId, variant, angle = 0, sizeFt, widthFt, wallsBlock } = effect;
  const spell = spellById(spellId);
  if (!spell) return null;
  const spec = areaSpec(spell, { variant: spell.area.alt ? variant : 'main', sizeOverrideFt: sizeFt, widthOverrideFt: widthFt });
  const walls = wallsBlock !== false && spec.shape !== 'wall' ? spellWalls(board, tile) : null;
  const grid = normalizeGrid(board.grid || { mode: board.gridMode });
  const templates = normalizeSpellTemplates(board.spellTemplates);
  const token = placementCaster(board, effect.casterId);
  const caster = token && spellTokenCenter(token, board);
  const followCaster = spec.shape === 'emanation' && caster;
  const { x, y } = followCaster || effect;
  if (followCaster) {
    const { width, height } = tokenFootprint(token);
    spec.source_width_cells = width * grid.feetPerCell / 5;
    spec.source_height_cells = height * grid.feetPerCell / 5;
  }
  const key = JSON.stringify([
    id, spellId, variant, x, y, angle, sizeFt, widthFt, wallsBlock !== false,
    board.id, tile, grid.mode, board.columns, board.rows, templates.metric, templates.rule,
    spec.source_width_cells, spec.source_height_cells, walls?.hash,
    walls?.cast ? caster?.x : undefined, walls?.cast ? caster?.y : undefined, pointerHint?.x, pointerHint?.y,
  ]);
  return { key, spell, spec, grid, templates, walls, caster, x, y, pointerHint };
}

export function spellGeometryCacheKey(effect, board, tile, options) {
  return geometryInputs(effect, board, tile, options)?.key;
}

function clipToOutline(clip, outline) {
  if (!clip) return outline;
  let points = clip;
  const winding = Math.sign(
    (outline[1][0] - outline[0][0]) * (outline[2][1] - outline[0][1])
    - (outline[1][1] - outline[0][1]) * (outline[2][0] - outline[0][0]),
  );
  for (let i = 0, j = outline.length - 1; i < outline.length && points.length; j = i++) {
    const [x, y] = outline[j];
    const [endX, endY] = outline[i];
    points = clipPolygonHalfPlane(points,
      ([px, py]) => winding * ((endX - x) * (py - y) - (endY - y) * (px - x)));
  }
  return points;
}

function clippedCells(cells, clip, tile, rule) {
  if (!cells.length) return cells;
  if (rule === 'touch') {
    return cells.filter(([col, row]) => {
      const left = col * tile + 1;
      const top = row * tile + 1;
      const right = (col + 1) * tile - 1;
      const bottom = (row + 1) * tile - 1;
      let points = clipPolygonHalfPlane(clip, ([x]) => x - left);
      points = clipPolygonHalfPlane(points, ([x]) => right - x);
      points = clipPolygonHalfPlane(points, ([, y]) => y - top);
      points = clipPolygonHalfPlane(points, ([, y]) => bottom - y);
      return polygonArea(points) > 1e-6;
    });
  }
  let minRow = Infinity;
  let maxRow = -Infinity;
  for (const [, row] of cells) {
    minRow = Math.min(minRow, row);
    maxRow = Math.max(maxRow, row);
  }
  // Reuse the polygon crossings and boundary edges for every centre in a row.
  const rows = new Map();
  const epsilon = 1e-6 * tile;
  for (let i = 0, j = clip.length - 1; i < clip.length; j = i++) {
    const [x1, y1] = clip[j];
    const [x2, y2] = clip[i];
    const first = Math.max(minRow, Math.ceil((Math.min(y1, y2) - epsilon) / tile - 0.5));
    const last = Math.min(maxRow, Math.floor((Math.max(y1, y2) + epsilon) / tile - 0.5));
    if (first > last) continue;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const length = Math.hypot(dx, dy);
    if (!length) continue;
    for (let row = first; row <= last; row++) {
      let spans = rows.get(row);
      if (!spans) {
        spans = { crossings: [], edges: [] };
        rows.set(row, spans);
      }
      const y = (row + 0.5) * tile;
      if ((y1 > y) !== (y2 > y)) spans.crossings.push(x1 + dx * (y - y1) / dy);
      spans.edges.push({ x1, y1, dx, dy, length });
    }
  }
  return cells.filter(([col, row]) => {
    const spans = rows.get(row);
    if (!spans) return false;
    const y = (row + 0.5) * tile;
    const x = (col + 0.5) * tile;
    let inside = false;
    for (const crossing of spans.crossings) {
      if (x < crossing) inside = !inside;
    }
    return inside || spans.edges.some(({ x1, y1, dx, dy, length }) => {
      const along = (x - x1) * dx + (y - y1) * dy;
      const across = (x - x1) * dy - (y - y1) * dx;
      const tolerance = epsilon * length;
      return along >= -tolerance && along <= length ** 2 + tolerance && Math.abs(across) <= tolerance;
    });
  });
}

export function effectGeometry(effect, board, tile, options = {}) {
  const { angle = 0 } = effect;
  const inputs = geometryInputs(effect, board, tile, options);
  if (!inputs) return null;
  const { key, spell, spec, grid, templates, walls, caster, x, y, pointerHint } = inputs;
  const cache = options.preview ? previewGeometryCache : geometryCache;
  const limit = options.preview ? 8 : geometryCacheLimit;
  if (cache.has(key)) {
    const cached = cache.get(key);
    cache.delete(key);
    cache.set(key, cached);
    return cached;
  }

  const origin = { x: x * tile, y: y * tile };
  const squarePx = tile * 5 / grid.feetPerCell;
  const local = outline(spec, squarePx);
  const world = toWorld(local.pts, origin.x, origin.y, angle);
  // Hex boards draw in board pixels and skip square coverage.
  const bounds = Number.isFinite(board.columns) && Number.isFinite(board.rows)
    ? [0, 0, board.columns, board.rows] : undefined;
  const covered = grid.shape === 'hex' ? [] : cellsCovered(spec, origin, angle, tile, templates, bounds);
  const measuredRadial = ['sphere', 'cylinder'].includes(spec.shape) && templates.metric !== 'euclid';
  let clip = null;
  if (walls?.cast) {
    let left = origin.x;
    let right = origin.x;
    let top = origin.y;
    let bottom = origin.y;
    let extent = 0;
    for (let i = 0; i < world.length; i++) {
      const [px, py] = world[i];
      left = Math.min(left, px);
      right = Math.max(right, px);
      top = Math.min(top, py);
      bottom = Math.max(bottom, py);
      extent = Math.max(extent, Math.hypot(...local.pts[i]));
    }
    if (measuredRadial) {
      // Grid distances can admit centres outside the drawn circle.
      for (const [col, row] of covered) {
        const cx = (col + 0.5) * tile;
        const cy = (row + 0.5) * tile;
        left = Math.min(left, cx);
        right = Math.max(right, cx);
        top = Math.min(top, cy);
        bottom = Math.max(bottom, cy);
        extent = Math.max(extent, Math.hypot(cx - origin.x, cy - origin.y));
      }
    }
    const drift = ['drift', 'void-drift'].includes(spellLoop(spell)) ? MAX_DRIFT_PX * Math.hypot(1, .5) : 0;
    const padding = 2e-6 * tile + drift;
    // Compensate for the caster's inscribed 112-ray circle.
    const radius = extent / Math.cos(Math.PI / 112) + padding;
    // Leave room for cell centres admitted by the coverage tolerance.
    const dx = x - (Math.floor(x) + 0.5);
    const dy = y - (Math.floor(y) + 0.5);
    const nearCentre = (dx || dy) && dx * dx + dy * dy < 0.001 ** 2;
    const cone = spec.shape === 'cone' && !nearCentre
      ? { facing: (angle % 360) * Math.PI / 180, width: 2 * Math.atan(0.51) } : null;
    const bounds = [left - padding, top - padding, right + padding, bottom + padding];
    const pixels = (point) => point && { x: point.x * tile, y: point.y * tile };
    const directional = spec.shape === 'line' || spec.shape === 'cone' || (spec.shape === 'cube' && spec.selfOrigin);
    clip = castFromWallOrigin(walls.segments, origin, tile,
      [pixels(caster), pixels(pointerHint)],
      (point, trim) => {
        const points = walls.cast(point, radius + (trim ? 0.5 : 0), bounds, trim ? null : cone);
        return trim && points ? trim(points) : points;
      },
      (points) => directional
        ? polygonArea(clipToOutline(points, world)) : points ? polygonArea(points) : Math.PI * radius ** 2);
  }

  const touch = !measuredRadial && templates.rule === 'touch';
  const coverageClip = clip && touch ? clipToOutline(clip, world) : clip;
  const cells = coverageClip ? clippedCells(covered, coverageClip, tile, touch ? 'touch' : 'center') : covered;
  const result = { spell, spec, local, outline: world, clip, cells, origin };
  cache.set(key, result);
  if (cache.size > limit) cache.delete(cache.keys().next().value);
  return result;
}

export function formatSpellEffectLabel(spell, spec, effect) {
  const size = formatAreaSize(spec);
  const shape = ['sphere', 'cylinder'].includes(spec.shape) ? ` ${spec.shape}` : '';
  const spokenSize = size.replace(/ × /g, ' by ').replace(/(\d+(?:\.\d+)?) ft(?= |$)/g, '$1-foot');
  const family = effect ? spellFamily(effect, spell) : spell.effect.family;
  const hidden = effect && !spellVisible(effect, spell);
  const ended = effect && roundsRemaining(effect, spell) === 0;
  const ariaLabel = [spell.name, `${spokenSize}${shape}`, effect?.family && family === effect.family ? familyLabel(family) : family,
    hidden && 'hidden from players', ended && 'ended'].filter(Boolean).join(', ');
  return { name: spell.name, size, ariaLabel, ...(effect ? { hidden, ended, family } : {}) };
}
