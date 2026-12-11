import { normalizeSpellTemplates } from '../src/lib/board.js';

export function normalizeProjectSpells(state) {
  if (!Array.isArray(state?.boards)) return state;
  return {
    ...state,
    boards: state.boards.map((board) => {
      if (!board || typeof board !== 'object' || Array.isArray(board)) return board;
      const next = { ...board };
      if (Object.hasOwn(board, 'spellTemplates')) next.spellTemplates = normalizeSpellTemplates(board.spellTemplates);
      if (Array.isArray(board.effects)) {
        next.effects = board.effects.map((effect) => {
          if (!effect || typeof effect !== 'object' || !Object.hasOwn(effect, 'sideHint')) return effect;
          const { sideHint, ...rest } = effect;
          return sideHint && typeof sideHint === 'object' && !Array.isArray(sideHint)
            && Number.isFinite(sideHint.x) && Number.isFinite(sideHint.y)
            ? { ...rest, sideHint: { x: sideHint.x, y: sideHint.y } } : rest;
        });
      }
      return next;
    }),
  };
}
