import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { initializeTheme } from '../src/theme/theme.js';

const storageKey = 'tableforge.theme';
const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const firstPaintScript = indexHtml.match(/<script>([\s\S]*?)<\/script>/)[1];

function makeElement() {
  const classes = new Set(['other']);
  return {
    classes,
    style: {},
    classList: {
      add: (name) => classes.add(name),
      toggle: (name, active) => active ? classes.add(name) : classes.delete(name),
    },
  };
}

function makeBrowser(preference, osDark) {
  const events = new EventTarget();
  const systemTheme = new EventTarget();
  systemTheme.matches = osDark;
  return {
    document: { documentElement: makeElement(), body: makeElement() },
    localStorage: {
      getItem(key) {
        assert.equal(key, storageKey);
        if (preference instanceof Error) throw preference;
        return preference;
      },
    },
    matchMedia(query) {
      assert.equal(query, '(prefers-color-scheme: dark)');
      return systemTheme;
    },
    addEventListener: events.addEventListener.bind(events),
    setSystemTheme(matches) {
      systemTheme.matches = matches;
      systemTheme.dispatchEvent(new Event('change'));
    },
    setStorage(value, key = storageKey, storageArea = this.localStorage) {
      if (storageArea === this.localStorage && (key === storageKey || key === null)) {
        preference = value;
      }
      events.dispatchEvent(Object.assign(new Event('storage'), { key, storageArea }));
    },
  };
}

function assertTheme(browser, expected) {
  const { documentElement, body } = browser.document;
  assert.deepEqual(documentElement.classes, new Set(['other', expected]));
  assert.deepEqual(body.classes, new Set(['other', expected]));
  assert.equal(documentElement.style.colorScheme, expected);
}

for (const [scenario, preference, osDark, expected] of [
  ['system dark', null, true, 'dark'],
  ['system light', null, false, 'light'],
  ['stored light on a dark OS', 'light', true, 'light'],
  ['stored dark on a light OS', 'dark', false, 'dark'],
  ['invalid preference', 'invalid', true, 'dark'],
  ['storage throws', new Error('Storage is unavailable'), true, 'dark'],
]) {
  test(`first paint and runtime agree for ${scenario}`, () => {
    const browser = makeBrowser(preference, osDark);
    const { documentElement } = browser.document;
    runInNewContext(firstPaintScript, { window: browser, document: { documentElement } });
    assert.deepEqual(documentElement.classes, new Set(['other', expected]));
    assert.equal(documentElement.style.colorScheme, expected);

    initializeTheme(browser);
    assertTheme(browser, expected);
  });
}

test('the server CSP allows the exact first-paint script', () => {
  const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
  const hash = createHash('sha256').update(firstPaintScript).digest('base64');
  assert.ok(server.includes(`"script-src 'self' 'sha256-${hash}'"`));
});

test('cross-window storage changes update the theme and restore system following', () => {
  const browser = makeBrowser(null, false);
  initializeTheme(browser);
  assertTheme(browser, 'light');

  browser.setStorage('dark');
  assertTheme(browser, 'dark');
  browser.setSystemTheme(true);
  browser.setSystemTheme(false);
  assertTheme(browser, 'dark');

  browser.setStorage('light', 'another-key');
  browser.setStorage('light', storageKey, {});
  assertTheme(browser, 'dark');

  browser.setStorage(null);
  assertTheme(browser, 'light');
  browser.setSystemTheme(true);
  assertTheme(browser, 'dark');

  browser.setStorage('light');
  assertTheme(browser, 'light');
  browser.setStorage('invalid');
  assertTheme(browser, 'dark');

  browser.setStorage('light');
  browser.setStorage(null, null);
  assertTheme(browser, 'dark');
});
