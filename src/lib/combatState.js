// Shared by board migration and server persistence. Keep the browser spell catalog out of this graph.
export const CONDITION_IDS = Object.freeze([
  'blinded', 'charmed', 'deafened', 'frightened', 'grappled', 'incapacitated', 'paralyzed',
  'petrified', 'poisoned', 'prone', 'restrained', 'stunned', 'unconscious',
]);
export const MAX_EXHAUSTION = 6;

function boundedInt(value, max, fallback = 0) {
  return Number.isFinite(value) ? Math.max(0, Math.min(Math.trunc(value), max)) : fallback;
}

export function normalizeCombat(raw, tokens = []) {
  const entries = Array.isArray(raw?.order) ? raw.order : [];
  const current = boundedInt(raw?.turn ?? raw?.turnIndex, entries.length - 1);
  const available = new Set(tokens.map((token) => token?.id));
  const order = [];
  let turn;
  entries.forEach((entry, index) => {
    const tokenId = entry?.tokenId;
    if (typeof tokenId !== 'string' || !tokenId.trim() || !available.delete(tokenId)) return;
    // Select the first survivor at or after the old turn, wrapping if none remain.
    if (index >= current && turn === undefined) turn = order.length;
    order.push({ tokenId, initiative: Number.isFinite(entry.initiative) ? entry.initiative : null });
  });
  return { active: raw?.active === true, turn: turn ?? 0, order, showOnTv: raw?.showOnTv !== false };
}

export function normalizeHp(hp) {
  if (!Number.isFinite(hp?.max) || hp.max < 1) return undefined;
  const max = Math.trunc(hp.max);
  return {
    cur: boundedInt(hp.cur, max, max),
    max,
    temp: boundedInt(hp.temp, Number.MAX_SAFE_INTEGER),
  };
}

export function normalizeTokenCombat(token) {
  const { hp, conditions, exhaustion, side, dead, showStatusOnTv, ...result } = token;
  const tracked = normalizeHp(hp);
  if (tracked) result.hp = tracked;
  if (Array.isArray(conditions)) result.conditions = CONDITION_IDS.filter((id) => conditions.includes(id));
  if (Number.isFinite(exhaustion)) result.exhaustion = boundedInt(exhaustion, MAX_EXHAUSTION);
  if (side === 'party' || side === 'foe') result.side = side;
  if (typeof dead === 'boolean') result.dead = dead;
  if (typeof showStatusOnTv === 'boolean') result.showStatusOnTv = showStatusOnTv;
  return result;
}
