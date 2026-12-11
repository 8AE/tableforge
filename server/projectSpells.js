import { normalizeSpellInspectorFields, normalizeSpellRound } from '../src/lib/spellState.js';
import { normalizeSpellTemplates } from '../src/lib/board.js';
import { isFixedColourSpell } from './spellCatalog.js';

export function isPlainBoard(board) {
  return Boolean(board && typeof board === 'object' && Object.getPrototypeOf(board) === Object.prototype);
}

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
