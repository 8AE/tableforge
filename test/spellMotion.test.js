import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { spellById } from '../src/lib/spellLibrary.js';
import { resolveSpellMotion, sampleFrame, spellMotionFor, spellPhaseAt, syncSpellTimeline } from '../src/lib/spellMotion.js';

const families = [
  ['fire', 'ripple-out', 1.6], ['cold', 'edge-shimmer', 2.4], ['lightning', 'flicker', 1.8],
  ['thunder', 'shockwave', 1.1], ['acid', 'seep', 2.8], ['poison', 'drift', 7],
  ['necrotic', 'ripple-in', 2.2], ['radiant', 'glow', 2.2], ['force', 'edge-breathe', 3],
  ['psychic', 'orbit', 14], ['physical', 'hatch-slide', 1.4], ['control', 'hatch-pulse', 3.2],
  ['healing', 'breathe', 3], ['ward', 'orbit-slow', 36], ['darkness', 'void-drift', 7], ['obscure', 'drift', 7],
];

test('every family resolves its fallback loop and polygon orbit becomes phase', () => {
  for (const [family, loop] of families) {
    const spell = { effect: { family }, duration: { kind: 'rounds' } };
    assert.equal(spellMotionFor({}, spell, { shape: 'sphere' }, true, 'loop', 'full').loop, loop);
    assert.equal(spellMotionFor({}, spell, { shape: 'cube' }, false, 'loop', 'full').loop,
      loop.startsWith('orbit') ? 'phase' : loop);
  }
  const spell = { effect: { family: 'fire', animation: 'glow' }, duration: { kind: 'rounds' } };
  assert.equal(spellMotionFor({}, spell, { shape: 'sphere' }, true, 'loop', 'full').loop, 'glow');
  assert.equal(spellMotionFor({}, { ...spell, magicalDarkness: true }, { shape: 'sphere' }, true, 'loop', 'full').loop, 'void-drift');
});

test('cast classes and timings follow shape and family precedence', () => {
  for (const [id, shape, variant, ms] of [
    ['fireball', 'sphere', '', 420], ['fog-cloud', 'sphere', 'cast-spread', 600],
    ['cone-of-cold', 'cone', 'cast-sweep', 420], ['lightning-bolt', 'line', 'cast-strike', 300],
    ['wall-of-fire', 'wall', 'cast-wall', 420], ['fireball', 'line', 'cast-sweep', 420],
    ['fireball', 'cube', '', 420], ['fireball', 'cylinder', '', 420], ['fireball', 'emanation', '', 420],
  ]) {
    const result = spellMotionFor({}, spellById(id), { shape }, shape === 'sphere', 'cast', 'full');
    assert.equal(result.castMs, ms, id);
    assert.deepEqual(result.classes.filter((name) => name.startsWith('cast-')), variant ? [variant] : []);
    assert.ok(result.classes.includes('is-cast'));
  }
});

test('phase and mode suppress loops and keep opaque occluders static', () => {
  const circle = { shape: 'sphere' };
  const fireball = (phase, mode, effect = {}) => spellMotionFor(effect, spellById('fireball'), circle, true, phase, mode);
  assert.deepEqual(fireball('preview', 'full').classes, ['is-preview', 'is-instant']);
  assert.equal(fireball('dismiss', 'full').loop, null);
  assert.ok(fireball('spent', 'full').classes.includes('is-spent'));
  assert.equal(fireball('fade', 'full').loop, null);
  assert.equal(fireball('cast', 'low-power').castMs, 200);
  assert.equal(fireball('cast', 'low-power').loop, null);
  assert.equal(fireball('cast', 'reduced').castMs, 150);
  assert.equal(fireball('loop', 'reduced').loop, null);
  assert.equal(fireball('loop', 'reduced', { pinned: true }).loop, null);
  assert.equal(spellMotionFor({}, spellById('magic-circle'), circle, true, 'loop', 'reduced').loop, 'slow-pulse');
  const fog = (phase, mode, opaque) => spellMotionFor({}, spellById('fog-cloud'), circle, true, phase, mode, opaque);
  assert.equal(fog('loop', 'reduced', false).loop, null);
  assert.equal(fog('cast', 'full', false).loop, 'drift');
  for (const phase of ['cast', 'loop', 'dismiss', 'fade', 'spent']) {
    assert.deepEqual(fog(phase, 'full', true).classes, []);
  }
});

