import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { spellById } from '../src/lib/spellLibrary.js';
import { applyLoopBudget, monitorSpellFrames, observeSpellLoops, resolveSpellMotion, sampleFrame, spellMotionFor, spellPhaseAt, syncSpellTimeline } from '../src/lib/spellMotion.js';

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

test('phase and mode suppress loops and allow opaque occluders to dismiss', () => {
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
    assert.deepEqual(fog(phase, 'full', true).classes, phase === 'dismiss' ? ['is-dismiss'] : []);
  }
});

test('auto mode respects platform motion, TV cores and the session downgrade', () => {
  const tv = { reduced: false, isGm: false, cores: 4, downgraded: false };
  assert.equal(resolveSpellMotion('auto', tv), 'low-power');
  assert.equal(resolveSpellMotion('auto', { ...tv, isGm: true }), 'full');
  assert.equal(resolveSpellMotion('auto', { ...tv, cores: 8 }), 'full');
  assert.equal(resolveSpellMotion('auto', { ...tv, isGm: true, downgraded: true }), 'low-power');
  assert.equal(resolveSpellMotion('auto', { ...tv, reduced: true }), 'reduced');
});

test('Full overrides OS reduced motion for both views', () => {
  for (const isGm of [true, false]) {
    assert.equal(resolveSpellMotion('full', { isGm, reduced: true, cores: 4, downgraded: true }), 'full');
  }
});

function frameSamples(gaps) {
  let sample = sampleFrame(undefined, 0);
  return gaps.map((gap) => {
    sample = sampleFrame(sample, sample.timestamp + gap);
    return sample.downgrade;
  });
}

test('frame monitor downgrades near two seconds despite alternating fast frames', () => {
  const result = frameSamples(Array(25).fill([33, 33, 17]).flat());
  assert.equal(result[71], false); // 1992 ms
  assert.equal(result[72], true); // 2025 ms
});

test('frame monitor ignores steady fast frames, isolated spikes and short slow bursts', () => {
  assert.ok(frameSamples(Array(500).fill(16.7)).every((value) => !value));
  assert.ok(frameSamples([...Array(100).fill(16.7), 150, ...Array(100).fill(16.7)]).every((value) => !value));
  assert.ok(frameSamples(Array(66).fill(30)).every((value) => !value));
});

test('a 300 ms stall resets the window without adding slow time', () => {
  const result = frameSamples([...Array(66).fill(30), 300, ...Array(67).fill(30)]);
  assert.ok(result.slice(0, -1).every((value) => !value));
  assert.equal(result.at(-1), true);
});

