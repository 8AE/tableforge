import { boardFeetPerCell, tokenCenter } from './board.js';
import { LIGHT_PRESETS, resolveCatalogSpellDispels } from './lighting5e.js';
import { clipToOutline, effectGeometry } from './spellEffects.js';
import { spells, spellById } from './spellLibrary.js';
import { normalizeSpellRound, spellEnded } from './spellState.js';

const dispellingSpellIds = new Set(spells.filter((spell) => spell.magicalDarkness)
  .flatMap((spell) => spell.dispelledBy.filter((rule) => rule.trigger === 'overlap').map((rule) => rule.source)));

const atMost = (level, maxLevel) => maxLevel === null || level <= maxLevel;
const beats = (source, target) => {
  const darkness = source.kind === 'darkness' ? source : target;
  const light = source.kind === 'light' ? source : target;
  const spell = spellById(darkness.spellId);
  if (!darkness.effect || !spell?.magicalDarkness) return false;
  if (source === light) return spell.dispelledBy.some((rule) => rule.trigger === 'overlap'
    && rule.source === light.spellId && atMost(darkness.level, rule.maxLevel));
  return spell.dispels.some((rule) => rule.trigger === 'overlap'
    && rule.what === 'light_spell' && atMost(light.level, rule.maxLevel));
};

export function resolveBoardSpellDispels(board, previous) {
  const effects = board.effects || [];
  if (!effects.some((effect) => spellById(effect.spellId)?.magicalDarkness
    && !spellEnded(effect, spellById(effect.spellId)))) return new Map();
  const tile = Number(board.tileSize) || 42;
  const feetPerCell = boardFeetPerCell(board);
  const existing = new Set((previous?.effects || []).map(({ id }) => id));
  const effectSources = effects.flatMap((effect, order) => {
    const spell = spellById(effect.spellId);
    if (!spell || spellEnded(effect, spell) || (!spell.magicalDarkness && !spell.light && !dispellingSpellIds.has(spell.id))
      || (spell.duration.kind === 'instant' && existing.has(effect.id))) return [];
    const geometry = effectGeometry(effect, board, tile);
    const key = `effect:${effect.id}`;
    const source = { key, effect: true, id: effect.id, spellId: spell.id, name: spell.name, level: spell.level, order };
    const kind = spell.magicalDarkness ? 'darkness' : 'light';
    const light = spell.light;
    if (kind === 'light' && light?.per) return [];
    if (kind === 'light' && light && typeof light.bright_ft === 'number' && typeof light.dim_ft === 'number') {
      const caster = light.from === 'caster' && board.tokens.find(({ id }) => id === effect.casterId);
      const { x, y } = caster ? tokenCenter(caster, board) : { x: geometry.origin.x / tile, y: geometry.origin.y / tile };
      const override = spell.effect_kind === 'light' && effect.sizeFt;
      const radiusFeet = (override || light.bright_ft) + light.dim_ft;
      return [{ ...source, kind, x, y, radiusFeet, origin: { x: x - 0.5, y: y - 0.5, size: 1 } }];
    }
    const { origin, outline, clip } = geometry;
    const radiusFeet = Math.max(...outline.map(([x, y]) => Math.hypot(x - origin.x, y - origin.y))) / tile * feetPerCell;
    const parsed = clipToOutline(clip, outline).map(([x, y]) => ({ x, y }));
    return [{ ...source, kind, x: origin.x / tile, y: origin.y / tile, radiusFeet, polygon: { parsed } }];
  });
  if (!effectSources.length) return new Map();
  return resolveCatalogSpellDispels(board, tile, effectSources, beats);
}

export function applyBoardSpellDispels(board, previous) {
  const dispelled = resolveBoardSpellDispels(board, previous);
  if (previous && dispelled.size) {
    const existing = resolveBoardSpellDispels(previous, previous);
    for (const [target, source] of dispelled) {
      const before = existing.get(target);
      if (before?.key === source.key && before.spellId === source.spellId) dispelled.delete(target);
    }
  }
  if (!dispelled.size) return { board, notices: [] };
  const notices = [];
  const record = (key, target) => {
    const source = dispelled.get(key);
    if (!source) return false;
    const name = spellById(source.spellId)?.name || source.name;
    notices.push({ key, title: `${name} dispelled ${target}` });
    return true;
  };
  // Duration effects use the existing ended-effect inspector lifecycle.
  // Point and carried lights have no duration record, so undo restores the source.
  const effects = board.effects.map((effect) => record(`effect:${effect.id}`, spellById(effect.spellId)?.name)
    ? { ...effect, roundsLeft: 0, endedRound: normalizeSpellRound(board.round) } : effect);
  const tokens = board.tokens.map((token) => record(`token:${token.id}`, token.lightPreset === 'light-cantrip'
    ? 'Light' : spellById(token.lightPreset)?.name || LIGHT_PRESETS.find(({ id }) => id === token.lightPreset)?.label || token.label || 'carried light spell')
    ? { ...token, lightBrightFeet: 0, lightDimFeet: 0, lightPreset: '', lightSpellLevel: null } : token);
  const lights = (board.lighting?.lights || []).filter((light) => !record(`light:${light.id}`, light.name || 'light spell'));
  return { board: { ...board, effects, tokens, lighting: { ...board.lighting, lights } }, notices };
}

// The notice survives history playback, but only shows on the dispelled side
// of the edit. Effects are retained, point lights removed, and carriers cleared.
export function isSpellDispelNoticeActive(board, key) {
  const separator = key.indexOf(':');
  const type = key.slice(0, separator);
  const id = key.slice(separator + 1);
  if (type === 'light') return !board.lighting?.lights?.some((light) => light.id === id);
  if (type === 'token') {
    const token = board.tokens?.find((item) => item.id === id);
    return Boolean(token && !token.lightBrightFeet && !token.lightDimFeet);
  }
  const effect = board.effects?.find((item) => item.id === id);
  return type === 'effect' && Boolean(effect && spellEnded(effect, spellById(effect.spellId)));
}
