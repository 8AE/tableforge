import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { unzipSync, strFromU8, zipSync } from 'fflate';
import { makeBoard, makeProject } from '../src/lib/board.js';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
let upstream, host, child, dataDir, base, root;
const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
const request = (route, method = 'GET', body) => fetch(`${host}${route}`, { method, ...body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {} });
const projects = async () => (await (await request('/api/projects')).json()).projects;
const map = (name, suffix = '/image.png') => ({ id: name, displayTitle: name, sourceId: 'Test', imageType: 'mapPlayer', width: 100, height: 100, imageUrl: base + suffix, mapRegions: [], grid: { type: 'square', size: 10 } });
const importMaps = async (body) => {
  const response = await request('/api/5etools/import', 'POST', { baseUrl: base, ...body });
  const text = await response.text();
  return response.headers.get('content-type').includes('ndjson') ? text.trim().split('\n').map(JSON.parse).at(-1) : JSON.parse(text);
};

before(async () => {
  upstream = http.createServer((req, res) => {
    if (req.url === '/disconnect') { req.socket.destroy(); return; }
    if (req.url === '/slow') { setTimeout(() => res.end('{}'), 450).unref(); return; }
    if (req.url === '/missing') { res.writeHead(404).end('Not found'); return; }
    if (req.url === '/forbidden') { res.writeHead(403).end('Forbidden'); return; }
    if (req.url === '/large') { res.writeHead(200, { 'content-length': String(51 * 1024 * 1024) }).end('x'); return; }
    if (req.url === '/bad.png') { res.writeHead(200, { 'content-type': 'image/png' }).end('<html>login</html>'); return; }
    if (req.url === '/image.png') { res.writeHead(200, { 'content-type': 'image/png' }).end(png); return; }
    if (req.url === '/html') { res.writeHead(200, { 'content-type': 'text/html' }).end('<html>login</html>'); return; }
    res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
  });
  base = `http://127.0.0.1:${await listen(upstream)}`;
  const reservation = http.createServer();
  const port = await listen(reservation);
  await new Promise((resolve) => reservation.close(resolve));
  host = `http://127.0.0.1:${port}`;
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'tableforge-remote-test-'));
  dataDir = path.join(root, 'data');
  const repo = new URL('..', import.meta.url);
  await fs.mkdir(path.join(root, 'dist/assets'), { recursive: true });
  await Promise.all([
    ...['server.js', 'package.json'].map((file) => fs.copyFile(new URL(file, repo), path.join(root, file))),
    ...['src', 'server', 'node_modules'].map(async (dir) => fs.symlink(await fs.realpath(new URL(dir, repo)), path.join(root, dir), 'junction')),
    fs.writeFile(path.join(root, 'dist/index.html'), '<html>App shell</html>'),
    fs.writeFile(path.join(root, 'dist/favicon.svg'), '<svg/>'),
    fs.writeFile(path.join(root, 'dist/assets/index-Ab1_2-cD.js'), 'export {};'),
    fs.writeFile(path.join(root, 'dist/assets/plain.js'), 'export {};'),
  ]);
  child = spawn(process.execPath, ['server.js'], { cwd: root, env: { ...process.env, TABLEFORGE_DATA_DIR: dataDir, PORT: String(port), HOST: '127.0.0.1', TABLEFORGE_REMOTE_TIMEOUT_MS: '150' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let logs = ''; child.stderr.on('data', (chunk) => { logs += chunk; });
  for (let i = 0; i < 100; i++) {
    if (await fetch(`${host}/api/health`).then((response) => response.ok).catch(() => false)) return;
    await delay(20);
  }
  throw new Error(`Test host did not start: ${logs}`);
});

after(async () => {
  if (child && child.exitCode === null && child.signalCode === null) {
    const exited = once(child, 'exit');
    const force = setTimeout(() => child.kill('SIGKILL'), 1500);
    child.kill();
    await exited;
    clearTimeout(force);
  }
  upstream?.closeAllConnections();
  await new Promise((resolve) => upstream?.close(resolve));
  if (root) await fs.rm(root, { recursive: true, force: true });
});

test('proxy errors distinguish URL, HTTP, malformed JSON, connection, timeout, and size failures; each attempt has a new ID', async () => {
  const loopback = await request(`/api/5etools?url=${encodeURIComponent(base.replace('127.0.0.1', 'localhost'))}`);
  assert.equal(loopback.status, 200, 'localhost must reach an IPv4-only source, including under Electron Node 18');
  assert.deepEqual(await loopback.json(), { ok: true });
  const cases = [
    ['file:///tmp/no', 'INVALID_URL'], [`${base}/missing`, 'SOURCE_HTTP_404'], [`${base}/forbidden`, 'SOURCE_HTTP_403'],
    [`${base}/html`, 'SOURCE_INVALID_JSON'], [`${base}/slow`, 'SOURCE_TIMEOUT'], [`${base}/large`, 'SOURCE_TOO_LARGE'], [`${base}/disconnect`, 'SOURCE_UNREACHABLE'],
  ];
  const ids = new Set();
  for (const [url, code] of cases) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await request(`/api/5etools?url=${encodeURIComponent(url)}`);
      assert.equal(response.ok, false);
      const error = await response.json();
      assert.equal(error.code, code);
      assert.ok(error.error.length > 20);
      assert.ok(Number.isFinite(Date.parse(error.occurredAt)));
      assert.ok(!ids.has(error.requestId)); ids.add(error.requestId);
    }
  }
});

