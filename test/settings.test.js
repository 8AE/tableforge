import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { defaultSettings, mergeSettings, normalizeSettings, tvTextSizes } from '../src/lib/settings.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const { shared, light, dark } = JSON.parse(read('../src/theme/tokens.json'));

test('settings fall back to the defaults and keep only known values', () => {
  assert.deepEqual(normalizeSettings(undefined), defaultSettings);
  assert.deepEqual(normalizeSettings({ tvTextSize: 'huge', startFullScreen: 'yes', extra: 1 }), defaultSettings);
  assert.deepEqual(normalizeSettings({ tvTextSize: 'large', startFullScreen: true }), { tvTextSize: 'large', startFullScreen: true });
  assert.deepEqual(tvTextSizes, ['small', 'medium', 'large']);
});

test('a patch changes only the valid fields it carries', () => {
  const current = { tvTextSize: 'large', startFullScreen: false };
  assert.deepEqual(mergeSettings(current, { startFullScreen: true, tvTextSize: 'huge' }), { tvTextSize: 'large', startFullScreen: true });
  assert.deepEqual(mergeSettings(current, null), current);
  assert.deepEqual(mergeSettings(undefined, { tvTextSize: 'small' }), { tvTextSize: 'small', startFullScreen: false });
});

test('the settings screen styles use only theme tokens', () => {
  const css = read('../src/settings.css');
  for (const [, name] of css.matchAll(/var\(--([\w-]+)/g)) {
    assert.ok(name in shared || (name in light && name in dark), 'Unknown token --' + name);
  }
  assert.doesNotMatch(css, /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|oklch)\(|color-mix/i);
});

test('settings.css and the player text scale are loaded by the app', () => {
  assert.match(read('../src/main.jsx'), /import '\.\/settings\.css'/);
  assert.match(read('../src/playerView.css'), /--tv-text: 0\.85/);
});

test('the screen has no primary button and no account UI', () => {
  const screen = read('../src/components/SettingsScreen.jsx');
  assert.doesNotMatch(screen, /btn-primary|btn-danger|[Aa]ccount|[Ss]ign (?:in|out)|[Ll]og ?(?:in|out)/);
});
