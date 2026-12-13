import { spellEnded } from './spellState.js';
import { combatMembers, entryId, CONDITION_IDS, normalizeCombat, normalizeHp, skipsTurn, tokenSide } from './combatState.js';
import { advanceSpellRound, previousSpellRound } from './spellInspector.js';
import { spellById } from './spellLibrary.js';

export { combatMembers, entryId, CONDITION_IDS, MAX_EXHAUSTION, skipsTurn, tokenSide, normalizeCombat, normalizeTokenCombat } from './combatState.js';
export const HEALTH_STATES = Object.freeze(['none', 'healthy', 'bloodied', 'downed', 'dead']);

export const showStatusOnTv = (token) => token.showStatusOnTv !== false;

export function healthState(token) {
  if (token.dead === true) return 'dead';
  const hp = normalizeHp(token.hp);
  if (!hp) return 'none';
  if (hp.cur === 0) return tokenSide(token) === 'foe' ? 'dead' : 'downed';
  return hp.cur * 2 <= hp.max ? 'bloodied' : 'healthy';
}

// A foe at zero would still be dead and skip turns after clearing the flag.
export function manualDeath(token, dead) {
  const patch = { dead, autoDead: false };
  if (!dead && tokenSide(token) === 'foe' && token.hp?.cur === 0) {
    patch.hp = { ...token.hp, cur: 1 };
  }
  return patch;
}

function editHp(token, amount, update) {
  const hp = normalizeHp(token.hp);
  if (!hp || !Number.isFinite(amount) || amount < 0) return token;
  return { ...token, hp: update(hp, Math.trunc(amount)) };
}

export function applyDamage(token, amount) {
  return editHp(token, amount, (hp, damage) => {
    const absorbed = Math.min(hp.temp, damage);
    return { ...hp, temp: hp.temp - absorbed, cur: Math.max(0, hp.cur - (damage - absorbed)) };
  });
}

export function applyHealing(token, amount) {
  return editHp(token, amount, (hp, healing) => ({ ...hp, cur: Math.min(hp.max, hp.cur + healing) }));
}

export function setTempHp(token, amount) {
  return editHp(token, amount, (hp, temp) => ({ ...hp, temp }));
}

