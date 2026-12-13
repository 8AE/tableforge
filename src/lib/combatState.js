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

export const entryId = (entry) => entry?.tokenId ?? entry?.combatantId;

export function combatMembers(tokens, combat) {
  const members = new Map(tokens.map((token) => [token.id, token]));
  for (const row of combat.combatants || []) members.set(row.id, { ...row, label: row.name, visible: false });
  return members;
}

export function normalizeCombat(raw, tokens = []) {
  const entries = Array.isArray(raw?.order) ? raw.order : [];
  const current = boundedInt(raw?.turn ?? raw?.turnIndex, entries.length - 1);
  const available = new Map(tokens.map((token) => [token?.id, token]));
  const records = new Map();
  for (const row of Array.isArray(raw?.combatants) ? raw.combatants : []) {
    if (typeof row?.name !== 'string' || !row.name.trim() || available.has(row.id)) continue;
    records.set(row.id, row);
  }
  const combatants = [];
  const seen = new Set();
  const order = [];
  let turn;
  entries.forEach((entry, index) => {
    const id = entryId(entry);
    if (typeof id !== 'string' || !id.trim() || seen.has(id)) return;
    const standalone = entry.tokenId == null;
    if (!(standalone ? records : available).has(id)) return;
    seen.add(id);
    // Select the first survivor at or after the old turn, wrapping if none remain.
    if (index >= current && turn === undefined) turn = order.length;
    const item = standalone ? { combatantId: id } : { tokenId: id };
    const row = records.get(id);
    const score = Object.hasOwn(entry, 'initiative') ? entry.initiative : row?.initiative;
    item.initiative = Number.isFinite(score) ? score : null;
    if (standalone) {
      const source = typeof row.source === 'string' ? row.source : '';
      const member = normalizeTokenCombat({
        id, name: row.name, source, hidden: row.hidden === true, initiative: item.initiative,
        baseName: typeof row.baseName === 'string' ? row.baseName : row.name,
        side: source || row.hidden ? 'foe' : 'party', hp: row.hp, conditions: row.conditions || [],
        invisible: row.invisible === true, exhaustion: row.exhaustion,
        ...(Number.isFinite(row.pendingHp) && { pendingHp: row.pendingHp, inverted: row.inverted === true }),
      });
      combatants.push(member);
      available.set(id, member);
    }
    if (typeof entry.skip === 'boolean') item.skip = entry.skip;
    order.push(item);
  });
  turn ??= 0;
  // Only hand off a removed turn. A surviving row can be marked skipped mid-turn.
  if (raw?.active === true && entryId(order[turn]) !== entryId(entries[current])) {
    for (let offset = 0; offset < order.length; offset++) {
      const index = (turn + offset) % order.length;
      const entry = order[index];
      if (!skipsTurn(entry, available.get(entryId(entry)))) {
        turn = index;
        break;
      }
    }
  }
  return { active: raw?.active === true, turn, order, ...(combatants.length && { combatants }), showOnTv: raw?.showOnTv !== false };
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
