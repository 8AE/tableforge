import { readFileSync } from 'node:fs';
import { fixedSpellFamily } from '../src/lib/spellState.js';

const { spells, meta } = JSON.parse(readFileSync(new URL('../src/data/spells.json', import.meta.url), 'utf8'));

const byId = new Map(spells.map((spell) => [spell.id, spell]));
export const spellById = (id) => byId.get(id);
export const spellAnimations = meta.animations;

export const fixedColourSpellIds = new Set(spells.filter(fixedSpellFamily).map(({ id }) => id));
export const isFixedColourSpell = (spellId) => fixedColourSpellIds.has(spellId);
