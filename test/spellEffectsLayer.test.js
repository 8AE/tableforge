import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { transformWithEsbuild } from 'vite';
import { effectGeometry } from '../src/lib/spellEffects.js';
import { makeBoard } from '../src/lib/board.js';

async function loadRenderer() {
  const url = new URL('../src/components/SpellEffectsLayer.jsx', import.meta.url);
  const { code } = await transformWithEsbuild(await readFile(url, 'utf8'), url.pathname, { loader: 'jsx' });
  const hook = registerHooks({
    load: (target, context, nextLoad) => target === url.href
      ? { shortCircuit: true, format: 'module', source: code }
      : nextLoad(target, context),
  });
  try {
    return await import(url.href);
  } finally {
    hook.deregister();
  }

}

const { EffectBody, SpellEffectsLayer, SpellEffect } = await loadRenderer();

test('dismiss snapshots cast styles before the update and clears them when restored', (t) => {
  const cast = { phase: 'cast' };
  const dismiss = { phase: 'dismiss' };
  const body = new EffectBody(dismiss);
  const properties = new Map();
  body.node.current = { style: {
    setProperty: (name, value) => properties.set(name, value),
    removeProperty: (name) => properties.delete(name),
  } };
  const computed = { opacity: '0.4', transform: 'matrix(0.8, 0, 0, 0.8, 0, 0)' };
  globalThis.getComputedStyle = () => computed;
  t.after(() => { delete globalThis.getComputedStyle; });

  const snapshot = body.getSnapshotBeforeUpdate(cast);
  Object.assign(computed, { opacity: '1', transform: 'none' });
  body.componentDidUpdate(cast, null, snapshot);
  assert.equal(properties.get('--fx-fade-from-transform'), 'matrix(0.8, 0, 0, 0.8, 0, 0)');
  assert.equal(properties.get('--fx-fade-from'), '0.4');

  body.props = cast;
  body.componentDidUpdate(dismiss, null, body.getSnapshotBeforeUpdate(dismiss));
  assert.equal(properties.size, 0);
});

test('TV markup omits a hidden occluder from both spell layers', () => {
  const board = makeBoard();
  board.lighting.walls = [{ start: { x: 6, y: 0 }, end: { x: 6, y: 14 }, freeform: true }];
  board.effects = [
    { id: 'secret-void', spellId: 'darkness', x: 6, y: 5, visibleToPlayers: false },
    { id: 'public-area', spellId: 'fireball', x: 5, y: 5, pinned: true },
    { id: 'public-cloud', spellId: 'fog-cloud', x: 8, y: 5 },
  ];
  const render = () => renderToStaticMarkup(createElement('svg', null,
    createElement(SpellEffectsLayer, { board, tile: 42, isGm: false }),
    createElement(SpellEffectsLayer, { board, tile: 42, isGm: false, opaque: true, mask: 'url(#seen)' }),
  ));
  const hidden = render();
  assert.match(hidden, /translate\(210 210\)/);
  assert.match(hidden, /class="fx fx-fog"/);
  assert.match(hidden, /mask="url\(#seen\)"[^>]+aria-hidden="true"/);
  assert.doesNotMatch(hidden, /fx-void|secret-void|aria-label=|<title/);
  const clipIds = [...hidden.matchAll(/<clipPath id="([^"]+)"/g)].map(([, id]) => id);
  assert.equal(clipIds.length, 4);
  assert.equal(new Set(clipIds).size, clipIds.length);
  board.effects[0].visibleToPlayers = true;
  const shown = render();
  assert.equal([...shown.matchAll(/class="fx fx-void"/g)].length, 1);
  assert.doesNotMatch(shown, /darkness|secret-void|fog-cloud|public-cloud/i);
});

test('only coloured heavy obscurement adds a fog wash to the TV surface', () => {
  const board = makeBoard();
  board.effects = [
    { id: 'fog', spellId: 'fog-cloud', x: 8, y: 5 },
    { id: 'poison', spellId: 'cloudkill', x: 15, y: 5 },
  ];
  const tv = renderToStaticMarkup(createElement('svg', null,
    createElement(SpellEffectsLayer, { board, tile: 42, isGm: false, opaque: true }),
  ));
  assert.equal([...tv.matchAll(/class="fx-fill"/g)].length, 2);
  assert.equal([...tv.matchAll(/class="fx-fog-wash"/g)].length, 1);
  assert.match(tv, /--fx-tint:var\(--fx-poison-tint\)/);
});

