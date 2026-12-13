import { activeConcentration, healthState, showStatusOnTv } from './combat.js';
import { spellById } from './spellLibrary.js';
import { spellVisible } from './spellState.js';

const windowSize = 10;

// BoardCanvas has already applied layer, visibility and spell occlusion. Its
// visible list also contains anonymous markers, which must never get a turn.
export function playerCombat(combat, visibleTokens, sight, effects = []) {
  const activeId = combat.active && combat.order[combat.turn]?.tokenId;
  const casters = new Set(effects
    .filter((effect) => activeConcentration(effect) && spellVisible(effect, spellById(effect.spellId)))
    .map(({ casterId }) => casterId));
  const marks = new Map();
  for (const token of visibleTokens) {
    const { id, label, color, image, thumbnail } = token;
    if (token.invisible || sight.get(id)?.sensed) continue;
    const status = showStatusOnTv(token);
    const exhaustion = status ? token.exhaustion : 0;
    const conditions = status ? [...(token.conditions || [])] : [];
    if (exhaustion) conditions.unshift('exhaustion');
    const health = healthState(token);
    marks.set(id, {
      id, label, color, image, thumbnail, health, active: id === activeId,
      name: health === 'none' ? label : `${label}, ${health[0].toUpperCase() + health.slice(1)}`,
      concentrating: status && casters.has(id),
      conditions: conditions.slice(0, 3), exhaustion, more: Math.max(0, conditions.length - 3),
    });
  }
  if (!combat.active || !combat.showOnTv) return { marks, strip: null };
  const order = combat.order.filter((entry) => entry.tokenId).map(({ tokenId }) => marks.get(tokenId)).filter(Boolean);
  const current = order.findIndex(({ active }) => active);
  const before = Math.max(0, Math.min(current - Math.floor(windowSize / 2), order.length - windowSize));
  const items = order.slice(before, before + windowSize);
  return { marks, strip: { items, before, after: order.length - before - items.length } };
}
