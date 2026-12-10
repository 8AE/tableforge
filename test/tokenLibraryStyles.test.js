import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('../src/tokenLibrary.css');
const { shared, light, dark } = JSON.parse(read('../src/theme/tokens.json'));

test('token library styles use the shared theme tokens', () => {
  for (const [, name] of css.matchAll(/var\(--([\w-]+)/g)) {
    assert.ok(name in shared || (name in light && name in dark), `Unknown token --${name}`);
  }
  assert.doesNotMatch(css, /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|oklch)\(/i);
  for (const [, value] of css.matchAll(/(?:^|[;{])\s*(?:color|background(?:-color)?|border(?:-\w+)?-color):\s*([^;}]+)/gm)) {
    assert.match(value.trim(), /^(?:var\(--[\w-]+\)|transparent|currentColor)$/);
  }
});

test('the old token library and popup styles are gone', () => {
  const styles = read('../src/styles.css');
  assert.doesNotMatch(styles, /\.(?:token-table|popup-modal|token-library-|library-token-|library-(?:grid|empty|tabs|list)|monster-search)/);
});
