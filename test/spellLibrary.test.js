import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import test from 'node:test';
import { areaSpec, cellsCovered, outline, snapOrigin } from '../src/lib/spellGeometry.js';
import { spellById, spells, SPELL_ATTRIBUTION } from '../src/lib/spellLibrary.js';

test('spell data preserves the library totals, attribution, and unsure IDs', () => {
  assert.equal(spells.length, 105);
  assert.equal(new Set(spells.map(({ id }) => id)).size, 105);
  const shapeCounts = {};
  for (const spell of spells) {
    const { shape } = spell.area;
    shapeCounts[shape] = (shapeCounts[shape] ?? 0) + 1;
    assert.equal(spellById(spell.id), spell);
  }
  assert.deepEqual(shapeCounts, { sphere: 34, emanation: 26, cube: 15, cylinder: 11, wall: 9, cone: 7, line: 3 });
  assert.equal(spells.filter(({ srd }) => srd === false).length, 17);
  assert.deepEqual(spells.filter(({ unsure }) => unsure.length > 0).map(({ id }) => id), [
    'cloud-of-daggers', 'conjure-barrage', 'conjure-celestial', 'conjure-elemental',
    'conjure-volley', 'hail-of-thorns', 'holy-aura', 'hunger-of-hadar',
    'jallarzi-s-storm-of-radiance', 'lightning-arrow', 'tsunami', 'wall-of-ice',
  ]);
  assert.match(SPELL_ATTRIBUTION, /Wizards of the Coast LLC.*Creative Commons Attribution 4\.0/);
  assert.equal(spellById('missing-spell'), undefined);
});

test('magical darkness and daylight rules survive the data import', () => {
  assert.equal(spellById('darkness').magicalDarkness, true);
  const hunger = spellById('hunger-of-hadar');
  assert.equal(hunger.magicalDarkness, true);
  assert.ok(hunger.dispelledBy.some(({ source, maxLevel }) => source === 'daylight' && maxLevel === 3));
});

const S = 70;

function placement(spec) {
  return snapOrigin(spec, { x: 0, y: 0 }, S);
}

test('every main and alternate area has an outline and covers cells', () => {
  for (const spell of spells) {
    for (const variant of spell.area.alt ? ['main', 'alt'] : ['main']) {
      const spec = areaSpec(spell, { variant });
      const label = `${spell.id} (${variant})`;
      const { pts, bbox } = outline(spec, S);
      assert.ok(pts.length >= 3 && pts.flat().every(Number.isFinite), label);
      assert.ok(bbox.every(Number.isFinite), label);
      assert.ok(cellsCovered(spec, placement(spec), 0, S).length > 0, label);
    }
  }
});

test('coverage stays within budget for all main spell areas', (t) => {
  const templates = spells.map((spell) => {
    const spec = areaSpec(spell);
    return { id: spell.id, spec, origin: placement(spec) };
  });
  const run = () => templates.map(({ spec, origin }) => cellsCovered(spec, origin, 0, S).length);
  run(); // Warm up before sampling. Use the fastest of three runs to tolerate brief CI contention.
  const samples = [];
  let counts;
  for (let i = 0; i < 3; i++) {
    const start = performance.now();
    counts = run();
    samples.push(performance.now() - start);
  }
  const totalMs = Math.min(...samples);
  const largest = templates[counts.indexOf(Math.max(...counts))];
  const start = performance.now();
  const count = cellsCovered(largest.spec, largest.origin, 0, S).length;
  const largestMs = performance.now() - start;
  t.diagnostic(`All ${templates.length} areas: ${totalMs.toFixed(2)} ms (best of 3)`);
  t.diagnostic(`Largest area, ${largest.id} (${count} cells): ${largestMs.toFixed(2)} ms`);
  assert.ok(totalMs < 200, `Coverage took ${totalMs.toFixed(2)} ms`);
});
