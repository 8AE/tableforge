import { boardPixelSize, isHexBoard } from './board.js';
import { effectGeometry, spellSideHint } from './spellEffects.js';
import { areaSpec, pointInPolygon } from './spellGeometry.js';
import { spellById } from './spellLibrary.js';
import { isDirectionalSpell, placementCaster, rotateSpellAngle, snapSpellAngle, snapSpellOrigin, spellTokenCenter } from './spellPlacement.js';
import { fixedSpellFamily, followsCaster as attachedCaster, normalizeSpellRound, roundsRemaining, spellDuration, spellEnded, spellFamilies, spellVisible } from './spellState.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function placedSpellSpec(effect, spell = spellById(effect.spellId)) {
  return areaSpec(spell, { variant: spell.area.alt ? effect.variant : 'main', sizeOverrideFt: effect.sizeFt, widthOverrideFt: effect.widthFt });
}

export const canRotateEffect = (spec) => isDirectionalSpell(spec) || spec.shape === 'cube';
export const followsCaster = (effect, board, spec = placedSpellSpec(effect)) =>
  attachedCaster(effect, board, spec);

export function spellDefaults(spell) {
  return {
    roundsLeft: spellDuration(spell), concentration: spell.duration.kind === 'instant' ? undefined : Boolean(spell.concentration),
    visibleToPlayers: Boolean(spellVisible({}, spell)), pinned: false,
  };
}

export function hitSpellEffects(board, tile, { x, y }) {
  return (board.effects || []).filter((effect) => {
    const geometry = effectGeometry(effect, board, tile);
    if (!geometry) return false;
    const { clip, outline, cells, spec, local, origin } = geometry;
    const px = x * tile;
    const py = y * tile;
    if (clip && !pointInPolygon(px, py, clip, tile)) return false;
    if (cells.some(([col, row]) => col === Math.floor(x) && row === Math.floor(y))) return true;
    if (spec.ring) return Math.abs(Math.hypot(px - origin.x, py - origin.y) - local.r) <= local.thicknessPx / 2;
    return pointInPolygon(px, py, outline, tile);
  }).reverse();
}

export function nextHitEffect(hits, point, previous, tolerance) {
  const samePoint = previous && Math.hypot(point.x - previous.x, point.y - previous.y) <= tolerance;
  const index = samePoint ? hits.findIndex(({ id }) => id === previous.id) : -1;
  return hits[(index + 1) % hits.length];
}

const aimsFromCaster = (spec) => isDirectionalSpell(spec) && spec.shape !== 'wall';

export function casterAimsEffect(effect, board, spec = placedSpellSpec(effect)) {
  return aimsFromCaster(spec) && Boolean(placementCaster(board, effect.casterId));
}

export function isEffectEditShortcutTarget(target) {
  if (target?.matches?.('body, html')) return true;
  if (target?.matches?.('.spell-inspector-list button.spell-inspector-row[aria-current="true"]')) {
    return target === target.ownerDocument?.activeElement;
  }
  return Boolean(target?.closest?.('.board-shell-gm')
    && !target.closest('button, a, select, input, textarea, [role="tab"], [role="menu"], [role="dialog"], dialog, .spell-effect-inspector, .spell-effect-floatbar'));
}

function boundedOrigin(board, point) {
  const pixels = boardPixelSize(board);
  return { x: clamp(point.x, 0, pixels.width / board.tileSize), y: clamp(point.y, 0, pixels.height / board.tileSize) };
}

function sideHintPatch(effect, board, origin, point) {
  const sideHint = spellSideHint(origin, board, board.tileSize, point);
  return sideHint !== undefined || Object.hasOwn(effect, 'sideHint') ? { sideHint } : {};
}

function originPatch(effect, board, point, spec = placedSpellSpec(effect), axis) {
  const bounded = boundedOrigin(board, point);
  const caster = placementCaster(board, effect.casterId);
  const snapped = boundedOrigin(board, snapSpellOrigin(spec, bounded, { caster, board, angle: effect.angle }) ?? bounded);
  const patch = axis ? { [axis]: snapped[axis] } : snapped;
  const origin = { x: effect.x, y: effect.y, ...patch };
  return { ...patch, ...sideHintPatch(effect, board, origin, point) };
}

export function moveSpellEffect(effect, board, point) {
  const spec = placedSpellSpec(effect);
  if (followsCaster(effect, board, spec) || casterAimsEffect(effect, board, spec)) return {};
  return originPatch(effect, board, point, spec);
}

export function nudgeSpellEffect(effect, board, dx, dy) {
  if (!spellById(effect.spellId)) return effect;
  const spec = placedSpellSpec(effect);
  if (followsCaster(effect, board, spec) || casterAimsEffect(effect, board, spec)) return effect;
  const point = { x: effect.x + dx, y: effect.y + dy };
  const origin = boundedOrigin(board, point);
  if (effect.x === origin.x && effect.y === origin.y) return effect;
  return { ...effect, ...origin, ...sideHintPatch(effect, board, origin, point) };
}