test('lightning strike and repeating flicker stay within three flashes per sliding second', () => {
  const css = readFileSync(new URL('../src/spellEffects.css', import.meta.url), 'utf8');
  const opacityFrames = (name, start, duration) => {
    const body = css.match(new RegExp(`@keyframes ${name} \\{((?:[^{}]*\\{[^{}]*\\})+)\\s*\\}`))?.[1];
    assert.ok(body, name);
    const points = [...body.matchAll(/([\d.]+)%\s*\{[^{}]*?opacity:\s*([\d.]+)/g)]
      .map(([, percent, opacity]) => [start + Number(percent) * duration / 100, Number(opacity)]);
    assert.equal(points[0]?.[0], start);
    assert.equal(points.at(-1)?.[0], start + duration);
    return points;
  };
  const strike = opacityFrames('fx-cast-strike', 0, 300);
  const dips = strike.filter(([, opacity], i) => i > 0 && opacity < strike[i - 1][1]);
  assert.ok(dips.length <= 2);
  // Count each recovery at its peak, skipping the initial rise into the strike.
  const peaks = (points, dipped) => points.flatMap(([time, opacity], i) => {
    if (i === 0) return [];
    if (opacity < points[i - 1][1]) dipped = true;
    if (dipped && opacity > points[i - 1][1] && opacity >= (points[i + 1]?.[1] ?? 0)) {
      dipped = false;
      return [time];
    }
    return [];
  });
  const flashes = peaks(strike, false);
  for (let i = 0; i < 3; i++) {
    const pulses = peaks(opacityFrames('fx-flicker', 300 + 1800 * i, 1800), true);
    assert.equal(pulses.length, 2);
    flashes.push(...pulses);
  }
  // A window's count can only increase as its end crosses a flash.
  for (const time of flashes) {
    assert.ok(flashes.filter((flash) => flash >= time - 1000 && flash <= time).length <= 3, `at ${time} ms`);
  }
  assert.match(css, /\.anim-flicker \.fx-anim \{[^}]*animation-delay: var\(--fx-cast-strike\)/);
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


test('unpinning an instant after its hold fades it on the existing timeline', () => {
  const entry = {
    effect: { id: 'pinned', pinned: true },
    geometry: { spell: spellById('fireball'), spec: { shape: 'sphere' }, local: { radial: true } },
  };
  const empty = { boardId: 'board', entries: [], known: new Set(), now: 0 };
  const known = new Set(['pinned']);
  const pinned = syncSpellTimeline(empty, 'board', [entry], known, 'full', 0);
  const unpinned = { ...entry, effect: { ...entry.effect, pinned: false } };
  const early = syncSpellTimeline(pinned, 'board', [unpinned], known, 'full', 1000);
  assert.deepEqual(spellPhaseAt(early.entries[0], 1000), ['loop', 1920]);
  assert.deepEqual(spellPhaseAt(pinned.entries[0], 3000), ['loop']);
  const late = syncSpellTimeline(pinned, 'board', [unpinned], known, 'full', 3000);
  assert.deepEqual(spellPhaseAt(late.entries[0], 3000), ['fade', 3320]);
  assert.deepEqual(spellPhaseAt(late.entries[0], 3320), ['spent']);
  const repinned = syncSpellTimeline(late, 'board', [entry], known, 'full', 3100);
  assert.deepEqual(spellPhaseAt(repinned.entries[0], 3100), ['loop']);
  const loaded = syncSpellTimeline(empty, 'other', [entry], known, 'full', 0);
  const unpinnedLoaded = syncSpellTimeline(loaded, 'other', [unpinned], known, 'full', 3000);
  assert.deepEqual(spellPhaseAt(unpinnedLoaded.entries[0], 3000), ['fade', 3320]);
});

test('brief clusters of slow frames do not cause a session downgrade', () => {
  const fast = Array(150).fill(1000 / 60);
  for (const [count, gap] of [[3, 240], [10, 100], [20, 50], [30, 40]]) {
    assert.ok(frameSamples([...fast, ...Array(count).fill(gap), ...fast]).every((value) => !value),
      `${count} frames at ${gap} ms`);
  }
});

test('timeline refreshes inspector display fields while retaining geometry and cast timing', () => {
  const spell = spellById('magic-circle');
  const geometry = { spell, spec: spell.area, local: { radial: true } };
  const effect = { id: 'circle', spellId: spell.id, visibleToPlayers: true };
  const known = new Set([effect.id]);
  const previous = { boardId: 'board', entries: [{ effect, geometry, castEnd: 500 }], known, now: 0 };
  for (const patch of [{ family: 'cold' }, { visibleToPlayers: false }, { roundsLeft: 0 }]) {
    const changed = { ...effect, ...patch };
    const next = syncSpellTimeline(previous, 'board', [{ effect: changed, geometry }], known, 'full', 30);
    assert.equal(next.entries[0].effect, changed);
    assert.equal(next.entries[0].geometry, geometry);
    assert.equal(next.entries[0].castEnd, 500);
  }
});

test('TV expiration dismisses its last active snapshot once and reactivating cancels the fade', () => {
  const effect = { id: 'darkness', roundsLeft: 1 };
  const geometry = { spell: spellById('darkness'), spec: { shape: 'sphere' }, local: { radial: true } };
  const entry = { effect, geometry };
  const known = new Set([effect.id]);
  const initial = { boardId: 'board', entries: [entry], known, now: 0 };
  const ended = syncSpellTimeline(initial, 'board', [], known, 'full', 50, known);
  assert.equal(ended.entries.length, 1);
  assert.equal(ended.entries[0].effect.roundsLeft, 1);
  assert.deepEqual(spellPhaseAt(ended.entries[0], 50), ['dismiss', 370]);
  const stillEnding = syncSpellTimeline(ended, 'board', [], known, 'full', 100, known);
  assert.deepEqual(spellPhaseAt(stillEnding.entries[0], 100), ['dismiss', 370]);
  assert.deepEqual(spellPhaseAt(stillEnding.entries[0], 370), ['dismiss', 370]);
  const restored = syncSpellTimeline(ended, 'board', [entry], known, 'full', 100);
  assert.equal(restored.entries.length, 1);
  assert.deepEqual(spellPhaseAt(restored.entries[0], 100), ['loop']);
  assert.equal(syncSpellTimeline(ended, 'board', [], known, 'full', 100).entries.length, 0);
});

test('the newest eight of twelve looping effects keep their loop budget', () => {
  const entries = Array.from({ length: 12 }, (_, id) => ({ id, motion: { loop: 'drift' } }));
  const result = applyLoopBudget([...entries, { id: 'spent', motion: { loop: null } }]);
  assert.deepEqual(result.filter(({ frozen }) => frozen).map(({ id }) => id), [0, 1, 2, 3]);
  assert.deepEqual(result.filter(({ frozen, motion }) => motion.loop && !frozen).map(({ id }) => id),
    [4, 5, 6, 7, 8, 9, 10, 11]);
});

test('world-space probes pause off-screen loops and resume them on reentry', () => {
  const west = {};
  const east = {};
  const observed = [];
  let paused = new Set(['removed']);
  let update;
  let disconnected = false;
  class FakeObserver {
    constructor(callback) { update = callback; }
    observe(node) { observed.push(node); }
    disconnect() { disconnected = true; }
  }
  const stop = observeSpellLoops(new Map([[west, 'west'], [east, 'east']]),
    (reducer) => { paused = reducer(paused); }, FakeObserver);
  assert.deepEqual(observed, [west, east]);
  assert.equal(paused.size, 0);
  update([{ target: west, isIntersecting: false }, { target: east, isIntersecting: true }]);
  assert.deepEqual([...paused], ['west']);
  update([{ target: west, isIntersecting: true }]);
  assert.equal(paused.size, 0);
  stop();
  update([{ target: west, isIntersecting: false }]);
  assert.equal(disconnected, true);
  assert.equal(paused.size, 0);
});

test('auto frame loop switches to Low power once after two slow seconds', () => {
  let next;
  let time = 0;
  let mode = 'full';
  let switches = 0;
  const tick = (delta) => {
    const callback = next;
    next = undefined;
    callback?.(time += delta);
  };
  const stop = monitorSpellFrames(() => {
    switches++;
    mode = resolveSpellMotion('auto', { isGm: true, downgraded: true });
  }, (callback) => { next = callback; return 1; }, () => { next = undefined; });
  tick(0);
  tick(130);
  for (let i = 0; i < 130; i++) tick(16);
  assert.equal(mode, 'full');
  tick(300); // Start a fresh measurement window before the sustained slowdown.
  for (let i = 0; i < 66; i++) tick(30);
  assert.equal(switches, 0);
  tick(30);
  assert.equal(mode, 'low-power');
  assert.equal(next, undefined);
  tick(30);
  assert.equal(switches, 1);
  stop();
});
