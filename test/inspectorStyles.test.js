import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('../src/inspector.css');
const { shared, light, dark } = JSON.parse(read('../src/theme/tokens.json'));

test('inspector, list and tag styles use the shared theme tokens', () => {
  for (const [, name] of css.matchAll(/var\(--([\w-]+)/g)) {
    assert.ok(name in shared || (name in light && name in dark), `Unknown token --${name}`);
  }
  assert.doesNotMatch(css, /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|oklch)\(/i);
  for (const [, value] of css.matchAll(/(?:^|[;{])\s*(?:color|background(?:-color)?|border(?:-\w+)?-color):\s*([^;}]+)/gm)) {
    assert.match(value.trim(), /^(?:var\(--[\w-]+\)|transparent|currentColor)$/);
  }
});

test('the spell list has no scroll container and its footer is outside the inspector scroll area', () => {
  const spells = read('../src/spellEffects.css');
  const portal = read('../src/components/DungeonMasterPortal.jsx');
  assert.match(css, /\.inspector-scroll\s*\{[^}]*overflow-y:\s*auto/);
  for (const [, rules] of spells.matchAll(/[^{}]*\.spell-inspector-list[^{}]*\{([^}]*)\}/g)) {
    assert.doesNotMatch(rules, /(?:overflow|overflow-y):\s*(?:auto|scroll)|max-height:/);
  }
  assert.match(portal, /<div className="inspector-scroll">[\s\S]+<\/div>\s*\{activeSidebarTab[^\n]+\(\s*<SpellInspectorFooter/);
});

test('ended spell notices use a conditional live region and share the update card styling', () => {
  const notices = read('../src/components/EndedSpellNotices.jsx');
  const styles = read('../src/styles.css');
  assert.match(notices, /if \(!host \|\| ids\.length === 0\) return null;/);
  assert.match(notices, /className="spell-notice-region" role="status" aria-live="polite"/);
  assert.match(notices, /className="spell-notice-card"/);
  assert.doesNotMatch(notices, /\bupdate-(?:region|stack|toast|notice)\b/);
  assert.match(styles, /\.spell-notice-card,\s*\.update-notice\s*\{[^}]*pointer-events:\s*auto/);
});
