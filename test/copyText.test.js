import assert from 'node:assert/strict';
import test from 'node:test';
import { copyText } from '../src/lib/copyText.js';

const address = 'http://tableforge:5050/?view=player';

test('copies with the clipboard API without selecting the field', async () => {
  const writes = [];
  const navigator = { clipboard: { writeText: async (text) => writes.push(text) } };
  const input = { isConnected: true, focus: () => assert.fail('unexpected focus') };
  assert.equal(await copyText(address, { navigator, document: {}, input }), 'copied');
  assert.deepEqual(writes, [address]);
});

test('selects the field and uses the legacy copy command when the clipboard API rejects', async () => {
  const calls = [];
  const navigator = { clipboard: { writeText: async () => { throw new Error('Denied'); } } };
  const input = { isConnected: true, focus: () => calls.push('focus'), select: () => calls.push('select') };
  const document = { execCommand: (command) => { calls.push(command); return true; } };
  assert.equal(await copyText(address, { navigator, document, input }), 'copied');
  assert.deepEqual(calls, ['focus', 'select', 'copy']);
});

test('leaves the field selected for manual copying when neither method works', async () => {
  let selected = false;
  const input = { isConnected: true, focus() {}, select: () => { selected = true; } };
  for (const document of [{}, { execCommand: () => false }, { execCommand: () => { throw new Error('Denied'); } }]) {
    selected = false;
    assert.equal(await copyText(address, { navigator: {}, document, input }), 'manual');
    assert.ok(selected);
  }
});