test('batch failures roll back both new campaigns and downloads into existing campaigns; retry works', async () => {
  const failed = await importMaps({ campaignName: 'Rollback test', maps: [map('Good'), map('Missing', '/missing')] });
  assert.equal(failed.type, 'error');
  assert.equal(failed.code, 'SOURCE_HTTP_404');
  assert.match(failed.error, /Missing.*No maps.*saved/);
  assert.equal((await projects()).length, 0);
  assert.equal((await fs.readdir(dataDir)).filter((name) => name.startsWith('project-')).length, 0);

  const success = await importMaps({ campaignName: 'Rollback test', maps: [map('First'), map('Second')] });
  assert.equal(success.type, 'complete');
  assert.equal(success.payload.openProjectId, success.projectId, 'new campaigns open for players just like normal campaign creation');
  const project = (await projects())[0];
  assert.equal(project.assets.length, 2);
  assert.equal(project.state.boards.length, 2);
  const unchanged = structuredClone(project);
  const existingFailure = await importMaps({ projectId: project.id, maps: [map('Third'), map('Bad', '/bad.png')] });
  assert.equal(existingFailure.code, 'SOURCE_NOT_IMAGE');
  assert.deepEqual((await projects())[0], unchanged);
  assert.equal((await fs.readdir(path.join(dataDir, project.id, 'assets/images'))).length, 2);
  const appended = await importMaps({ projectId: project.id, maps: [map('Third')] });
  assert.equal(appended.type, 'complete');
  const updated = (await projects())[0];
  assert.equal(updated.state.boards.length, 3);
  assert.equal(updated.state.playerBoardId, unchanged.state.playerBoardId);
  assert.equal(appended.payload.openProjectId, success.projectId);
});

test('cancelled batch cleans up without creating a campaign', async () => {
  const controller = new AbortController();
  const response = await fetch(`${host}/api/5etools/import`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ campaignName: 'Cancelled', baseUrl: base, maps: [map('Slow', '/slow')] }), signal: controller.signal });
  await response.body.getReader().read();
  controller.abort();
  await delay(200);
  assert.equal((await projects()).some((project) => project.name === 'Cancelled'), false);
});

