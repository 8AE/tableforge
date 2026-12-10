import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('../src/boardSetup.css');
const { shared, light, dark } = JSON.parse(read('../src/theme/tokens.json'));

test('board setup styles use only the shared theme tokens', () => {
  for (const [, name] of css.matchAll(/var\(--([\w-]+)/g)) {
    assert.ok(name in shared || (name in light && name in dark), `Unknown token --${name}`);
  }
  assert.doesNotMatch(css, /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|oklch)\(/i);
  for (const [, value] of css.matchAll(/(?:^|[;{])\s*(?:color|background(?:-color)?|border(?:-\w+)?-color|box-shadow|outline):\s*([^;}]+)/gm)) {
    assert.match(value.trim(), /(?:^|\s)(?:var\(--[\w-]+\)|transparent|currentColor|none)$/);
  }
});

test('the old board setup styles are gone', () => {
  const styles = read('../src/styles.css');
  assert.doesNotMatch(styles, /\.(?:grid-settings|lighting-source)\b/);
  assert.doesNotMatch(read('../src/inspector.css'), /\.asset-picker summary\.btn/);
});
