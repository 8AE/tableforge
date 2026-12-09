import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('../src/components.css');
const rules = new Map();
for (const [, selector, declarations] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
  const key = selector.trim();
  rules.set(key, (rules.get(key) ?? '') + declarations);
}
const { shared, light, dark } = JSON.parse(read('../src/theme/tokens.json'));

test('component colors use theme tokens', () => {
  const local = new Set(['slider-fill', 'slider-stop', 'slider-thumb-radius']);
  for (const [, name] of css.matchAll(/var\(--([\w-]+)/g)) {
    assert.ok(local.has(name) || name in shared || (name in light && name in dark), `Unknown token --${name}`);
  }
  assert.doesNotMatch(css, /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|oklch)\(/i);
  for (const [, color] of css.matchAll(/(?:^|[;{])\s*(?:color|background-color|border(?:-\w+)?-color):\s*([^;}]+)/gm)) {
    assert.match(color.trim(), /^(?:var\(--[\w-]+\)|transparent|currentColor|ButtonText|Canvas|CanvasText|Highlight|HighlightText)$/);
  }
});

test('interactive component styles cover hover, focus and disabled states', () => {
  const selectors = [...rules.keys()];
  for (const control of ['.btn', '.chip', '.tab', '.segment', '.field', '.checkbox', '.toggle', '.slider']) {
    for (const state of [':hover', ':focus-visible', ':disabled']) {
      assert.ok(selectors.some((selector) => selector.includes(control) && selector.includes(state)), `${control} needs ${state} styling`);
    }
  }
});

const selectedStates = [
  ['.segment[aria-pressed="true"]', /box-shadow:\s*0 0 0 1px var\(--border-control\)\s*;/],
  ['.chip[aria-pressed="true"]', /box-shadow:\s*0 0 0 1\.5px var\(--ink\)\s*;/],
  ['.tab:is([aria-pressed="true"], [aria-selected="true"])', /box-shadow:\s*inset 0 -2px var\(--ink\)\s*;/],
  ['.btn[aria-pressed="true"]', /box-shadow:\s*0 0 0 1\.5px var\(--ink\)\s*;/],
];

for (const [selector, indicator] of selectedStates) {
  test(`${selector} has a visible selection indicator and semibold text`, () => {
    const declarations = rules.get(selector) ?? '';
    assert.match(declarations, indicator);
    assert.match(declarations, /font-weight:\s*600\s*;/);
  });
}

for (const selector of [
  ':is(.btn, .chip, .tab, .segment, .checkbox, .toggle):focus-visible',
  '.slider:focus-visible::-webkit-slider-thumb',
  '.slider:focus-visible::-moz-range-thumb',
  '.dropzone:focus-within',
]) {
  test(`${selector} has a 2px focus ring with 2px offset`, () => {
    const declarations = rules.get(selector) ?? '';
    assert.match(declarations, /(?:^|;)\s*outline:\s*2px solid var\(--focus\)\s*;/);
    assert.match(declarations, /outline-offset:\s*2px\s*;/);
  });
}

test('selected chip has a 2px gap between the selection and focus rings', () => {
  assert.match(rules.get('.chip[aria-pressed="true"]:focus-visible') ?? '', /outline-offset:\s*3\.5px\s*;/);
});