test('tokens save real local artwork, reject corrupt downloads, prevent duplicates, and export/import with the asset', async () => {
  const project = makeProject('Token test');
  await request('/api/projects', 'POST', project);
  const token = { label: 'Golem', image: `${base}/bad.png`, size: 2, meta: { importKey: 'test-golem', cr: '10', ac: '17', hp: '178' } };
  const failure = await request(`/api/projects/${project.id}/tokens/remote`, 'POST', { token });
  assert.equal((await failure.json()).code, 'SOURCE_NOT_IMAGE');
  assert.equal((await projects()).find((entry) => entry.id === project.id).state.tokenLibrary.length, 0);
  token.image = `${base}/image.png`;
  const result = await (await request(`/api/projects/${project.id}/tokens/remote`, 'POST', { token })).json();
  assert.ok(result.token.image.startsWith(`/api/projects/${project.id}/assets/images/`));
  assert.deepEqual(Buffer.from(await (await request(result.token.image)).arrayBuffer()), png);
  assert.equal((await (await request(`/api/projects/${project.id}/tokens/remote`, 'POST', { token })).json()).code, 'TOKEN_ALREADY_SAVED');
  assert.equal((await fs.readdir(path.join(dataDir, project.id, 'assets/images'))).length, 1);

  const exported = Buffer.from(await (await request(`/api/projects/${project.id}/export`)).arrayBuffer());
  const archive = unzipSync(exported);
  const saved = JSON.parse(strFromU8(archive['project.json']));
  assert.equal(saved.state.tokenLibrary[0].meta.hp, '178');
  assert.equal(Object.keys(archive).filter((name) => name.endsWith('.png')).length, 1);
  await request(`/api/projects/${project.id}`, 'DELETE');
  const form = new FormData(); form.append('file', new Blob([exported]), 'campaign.zip');
  assert.equal((await fetch(`${host}/api/projects/import`, { method: 'POST', body: form })).status, 201);
  assert.deepEqual(Buffer.from(await (await request(result.token.image)).arrayBuffer()), png);
});

test('board autosaves preserve token art and thumbnail uploads', async () => {
  const project = makeProject('Concurrent asset uploads');
  assert.equal((await request('/api/projects', 'POST', project)).status, 201);
  const projectPath = `/api/projects/${project.id}`;
  const staleSave = { ...project, assets: [] };
  const upload = (filename, thumbnailFor) => {
    const form = new FormData();
    form.append('file', new Blob([png], { type: 'image/png' }), filename);
    form.append('category', 'token');
    if (thumbnailFor) form.append('thumbnailFor', thumbnailFor);
    return fetch(`${host}${projectPath}/assets`, { method: 'POST', body: form });
  };
  const [artResponse, firstSave] = await Promise.all([
    upload('art.png'), request(projectPath, 'PUT', staleSave),
  ]);
  assert.equal(artResponse.status, 201);
  assert.equal(firstSave.status, 200);
  const { asset: art } = await artResponse.json();
  const [thumbResponse, secondSave] = await Promise.all([
    upload('thumb.png', art.id), request(projectPath, 'PUT', staleSave),
  ]);
  assert.equal(thumbResponse.status, 201);
  assert.equal(secondSave.status, 200);
  const { asset: thumb } = await thumbResponse.json();
  const { assets } = await (await request(`${projectPath}/assets`)).json();
  assert.deepEqual(assets, [{ ...art, thumbnail: thumb.path }, thumb]);
});

const uploadAsset = (projectId, filename, { signal } = {}) => {
  const form = new FormData();
  form.append('file', new Blob([png], { type: 'image/png' }), filename);
  form.append('category', 'image');
  return fetch(`${host}/api/projects/${projectId}/assets`, { method: 'POST', body: form, signal });
};

test('an asset upload followed by a PUT does not deadlock the project write queue', async () => {
  const project = makeProject('Upload then save');
  assert.equal((await request('/api/projects', 'POST', project)).status, 201);
  // A queued write that re-enters the queue never settles, so fail fast instead of hanging.
  const signal = AbortSignal.timeout(5000);
  const uploaded = await uploadAsset(project.id, 'upload-then-put.png', { signal });
  assert.equal(uploaded.status, 201);
  const { asset } = await uploaded.json();
  const saved = await fetch(`${host}/api/projects/${project.id}`, {
    method: 'PUT', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...project, assets: [] }),
  });
  assert.equal(saved.status, 200);
  const body = await saved.json();
  assert.deepEqual(Object.keys(body).sort(), ['ok', 'updatedAt']);
  assert.equal(body.ok, true);
  assert.ok(Number.isFinite(Date.parse(body.updatedAt)));
  const { assets } = await (await request(`/api/projects/${project.id}/assets`, 'GET')).json();
  assert.deepEqual(assets.map((entry) => entry.id), [asset.id]);
});

