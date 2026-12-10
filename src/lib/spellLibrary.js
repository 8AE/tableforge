import library from '../data/spells.json' with { type: 'json' };

export const { spells } = library;
export const SPELL_ATTRIBUTION = library.meta.attribution;

const spellsById = new Map(spells.map((spell) => [spell.id, spell]));

export function spellById(id) {
  return spellsById.get(id);
}
