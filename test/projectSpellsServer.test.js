import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { makeBoard, makeProject } from '../src/lib/board.js';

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

test('PUT trims and caps splash text on disk without changing the rest of the stage', async () => {
  const project = makeProject('Splash text on save');
  delete project.state.tvStage;
  assert.equal((await sendProject(project)).status, 201);
  assert.equal((await sendProject(project, 'PUT')).status, 200);
  assert.ok(!Object.hasOwn((await getProject(project.id)).state, 'tvStage'));

  const stage = { mode: 'board', handout: { caption: '  Private  ' } };
  for (const length of [5, 200]) {
    const splash = { title: '  ' + 'x'.repeat(length) + '  ', subtitle: '  ' + 'y'.repeat(length) + '  ', assetId: 'art' };
    project.state.tvStage = { ...stage, splash };
    assert.equal((await sendProject(project, 'PUT')).status, 200);
    const stored = JSON.parse(await fs.readFile(path.join(dataDir, project.id, 'project.json'), 'utf8'));
    assert.deepEqual(stored.state.tvStage, {
      ...stage, splash: { title: 'x'.repeat(Math.min(length, 80)), subtitle: 'y'.repeat(Math.min(length, 160)), assetId: 'art' },
    });
  }
});

test('player asset lists expose only the current splash background', async () => {
  const project = makeProject('Private splash backgrounds');
  const endpoint = `${url}/${project.id}/assets`;
  const player = { 'X-Tableforge-Player-Id': 'b'.repeat(32) };
  assert.equal((await fetch(endpoint, { headers: player })).status, 404);
  assert.equal((await sendProject(project)).status, 201);

  async function upload(name) {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
    const form = new FormData();
    form.append('assetType', 'image');
    form.append('file', new Blob([png], { type: 'image/png' }), name);
    const response = await fetch(endpoint, { method: 'POST', body: form });
    assert.equal(response.status, 201);
    return (await response.json()).asset;
  }

  async function list(headers) {
    const response = await fetch(endpoint, { headers });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('vary'), /X-Tableforge-Player-Id/i);
    assert.equal(response.headers.get('cache-control'), 'no-cache');
    return (await response.json()).assets;
  }

  const hidden = await upload('night.png');
  const shown = await upload('dawn.png');
  project.state.tvStage = { mode: 'board', splash: { assetId: shown.id } };
  assert.equal((await sendProject(project, 'PUT')).status, 200);
  assert.deepEqual(await list(player), []);
  assert.deepEqual(await list({ 'X-Tableforge-Player-Id': '' }), []);
  assert.deepEqual(await list(), [hidden, shown]);

  project.state.tvStage.mode = 'splash';
  assert.equal((await sendProject(project, 'PUT')).status, 200);
  assert.deepEqual(await list(player), [shown]);
  assert.deepEqual(await list(), [hidden, shown]);

  project.state.tvStage.mode = 'blackout';
  assert.equal((await sendProject(project, 'PUT')).status, 200);
  assert.deepEqual(await list(player), []);
});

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

test('combat survives PUT, GET and ZIP transfer with invalid fields removed', async () => {
  const project = makeProject('Combat');
  assert.equal((await sendProject(project)).status, 201);
  const [board] = project.state.boards;
  board.round = 7;
  board.combat = {
    active: true, turnIndex: 1, showOnTv: false,
    order: [{ tokenId: 'a', initiative: 12 }, { tokenId: 'deleted' }, { tokenId: 'b', initiative: 'bad' }, { tokenId: 'a' }],
  };
  board.tokens = [
    { id: 'a', hp: { cur: 15, max: 10, temp: 3 }, conditions: ['prone', 'invisible', 'prone', 'poisoned'],
      exhaustion: 8, side: 'party', dead: false, showStatusOnTv: false, invisible: true },
    { id: 'b', hp: { max: -2 }, side: 'invalid', dead: 'false', showStatusOnTv: 1 },
  ];
  function checkCombat(saved) {
    assert.equal(saved.round, 7);
    assert.deepEqual(saved.combat, {
      active: true, turn: 1, showOnTv: false,
      order: [{ tokenId: 'a', initiative: 12 }, { tokenId: 'b', initiative: null }],
    });
    assert.deepEqual(saved.tokens, [
      { ...board.tokens[0], hp: { cur: 10, max: 10, temp: 3 }, conditions: ['poisoned', 'prone'], exhaustion: 6 },
      { id: 'b' },
    ]);
  }
  assert.equal((await sendProject(project, 'PUT')).status, 200);
  checkCombat((await getProject(project.id)).state.boards[0]);
  const response = await fetch(`${url}/${project.id}/export`);
  assert.equal(response.status, 200);
  const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
  checkCombat(JSON.parse(strFromU8(files['project.json'])).state.boards[0]);

  const incoming = { ...project, id: makeProject().id };
  assert.equal((await importProject(incoming)).status, 201);
  checkCombat((await getProject(incoming.id)).state.boards[0]);
});