test('concurrent uploads and a stale PUT keep every asset record', async () => {
  const project = makeProject('Concurrent uploads and stale save');
  assert.equal((await request('/api/projects', 'POST', project)).status, 201);
  const signal = AbortSignal.timeout(10000);
  const staleSave = () => fetch(`${host}/api/projects/${project.id}`, {
    method: 'PUT', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...project, assets: [] }),
  });
  const [first, remote, second, put] = await Promise.all([
    uploadAsset(project.id, 'first.png', { signal }),
    fetch(`${host}/api/projects/${project.id}/assets/remote`, {
      method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: `${base}/image.png`, name: 'Remote map', category: 'map' }),
    }),
    uploadAsset(project.id, 'second.png', { signal }),
    staleSave(),
  ]);
  assert.deepEqual([first.status, remote.status, second.status, put.status], [201, 201, 201, 200]);
  const ids = [(await first.json()).asset.id, (await remote.json()).asset.id, (await second.json()).asset.id];
  assert.equal((await staleSave()).status, 200);
  const { assets } = await (await request(`/api/projects/${project.id}/assets`, 'GET')).json();
  assert.deepEqual(assets.map((entry) => entry.id).sort(), [...ids].sort());
});

test('map uploads get picker thumbnails that leave with their board', async () => {
  const project = makeProject('Map thumbnails');
  assert.equal((await request('/api/projects', 'POST', project)).status, 201);
  const send = (filename, fields) => {
    const form = new FormData();
    form.append('file', new Blob([png], { type: 'image/png' }), filename);
    for (const [key, value] of Object.entries(fields)) form.append(key, value);
    return fetch(`${host}/api/projects/${project.id}/assets`, { method: 'POST', body: form });
  };
  const mapResponse = await send('cave.png', { category: 'map' });
  assert.equal(mapResponse.status, 201);
  const { asset: map } = await mapResponse.json();
  const thumbResponse = await send('cave-thumb.png', { category: 'map', thumbnailFor: map.id });
  assert.equal(thumbResponse.status, 201);
  const { asset: thumb, assets } = await thumbResponse.json();
  assert.equal(thumb.category, 'map-thumbnail');
  assert.deepEqual(assets, [{ ...map, thumbnail: thumb.path }, thumb]);
  const cave = { ...makeBoard('Cave'), background: { ...makeBoard('Cave').background, src: map.path, type: 'image' } };
  const saved = await request(`/api/projects/${project.id}`, 'PUT', { ...project, state: { ...project.state, boards: [...project.state.boards, cave] } });
  assert.equal(saved.status, 200);
  assert.equal((await request(`/api/projects/${project.id}/boards/${cave.id}`, 'DELETE')).status, 200);
  assert.deepEqual((await (await request(`/api/projects/${project.id}/assets`)).json()).assets, []);
  assert.equal((await request(thumb.path)).status, 404);
});

test('other project assets still upload and expose actionable errors for unsupported formats', async () => {
  const project = (await projects())[0];
  const form = new FormData(); form.append('file', new Blob([png], { type: 'image/png' }), 'reference.png'); form.append('category', 'image');
  const response = await fetch(`${host}/api/projects/${project.id}/assets`, { method: 'POST', body: form });
  assert.equal(response.status, 201);
  const saved = await response.json();
  assert.deepEqual(Buffer.from(await (await request(saved.asset.path)).arrayBuffer()), png);
  const invalid = new FormData(); invalid.append('file', new Blob(['text']), 'reference.txt');
  const error = await (await fetch(`${host}/api/projects/${project.id}/assets`, { method: 'POST', body: invalid })).json();
  assert.equal(error.code, 'ASSET_UNSUPPORTED_FORMAT');
  assert.ok(error.requestId);
});