export function parseHpValue(value) {
  if (typeof value === 'string') {
    const match = value.trim().match(/^(\d+)(?:\s*\(\d+d\d+(?:\s*[+-]\s*\d+)?\))?$/i);
    if (!match) return null;
    value = Number(match[1]);
  }
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

export function withBestiaryHp(token) {
  const max = parseHpValue(token.meta?.hp);
  return token.hp || !max ? token : { ...token, hp: { cur: max, max, temp: 0 } };
}

export function parseHpAdjust(text) {
  const match = text.trim().match(/^([-+=]?)\s*(\d+)$/);
  if (!match || !Number.isSafeInteger(Number(match[2]))) return null;
  return { kind: match[1] === '-' ? 'damage' : match[1] === '+' ? 'heal' : 'set', amount: Number(match[2]) };
}

// Keep manual deaths sticky. Only a death caused by HP loss clears on recovery.
export function adjustHp(token, { kind, amount }) {
  if (!token.hp && kind !== 'max') return { patch: {}, damage: 0 };
  let hp;
  const before = token.hp?.cur ?? 0;
  switch (kind) {
    case 'max': hp = normalizeHp({ ...token.hp, max: amount }); break;
    case 'temp': hp = setTempHp(token, amount).hp; break;
    case 'damage': hp = applyDamage(token, amount).hp; break;
    case 'heal': hp = applyHealing(token, amount).hp; break;
    case 'set': hp = normalizeHp({ ...token.hp, cur: amount }); break;
    default: return { patch: {}, damage: 0 };
  }
  const damage = kind === 'damage' ? amount : kind === 'set' ? Math.max(0, before - hp.cur) : 0;
  const patch = { hp };
  if (before > 0 && hp?.cur === 0 && tokenSide(token) === 'foe' && !token.dead) {
    Object.assign(patch, { dead: true, autoDead: true });
  } else if (token.autoDead && hp?.cur !== 0) {
    Object.assign(patch, { dead: false, autoDead: false });
  }
  return { patch, damage };
}

export function toggleCondition(token, id) {
  const conditions = token.conditions || [];
  if (id === 'invisible') return { invisible: !token.invisible };
  const active = new Set(conditions);
  if (active.has(id)) active.delete(id);
  else active.add(id);
  return { conditions: CONDITION_IDS.filter((key) => active.has(key)) };
}

export function canRollFoe(entry, token) {
  return entry.initiative == null && tokenSide(token) === 'foe' && !skipsTurn(entry, token);
}

export function activeConcentration(effect) {
  if (!effect?.casterId || effect.concentration !== true) return false;
  const spell = spellById(effect.spellId);
  return Boolean(spell && spell.duration.kind !== 'instant' && !spellEnded(effect, spell));
}

export function concentratingSpells(board, tokenId) {
  if (!tokenId) return [];
  return (board.effects || []).filter((effect) => effect?.casterId === tokenId && activeConcentration(effect));
}

export const isConcentrating = (board, tokenId) => concentratingSpells(board, tokenId).length > 0;
export const concentrationDc = (damage) => Number.isFinite(damage) ? Math.max(10, Math.floor(damage / 2)) : 10;

export function rollInitiative(modifier = 0, rng = Math.random) {
  const value = Number(modifier);
  return 1 + Math.floor(rng() * 20) + (Number.isFinite(value) ? value : 0);
}

export function parseInitiativeEntry(text, rng = Math.random) {
  const input = text.trim();
  if (!input) return rollInitiative(0, rng);
  if (!/^[+-]?\d+$/.test(input) || !Number.isSafeInteger(Number(input))) return null;
  return /^[+-]/.test(input) ? rollInitiative(input, rng) : Number(input);
}

export function sortOrder(order) {
  return [...order].sort((a, b) => {
    if (a.initiative === b.initiative) return 0;
    return (b.initiative ?? -Infinity) - (a.initiative ?? -Infinity);
  });
}

function reorder(board, arrange) {
  const combat = normalizeCombat(board.combat, board.tokens);
  const current = combat.order[combat.turn];
  combat.order = arrange(combat.order);
  combat.turn = Math.max(0, combat.order.indexOf(current));
  return { ...board, combat };
}

export const sortCombatOrder = (board) => reorder(board, sortOrder);

export function moveCombatant(board, from, to) {
  return reorder(board, (order) => {
    if (order[from] && order[to]) order.splice(to, 0, ...order.splice(from, 1));
    return order;
  });
}

export function setInitiative(board, id, initiative) {
  const order = (board.combat?.order || []).map((entry) => entryId(entry) === id
    ? { ...entry, initiative: Number.isFinite(initiative) ? initiative : null } : entry);
  return { ...board, combat: normalizeCombat({ ...board.combat, order }, board.tokens) };
}

export function addCombatants(board, tokenIds) {
  const combat = normalizeCombat(board.combat, board.tokens);
  const order = combat.order.concat(tokenIds.map((tokenId) => ({ tokenId })));
  return { ...board, combat: normalizeCombat({ ...combat, order }, board.tokens) };
}

export function removeCombatant(board, id) {
  const combat = { ...board.combat, combatants: board.combat?.combatants?.filter((row) => row.id !== id) };
  return { ...board, combat: normalizeCombat(combat, board.tokens.filter((token) => token.id !== id)) };
}

function eligibleEntries(board, combat) {
  const tokens = combatMembers(board.tokens || [], combat);
  return combat.order.map((entry) => tokens.has(entryId(entry)) && !skipsTurn(entry, tokens.get(entryId(entry))));
}

export function turnAvailability(board) {
  const { combat } = board;
  if (!combat?.active) return { canAdvance: false, canGoBack: false };
  const first = eligibleEntries(board, combat).indexOf(true);
  return {
    canAdvance: first !== -1,
    canGoBack: first !== -1 && (board.round > 1 || first < combat.turn),
  };
}

export function startCombat(board) {
  const combat = normalizeCombat(board.combat, board.tokens);
  const first = eligibleEntries(board, combat).indexOf(true);
  return { ...board, combat: { ...combat, active: true, turn: Math.max(0, first) } };
}

export function endCombat(board) {
  return { ...board, combat: { ...normalizeCombat(board.combat, board.tokens), active: false } };
}

function stepTurn(board, direction) {
  const normalized = normalizeCombat(board.combat, board.tokens);
  if (!normalized.active || !normalized.order.length) return board;
  // Repair an invalid cursor without treating the clamped last row as a completed round.
  const cursor = board.combat.turn ?? board.combat.turnIndex;
  if (cursor != null && (!Number.isInteger(cursor) || !board.combat.order[cursor])) {
    return { ...board, combat: normalized };
  }
  const { order, turn } = normalized;
  const eligible = eligibleEntries(board, normalized);
  for (let offset = 1; offset <= order.length; offset++) {
    const index = turn + direction * offset;
    const next = (index + order.length) % order.length;
    if (!eligible[next]) continue;
    const combat = { ...normalized, turn: next };
    if (index >= 0 && index < order.length) return { ...board, combat };
    const patch = direction > 0 ? advanceSpellRound(board) : previousSpellRound(board);
    return patch.round === undefined ? board : { ...board, ...patch, combat };
  }
  return board;
}

export const nextTurn = (board) => stepTurn(board, 1);
export const previousTurn = (board) => stepTurn(board, -1);
