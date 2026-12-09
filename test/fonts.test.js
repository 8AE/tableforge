import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import test from 'node:test';

const stylesheet = new URL('../src/theme/fonts.css', import.meta.url);
const fontDirectory = new URL('./fonts/', stylesheet);
const css = readFileSync(stylesheet, 'utf8');

test('font URLs resolve locally and reference every bundled WOFF2 file', () => {
  assert.doesNotMatch(css, /https?:/i);

  const references = new Set();
  for (const [, path] of css.matchAll(/url\(\s*['"]?([^\s'")]+)['"]?\s*\)/gi)) {
    assert.match(path, /^\.\/fonts\/[^/]+\.woff2$/);
    assert.ok(statSync(new URL(path, stylesheet)).isFile(), path);
    references.add(path.slice('./fonts/'.length));
  }

  const files = readdirSync(fontDirectory).filter((name) => name.endsWith('.woff2'));
  assert.deepEqual(references, new Set(files));
});

test('bundled font families declare the required weights', () => {
  const weights = new Map();
  for (const [, rule] of css.matchAll(/@font-face\s*\{([^}]+)\}/g)) {
    const family = rule.match(/font-family:\s*['"]([^'"]+)['"];/)?.[1];
    const weight = rule.match(/font-weight:\s*(\d+);/)?.[1];
    assert.ok(family && weight, rule);
    if (!weights.has(family)) weights.set(family, new Set());
    weights.get(family).add(Number(weight));
  }

  assert.deepEqual(weights, new Map([
    ['Inter', new Set([400, 500, 600, 700])],
    ['Geist Mono', new Set([400, 500])],
  ]));
});

test('both OFL licenses exist in the source directory Vite copies from', () => {
  for (const filename of ['Inter-OFL.txt', 'GeistMono-OFL.txt']) {
    const license = readFileSync(new URL(filename, fontDirectory), 'utf8');
    assert.match(license, /SIL Open Font License/, filename);
  }
});
