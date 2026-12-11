import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { makeProject } from '../src/lib/board.js';

let dataDir, child, url;

before(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'tableforge-project-spells-test-'));
  child = fork(new URL('../server.js', import.meta.url), [], {
    env: { ...process.env, TABLEFORGE_DATA_DIR: dataDir, PORT: '0', HOST: '127.0.0.1' },
    execArgv: [],
  });
  const [ready] = await Promise.race([
    once(child, 'message', { signal: AbortSignal.timeout(5000) }),
    once(child, 'exit').then(([code, signal]) => {
      throw new Error(`Project test server exited before it was ready (${signal ?? code}).`);
    }),
  ]);
  assert.equal(ready.type, 'ready');
  url = `http://127.0.0.1:${ready.port}/api/projects`;
});

after(async () => {
  if (child?.pid && child.exitCode === null && child.signalCode === null) {
    const exited = once(child, 'exit');
    child.kill();
    await exited;
  }
  if (dataDir) await fs.rm(dataDir, { recursive: true, force: true });
});

function sendProject(project, method = 'POST') {
  return fetch(method === 'PUT' ? `${url}/${project.id}` : url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(project),
  });
}

function importProject(project) {
  const zip = zipSync({ 'project.json': strToU8(JSON.stringify(project)) });
  const form = new FormData();
  form.append('file', new Blob([zip]), 'campaign.zip');
  return fetch(`${url}/import`, { method: 'POST', body: form });
}

async function getProject(id) {
  const response = await fetch(url);
  assert.equal(response.status, 200);
  return (await response.json()).projects.find((project) => project.id === id);
}

function setBadSpellFields(board) {
  board.spellTemplates = { metric: 'bogus', rule: 7 };
  board.effects = [{ x: 1, y: 2 }, null, [], { x: '1', y: 2 }, { x: 1 }]
    .map((sideHint, index) => ({ id: `effect-${index}`, spellId: 'fireball', x: 2, y: 2, sideHint }));
}

for (const [name, persist, status] of [
  ['create', sendProject, 201],
  ['save', (project) => sendProject(project, 'PUT'), 200],
  ['ZIP import', importProject, 201],
]) {
  test(`${name} persists sanitised spell fields and GET returns them`, async () => {
    const project = makeProject(`Spell fields on ${name}`);
    if (name === 'save') assert.equal((await sendProject(project)).status, 201);
    const [board] = project.state.boards;
    setBadSpellFields(board);
    const expired = [-1, NaN, 1.5, '3'].map((roundsLeft, index) => ({ id: `timed-${index}`, spellId: 'magic-circle', x: 2, y: 2, roundsLeft }));
    const fixed = ['darkness', 'fog-cloud'].map((spellId) => ({ id: spellId, spellId, x: 2, y: 2 }));
    const original = [...board.effects];
    const legacy = { id: 'legacy', spellId: 'magic-circle', x: 4, y: 4 };
    const recoloured = { id: 'recoloured', spellId: 'fireball', x: 2, y: 2, family: 'cold' };
    board.effects.push(legacy, recoloured, ...expired, ...fixed.map((effect) => ({ ...effect, family: 'fire' })));
    assert.equal((await persist(project)).status, status);

    const [saved] = (await getProject(project.id)).state.boards;
    const stored = JSON.parse(await fs.readFile(path.join(dataDir, project.id, 'project.json'), 'utf8'));
    assert.deepEqual(stored.state.boards[0], saved);
    assert.deepEqual(saved.spellTemplates, { metric: 'euclid', rule: 'center' });
    assert.deepEqual(saved.effects, [
      ...original.map(({ sideHint, ...effect }, index) => index === 0 ? { ...effect, sideHint } : effect),
      legacy,
      recoloured,
      ...expired.map((effect) => ({ ...effect, roundsLeft: 0 })),
      ...fixed,
    ]);
  });
}

for (const [label, invalidBoards] of [
  ['null', () => [null]],
  ['array', () => [[]]],
  ['string', () => ['board']],
  ['mixed valid and null', (valid) => [valid, null]],
]) {
  test(`project writes and archive import reject ${label} board entries`, async () => {
    const project = makeProject(`Save with ${label} board entries`);
    assert.equal((await sendProject(project)).status, 201);
    const original = await getProject(project.id);
    const [valid] = project.state.boards;
    const state = { ...project.state, boards: invalidBoards(valid) };
    assert.equal((await sendProject({ ...project, state }, 'PUT')).status, 400);
    assert.deepEqual(await getProject(project.id), original);

    const incoming = { ...makeProject(`Import with ${label} board entries`), state };
    assert.equal((await sendProject(incoming)).status, 400);
    const rejected = await importProject(incoming);
    assert.equal(rejected.status, 400);
    assert.match((await rejected.json()).error, /application schema/);
    assert.equal(await getProject(incoming.id), undefined);
  });
}

test('GET omits malformed boards from old project files', async () => {
  const project = makeProject('Previously stored malformed board');
  const folder = path.join(dataDir, project.id);
  await fs.mkdir(folder);
  await fs.writeFile(path.join(folder, 'project.json'), JSON.stringify({
    ...project,
    state: { ...project.state, boards: [null, ...project.state.boards] },
  }));
  assert.deepEqual((await getProject(project.id)).state.boards, project.state.boards);
});
