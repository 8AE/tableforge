// Shared by board migration and server persistence. Keep the browser spell catalog out of this graph.
export const CONDITION_IDS = Object.freeze([
  'blinded', 'charmed', 'deafened', 'frightened', 'grappled', 'incapacitated', 'paralyzed',
  'petrified', 'poisoned', 'prone', 'restrained', 'stunned', 'unconscious',
]);
export const MAX_EXHAUSTION = 6;

function boundedInt(value, max, fallback = 0) {
  return Number.isFinite(value) ? Math.max(0, Math.min(Math.trunc(value), max)) : fallback;
}

export function tokenSide(token) {
  if (token.side === 'party' || token.side === 'foe') return token.side;
  return token.meta?.importKey || token.layer === 'dm' ? 'foe' : 'party';
}

export function skipsTurn(entry, token) {
  return entry.skip === true || token.dead === true || (tokenSide(token) === 'foe' && normalizeHp(token.hp)?.cur === 0);
}

export function normalizeCombat(raw, tokens = []) {
  const entries = Array.isArray(raw?.order) ? raw.order : [];
  const current = boundedInt(raw?.turn ?? raw?.turnIndex, entries.length - 1);
  const available = new Map(tokens.map((token) => [token?.id, token]));
  const seen = new Set();
  const order = [];
  let turn;
  entries.forEach((entry, index) => {
    const tokenId = entry?.tokenId;
    if (typeof tokenId !== 'string' || !tokenId.trim() || !available.has(tokenId) || seen.has(tokenId)) return;
    seen.add(tokenId);
    // Select the first survivor at or after the old turn, wrapping if none remain.
    if (index >= current && turn === undefined) turn = order.length;
    const item = { tokenId, initiative: Number.isFinite(entry.initiative) ? entry.initiative : null };
    if (typeof entry.skip === 'boolean') item.skip = entry.skip;
    order.push(item);
  });
  turn ??= 0;
  // Only hand off a removed turn. A surviving row can be marked skipped mid-turn.
  if (raw?.active === true && order[turn]?.tokenId !== entries[current]?.tokenId) {
    for (let offset = 0; offset < order.length; offset++) {
      const index = (turn + offset) % order.length;
      const entry = order[index];
      if (!skipsTurn(entry, available.get(entry.tokenId))) {
        turn = index;
        break;
      }
    }
  }
  return { active: raw?.active === true, turn, order, showOnTv: raw?.showOnTv !== false };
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
  const { hp, conditions, exhaustion, side, dead, autoDead, showStatusOnTv, ...result } = token;
  const tracked = normalizeHp(hp);
  if (tracked) result.hp = tracked;
  if (Array.isArray(conditions)) result.conditions = CONDITION_IDS.filter((id) => conditions.includes(id));
  if (Number.isFinite(exhaustion)) result.exhaustion = boundedInt(exhaustion, MAX_EXHAUSTION);
  if (side === 'party' || side === 'foe') result.side = side;
  if (typeof dead === 'boolean') result.dead = dead;
  if (dead === true && autoDead === true && tracked?.cur === 0) result.autoDead = true;
  if (typeof showStatusOnTv === 'boolean') result.showStatusOnTv = showStatusOnTv;
  return result;
}
