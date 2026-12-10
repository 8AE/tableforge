import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { transformWithEsbuild } from 'vite';
import { makeBoard } from '../src/lib/board.js';

test('TV markup omits a hidden occluder from both spell layers', async () => {
  const url = new URL('../src/components/SpellEffectsLayer.jsx', import.meta.url);
  const { code } = await transformWithEsbuild(await readFile(url, 'utf8'), url.pathname, { loader: 'jsx' });
  const hook = registerHooks({
    load: (target, context, nextLoad) => target === url.href
      ? { shortCircuit: true, format: 'module', source: code }
      : nextLoad(target, context),
  });
  let SpellEffectsLayer;
  try {
    ({ SpellEffectsLayer } = await import(url.href));
  } finally {
    hook.deregister();
  }

  const board = makeBoard();
  board.lighting.walls = [{ start: { x: 6, y: 0 }, end: { x: 6, y: 14 }, freeform: true }];
  board.effects = [
    { id: 'secret-void', spellId: 'darkness', x: 6, y: 5, visibleToPlayers: false },
    { id: 'public-area', spellId: 'fireball', x: 5, y: 5 },
    { id: 'public-cloud', spellId: 'fog-cloud', x: 8, y: 5 },
  ];
  const render = () => renderToStaticMarkup(createElement('svg', null,
    createElement(SpellEffectsLayer, { board, tile: 42, isGm: false }),
    createElement(SpellEffectsLayer, { board, tile: 42, isGm: false, opaque: true, mask: 'url(#seen)' }),
  ));
  const hidden = render();
  assert.match(hidden, /class="fx"/);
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