test('auto mode respects platform motion, TV cores and the session downgrade', () => {
  const tv = { reduced: false, isGm: false, cores: 4, downgraded: false };
  assert.equal(resolveSpellMotion('auto', tv), 'low-power');
  assert.equal(resolveSpellMotion('auto', { ...tv, isGm: true }), 'full');
  assert.equal(resolveSpellMotion('auto', { ...tv, cores: 8 }), 'full');
  assert.equal(resolveSpellMotion('auto', { ...tv, isGm: true, downgraded: true }), 'low-power');
  assert.equal(resolveSpellMotion('auto', { ...tv, reduced: true }), 'reduced');
  assert.equal(resolveSpellMotion('full', { ...tv, reduced: true, downgraded: true }), 'full');
});

test('frame monitor downgrades on two continuous seconds of slow frames', () => {
  const frames = (gaps) => gaps.reduce((sample, gap) => sampleFrame(sample, sample.timestamp + gap), sampleFrame(undefined, 0));
  assert.equal(frames(Array(66).fill(30)).downgrade, false);
  assert.equal(frames(Array(67).fill(30)).downgrade, true);
  assert.equal(frames(Array(160).fill(16)).downgrade, false);
  assert.equal(frames(Array(90).fill([30, 30, 16]).flat()).downgrade, false);
  assert.equal(frames([...Array(66).fill(30), 3000, 30]).slowMs, 30);
});

test('spell CSS animates only opacity and transforms on the two effect layers', () => {
  const css = readFileSync(new URL('../src/spellEffects.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const keyframes = [...css.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})+)\s*\}/g)];
  assert.equal(keyframes.length, [...css.matchAll(/@keyframes\b/g)].length);
  assert.ok(keyframes.length >= 20);
  for (const [, name, body] of keyframes) {
    for (const [, property] of body.matchAll(/([\w-]+)\s*:/g)) {
      assert.ok(['opacity', 'transform'].includes(property), `${name} animates ${property}`);
    }
  }
  const rules = css.replace(/@keyframes\s+[\w-]+\s*\{(?:[^{}]*\{[^{}]*\})+\s*\}/g, '');
  for (const [, selector, declarations] of rules.matchAll(/([^{}]+)\{([^{}]+)\}/g)) {
    if (!/\banimation(?:-[\w-]+)?\s*:/.test(declarations)) continue;
    for (const part of selector.trim().split(',')) {
      assert.match(part.trim(), /\.(?:fx-body|fx-anim)(?::not\(\.fx-pulse-fill\))?$|\.fx-pulse-fill$/);
      assert.ok(!/\banimation\s*:[^;]*,/.test(declarations), `multiple animations on ${part}`);
    }
  }
  for (const [, loop, seconds] of [...families, ['', 'phase', 3]]) {
    const selector = new RegExp(`\\.anim-${loop} \\.fx-anim[^{}]*\\{([^{}]+)\\}`);
    assert.match(css.match(selector)?.[1] ?? '', new RegExp(`animation-duration:\\s*${seconds}s\\b`), loop);
  }
});


test('timeline distinguishes loaded, added, hidden, removed and pinned effects', () => {
  const entries = ['loaded', 'added', 'pinned'].map((id) => ({
    effect: { id, pinned: id === 'pinned' },
    geometry: { spell: spellById('fireball'), spec: { shape: 'sphere' }, local: { radial: true } },
  }));
  const ids = new Set(entries.map(({ effect }) => effect.id));
  const initial = syncSpellTimeline({ boardId: 'old' }, 'board', entries.slice(0, 1), new Set(['loaded']), 'full', 0);
  const timeline = syncSpellTimeline(initial, 'board', entries, ids, 'full', 100);
  const [loaded, added, pinned] = timeline.entries;
  assert.deepEqual(spellPhaseAt(loaded, 100), ['spent']);
  assert.deepEqual(spellPhaseAt(added, 100), ['cast', 520]);
  assert.deepEqual(spellPhaseAt(added, 520), ['loop', 2020]);
  assert.deepEqual(spellPhaseAt(added, 2020), ['fade', 2340]);
  assert.deepEqual(spellPhaseAt(added, 2340), ['spent']);
  assert.deepEqual(spellPhaseAt(pinned, 2340), ['loop']);

  // The effect remains in the board's IDs when it is hidden from this client.
  const hidden = syncSpellTimeline(timeline, 'board', [entries[0], entries[2]], ids, 'full', 600);
  assert.equal(hidden.entries.length, 2);
  const removed = syncSpellTimeline(timeline, 'board', [entries[0], entries[2]], new Set(['loaded', 'pinned']), 'full', 600);
  assert.deepEqual(spellPhaseAt(removed.entries[2], 600), ['dismiss', 920]);
  assert.strictEqual(removed.entries[2].geometry, added.geometry);
  assert.equal(syncSpellTimeline(removed, 'board', [], new Set(), 'full', 921).entries.length, 2);
  const switched = syncSpellTimeline(removed, 'other', entries, ids, 'full', 700);
  assert.deepEqual(spellPhaseAt(switched.entries[1], 700), ['spent']);
});
