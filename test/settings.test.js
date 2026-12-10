import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { defaultSettings, mergeSettings, normalizeSettings, tvTextSizes } from '../src/lib/settings.js';
import { shouldDismissOnScrim } from '../src/lib/dialogDismissal.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const { shared, light, dark } = JSON.parse(read('../src/theme/tokens.json'));

test('settings fall back to the defaults and keep only known values', () => {
  assert.deepEqual(normalizeSettings(undefined), defaultSettings);
  assert.deepEqual(normalizeSettings({ tvTextSize: 'huge', startFullScreen: 'yes', extra: 1 }), defaultSettings);
  assert.deepEqual(normalizeSettings({ tvTextSize: 'large', startFullScreen: true }), { ...defaultSettings, tvTextSize: 'large', startFullScreen: true });
  assert.equal(normalizeSettings({ spellMotion: 'reduced' }).spellMotion, 'reduced');
  assert.equal(normalizeSettings({ spellMotion: 'invalid' }).spellMotion, 'auto');
  assert.deepEqual(tvTextSizes, ['small', 'medium', 'large']);
});

test('a patch changes only the valid fields it carries', () => {
  const current = { ...defaultSettings, tvTextSize: 'large' };
  assert.deepEqual(mergeSettings(current, { startFullScreen: true, tvTextSize: 'huge' }), { ...defaultSettings, tvTextSize: 'large', startFullScreen: true });
  assert.deepEqual(mergeSettings(current, null), current);
  assert.equal(mergeSettings(current, { spellMotion: 'low-power' }).spellMotion, 'low-power');
  assert.equal(mergeSettings({ ...current, spellMotion: 'full' }, { spellMotion: true }).spellMotion, 'full');
  assert.deepEqual(mergeSettings(undefined, { tvTextSize: 'small' }), { ...defaultSettings, tvTextSize: 'small' });
});

test('the settings dialog styles use only theme tokens', () => {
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

test('the dialog has no primary button and no account UI', () => {
  const dialog = read('../src/components/SettingsDialog.jsx');
  assert.doesNotMatch(dialog, /btn-primary|btn-danger|[Aa]ccount|[Ss]ign (?:in|out)|[Ll]og ?(?:in|out)/);
});

test('Settings uses the shared dialog with an accessible title and close button', () => {
  const source = read('../src/components/SettingsDialog.jsx');
  assert.match(source, /import \{ Dialog, DialogHeader \} from '\.\/Dialog'/);
  assert.match(source, /<Dialog\b[^>]*labelledBy="settings-title"[^>]*dismissOnScrim/);
  assert.match(source, /<DialogHeader\b[^]*?titleId="settings-title"[^]*?closeLabel="Close settings"/);
  assert.match(read('../src/components/Dialog.jsx'), /dismissOnScrim = false/);
});

test('the dialog uses smaller insets at 600px and stacked rows at 560px', () => {
  const css = read('../src/settings.css');
  assert.match(css, /@media \(max-width: 600px\)\s*\{\s*\.dialog-scrim:has\(> \.settings-dialog\)\s*\{\s*padding: 12px/);
  assert.match(css, /@media \(max-width: 560px\)\s*\{\s*\.settings-row:not\(label\)\s*\{\s*flex-direction: column/);
});

test('scrim dismissal requires a press and click on the scrim itself', () => {
  const scrim = {};
  const field = {};
  assert.equal(shouldDismissOnScrim(scrim, scrim, scrim), true);
  assert.equal(shouldDismissOnScrim(field, scrim, scrim), false);
  assert.equal(shouldDismissOnScrim(scrim, field, scrim), false);
  assert.equal(shouldDismissOnScrim(field, field, scrim), false);
  assert.equal(shouldDismissOnScrim(null, scrim, scrim), false);
});