test('static assets cache immutable bundles and revalidate other files', async () => {
  const hashed = await request('/assets/index-Ab1_2-cD.js');
  assert.equal(hashed.status, 200);
  assert.equal(hashed.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  for (const route of ['/', '/index.html', '/favicon.svg', '/assets/plain.js', '/board/deep-link']) {
    const response = await request(route);
    assert.equal(response.status, 200, route);
    assert.equal(response.headers.get('cache-control'), 'no-cache', route);
  }
  const missing = await request('/assets/missing-Ab1_2-cD.js');
  assert.equal(missing.status, 404);
  assert.equal(await missing.text(), '');
});

test('asset URLs survive archive restoration with identical bytes and reject changed bytes', async () => {
  const project = makeProject('Cache test');
  assert.equal((await request('/api/projects', 'POST', project)).status, 201);
  const upload = async (thumbnailFor) => {
    const form = new FormData();
    form.append('file', new Blob([png], { type: 'image/png' }), 'token.png');
    form.append('category', 'token');
    if (thumbnailFor) form.append('thumbnailFor', thumbnailFor);
    const response = await fetch(`${host}/api/projects/${project.id}/assets`, { method: 'POST', body: form });
    assert.equal(response.status, 201);
    return response.json();
  };
  const { asset } = await upload();
  const { asset: thumbnail } = await upload(asset.id);
  const token = { id: 'cache-token', image: asset.path, thumbnail: thumbnail.path };
  project.state.boards[0].tokens.push(token);
  assert.equal((await request(`/api/projects/${project.id}`, 'PUT', project)).status, 200);

  const cached = await request(asset.path);
  assert.equal(cached.status, 200);
  assert.equal(cached.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  const legacy = path.join(dataDir, project.id, 'assets/images/legacy.png');
  await fs.writeFile(legacy, png);
  assert.equal((await request(asset.path.replace(asset.filename, 'legacy.png'))).headers.get('cache-control'), 'no-cache');
  const missing = await request(asset.path + '-missing');
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get('cache-control'), 'no-cache');
  assert.deepEqual(await missing.json(), { error: 'Asset not found.' });

  const exported = await request(`/api/projects/${project.id}/export`);
  const archive = unzipSync(new Uint8Array(await exported.arrayBuffer()));
  const thumbnailEntry = `assets/images/${thumbnail.filename}`;
  assert.deepEqual(Buffer.from(archive[thumbnailEntry]), png);
  const archivedProject = JSON.parse(strFromU8(archive['project.json']));
  assert.equal(archivedProject.assets.find((entry) => entry.id === asset.id).thumbnail, thumbnail.path);
  assert.equal(archivedProject.state.boards[0].tokens.find((entry) => entry.id === token.id).thumbnail, thumbnail.path);
  const restore = (entries) => {
    const form = new FormData();
    form.append('file', new Blob([zipSync(entries)], { type: 'application/zip' }), 'project.zip');
    return fetch(`${host}/api/projects/import?overwrite=true`, { method: 'POST', body: form });
  };
  const invalid = await restore({ ...archive, [thumbnailEntry]: Uint8Array.of(1) });
  assert.equal(invalid.status, 400);
  assert.match((await invalid.json()).error, /content does not match/);
  assert.deepEqual(Buffer.from(await (await request(thumbnail.path)).arrayBuffer()), png);
  assert.equal((await restore(archive)).status, 200);
  assert.deepEqual(Buffer.from(await (await request(thumbnail.path)).arrayBuffer()), png);
});

test('projects GET revalidates after writes and skips the body when unchanged', async () => {
  const first = makeProject('Conditional GET');
  const second = makeProject('Conditional GET open');
  let etag;
  const poll = () => fetch(`${host}/api/projects`, {
    cache: 'no-store',
    headers: etag ? { 'If-None-Match': etag } : {},
  });
  const changed = async () => {
    const response = await poll();
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-cache');
    const next = response.headers.get('etag');
    assert.ok(next);
    assert.notEqual(next, etag);
    etag = next;
    return response.json();
  };
  const unchanged = async () => {
    const response = await poll();
    assert.equal(response.status, 304);
    assert.equal(response.headers.get('cache-control'), 'no-cache');
    assert.equal(response.headers.get('etag'), etag);
    assert.equal(await response.text(), '');
  };

  await changed();
  await unchanged();
  assert.equal((await request('/api/projects', 'POST', first)).status, 201);
  const created = (await changed()).projects.find(({ id }) => id === first.id);
  assert.equal(created.name, first.name);
  await unchanged();

  // Reusing a submitted timestamp still produces a new project version.
  const update = { ...created, name: 'Conditional rename' };
  const saved = await request(`/api/projects/${first.id}`, 'PUT', update);
  assert.equal(saved.status, 200);
  const body = await saved.json();
  assert.deepEqual(body, { ok: true, updatedAt: new Date(body.updatedAt).toISOString() });
  assert.ok(body.updatedAt > created.updatedAt);
  const renamed = (await changed()).projects.find(({ id }) => id === first.id);
  assert.deepEqual(renamed, { ...update, updatedAt: body.updatedAt });
  const projectPath = path.join(dataDir, first.id, 'project.json');
  assert.equal(await fs.readFile(projectPath, 'utf8'), JSON.stringify(renamed));
  await unchanged();

  assert.equal((await request('/api/projects', 'POST', second)).status, 201);
  assert.equal((await changed()).openProjectId, second.id);
  assert.equal((await request(`/api/projects/${first.id}/open`, 'POST')).status, 200);
  assert.equal((await changed()).openProjectId, first.id);

  const asset = await request(`/api/projects/${first.id}/assets/remote`, 'POST', { url: base + '/image.png' });
  assert.ok(asset.ok);
  const withAsset = (await changed()).projects.find(({ id }) => id === first.id);
  assert.equal(withAsset.assets.length, 1);
  assert.notEqual(withAsset.updatedAt, renamed.updatedAt);

  const archived = await request(`/api/projects/${first.id}/export`);
  assert.ok(archived.ok);
  const archive = await archived.blob();
  const edited = { ...withAsset, name: 'External edit', updatedAt: new Date(Date.parse(withAsset.updatedAt) + 1).toISOString() };
  await fs.writeFile(projectPath, JSON.stringify(edited));
  assert.equal((await changed()).projects.find(({ id }) => id === first.id).name, edited.name);

  const form = new FormData();
  form.append('file', archive, 'campaign.zip');
  const imported = await fetch(`${host}/api/projects/import?overwrite=true`, { method: 'POST', body: form });
  assert.equal(imported.status, 200);
  const restored = (await changed()).projects.find(({ id }) => id === first.id);
  assert.equal(restored.name, withAsset.name);
  assert.notEqual(restored.updatedAt, edited.updatedAt);

  assert.equal((await request(`/api/projects/${first.id}`, 'DELETE')).status, 200);
  const deleted = await changed();
  assert.equal(deleted.openProjectId, null);
  assert.ok(!deleted.projects.some(({ id }) => id === first.id));
  await unchanged();
});

test('PUT duplicate names reflect edits to another project on disk', async () => {
  const first = makeProject('Save name check');
  const second = makeProject('Original duplicate target');
  assert.equal((await request('/api/projects', 'POST', first)).status, 201);
  assert.equal((await request('/api/projects', 'POST', second)).status, 201);
  const saveAs = (name) => request(`/api/projects/${first.id}`, 'PUT', { ...first, name, assets: [] });
  const expectDuplicate = async (name) => {
    const response = await saveAs(name);
    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), { error: 'A project with that name already exists.' });
  };
  await expectDuplicate(' original DUPLICATE target ');

  const file = path.join(dataDir, second.id, 'project.json');
  const edited = { ...JSON.parse(await fs.readFile(file, 'utf8')), name: 'External duplicate target' };
  await fs.writeFile(file, JSON.stringify(edited, null, 2));
  await expectDuplicate('external duplicate target');
  assert.equal((await saveAs(second.name)).status, 200);
  const saved = await projects();
  assert.equal(saved.find(({ id }) => id === first.id).name, second.name);
  assert.equal(saved.find(({ id }) => id === second.id).name, edited.name);
});

