import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { getUpdateDismissDelay } from '../src/lib/updateDismissal.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('the update region sits above shared dialogs and below asset feedback', () => {
  const styles = read('../src/styles.css');
  const dialog = read('../src/dialog.css');
  const zIndex = (css, name) => Number(css.match(new RegExp(`\\.${name}\\s*\\{[^}]*z-index:\\s*(\\d+)`))?.[1]);
  const region = zIndex(styles, 'update-region');
  assert.equal(region, 1000);
  assert.ok(zIndex(dialog, 'dialog-scrim') < region);
  assert.ok(region < zIndex(styles, 'asset-feedback-toast'));
});

test('the polite live region wraps the conditional update content', () => {
  const source = read('../src/components/UpdateNotice.jsx');
  const notice = source.slice(source.indexOf('export function UpdateNotice'), source.indexOf('function UpdateToast'));
  assert.match(notice, /return \(\s*<div className="update-region" role="status" aria-live="polite" aria-atomic="false"[^]*?\{visible && !state\.dismissed && <UpdateToast/);
  assert.equal([...source.matchAll(/aria-live=/g)].length, 1);
});

test('up-to-date dismissal waits five seconds initially and three after a pause', () => {
  assert.equal(getUpdateDismissDelay(true, false, false), 5000);
  assert.equal(getUpdateDismissDelay(true, true, false), null);
  assert.equal(getUpdateDismissDelay(true, true, true), null);
  assert.equal(getUpdateDismissDelay(true, false, true), 3000);
  assert.equal(getUpdateDismissDelay(false, false, false), null);
  assert.equal(getUpdateDismissDelay(false, false, true), null);
});