function facingPatch(effect, board, angle, spec = placedSpellSpec(effect)) {
  if (!aimsFromCaster(spec) || !placementCaster(board, effect.casterId)) return { angle };
  return { angle, ...originPatch({ ...effect, angle }, board, effect, spec) };
}

export function rotatePlacedEffect(effect, board, backwards) {
  const spec = placedSpellSpec(effect);
  return canRotateEffect(spec)
    ? facingPatch(effect, board, rotateSpellAngle(effect.angle ?? 0, backwards, spec, isHexBoard(board)), spec) : {};
}

export function aimPlacedEffect(effect, board, point, altKey) {
  const spec = placedSpellSpec(effect);
  const caster = aimsFromCaster(spec) && placementCaster(board, effect.casterId);
  const origin = caster ? spellTokenCenter(caster, board) : effect;
  const angle = Math.atan2(point.y - origin.y, point.x - origin.x) * 180 / Math.PI;
  return facingPatch(effect, board, snapSpellAngle(angle, spec, { altKey, hex: isHexBoard(board) }), spec);
}

export function changePlacedSpell(effect, board, spellId, variant) {
  const spell = spellById(spellId);
  if (!spell) return {};
  const spec = areaSpec(spell, { variant });
  const patch = {
    spellId, variant: variant === 'alt' && spell.area.alt ? 'alt' : 'main',
    sizeFt: undefined, widthFt: undefined, family: undefined, endedRound: undefined,
    casterId: placementCaster(board, effect.casterId)?.id,
    ...spellDefaults(spell),
  };
  if (canRotateEffect(spec)) {
    patch.angle = snapSpellAngle(effect.angle ?? 0, spec, { hex: isHexBoard(board), altKey: spec.shape !== 'cube' });
  } else if (Object.hasOwn(effect, 'angle')) {
    patch.angle = 0;
  }
  return { ...patch, ...originPatch({ ...effect, ...patch }, board, effect, spec) };
}

export function editSpellEffect(effect, board, field, value) {
  const spell = spellById(effect.spellId);
  const spec = placedSpellSpec(effect, spell);
  switch (field) {
    case 'sizeFt':
    case 'widthFt': {
      if (!Number.isFinite(value) || value < 0.1 || value > 1000 || (field === 'widthFt' && !['wall', 'line'].includes(spec.shape))) return {};
      if (field === 'widthFt') return { widthFt: value };
      return { sizeFt: value, ...originPatch(effect, board, effect, placedSpellSpec({ ...effect, sizeFt: value }, spell)) };
    }
    case 'angle':
      return canRotateEffect(spec) && Number.isFinite(value) && Math.abs(value) <= 360
        ? facingPatch(effect, board, snapSpellAngle(value, spec, { hex: isHexBoard(board) }), spec) : {};
    case 'x':
    case 'y': {
      if (!Number.isFinite(value) || followsCaster(effect, board, spec) || casterAimsEffect(effect, board, spec)) return {};
      const point = { x: effect.x, y: effect.y, [field]: value };
      return originPatch(effect, board, point, spec, field);
    }
    case 'family':
      return !fixedSpellFamily(spell) && (!value || spellFamilies.includes(value)) ? { family: value || undefined } : {};
    case 'roundsLeft':
      // Until-dispelled effects have no countdown. A GM can still opt them into
      // concentration, so explicitly switch it off when ending that check.
      if (value === 0 && effect.concentration && spell.duration.kind !== 'instant' && spellDuration(spell) === undefined) {
        return { roundsLeft: 0, endedRound: undefined, concentration: false };
      }
      return Number.isSafeInteger(value) && value >= 0 && value <= spellDuration(spell)
        ? { roundsLeft: value, endedRound: undefined } : {};
    case 'casterId': {
      const caster = placementCaster(board, value);
      if ((!caster && value) || (!caster && spec.shape === 'emanation')) return {};
      const casterId = caster?.id;
      const next = { ...effect, casterId };
      if (spec.shape !== 'emanation' && !(caster && aimsFromCaster(spec))) return { casterId };
      return { casterId, ...originPatch(next, board, effect, spec) };
    }
    case 'pinned':
      return spell.duration.kind === 'instant' && typeof value === 'boolean' ? { pinned: value } : {};
    case 'concentration':
      return spell.duration.kind !== 'instant' && typeof value === 'boolean' ? { concentration: value } : {};
    case 'visibleToPlayers':
    case 'wallsBlock':
      return typeof value === 'boolean' ? { [field]: value } : {};
    default:
      return {};
  }
}