test('PUT ignores hostile client timestamps and remains monotonic across stale saves', async () => {
  const first = { ...makeProject('Untrusted timestamp'), assets: [] };
  const second = { ...makeProject('Independent timestamp'), assets: [] };
  for (const project of [first, second]) assert.equal((await request('/api/projects', 'POST', project)).status, 201);
  let previous = Date.parse((await projects()).find(({ id }) => id === first.id).updatedAt);

  const save = async (project, updatedAt) => {
    const response = await request(`/api/projects/${project.id}`, 'PUT', { ...project, updatedAt });
    assert.equal(response.status, 200);
    const stamp = await response.json();
    const ms = Date.parse(stamp.updatedAt);
    assert.ok(Number.isFinite(ms) && ms <= Date.now() + 1000, stamp.updatedAt);
    assert.deepEqual(stamp, { ok: true, updatedAt: new Date(ms).toISOString() });
    return ms;
  };
  for (const value of ['2999-01-01T00:00:00.000Z', '+275760-09-13T00:00:00.000Z', 123, 'abc', null]) {
    const next = await save(first, value);
    assert.ok(next > previous);
    previous = next;
    await save(second, second.updatedAt);
  }
  assert.ok(await save(first, '2000-01-01T00:00:00.000Z') > previous);
});

