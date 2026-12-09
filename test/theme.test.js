import assert from 'node:assert/strict';
import test from 'node:test';
import { initializeTheme } from '../src/theme/theme.js';

for (const [preference, osDark, expected] of [
  [null, true, 'dark'],
  ['system', false, 'light'],
  ['light', true, 'light'],
  ['dark', false, 'dark'],
  ['invalid', false, 'light'],
]) {
  test(`theme preference ${preference} with a ${osDark ? 'dark' : 'light'} OS`, () => {
    const classes = new Set(['light', 'dark', 'other']);
    const style = {};
    let onChange;
    initializeTheme({
      document: {
        body: { classList: { toggle: (name, active) => active ? classes.add(name) : classes.delete(name) } },
        documentElement: { style },
      },
      localStorage: {
        getItem(key) {
          assert.equal(key, 'tableforge.theme');
          return preference;
        },
      },
      matchMedia(query) {
        assert.equal(query, '(prefers-color-scheme: dark)');
        return {
          matches: osDark,
          addEventListener(event, listener) {
            assert.equal(event, 'change');
            onChange = listener;
          },
        };
      },
    });

    assert.deepEqual(classes, new Set(['other', expected]));
    assert.equal(style.colorScheme, expected);

    if (preference === 'light' || preference === 'dark') {
      assert.equal(onChange, undefined);
    } else {
      const next = osDark ? 'light' : 'dark';
      onChange({ matches: !osDark });
      assert.deepEqual(classes, new Set(['other', next]));
      assert.equal(style.colorScheme, next);
    }
  });
}
