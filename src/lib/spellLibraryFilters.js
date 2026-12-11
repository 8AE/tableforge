import { areaSpec, SHAPES } from './spellGeometry.js';
import { familyLabel } from './spellState.js';

export const FAVORITES_KEY = 'tableforge-spell-favorites';
export const levelLabel = (level) => level === 0 ? 'Cantrip' : `Level ${level}`;
export const libraryFamilyLabel = (family) => family === 'obscure' ? 'Fog' : familyLabel(family);

export function normalizeSpellSearch(text) {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim();
}

export function sortLibrarySpells(spells) {
  return [...spells].sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
}

function spellShapes(spell) {
  const main = areaSpec(spell).shape;
  return spell.area.alt ? [main, areaSpec(spell, { variant: 'alt' }).shape] : [main];
}

export function indexLibrarySpells(spells) {
  return sortLibrarySpells(spells).map((spell) => {
    const shapes = spellShapes(spell);
    return { spell, shapes, search: normalizeSpellSearch([
      spell.name, spell.school, ...spell.damage_types, spell.effect.family,
      libraryFamilyLabel(spell.effect.family), ...shapes, spell.effect_kind.replaceAll('_', ' '),
    ].join(' ')) };
  });
}

export function filterLibrarySpells(index, query, filters, tabIds) {
  const words = normalizeSpellSearch(query).split(/\s+/).filter(Boolean);
  const includes = (key, ...values) => !filters[key]?.length || values.some((value) => filters[key].includes(value));
  return index.filter(({ spell, shapes, search }) =>
    (!tabIds || tabIds.has(spell.id)) && words.every((word) => search.includes(word))
    && includes('level', spell.level) && includes('shape', ...shapes)
    && includes('damage', ...spell.damage_types) && includes('concentration', spell.concentration)
    && includes('school', spell.school) && includes('family', spell.effect.family),
  ).map(({ spell }) => spell);
}

export function libraryFilterGroups(spells) {
  const unique = (values) => [...new Set(values)].sort();
  const options = (values, label = familyLabel) => values.map((value) => ({ value, label: label(value) }));
  return [
    { key: 'level', label: 'Level', options: options(Array.from({ length: 10 }, (_, i) => i), (level) => level === 0 ? 'Cantrip' : String(level)) },
    { key: 'shape', label: 'Shape', options: options(SHAPES) },
    { key: 'damage', label: 'Damage type', options: options(unique(spells.flatMap((spell) => spell.damage_types))) },
    { key: 'concentration', label: 'Concentration', single: true, options: [
      { value: true, label: 'Concentration' }, { value: false, label: 'Not concentration' },
    ] },
    { key: 'school', label: 'School', options: options(unique(spells.map((spell) => spell.school))) },
    { key: 'family', label: 'Family', options: options(unique(spells.map((spell) => spell.effect.family)), libraryFamilyLabel) },
  ];
}

export function libraryFilterLabel(group, selected) {
  if (!selected.length) return group.label;
  if (group.key === 'level') {
    const levels = [...selected].sort((a, b) => a - b);
    const numbers = levels.filter(Boolean);
    const consecutive = numbers.length > 1 && numbers.at(-1) - numbers[0] === numbers.length - 1;
    const range = consecutive ? `${numbers[0]}–${numbers.at(-1)}` : numbers.join(', ');
    return [levels.includes(0) && 'Cantrip', range && `Level ${range}`].filter(Boolean).join(', ');
  }
  return selected.length === 1
    ? group.options.find(({ value }) => value === selected[0]).label
    : `${group.label} · ${selected.length}`;
}

export function boardSpellIds(effects = []) {
  return new Set(effects.map(({ spellId }) => spellId));
}

export function libraryTabCounts(spells, favorites, onBoard) {
  return {
    all: spells.length,
    favorites: spells.filter(({ id }) => favorites.has(id)).length,
    board: spells.filter(({ id }) => onBoard.has(id)).length,
  };
}

export function loadSpellFavorites(storage) {
  try {
    const saved = JSON.parse(storage.getItem(FAVORITES_KEY));
    return new Set(Array.isArray(saved) ? saved.filter((id) => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}

export function toggleSpellFavorite(favorites, id) {
  const next = new Set(favorites);
  if (!next.delete(id)) next.add(id);
  return next;
}

export function saveSpellFavorites(storage, favorites) {
  try {
    storage.setItem(FAVORITES_KEY, JSON.stringify([...favorites]));
  } catch {
    // Keep the in-memory selection if storage is unavailable.
  }
}

export const unsureSummary = (spell) => spell.unsure?.join('\n') || '';
