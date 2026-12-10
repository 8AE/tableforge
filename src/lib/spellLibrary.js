import library from '../data/spells.json' with { type: 'json' };

export const { spells } = library;
export const SPELL_ATTRIBUTION = library.meta.attribution;
export const spellAnimations = library.meta.animations;

const spellsById = new Map(spells.map((spell) => [spell.id, spell]));

export function spellById(id) {
  return spellsById.get(id);
}