export function duplicateSpellEffect(effect, board, id) {
  const casterId = placementCaster(board, effect.casterId)?.id;
  const copy = { ...effect, id, casterId };
  const geometry = effectGeometry(effect, board, board.tileSize);
  if (!geometry || followsCaster(copy, board, geometry.spec)) return copy;
  const { origin, outline, local } = geometry;
  const { width, height } = boardPixelSize(board);
  const band = geometry.spec.ring ? local.thicknessPx / 2 : 0;
  const offset = (axis, extent) => {
    const points = outline.map((point) => point[axis]);
    const min = Math.min(...points) - band;
    const max = Math.max(...points) + band;
    const tile = board.tileSize;
    if (min + tile >= 0 && max + tile <= extent) return 1;
    if (min - tile >= 0 && max - tile <= extent) return -1;
    if (max - min <= extent) return clamp(1, -min / tile, (extent - max) / tile);
    return origin[axis === 0 ? 'x' : 'y'] + tile <= extent ? 1 : -1;
  };
  const point = { x: effect.x + offset(0, width), y: effect.y + offset(1, height) };
  const position = boundedOrigin(board, point);
  return { ...copy, ...position, sideHint: spellSideHint(position, board, board.tileSize, point) };
}

export function pasteSpellEffect(effect, board, id) {
  const copy = duplicateSpellEffect(effect, board, id);
  const spell = spellById(copy.spellId);
  if (!spell) return copy;
  const spec = placedSpellSpec(copy, spell);
  if ((!aimsFromCaster(spec) && spec.shape !== 'cube') || casterAimsEffect(copy, board, spec)) return copy;

  const geometry = effectGeometry(copy, board, board.tileSize);
  if (!geometry) return copy;
  const { origin, outline } = geometry;
  const angle = (copy.angle ?? 0) * Math.PI / 180;
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const reach = Math.max(...outline.map(([x, y]) => (x - origin.x) * dx + (y - origin.y) * dy));
  // If the midpoint of the forward reach is outside, most of that reach is off the board.
  const x = origin.x + dx * reach / 2;
  const y = origin.y + dy * reach / 2;
  const { width, height } = boardPixelSize(board);
  if (x >= 0 && x <= width && y >= 0 && y <= height) return copy;
  const centre = { x: width / (2 * board.tileSize), y: height / (2 * board.tileSize) };
  return { ...copy, ...aimPlacedEffect(copy, board, centre) };
}

export function effectsAfterDelete(board, effectIds, tokenIds) {
  if (!board.effects || (!effectIds.size && !tokenIds.size)) return board.effects;
  return board.effects.filter(({ id }) => !effectIds.has(id)).map((effect) => {
    if (!tokenIds.has(effect.casterId)) return effect;
    const spell = spellById(effect.spellId);
    const caster = spell && followsCaster(effect, board);
    return { ...effect, ...(caster ? spellTokenCenter(caster, board) : {}), casterId: undefined };
  });
}

function stepSpellRound(board, step) {
  const round = normalizeSpellRound(board.round);
  const nextRound = round + step;
  if (nextRound < 1 || !Number.isSafeInteger(nextRound)) return {};
  return {
    round: nextRound,
    effects: (board.effects || []).map((effect) => {
      const spell = spellById(effect.spellId);
      const remaining = roundsRemaining(effect, spell);
      if (remaining === undefined) return effect;
      if (remaining === 0) {
        if (step > 0 || effect.endedRound !== round) return effect;
        const { endedRound, ...active } = effect;
        return { ...active, roundsLeft: 1 };
      }
      if (step > 0 && remaining === 1) return { ...effect, roundsLeft: 0, endedRound: nextRound };
      return { ...effect, roundsLeft: Math.min(remaining - step, spellDuration(spell)) };
    }),
  };
}

export const advanceSpellRound = (board) => stepSpellRound(board, 1);
export const previousSpellRound = (board) => stepSpellRound(board, -1);
export const resetSpellRound = (board) => ({
  round: 1,
  effects: (board.effects || []).map((effect) => {
    if (!Object.hasOwn(effect, 'endedRound')) return effect;
    const { endedRound, ...rest } = effect;
    return rest;
  }),
});

export function endedSpellNotices(previous, current, pending) {
  const wasActive = new Set(previous.filter((effect) => !spellEnded(effect, spellById(effect.spellId))).map(({ id }) => id));
  const existing = new Set(pending);
  return current.filter((effect) => (wasActive.has(effect.id) || existing.has(effect.id))
    && spellEnded(effect, spellById(effect.spellId))).map(({ id }) => id);
}

export function summarizeEndedSpellNotices(ids) {
  return { visible: ids.slice(0, 3), total: ids.length };
}