test('player polls isolate validators and player door clicks preserve the GM tracker', async () => {
  const project = makeProject('Private tracker');
  const board = project.state.boards[0];
  board.doors = [{ id: 'gate', state: 'closed' }, { id: 'vault', state: 'locked' }];
  board.combat = {
    active: true, turn: 0, order: [{ combatantId: 'private-mage' }],
    combatants: [{ id: 'private-mage', name: 'PrivateMage', hp: { cur: 3721, max: 9353 } }],
  };
  assert.equal((await sendProject(project)).status, 201);
  const poll = (headers) => fetch(url, { headers });
  const gm = await poll({});
  const gmTag = gm.headers.get('etag');
  const playerHeaders = { 'X-Tableforge-Player-Id': 'a'.repeat(32) };
  const player = await poll({ ...playerHeaders, 'If-None-Match': gmTag });
  assert.equal(player.status, 200);
  assert.match(player.headers.get('vary'), /X-Tableforge-Player-Id/i);
  const playerTag = player.headers.get('etag');
  assert.notEqual(playerTag, gmTag);
  const readBoard = async (response) => (await response.json()).projects.find(({ id }) => id === project.id).state.boards[0];
  const before = await readBoard(gm);
  assert.equal(before.combat.combatants[0].name, 'PrivateMage');
  assert.doesNotMatch(JSON.stringify(await readBoard(player)), /combatant|PrivateMage|private-mage|\b3721\b|\b9353\b/);
  assert.equal((await poll({ ...playerHeaders, 'If-None-Match': playerTag })).status, 304);
  const other = await poll({ 'If-None-Match': playerTag });
  assert.equal(other.status, 200);
  assert.deepEqual(await readBoard(other), before);

  const click = (doorId) => fetch(`${url}/${project.id}/player-door`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ boardId: board.id, doorId }),
  });
  assert.equal((await click('vault')).status, 409);
  assert.equal((await click('gate')).status, 204);
  const after = await readBoard(await poll({}));
  assert.equal(after.doors[0].state, 'open');
  assert.deepEqual(after.combat, before.combat);
});

test('player door clicks only toggle an unlocked door on the displayed board', async () => {
  const project = makeProject('Player door scope');
  const [gmBoard] = project.state.boards;
  gmBoard.doors = [{ id: 'gate', state: 'closed' }];
  const displayed = makeBoard('Player room');
  delete displayed.doors;
  displayed.dungeonMetadata = { doors: [
    { id: 'gate', state: 'open' },
    { id: 'vault', state: 'closed', isLocked: true },
  ] };
  project.state.boards.push(displayed);
  project.state.playerBoardId = displayed.id;
  assert.equal((await sendProject(project)).status, 201);
  const before = await getProject(project.id);
  const click = (boardId, doorId) => fetch(`${url}/${project.id}/player-door`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ boardId, doorId, name: 'Changed', state: { boards: [] }, isLocked: false }),
  });
  assert.equal((await click(gmBoard.id, 'gate')).status, 404);
  assert.equal((await click(displayed.id, 'missing')).status, 404);
  assert.equal((await click(displayed.id, 'vault')).status, 409);
  assert.deepEqual(await getProject(project.id), before);

  assert.equal((await click(displayed.id, 'gate')).status, 204);
  const after = await getProject(project.id);
  before.state.boards[1].dungeonMetadata.doors[0].state = 'closed';
  assert.deepEqual(after, { ...before, updatedAt: after.updatedAt });
});

test('player door rejects darkness, covered boards and oversized JSON without writing', async () => {
  const project = makeProject('Hidden player doors');
  const [board] = project.state.boards;
  board.lighting = { ...board.lighting, enabled: true, ambient: 'dark' };
  board.tokens = [];
  board.doors = [{ id: 'gate', state: 'closed', position: { x: 5, y: 4 } }];
  assert.equal((await sendProject(project)).status, 201);
  const click = (extra) => fetch(`${url}/${project.id}/player-door`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ boardId: board.id, doorId: 'gate', extra }),
  });
  const before = await getProject(project.id);
  assert.equal((await click()).status, 404);
  assert.deepEqual(await getProject(project.id), before);
  board.lighting.enabled = false;
  assert.equal((await sendProject(project, 'PUT')).status, 200);
  const visible = await getProject(project.id);
  assert.equal((await click('a'.repeat(1024))).status, 413);
  assert.deepEqual(await getProject(project.id), visible);
  project.state.tvStage.mode = 'blackout';
  assert.equal((await sendProject(project, 'PUT')).status, 200);
  const covered = await getProject(project.id);
  assert.equal((await click()).status, 404);
  assert.deepEqual(await getProject(project.id), covered);
});

test('a burst from one IP throttles even a valid player door click without a write', async () => {
  const project = makeProject('Door throttle');
  const [board] = project.state.boards;
  board.doors = [{ id: 'gate', state: 'closed' }];
  assert.equal((await sendProject(project)).status, 201);
  const before = await getProject(project.id);
  const click = (doorId) => fetch(`${url}/${project.id}/player-door`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ boardId: board.id, doorId }),
  });
  const burst = await Promise.all(Array.from({ length: 24 }, () => click('missing')));
  assert.ok(burst.some(({ status }) => status === 429));
  const blocked = await click('gate');
  assert.equal(blocked.status, 429);
  assert.equal(blocked.headers.get('retry-after'), '1');
  assert.deepEqual(await getProject(project.id), before);
});
