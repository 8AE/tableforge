import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
const tokens = JSON.parse(readFileSync(new URL('../src/theme/tokens.json', import.meta.url), 'utf8'));
const overlays = css.split('/* Board overlays */')[1];
const playerMapping = '.board.board-player';

function block(selector) {
  const rule = overlays.split(`${selector} {`)[1];
  assert.ok(rule, `Missing CSS rule for ${selector}`);
  return rule.split('}')[0].trim();
}

test('GM overlays map to shipped theme tokens and use the specified wall and fog styles', () => {
  const gm = block('.board.board-gm');
  const names = ['floor', 'grid', 'wall', 'door', 'fog', 'fog-op', 'light-ring', 'light-bright', 'sel', 'tok-inner', 'tok-outer'];
  for (const name of names) {
    assert.ok(gm.includes(`--ov-${name}: var(--${name});`), name);
    assert.ok(tokens.light[name] && tokens.dark[name] || tokens.shared[name], name);
  }

  assert.equal(block('.board-shell-gm').includes('--ov-rock: var(--rock);'), true);
  assert.match(gm, /--ov-wall-w: 4px;/);
  assert.match(gm, /--ov-grid-w: 1px;/);
  assert.match(gm, /--ov-wall-cap: square;/);
  assert.match(block('.board .lighting-darkness'), /fill: var\(--ov-fog\);\s+opacity: var\(--ov-fog-op\);/);
  assert.match(block('.board-gm .map-token:not(.hex50-token).selected'), /outline: 1\.5px dashed var\(--ov-sel\);/);
});

test('GM map chrome and overlay CSS has no literal palette colors', () => {
  const gmCss = overlays.replace(`${playerMapping} {${overlays.split(`${playerMapping} {`)[1].split('}')[0]}}`, '');
  assert.doesNotMatch(gmCss, /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|lab)\s*\(/i);
  const themeNames = new Set(Object.values(tokens).flatMap(Object.keys));
  const localNames = new Set([...gmCss.matchAll(/--([\w-]+)\s*:/g)].map((match) => match[1]));
  for (const [, name] of gmCss.matchAll(/var\(--([\w-]+)/g)) {
    assert.ok(themeNames.has(name) || localNames.has(name) || ['authored-grid-color', 'authored-grid-width', 'zoom'].includes(name), name);
  }
  for (const [, value] of gmCss.matchAll(/(?:^|[;{]\s*)\s*(?:fill|stroke|color|background|border-color):\s*([^;{}]+)/gm)) {
    assert.match(value.trim(), /^(?:var\(|none$|transparent$|inherit$)/);
  }
});