test('the first PUT with assets reads the persisted floor and overlapping writes commit in stamp order', async () => {
  const project = { ...makeProject('Persisted floor'), assets: [], updatedAt: new Date(Date.now() + 60000).toISOString() };
  const directory = path.join(dataDir, project.id);
  const file = path.join(directory, 'project.json');
  await fs.mkdir(directory);
  await fs.writeFile(file, JSON.stringify(project));

  const writes = await Promise.all([project.name, 'Overlapping write'].map(async (name) => {
    const response = await request(`/api/projects/${project.id}`, 'PUT', { ...project, name, updatedAt: null });
    assert.equal(response.status, 200);
    return (await response.json()).updatedAt;
  }));
  assert.ok(writes.every((stamp) => stamp > project.updatedAt));
  assert.notEqual(...writes);
  assert.equal(JSON.parse(await fs.readFile(file, 'utf8')).updatedAt, writes.sort().at(-1));
});

test('pretty-printed projects remain readable and retain disk assets when PUT omits, nulls, or sends a stale empty assets list', async () => {
  const assets = [{ id: 'legacy-image', type: 'image', path: '/assets/images/map.png' }];
  const project = { ...makeProject('Pretty-printed legacy project'), assets, updatedAt: '+275760-09-13T00:00:00.000Z' };
  const directory = path.join(dataDir, project.id);
  const file = path.join(directory, 'project.json');
  await fs.mkdir(directory);
  await fs.writeFile(file, JSON.stringify(project, null, 2));
  assert.deepEqual((await projects()).find(({ id }) => id === project.id), project);

  const { assets: diskAssets, ...withoutAssets } = project;
  for (const body of [withoutAssets, { ...withoutAssets, assets: null }, { ...withoutAssets, assets: [] }]) {
    const response = await request(`/api/projects/${project.id}`, 'PUT', body);
    assert.equal(response.status, 200);
    const { updatedAt } = await response.json();
    assert.ok(Date.parse(updatedAt) <= Date.now() + 1000, updatedAt);
    assert.deepEqual(JSON.parse(await fs.readFile(file, 'utf8')), { ...project, assets: diskAssets, updatedAt });
  }
});