test('TV omits ended areas and opaque effects while the GM sees the spent bodies', () => {
  const board = makeBoard();
  board.effects = [
    { id: 'darkness', spellId: 'darkness', x: 6, y: 5, roundsLeft: 0 },
    { id: 'fog', spellId: 'fog-cloud', x: 8, y: 5, roundsLeft: 0 },
    { id: 'web', spellId: 'web', x: 10, y: 5, roundsLeft: 0, visibleToPlayers: true },
    { id: 'circle', spellId: 'magic-circle', x: 12, y: 5, roundsLeft: 2 },
    { id: 'spent-instant', spellId: 'fireball', x: 14, y: 5 },
  ];
  const render = (isGm, opaque = false) =>
    renderToStaticMarkup(createElement(SpellEffectsLayer, { board, tile: 42, isGm, opaque }));
  assert.equal(render(false, true), '');
  const tv = render(false);
  assert.match(tv, /translate\(504 210\)/);
  assert.doesNotMatch(tv, /translate\((252|336|420|588) 210\)/);
  const gm = render(true);
  assert.equal([...gm.matchAll(/\bis-spent\b/g)].length, 4);
  assert.match(gm, /aria-label="Darkness[^"]*ended"/);
});


test('preview markup draws the local outline and origin without loops or hatching', async () => {
  const board = makeBoard();
  const effect = { id: 'preview', spellId: 'lightning-bolt', x: 4, y: 5, angle: 30 };
  const geometry = effectGeometry(effect, board, 42);
  const markup = renderToStaticMarkup(createElement(SpellEffect, { effect, geometry, tile: 42, preview: true, isGm: true }));
  assert.match(markup, /is-preview/);
  assert.match(markup, /translate\(168 210\) rotate\(30\)/);
  assert.match(markup, /class="fx-origin"/);
  assert.match(markup, /class="fx-fill"/);
  const css = await readFile(new URL('../src/spellEffects.css', import.meta.url), 'utf8');
  assert.match(css, /\.fx\.is-preview \.fx-fill \{ fill: var\(--fx-map-fill\); fill-opacity: \.12; \}/);
  assert.match(css, /\.spell-preview-cells \{[^}]*stroke-dasharray:/);
  assert.doesNotMatch(markup, /class="fx-anim|fx-hatch|is-cast/);
});

test('build six looping effects and a new cast within the markup budget', (t) => {
  const board = makeBoard();
  board.lighting.walls = [{ start: { x: 7, y: 0 }, end: { x: 7, y: 14 }, freeform: true }];
  const tile = 42;
  const spells = ['fog-cloud', 'web', 'magic-circle', 'darkness', 'spirit-guardians', 'wall-of-force', 'fireball'];
  const effects = spells.map((spellId, i) => ({
    id: `budget-${i}`, spellId, x: 4 + i, y: 6, variant: 'alt', pinned: i < 6,
  }));
  // The board already has six effects. Include cold geometry work for the new cast.
  effects.slice(0, 6).forEach((effect) => effectGeometry(effect, board, tile));
  const start = performance.now();
  const timeline = effects.map((effect, i) => ({
    effect, geometry: effectGeometry(effect, board, tile), tile, phase: i === 6 ? 'cast' : 'loop',
  }));
  const markup = renderToStaticMarkup(createElement('svg', null,
    createElement(SpellEffectsLayer, { board, tile, isGm: true, timeline }),
  ));
  const elapsed = performance.now() - start;
  t.diagnostic(`Six loops and one cast, including new geometry: ${elapsed.toFixed(2)} ms`);
  assert.ok(elapsed < 100, `markup took ${elapsed.toFixed(2)} ms`);
  assert.equal([...markup.matchAll(/class="fx-anim\b/g)].length, 7);
  assert.equal([...markup.matchAll(/\bis-cast\b/g)].length, 1);
});
