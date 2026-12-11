import { hexCellMetrics, isHexBoard, tokenCenter, tokenFootprint } from './board.js';
import { areaSpec } from './spellGeometry.js';
import { spellById } from './spellLibrary.js';

export function isDirectionalSpell(spec) {
  return ['cone', 'line'].includes(spec.shape) || spec.selfOrigin || (spec.shape === 'wall' && !spec.ring);
}

export function placementCaster(board, casterId) {
  return board.tokens?.find(({ id }) => id === casterId);
}

// Effect positions use tile units on both grid types. Hex token centres use
// the hex column pitch for x, so convert back to the effect coordinate space.
export function spellTokenCenter(token, board) {
  const center = tokenCenter(token, board);
  if (!isHexBoard(board) || token.tokenKind !== 'hex50') return center;
  const { width, height } = hexCellMetrics(board);
  return { ...center, x: center.x * width / height };
}

export function casterPerimeterPoints({ width, height }) {
  const points = [];
  for (let offset = 0; offset < height; offset += 0.5) {
    points.push([width / 2, offset - height / 2], [-width / 2, height / 2 - offset]);
  }
  for (let offset = 0; offset < width; offset += 0.5) {
    points.push([width / 2 - offset, height / 2], [offset - width / 2, -height / 2]);
  }
  return points;
}

export function casterEdge(center, footprint, angle, hex = false) {
  const { width, height } = footprint;
  const radians = angle * Math.PI / 180;
  const dx = Math.cos(radians);
  const dy = Math.sin(radians);
  const x = width / 2;
  const y = height / 2;
  const distance = Math.min(x / Math.abs(dx), y / Math.abs(dy));
  const points = hex || (width === 1 && height === 1)
    ? [[x, 0], [x, y], [0, y], [-x, y], [-x, 0], [-x, -y], [0, -y], [x, -y]]
    : casterPerimeterPoints(footprint);
  const score = ([px, py]) => (px - dx * distance) ** 2 + (py - dy * distance) ** 2;
  const [px, py] = points.reduce((nearest, point) => score(point) < score(nearest) ? point : nearest);
  return { x: center.x + px, y: center.y + py };
}

export const wrapAngle = (angle) => ((angle % 360) + 360) % 360;

const cubeSnapsToRightAngles = (spec, hex) => spec.shape === 'cube' && !hex;

export function snapSpellAngle(angle, spec, { snap, altKey, shiftKey, hex }) {
  const step = snap === 'free' ? (shiftKey ? 15 : 0)
    : (altKey ? 0 : cubeSnapsToRightAngles(spec, hex) ? 90 : 15);
  return wrapAngle(step ? Math.round(angle / step) * step : angle);
}

export function rotateSpellAngle(angle, backwards, spec, hex) {
  const step = cubeSnapsToRightAngles(spec, hex) ? 90 : 45;
  return wrapAngle(angle + (backwards ? -step : step));
}

export function snapSpellOrigin(spec, point, { caster, board, angle = 0 } = {}) {
  if (spec.shape === 'emanation') return caster ? spellTokenCenter(caster, board) : null;
  if (caster && isDirectionalSpell(spec) && spec.shape !== 'wall') {
    return casterEdge(spellTokenCenter(caster, board), tokenFootprint(caster), angle, board && isHexBoard(board));
  }
  if (board && isHexBoard(board)) return point;
  const oddCube = spec.shape === 'cube' && !spec.selfOrigin && Math.round(spec.size_ft / 5) % 2 === 1;
  if (!oddCube) return { x: Math.round(point.x), y: Math.round(point.y) };
  const centre = (value, limit = Infinity) => Math.max(0.5, Math.min(limit - 0.5, Math.floor(value) + 0.5));
  return { x: centre(point.x, board?.columns), y: centre(point.y, board?.rows) };
}

export function placementGeometryInput(placement, board, pointer, { start, angle, altKey, shiftKey } = {}) {
  const { spellId, variant, sizeFt, widthFt, casterId, visibleToPlayers, pinned, snap } = placement;
  const spell = spellById(spellId);
  const spec = areaSpec(spell, { variant, sizeOverrideFt: sizeFt });
  const caster = placementCaster(board, casterId);
  const hex = isHexBoard(board);
  const aimsFromCaster = caster && isDirectionalSpell(spec) && spec.shape !== 'wall';
  const origin = aimsFromCaster ? spellTokenCenter(caster, board) : start?.origin;
  const moved = start?.pointer ?? origin;
  const canAim = origin && (moved.x !== pointer.x || moved.y !== pointer.y)
    && (origin.x !== pointer.x || origin.y !== pointer.y);
  const aim = canAim ? Math.atan2(pointer.y - origin.y, pointer.x - origin.x) * 180 / Math.PI : 0;
  const facing = snapSpellAngle(angle ?? aim, spec, angle != null && cubeSnapsToRightAngles(spec, hex)
    ? { snap: '15', hex } : { snap, altKey, shiftKey, hex });
  const snapped = start?.origin ?? snapSpellOrigin(spec, pointer, { caster, board, angle: facing });
  if (!snapped) return null;
  return {
    effect: {
      spellId, variant, ...snapped, angle: isDirectionalSpell(spec) || spec.shape === 'cube' ? facing : 0,
      ...(sizeFt !== undefined ? { sizeFt } : {}),
      ...(widthFt !== undefined ? { widthFt } : {}),
      ...(caster ? { casterId } : {}),
      visibleToPlayers, pinned, wallsBlock: true,
    },
    pointerHint: start?.pointer ?? pointer,
  };
}

export function addRecentSpell(recent, { spellId, variant = 'main' }) {
  return [{ spellId, variant }, ...recent.filter((item) => item.spellId !== spellId || item.variant !== variant)].slice(0, 6);
}

export function isSpellShortcutTarget(target) {
  return !target?.isContentEditable && !target?.closest?.('input, select, textarea, [contenteditable]:not([contenteditable=false])');
}

export const spellArrowDeltas = {
  ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
};

export function placementKey(event) {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || !isSpellShortcutTarget(event.target)
    || event.target?.closest?.('button, a, [role=tab], [role=dialog], [role=menu]')) return null;
  if (Object.hasOwn(spellArrowDeltas, event.key)) return 'move';
  if (event.key.toLowerCase() === 'r') return 'rotate';
  if (event.key === 'Enter' && !event.repeat) return 'place';
  return null;
}

export function spellEffectId(crypto) {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}
