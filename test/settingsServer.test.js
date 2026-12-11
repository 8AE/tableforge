import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test, { after, before, beforeEach } from 'node:test';

const defaults = { tvTextSize: 'medium', startFullScreen: false, spellMotion: 'auto' };
let dataDir, settingsFile, child, url;

before(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'tableforge-settings-test-'));
  settingsFile = path.join(dataDir, 'settings.json');
  child = fork(new URL('../server.js', import.meta.url), [], {
    env: { ...process.env, TABLEFORGE_DATA_DIR: dataDir, PORT: '0', HOST: '127.0.0.1' },
    execArgv: [],
  });
  const [ready] = await Promise.race([
    once(child, 'message', { signal: AbortSignal.timeout(5000) }),
    once(child, 'exit').then(([code, signal]) => {
      throw new Error(`Settings test server exited before it was ready (${signal ?? code}).`);
    }),
  ]);
  assert.equal(ready.type, 'ready');
  url = `http://127.0.0.1:${ready.port}/api/settings`;
});

after(async () => {
  if (child?.pid && child.exitCode === null && child.signalCode === null) {
    const exited = once(child, 'exit');
    child.kill();
    await exited;
  }
  if (dataDir) await fs.rm(dataDir, { recursive: true, force: true });
});

beforeEach(async () => {
  await fs.rm(settingsFile, { recursive: true, force: true });
});

async function expectSettings(expected) {
  const response = await fetch(url);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), expected);
}

function putSettings(patch) {
  return fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
}

test('GET returns defaults when settings.json is missing', async () => {
  await expectSettings(defaults);
});

for (const [name, contents] of [
  ['empty', ''],
  ['truncated', '{"startFullScreen":true,"tvTextSize":'],
]) {
  test(`GET returns defaults and PUT repairs the ${name} settings file`, async () => {
    await fs.writeFile(settingsFile, contents);
    await expectSettings(defaults);
    const response = await putSettings({ tvTextSize: 'large' });
    const repaired = { ...defaults, tvTextSize: 'large' };
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), repaired);
    await expectSettings(repaired);
    assert.deepEqual(JSON.parse(await fs.readFile(settingsFile, 'utf8')), repaired);
  });
}

test('GET reads valid settings with a leading UTF-8 BOM', async () => {
  const settings = { ...defaults, tvTextSize: 'small', startFullScreen: true };
  await fs.writeFile(settingsFile, '\uFEFF' + JSON.stringify(settings));
  await expectSettings(settings);
});

test('a settings directory is preserved and a failed PUT does not block subsequent writes', async () => {
  await fs.mkdir(settingsFile);
  const marker = path.join(settingsFile, 'keep.txt');
  await fs.writeFile(marker, 'keep');
  await expectSettings(defaults);

  const failed = await putSettings({ tvTextSize: 'large' });
  assert.equal(failed.status, 500);
  assert.deepEqual(await failed.json(), { error: 'Settings could not be saved on this computer.' });
  assert.equal(await fs.readFile(marker, 'utf8'), 'keep');
  assert.deepEqual(await fs.readdir(dataDir), ['settings.json']);

  await fs.rm(settingsFile, { recursive: true });
  const saved = await putSettings({ startFullScreen: true });
  assert.equal(saved.status, 200);
  assert.deepEqual(await saved.json(), { ...defaults, startFullScreen: true });
  await expectSettings({ ...defaults, startFullScreen: true });
});


test('PUT persists a valid spell motion choice and ignores invalid updates', async () => {
  const saved = await putSettings({ spellMotion: 'reduced' });
  assert.equal(saved.status, 200);
  assert.deepEqual(await saved.json(), { ...defaults, spellMotion: 'reduced' });
  const invalid = await putSettings({ spellMotion: 'fast' });
  assert.equal(invalid.status, 200);
  await expectSettings({ ...defaults, spellMotion: 'reduced' });
});
