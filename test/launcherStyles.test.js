import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const { shared, light, dark } = JSON.parse(read('../src/theme/tokens.json'));

for (const file of ['dialog.css', 'launcher.css', 'mapImport.css']) {
  test(`${file} uses only the shared theme tokens`, () => {
    const css = read(`../src/${file}`);
    for (const [, name] of css.matchAll(/var\(--([\w-]+)/g)) {
      assert.ok(name in shared || (name in light && name in dark), `Unknown token --${name}`);
    }
    assert.doesNotMatch(css, /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|oklch)\(/i);
    for (const [, value] of css.matchAll(/(?:^|[;{])\s*(?:color|background(?:-color)?|border(?:-\w+)?-color|box-shadow|outline):\s*([^;}]+)/gm)) {
      assert.match(value.trim(), /(?:^|\s)(?:var\(--[\w-]+\)|transparent|currentColor|none)$/);
    }
  });
}

test('the old launcher, import and confirm dialog styles are gone', () => {
  const styles = read('../src/styles.css');
  assert.doesNotMatch(styles, /\.(?:library-overlay|library-modal|project-conflict-|project-card|project-row|project-list|project-create|project-import-|project-github-link|scrawl-|inkarnate-|map-import-modal|campaign-book-create-modal|campaign-import-name)/);
  assert.doesNotMatch(read('../src/tokenLibrary.css'), /\.tokenlib-(?:scrim|header|title|footer)\b/);
});

test('update checks leave the launcher footer height and padding alone', () => {
  const css = read('../src/launcher.css');
  assert.doesNotMatch(css, /:has\(\s*~\s*\.update-notice\b/);
  assert.match(css, /\.project-build-info\s*\{[^}]*\bheight:\s*56px;/);
});
