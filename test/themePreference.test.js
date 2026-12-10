import assert from 'node:assert/strict';
import test from 'node:test';
import { initializeTheme, loadThemePreference, readThemePreference, setThemePreference } from '../src/theme/theme.js';

function makeBrowser({ stored = null, osDark = false, desktop } = {}) {
  const classes = () => new Set();
  const element = () => { const set = classes(); return { set, style: {}, classList: { toggle: (name, on) => (on ? set.add(name) : set.delete(name)) } }; };
  const systemTheme = Object.assign(new EventTarget(), { matches: osDark });
  const items = new Map(stored ? [['tableforge.theme', stored]] : []);
  const browser = {
    document: { documentElement: element(), body: element() },
    localStorage: { getItem: (key) => items.get(key) ?? null, setItem: (key, value) => items.set(key, value), removeItem: (key) => items.delete(key) },
    matchMedia: () => systemTheme,
    addEventListener() {},
    tableforgeDesktop: desktop && { theme: desktop },
    items,
  };
  return browser;
}

test('choosing a theme applies it at once and Auto goes back to the system', () => {
  const browser = makeBrowser({ osDark: false });
  initializeTheme(browser);
  assert.deepEqual(browser.document.body.set, new Set(['light']));
  setThemePreference('dark', browser);
  assert.deepEqual(browser.document.body.set, new Set(['dark']));
  assert.equal(browser.document.documentElement.style.colorScheme, 'dark');
  assert.equal(readThemePreference(browser), 'dark');
  setThemePreference('system', browser);
  assert.deepEqual(browser.document.body.set, new Set(['light']));
  assert.equal(readThemePreference(browser), 'system');
  setThemePreference('sepia', browser);
  assert.equal(readThemePreference(browser), 'system');
});

test('in the desktop app the choice is saved by the main process and read back from it', async () => {
  const calls = [];
  const browser = makeBrowser({ osDark: true, stored: 'light', desktop: {
    get: async () => 'dark',
    set: async (value) => { calls.push(value); return value; },
  } });
  initializeTheme(browser);
  assert.deepEqual(browser.document.body.set, new Set(['dark']), 'desktop paint follows native theme even with stale browser storage');
  assert.equal(await loadThemePreference(browser), 'dark');
  await setThemePreference('light', browser);
  assert.deepEqual(calls, ['light']);
  const failing = makeBrowser({ stored: 'light', desktop: { get: async () => { throw new Error('gone'); }, set: async () => {} } });
  assert.equal(await loadThemePreference(failing), 'light');
});

test('a rejected desktop theme change reaches the caller', async () => {
  const browser = makeBrowser({ desktop: { set: async () => null } });
  await assert.rejects(setThemePreference('dark', browser), /Theme was not saved/);
  assert.equal(readThemePreference(browser), 'system');
});
