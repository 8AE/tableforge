import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  boardSpellIds, filterLibrarySpells, indexLibrarySpells, libraryFilterGroups, libraryFilterLabel,
  libraryTabCounts, loadSpellFavorites, normalizeSpellSearch, saveSpellFavorites,
  sortLibrarySpells, toggleSpellFavorite, unsureSummary,
} from '../src/lib/spellLibraryFilters.js';

const { spells } = JSON.parse(readFileSync(new URL('../src/data/spells.json', import.meta.url)));
const index = indexLibrarySpells(spells);
const byId = (id) => spells.find((spell) => spell.id === id);
const ids = (items) => items.map(({ id }) => id);
const filter = (query = '', filters = {}, tabIds) => filterLibrarySpells(index, query, filters, tabIds);

test('search normalizes accents, case and whitespace and indexes all supported fields', () => {
  assert.equal(normalizeSpellSearch('  FÍRÉ  '), 'fire');
  assert.deepEqual(ids(filter(' FÍRÉBÀLL ')), ['fireball', 'delayed-blast-fireball']);
  assert.ok(filter('ﬁre').includes(byId('fireball')));
  for (const query of ['fire', 'sphere', 'evocation', 'damage', '  FiRe   SPHÈRE ']) {
    assert.ok(filter(query).includes(byId('fireball')), query);
  }
  assert.ok(filter('lightning').includes(byId('lightning-bolt')));
  assert.ok(filter('fog').includes(byId('fog-cloud')));
  assert.ok(filter('control').includes(byId('web')));
  assert.ok(filter('daylight emanation').includes(byId('daylight')));
  assert.deepEqual(filter('fireball acid'), []);
});

test('all six filters work alone and together, with OR for values within a group', () => {
  const cases = [
    ['level', [0, 3], (spell) => spell.level === 0 || spell.level === 3],
    ['shape', ['line'], (spell) => spell.area.shape === 'line' || spell.area.alt?.shape === 'line'],
    ['damage', ['fire', 'cold'], (spell) => spell.damage_types.some((type) => ['fire', 'cold'].includes(type))],
    ['concentration', [true], (spell) => spell.concentration],
    ['concentration', [false], (spell) => !spell.concentration],
    ['school', ['Evocation'], (spell) => spell.school === 'Evocation'],
    ['family', ['fire'], (spell) => spell.effect.family === 'fire'],
  ];
  for (const [key, values, match] of cases) {
    assert.deepEqual(filter('', { [key]: values }), sortLibrarySpells(spells.filter(match)), key);
  }
  assert.ok(filter('', { shape: ['emanation'] }).includes(byId('darkness')));
  assert.deepEqual(ids(filter('fire', {
    level: [3], shape: ['sphere'], damage: ['fire'], concentration: [false], school: ['Evocation'], family: ['fire'],
  })), ['fireball']);
  assert.deepEqual(filter('fireball', { level: [3], concentration: [true] }), []);
  const [level] = libraryFilterGroups(spells);
  assert.equal(libraryFilterLabel(level, [5, 1, 3, 2, 4]), 'Level 1–5');
  assert.equal(libraryFilterLabel(level, [0, 1, 3]), 'Cantrip, Level 1, 3');
  assert.equal(libraryFilterLabel(level, []), 'Level');
});

test('tab counts use known distinct spells and tab results still honor filters', () => {
  const board = boardSpellIds([{ spellId: 'fireball' }, { spellId: 'fireball' }, { spellId: 'web' }, { spellId: 'unknown' }]);
  const favorites = new Set(['web', 'fog-cloud', 'missing']);
  assert.equal(board.size, 3);
  assert.deepEqual(libraryTabCounts(spells, favorites, board), { all: 105, favorites: 2, board: 2 });
  assert.deepEqual(ids(filter('', {}, board)), ['web', 'fireball']);
  assert.deepEqual(ids(filter('fire', {}, board)), ['fireball']);
  assert.deepEqual(ids(filter('', { level: [1] }, favorites)), ['fog-cloud']);
  assert.deepEqual(ids(filter('', {}, favorites)), ['fog-cloud', 'web']);
  assert.equal(boardSpellIds().size, 0);
});

test('favorites can be added, reloaded, removed, and recovered from invalid storage', () => {
  const store = new Map();
  const storage = { getItem: (key) => store.get(key), setItem: (key, value) => store.set(key, value) };
  const initial = loadSpellFavorites(storage);
  const added = toggleSpellFavorite(initial, 'fireball');
  assert.equal(initial.size, 0);
  saveSpellFavorites(storage, added);
  assert.deepEqual(loadSpellFavorites(storage), new Set(['fireball']));
  saveSpellFavorites(storage, toggleSpellFavorite(added, 'fireball'));
  assert.equal(loadSpellFavorites(storage).size, 0);
  store.set('tableforge-spell-favorites', 'broken');
  assert.equal(loadSpellFavorites(storage).size, 0);
});

test('unsure summaries cover all 22 notes-bearing spells, including every non-SRD spell', () => {
  const flagged = spells.filter(unsureSummary);
  assert.deepEqual(ids(flagged), ids(spells.filter((spell) => spell.unsure.length)));
  assert.equal(flagged.length, 22);
  assert.equal(flagged.filter((spell) => spell.srd).length, 5);
  const nonSrd = spells.filter((spell) => !spell.srd);
  assert.equal(nonSrd.length, 17);
  for (const spell of nonSrd) assert.match(unsureSummary(spell), /Non-SRD: verify against the 2024 PHB/);
  for (const spell of flagged) assert.deepEqual(unsureSummary(spell).split('\n'), spell.unsure);
});

test('catalog sorting is level first, then name, without mutating the input', () => {
  const mixed = [byId('fireball'), byId('web'), byId('fog-cloud'), byId('darkness')];
  assert.deepEqual(ids(sortLibrarySpells(mixed)), ['fog-cloud', 'darkness', 'web', 'fireball']);
  assert.equal(mixed[0].id, 'fireball');
});
