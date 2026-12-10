import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { failurePage, splashPage, windowBackground } from '../desktop/pages.js';
import { loadThemePreference, normalizeThemePreference, saveThemePreference } from '../desktop/themePreference.js';

const tokens = JSON.parse(readFileSync(new URL('../src/theme/tokens.json', import.meta.url), 'utf8'));
const cssColours = (html) => html.match(/#[\da-f]{3,8}\b|rgba?\([^)]*\)/gi) ?? [];

for (const dark of [false, true]) {
  const colors = tokens[dark ? 'dark' : 'light'];
  const name = dark ? 'dark' : 'light';

  test('the ' + name + ' failure page uses only token colours', () => {
    const html = failurePage(new Error('boom <b>'), dark);
    assert.ok(html.includes('background: ' + colors.bg));
    assert.ok(html.includes('color: ' + colors.danger));
    assert.ok(html.includes('boom &lt;b&gt;'));
    assert.ok(!html.includes('#101418') && !html.includes('#f5f7fb'), 'the old navy colours are gone');
    const allowed = new Set(Object.values(colors).map((value) => value.toLowerCase()));
    for (const colour of cssColours(html)) assert.ok(allowed.has(colour.toLowerCase()), colour + ' is not a ' + name + ' token');
  });

  test('the ' + name + ' splash page uses only token colours', () => {
    const html = splashPage(dark);
    assert.ok(html.includes('background: ' + colors.bg));
    assert.ok(!html.includes('#74b9ff'));
    assert.doesNotMatch(html, /prefers-color-scheme/);
    const allowed = new Set(Object.values(colors).map((value) => value.toLowerCase()));
    for (const colour of cssColours(html)) assert.ok(allowed.has(colour.toLowerCase()), colour + ' is not a ' + name + ' token');
  });

  test('the ' + name + ' window background is the bg token', () => {
    assert.equal(windowBackground(dark), colors.bg);
  });
}

test('the saved theme survives a restart and bad files mean system', () => {
  const files = new Map();
  const io = { makeDirectory: () => {}, writeText: (file, text) => files.set(file, text) };
  assert.equal(loadThemePreference('/data/theme.json', () => { throw new Error('ENOENT'); }), 'system');
  saveThemePreference('/data/theme.json', 'dark', io);
  assert.equal(loadThemePreference('/data/theme.json', (file) => files.get(file)), 'dark');
  saveThemePreference('/data/theme.json', 'sepia', io);
  assert.equal(loadThemePreference('/data/theme.json', (file) => files.get(file)), 'system');
  assert.equal(loadThemePreference('/data/theme.json', () => 'not json'), 'system');
  assert.equal(normalizeThemePreference('light'), 'light');
});

test('the desktop main process applies the saved theme before the first window and exposes it to the app', () => {
  const main = readFileSync(new URL('../desktop/main.js', import.meta.url), 'utf8');
  assert.ok(main.indexOf('nativeTheme.themeSource = loadThemePreference') < main.indexOf('await boot();'));
  assert.match(main, /'tableforge:theme:set'/);
  assert.match(readFileSync(new URL('../desktop/preload.cjs', import.meta.url), 'utf8'), /theme: \{/);
  assert.doesNotMatch(main, /#101418|#f5f7fb|#74b9ff/);
});
