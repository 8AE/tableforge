import { normalizeCombat, normalizeHp } from './combatState.js';
import { advanceSpellRound, previousSpellRound } from './spellInspector.js';
import { spellById } from './spellLibrary.js';

export { CONDITION_IDS, MAX_EXHAUSTION, normalizeCombat, normalizeTokenCombat } from './combatState.js';
export const HEALTH_STATES = Object.freeze(['none', 'healthy', 'bloodied', 'downed', 'dead']);

export function tokenSide(token) {
  if (token.side === 'party' || token.side === 'foe') return token.side;
  return token.meta?.importKey || token.layer === 'dm' ? 'foe' : 'party';
}

export const showStatusOnTv = (token) => token.showStatusOnTv !== false;

export function healthState(token) {
  const hp = normalizeHp(token.hp);
  if (!hp) return 'none';
  if (token.dead === true) return 'dead';
  if (hp.cur === 0) return tokenSide(token) === 'foe' ? 'dead' : 'downed';
  return hp.cur * 2 <= hp.max ? 'bloodied' : 'healthy';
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

export function concentratingSpells(board, tokenId) {
  if (!tokenId) return [];
  return (board.effects || []).filter((effect) => effect?.casterId === tokenId
    && effect.concentration === true && effect.roundsLeft !== 0 && effect.endedRound == null
    && spellById(effect.spellId)?.duration.kind !== 'instant');
}

export const isConcentrating = (board, tokenId) => concentratingSpells(board, tokenId).length > 0;
export const concentrationDc = (damage) => Math.max(10, Math.floor(damage / 2));

export function rollInitiative(modifier = 0, rng = Math.random) {
  return 1 + Math.floor(rng() * 20) + modifier;
}

export function sortOrder(order) {
  return [...order].sort((a, b) => {
    if (a.initiative === b.initiative) return 0;
    return (b.initiative ?? -Infinity) - (a.initiative ?? -Infinity);
  });
}

export function setInitiative(board, tokenId, initiative) {
  const combat = normalizeCombat(board.combat, board.tokens);
  combat.order = combat.order.map((entry) => entry.tokenId === tokenId
    ? { tokenId, initiative: Number.isFinite(initiative) ? initiative : null } : entry);
  return { ...board, combat };
}

export function addCombatants(board, tokenIds) {
  const combat = normalizeCombat(board.combat, board.tokens);
  const order = combat.order.concat(tokenIds.map((tokenId) => ({ tokenId })));
  return { ...board, combat: normalizeCombat({ ...combat, order }, board.tokens) };
}

export function removeCombatant(board, tokenId) {
  const tokens = board.tokens.filter((token) => token.id !== tokenId);
  return { ...board, combat: normalizeCombat(board.combat, tokens) };
}

function eligibleTokens(board) {
  return new Set((board.tokens || []).filter((token) => !token.dead && healthState(token) !== 'dead').map((token) => token.id));
}

export function startCombat(board) {
  const combat = normalizeCombat(board.combat, board.tokens);
  const eligible = eligibleTokens(board);
  const first = combat.order.findIndex(({ tokenId }) => eligible.has(tokenId));
  return { ...board, combat: { ...combat, active: true, turn: Math.max(0, first) } };
}

export function endCombat(board) {
  return { ...board, combat: { ...normalizeCombat(board.combat, board.tokens), active: false } };
}

function stepTurn(board, direction) {
  if (!board.combat?.active || !board.combat.order?.length) return board;
  const { order, turn } = board.combat;
  const eligible = eligibleTokens(board);
  for (let offset = 1; offset <= order.length; offset++) {
    const index = turn + direction * offset;
    const next = (index + order.length) % order.length;
    if (!eligible.has(order[next].tokenId)) continue;
    const combat = { ...board.combat, turn: next };
    if (index >= 0 && index < order.length) return { ...board, combat };
    const patch = direction > 0 ? advanceSpellRound(board) : previousSpellRound(board);
    return patch.round === undefined ? board : { ...board, ...patch, combat };
  }
  return board;
}

export const nextTurn = (board) => stepTurn(board, 1);
export const previousTurn = (board) => stepTurn(board, -1);
