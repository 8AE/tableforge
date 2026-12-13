import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('../src/playerView.css');
const styles = read('../src/styles.css');
const { shared, light, dark } = JSON.parse(read('../src/theme/tokens.json'));
// Board-local variables the canvas or the overlay mapping sets.
const local = /^(?:ov-[\w-]+|zoom|token-size|tile|authored-grid-(?:color|width)|lighting-darkness|tv-text|tv-u|tv-chip-bg)$/;
const start = styles.indexOf('/* Player view (the table TV).');
const mapping = styles.slice(start, styles.indexOf('.board-gm .square-grid-lines', start));

function assertTokensOnly(source, label) {
  for (const [, name] of source.matchAll(/var\(--([\w-]+)/g)) {
    assert.ok(local.test(name) || name in shared || (name in light && name in dark), label + ': unknown token --' + name);
  }
  assert.doesNotMatch(source, /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|oklch)\(/i, label + ' has a colour literal');
}

test('player view styles and the player overlay mapping use only theme tokens', () => {
  assert.ok(start > 0, 'player mapping block is present');
  assertTokensOnly(css, 'playerView.css');
  assertTokensOnly(mapping, 'player mapping');
  for (const [, value] of css.matchAll(/(?:^|[;{])\s*(?:color|background(?:-color)?|border(?:-\w+)?-color|box-shadow|outline|stroke|fill):\s*([^;}]+)/gm)) {
    assert.match(value.trim(), /^(?:var\(--[\w-]+\)|transparent|currentColor|none|color-mix\(in srgb, var\(--[\w-]+\) \d+%, transparent\))$/, value);
  }
});

test('player wall styles are gone and doors stay 6px thick at any zoom', () => {
  assert.doesNotMatch(css + styles, /\.player-(?:walls|wall-line|wall-halo)\b/);
  assert.doesNotMatch(mapping, /--ov-wall(?:-halo(?:-w|-op)?|-cap)?:/);
  assert.match(mapping, /--ov-wall-w: 6px;/);
  assert.match(css, /\.board-player \.door-icon \{\s*--ov-door-thickness: calc\(var\(--ov-wall-w\) \/ var\(--zoom, 1\)\);/);
  assert.match(css, /\.board-player \.door-icon rect \{\s*height: var\(--ov-door-thickness\);/);
  assert.match(mapping, /--ov-grid: color-mix\(in srgb, var\(--authored-grid-color, var\(--ink\)\) 25%, transparent\)/);
});

test('the old player chrome is gone', () => {
  assert.doesNotMatch(styles, /top-hover-zone|fullscreen-active|--grid-rgb|--ov-grid-base|\.player-vision-picker/);
  assert.doesNotMatch(read('../src/components/PlayerViewer.jsx'), /top-hover-zone/);
});
