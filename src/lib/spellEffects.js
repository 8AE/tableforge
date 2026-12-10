import { createBoundedVisionCaster, normalizeGrid } from './board.js';
import { lightBlockingWalls } from './lighting5e.js';
import { areaSpec, cellsCovered, formatAreaSize, outline, toWorld } from './spellGeometry.js';
import { spellById } from './spellLibrary.js';

const geometryCache = new Map();
const geometryCacheLimit = 256;
let wallContext;

function spellWalls(board, tile) {
  const { id, doors, lighting } = board;
  const base = lighting?.walls;
  if (wallContext?.base !== base || wallContext?.doors !== doors
    || wallContext?.id !== id || wallContext?.tile !== tile) {
    const walls = lightBlockingWalls(board);
    wallContext = {
      id, base, doors, tile, signature: spellWallSignature(walls),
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

export function effectGeometry(effect, board, tile) {
  const { id, spellId, x, y, variant, angle = 0, sizeFt, wallsBlock } = effect;
  const spell = spellById(spellId);
  if (!spell) return null;
  const spec = areaSpec(spell, { variant: spell.area.alt ? variant : 'main', sizeOverrideFt: sizeFt });
  const walls = wallsBlock !== false && spec.shape !== 'wall' ? spellWalls(board, tile) : null;
  const grid = normalizeGrid(board.grid || { mode: board.gridMode });
  const key = JSON.stringify([
    id, spellId, variant, x, y, angle, sizeFt, wallsBlock !== false,
    tile, grid.mode, board.columns, board.rows, walls?.signature,
  ]);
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
    clip = walls.cast(origin, radius, [left - padding, top - padding, right + padding, bottom + padding], cone);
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
