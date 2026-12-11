import { readFileSync } from 'node:fs';
import { fixedSpellFamily } from '../src/lib/spellState.js';

const { spells } = JSON.parse(readFileSync(new URL('../src/data/spells.json', import.meta.url), 'utf8'));

export const fixedColourSpellIds = new Set(spells.filter(fixedSpellFamily).map(({ id }) => id));
export const isFixedColourSpell = (spellId) => fixedColourSpellIds.has(spellId);
