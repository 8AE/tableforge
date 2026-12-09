import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('vendored CSS and JSON define identical tokens in the three spec scopes', () => {
  const css = readFileSync(new URL('../src/theme/tokens.css', import.meta.url), 'utf8');
  const json = JSON.parse(readFileSync(new URL('../src/theme/tokens.json', import.meta.url), 'utf8'));
  const scopes = { ':root': 'shared', 'body.light': 'light', 'body.dark': 'dark' };
  const parsed = {};

  for (const [, selector, block] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const scope = scopes[selector.trim()];
    assert.ok(scope, `Unexpected selector ${selector.trim()}`);
    assert.ok(!Object.hasOwn(parsed, scope), `Duplicate scope ${scope}`);
    const tokens = {};
    for (const [, key, value] of block.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) {
      assert.ok(!Object.hasOwn(tokens, key), `Duplicate token ${key} in ${scope}`);
      tokens[key] = value.trim();
    }
    parsed[scope] = tokens;
  }

  assert.deepEqual(Object.keys(parsed).sort(), Object.values(scopes).sort());
  // The spec also carries typography and icon metadata outside the CSS scopes.
  const { type, icons, ...cssTokens } = json;
  assert.equal(typeof type?.family, 'string');
  assert.equal(typeof icons, 'string');
  assert.deepEqual(parsed, cssTokens);
});
