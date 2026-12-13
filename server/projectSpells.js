import { normalizeCombat, normalizeTokenCombat } from '../src/lib/combatState.js';
import { normalizeSpellInspectorFields, normalizeSpellRound } from '../src/lib/spellState.js';
import { normalizeSpellTemplates } from '../src/lib/board.js';
import { isFixedColourSpell } from './spellCatalog.js';

function isPlainObject(value) {
  return Boolean(value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype);
}

export const isPlainBoard = isPlainObject;

export function hasProjectBoards(state) {
  return Array.isArray(state?.boards) && state.boards.every(isPlainBoard);
}

export function normalizeProjectSpells(state) {
  if (!Array.isArray(state?.boards)) return state;
  return {
    ...state,
    boards: state.boards.map((board) => {
      if (!isPlainBoard(board)) return board;
      const next = { ...board, round: normalizeSpellRound(board.round) };
      const tokens = Array.isArray(board.tokens) ? board.tokens : [];
      if (Array.isArray(board.tokens)) {
        next.tokens = tokens.map((token) => isPlainObject(token) ? normalizeTokenCombat(token) : token);
      }
      if (Object.hasOwn(board, 'combat')) next.combat = normalizeCombat(board.combat, tokens);
      if (Object.hasOwn(board, 'spellTemplates')) next.spellTemplates = normalizeSpellTemplates(board.spellTemplates);
      if (Array.isArray(board.effects)) {
        next.effects = board.effects.map((effect) => {
          if (!effect || typeof effect !== 'object' || Array.isArray(effect)) return effect;
          const { sideHint, family, roundsLeft, endedRound, concentration, ...fields } = effect;
          const inspectorFields = normalizeSpellInspectorFields(effect, { fixedFamily: isFixedColourSpell(effect.spellId) });
          const rest = { ...fields, ...inspectorFields };
          return sideHint && typeof sideHint === 'object' && !Array.isArray(sideHint)
            && Number.isFinite(sideHint.x) && Number.isFinite(sideHint.y)
            ? { ...rest, sideHint: { x: sideHint.x, y: sideHint.y } } : rest;
        });
      }
      return next;
    }),
  };
}
