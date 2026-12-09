import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('../src/components.css');
const { shared, light, dark } = JSON.parse(read('../src/theme/tokens.json'));

test('component colors use theme tokens', () => {
  const local = new Set(['slider-fill']); // Per-input percentage supplied by Slider.
  for (const [, name] of css.matchAll(/var\(--([\w-]+)/g)) {
    assert.ok(local.has(name) || name in shared || (name in light && name in dark), `Unknown token --${name}`);
  }
  assert.doesNotMatch(css, /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|oklch)\(/i);
  for (const [, color] of css.matchAll(/(?:^|[;{])\s*(?:color|background-color|border(?:-\w+)?-color):\s*([^;}]+)/gm)) {
    assert.match(color.trim(), /^(?:var\(--[\w-]+\)|transparent|currentColor)$/);
  }
});

test('interactive component styles cover hover, focus and disabled states', () => {
  const selectors = [...css.matchAll(/([^{}]+)\{[^{}]*\}/g)].map(([, selector]) => selector);
  for (const control of ['.btn', '.chip', '.tab', '.segment', '.field', '.checkbox', '.toggle', '.slider']) {
    for (const state of [':hover', ':focus-visible', ':disabled']) {
      assert.ok(selectors.some((selector) => selector.includes(control) && selector.includes(state)), `${control} needs ${state} styling`);
    }
  }
});