test('cached names can be reused after API deletion and external directory removal', async () => {
  const deleted = makeProject('API deleted name');
  const removed = makeProject('Externally removed name');
  const renamed = makeProject('Rename after removal');
  for (const project of [deleted, removed, renamed]) {
    assert.equal((await request('/api/projects', 'POST', project)).status, 201);
    // Populate the cache before removing the project.
    assert.equal((await request('/api/projects', 'POST', makeProject(project.name))).status, 409);
  }

  assert.equal((await request(`/api/projects/${deleted.id}`, 'DELETE')).status, 200);
  assert.equal((await request('/api/projects', 'POST', makeProject(deleted.name))).status, 201);

  await fs.rm(path.join(dataDir, removed.id), { recursive: true });
  assert.equal((await request(`/api/projects/${renamed.id}`, 'PUT', { ...renamed, name: removed.name, assets: [] })).status, 200);
  assert.equal((await projects()).find(({ id }) => id === renamed.id).name, removed.name);
});

test('create, map imports, and board delete return project lists with the saved state', async () => {
  const project = makeProject('Save response shapes');
  const route = `/api/projects/${project.id}`;
  const created = await request('/api/projects', 'POST', project);
  assert.equal(created.status, 201);
  const createdBody = await created.json();
  assert.deepEqual(Object.keys(createdBody).sort(), ['openProjectId', 'projects']);
  assert.equal(createdBody.openProjectId, project.id);
  const saved = createdBody.projects.find(({ id }) => id === project.id);
  assert.deepEqual(saved, { ...project, assets: [], updatedAt: new Date(saved.updatedAt).toISOString() });

  const initialBoard = project.state.boards[0];
  for (const source of ['dungeon-scrawl', 'inkarnate']) {
    const form = new FormData();
    form.append('file', new Blob([png], { type: 'image/png' }), 'map.png');
    form.append('projectId', project.id);
    form.append('board', JSON.stringify({
      name: `Imported ${source}`, rows: 8, columns: 8, importMetadata: { source },
      lighting: { walls: [], lights: [] }, doors: [],
      spellTemplates: { metric: 'bogus', rule: 7 },
      effects: [{ id: 'fireball', spellId: 'fireball', x: 2, y: 2, sideHint: { x: 2 } }],
    }));
    const imported = await fetch(`${host}/api/${source}/import`, { method: 'POST', body: form });
    const body = await imported.json();
    assert.equal(imported.status, 201, JSON.stringify(body));
    assert.deepEqual(Object.keys(body).sort(), ['assets', 'importedBoardId', 'importedProjectId', 'openProjectId', 'projects']);
    assert.equal(body.importedProjectId, project.id);
    assert.equal(body.openProjectId, project.id);
    const updated = body.projects.find(({ id }) => id === project.id);
    assert.equal(updated.state.activeBoardId, body.importedBoardId);
    assert.equal(updated.state.playerBoardId, initialBoard.id);
    assert.deepEqual(updated.assets, body.assets);
    const board = updated.state.boards.find(({ id }) => id === body.importedBoardId);
    assert.equal(board.importMetadata.source, source);
    assert.ok(body.assets.some((asset) => asset.path === board.background.src));
    const storedBoard = (await projects()).find(({ id }) => id === project.id).state.boards.find(({ id }) => id === board.id);
    assert.deepEqual(storedBoard.spellTemplates, { metric: 'euclid', rule: 'center' });
    assert.equal(storedBoard.effects.length, 1);
    assert.equal(Object.hasOwn(storedBoard.effects[0], 'sideHint'), false);

    const deleted = await request(`${route}/boards/${board.id}`, 'DELETE');
    assert.equal(deleted.status, 200);
    const deletedBody = await deleted.json();
    assert.deepEqual(Object.keys(deletedBody).sort(), ['openProjectId', 'projects']);
    assert.equal(deletedBody.openProjectId, project.id);
    const remaining = deletedBody.projects.find(({ id }) => id === project.id);
    assert.deepEqual(remaining.state.boards.map(({ id }) => id), [initialBoard.id]);
    assert.equal(remaining.state.activeBoardId, initialBoard.id);
    assert.equal(remaining.state.playerBoardId, initialBoard.id);
    assert.deepEqual(remaining.assets, []);
    assert.equal(Date.parse(remaining.updatedAt) > Date.parse(updated.updatedAt), true);
  }
});
