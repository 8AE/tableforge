import { createBoundedVisionCaster, normalizeGrid, tokenCenter, wallEndpoints } from './board.js';
import { castFromWallOrigin, clipPolygonHalfPlane, polygonArea } from './originNudge.js';
import { lightBlockingWalls } from './lighting5e.js';
import { areaSpec, cellsCovered, formatAreaSize, outline, toWorld } from './spellGeometry.js';
import { spellById } from './spellLibrary.js';

const geometryCache = new Map();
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
    if (!doorHashes.has(doorKey)) doorHashes.set(doorKey, wallHash(spellWallSignature(walls)));
    wallContext = {
      id, base, doors, tile, hash: doorHashes.get(doorKey),
      segments: walls.map((wall) => wallEndpoints(wall, tile)),
      cast: walls.length ? createBoundedVisionCaster(walls, tile, board) : null,
    };
  }
  return wallContext;
}

export function spellWallSignature(walls) {
  return JSON.stringify(walls.map(({ start, end, freeform }) => [
    start?.x, start?.y, end?.x, end?.y, Boolean(freeform),
  ]));
}

// Two independently mixed 32-bit hashes keep the wall portion at 16 hex digits.
function wallHash(signature) {
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (let i = 0; i < signature.length; i++) {
    const code = signature.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x85ebca6b);
    b ^= b >>> 13;
  }
  return [a, b].map((hash) => (hash >>> 0).toString(16).padStart(8, '0')).join('');
}

export function spellCasterCenter(effect, board) {
  const token = effect.casterId && board.tokens?.find(({ id }) => id === effect.casterId);
  return token ? tokenCenter(token, board) : null;
}

function geometryInputs(effect, board, tile, { pointerHint } = {}) {
  const { id, spellId, x, y, variant, angle = 0, sizeFt, wallsBlock } = effect;
  const spell = spellById(spellId);
  if (!spell) return null;
  const spec = areaSpec(spell, { variant: spell.area.alt ? variant : 'main', sizeOverrideFt: sizeFt });
  const walls = wallsBlock !== false && spec.shape !== 'wall' ? spellWalls(board, tile) : null;
  const grid = normalizeGrid(board.grid || { mode: board.gridMode });
  const caster = walls?.cast ? spellCasterCenter(effect, board) : null;
  const key = JSON.stringify([
    id, spellId, variant, x, y, angle, sizeFt, wallsBlock !== false,
    board.id, tile, grid.mode, grid.feetPerCell, board.columns, board.rows,
    walls?.hash, caster?.x, caster?.y, pointerHint?.x, pointerHint?.y,
  ]);
  return { key, spell, spec, grid, walls, caster };
}

export function spellGeometryCacheKey(effect, board, tile, options) {
  return geometryInputs(effect, board, tile, options)?.key;
}

// Compare the part of the clip inside the convex outline for directional areas.
function directionalArea(clip, outline) {
  if (!clip) return polygonArea(outline);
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
  return polygonArea(points);
}

function clippedCells(cells, clip, tile) {
  if (!cells.length) return cells;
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
  const { x, y, angle = 0 } = effect;
  const inputs = geometryInputs(effect, board, tile, options);
  if (!inputs) return null;
  const { key, spell, spec, grid, walls, caster } = inputs;
  if (geometryCache.has(key)) {
    const cached = geometryCache.get(key);
    geometryCache.delete(key);
    geometryCache.set(key, cached);
    return cached;
  }

  const origin = { x: x * tile, y: y * tile };
  const squarePx = tile * 5 / grid.feetPerCell;
  const local = outline(spec, squarePx);
  const world = toWorld(local.pts, origin.x, origin.y, angle);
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
    const padding = 2e-6 * tile;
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
    clip = castFromWallOrigin(walls.segments, origin, tile,
      [pixels(caster), pixels(options.pointerHint)],
      (point, trim) => {
        const points = walls.cast(point, radius + (trim ? 0.5 : 0), bounds, trim ? null : cone);
        return trim && points ? trim(points) : points;
      },
      (points) => ['line', 'cone'].includes(spec.shape)
        ? directionalArea(points, world) : points ? polygonArea(points) : Math.PI * radius ** 2);
  }

  // Hex boards draw in board pixels and skip square coverage.
  const bounds = Number.isFinite(board.columns) && Number.isFinite(board.rows)
    ? [0, 0, board.columns, board.rows] : undefined;
  const covered = grid.shape === 'hex' ? [] : cellsCovered(spec, origin, angle, tile, undefined, bounds);
  const cells = clip
    ? clippedCells(covered, clip, tile)
    : covered;
  const result = { spell, spec, outline: world, clip, cells };
  geometryCache.set(key, result);
  if (geometryCache.size > geometryCacheLimit) geometryCache.delete(geometryCache.keys().next().value);
  return result;
}

export function formatSpellEffectLabel(spell, spec) {
  const size = formatAreaSize(spec);
  const shape = ['sphere', 'cylinder'].includes(spec.shape) ? ` ${spec.shape}` : '';
  const spokenSize = size.replace(/ × /g, ' by ').replace(/(\d+(?:\.\d+)?) ft(?= |$)/g, '$1-foot');
  return { name: spell.name, size, ariaLabel: `${spell.name}, ${spokenSize}${shape}, ${spell.effect.family}` };
}
