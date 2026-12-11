import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
  const note = 'Non-SRD: verify against the 2024 PHB';
  const nonSrdIds = [
    'arms-of-hadar', 'aura-of-purity', 'aura-of-vitality', 'circle-of-power',
    'cloud-of-daggers', 'conjure-barrage', 'conjure-volley', 'crusader-s-mantle',
    'destructive-wave', 'hail-of-thorns', 'hunger-of-hadar', 'jallarzi-s-storm-of-radiance',
    'lightning-arrow', 'synaptic-static', 'thunderclap', 'word-of-radiance',
    'yolande-s-regal-presence',
  ];
  const unsureIds = [
    'arms-of-hadar', 'aura-of-purity', 'aura-of-vitality', 'circle-of-power',
    'cloud-of-daggers', 'conjure-barrage', 'conjure-celestial', 'conjure-elemental',
    'conjure-volley', 'crusader-s-mantle', 'destructive-wave', 'hail-of-thorns',
    'holy-aura', 'hunger-of-hadar', 'jallarzi-s-storm-of-radiance', 'lightning-arrow',
    'synaptic-static', 'thunderclap', 'tsunami', 'wall-of-ice',
    'word-of-radiance', 'yolande-s-regal-presence',
  ];
  const existingDoubts = {
    "cloud-of-daggers": ["The 2024 move option (teleport the Cube) is from memory; confirm in the book."],
    "conjure-barrage": ["2024 damage type believed to be Force (was weapon damage in 2014)."],
    "conjure-celestial": ["Bright Light fills the Cylinder; whether it also sheds Dim Light beyond is not stated, so none is assumed."],
    "conjure-elemental": ["Whether the spirit can be moved is not covered in the excerpt reviewed; treated as fixed."],
    "conjure-volley": ["2024 damage type believed to be Force; size kept from 2014 (40-ft radius, 20 ft high)."],
    "hail-of-thorns": ["2024 version is an instant rider on a weapon hit; area is the target plus 5 ft."],
    "holy-aura": ["Dim light around affected creatures is from older editions; not confirmed for 2024."],
    "hunger-of-hadar": ["Difficult Terrain carried over from 2014; confirm the 2024 text keeps it."],
    "jallarzi-s-storm-of-radiance": ["Exact light it sheds; creatures inside are Blinded and Deafened. Not modelled as blocking sight."],
    "lightning-arrow": ["Burst radius around the target: 10 ft, as in 2014."],
    "tsunami": ["Whether a 300-ft-high wall of water blocks sight is not stated; not treated as an occluder."],
    "wall-of-ice": ["Whether the ice blocks sight is not stated in 2024 text reviewed; default treats it as blocking movement but not sight (GM toggle)."],
  };
  assert.deepEqual(spells.filter(({ srd }) => srd === false).map(({ id }) => id), nonSrdIds);
  assert.deepEqual(spells.filter(({ unsure }) => unsure.includes(note)).map(({ id }) => id), nonSrdIds);
  assert.deepEqual(spells.filter(({ unsure }) => unsure.length > 0).map(({ id }) => id), unsureIds);
  for (const { id, srd, unsure } of spells) {
    const existing = existingDoubts[id] ?? [];
    assert.deepEqual(unsure, srd ? existing : [...existing, note], id);
  }
  assert.match(SPELL_ATTRIBUTION, /Wizards of the Coast LLC.*Creative Commons Attribution 4\.0/);
  assert.equal(spellById('missing-spell'), undefined);
});

test('magical darkness and daylight rules survive the data import', () => {
  assert.equal(spellById('darkness').magicalDarkness, true);
  const hunger = spellById('hunger-of-hadar');
  assert.equal(hunger.magicalDarkness, true);
  assert.ok(hunger.dispelledBy.some(({ source, maxLevel }) => source === 'daylight' && maxLevel === 3));
});

test('only the three dome and globe alternates carry the enclosure flag', () => {
  const flagged = [];
  for (const { id, area } of spells) {
    assert.equal(Object.hasOwn(area, 'enclosesInterior'), false, id);
    if (area.alt && Object.hasOwn(area.alt, 'enclosesInterior')) {
      assert.equal(area.alt.shape, 'wall_ring', id);
      assert.equal(area.alt.enclosesInterior, true, id);
      flagged.push(id);
    }
  }
  assert.deepEqual(flagged.sort(), ['prismatic-wall', 'wall-of-force', 'wall-of-ice']);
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

test('the app catalog matches the source library with only the approved app additions', (t) => {
  let source;
  try {
    source = JSON.parse(readFileSync('/workspace/tableforge-spell-library/spells.json', 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    t.skip('The source spell library checkout is absent');
    return;
  }
  const app = JSON.parse(readFileSync(new URL('../src/data/spells.json', import.meta.url), 'utf8'));
  const topic = 'Ward and detection spells shown to players';
  assert.equal(source.meta.decisions.some((entry) => entry.topic === topic), false);
  const [appRuling] = app.meta.decisions.filter((entry) => entry.topic === topic);
  assert.deepEqual(appRuling, {
    topic,
    decision: 'Detection and ward spells are hidden from players by default. Exceptions: Magic Circle is visible. Antimagic Field and Zone of Truth stay hidden. A per-effect toggle overrides both ways.',
    by: 'Ahmad / figma bro',
    date: '2026-12-10',
  });
  assert.equal(app.meta.decisions.filter((entry) => entry.topic === topic).length, 1);
  app.meta.decisions = app.meta.decisions.filter((entry) => entry.topic !== topic);
  const enclosed = new Set(['prismatic-wall', 'wall-of-force', 'wall-of-ice']);
  const note = 'Non-SRD: verify against the 2024 PHB';
  for (const entry of source.spells) {
    if (enclosed.has(entry.id)) {
      assert.equal(Object.hasOwn(entry.area.alt, 'enclosesInterior'), false, entry.id);
      entry.area.alt.enclosesInterior = true;
    }
    if (entry.srd === false) {
      assert.ok(!entry.unsure.includes(note), entry.id);
      entry.unsure.push(note);
    }
  }
  assert.deepEqual(app, source);
});
