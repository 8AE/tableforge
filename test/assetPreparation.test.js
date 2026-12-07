import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { fitImageSize } from '../src/lib/imageSize.js';

test('image dimensions fit the pixel budget and long edge without upscaling', () => {
  assert.deepEqual(fitImageSize(8000, 8000), { width: 4000, height: 4000 });
  assert.deepEqual(fitImageSize(1000, 5000), { width: 1000, height: 5000 });
  assert.deepEqual(fitImageSize(1000, 10000), { width: 819, height: 8192 });
  assert.deepEqual(fitImageSize(1, 10000), { width: 1, height: 8192 });
  const rounded = fitImageSize(8192, 5461);
  assert.ok(rounded.width * rounded.height <= 16_000_000);
  assert.deepEqual(fitImageSize(64, 128, 192), { width: 64, height: 128 });
  assert.deepEqual(fitImageSize(768, 384, 192), { width: 192, height: 96 });
});

test('migration reads and writes under TABLEFORGE_DATA_DIR', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'tableforge-migrate-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const dataDir = path.join(root, 'custom-data');
  await fs.mkdir(dataDir);
  const legacy = { projects: [{ id: 'campaign', name: 'Campaign' }], openProjectId: 'campaign' };
  const legacyFile = path.join(dataDir, 'projects.json');
  await fs.writeFile(legacyFile, JSON.stringify(legacy));
  const script = fileURLToPath(new URL('../scripts/migrate-project-storage.js', import.meta.url));
  await promisify(execFile)(process.execPath, [script], { cwd: root, env: { ...process.env, TABLEFORGE_DATA_DIR: 'custom-data' } });
  const read = async (file) => JSON.parse(await fs.readFile(path.join(dataDir, file), 'utf8'));
  assert.deepEqual(await read('campaign/project.json'), { ...legacy.projects[0], assets: [] });
  assert.deepEqual(await read('open-project.json'), { openProjectId: 'campaign' });
  await assert.rejects(fs.access(legacyFile), { code: 'ENOENT' });
  const backup = (await fs.readdir(dataDir)).find((file) => file.startsWith('projects.legacy-'));
  assert.ok(backup);
  assert.deepEqual(await read(backup), legacy);
});
