import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { makeProject } from '../src/lib/board.js';
import { createLiveChannelClient } from '../src/lib/liveChannel.js';

let child, dataDir, port, api;
const ping = { kind: 'ping', id: 'id', boardId: 'board', x: 1, y: 2, t: 3 };

async function start(listenPort = 0) {
  child = fork(new URL('../server.js', import.meta.url), [], {
    env: { ...process.env, TABLEFORGE_DATA_DIR: dataDir, HOST: '127.0.0.1', PORT: String(listenPort) },
    execArgv: [],
  });
  const [ready] = await Promise.race([
    once(child, 'message', { signal: AbortSignal.timeout(5000) }),
    once(child, 'exit').then(([code, signal]) => {
      throw new Error(`Live server exited before startup (${signal ?? code}).`);
    }),
  ]);
  assert.equal(ready.type, 'ready');
  port = ready.port;
  api = `http://127.0.0.1:${port}/api`;
}

async function stop() {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  const timeout = setTimeout(() => child.kill('SIGKILL'), 5000);
  child.kill('SIGTERM');
  const [code] = await exited;
  clearTimeout(timeout);
  assert.equal(code, 0);
}

before(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'tableforge-live-'));
  await start();
});

after(async () => {
  await stop();
  if (dataDir) await fs.rm(dataDir, { recursive: true, force: true });
});

async function post(event, client = 'test') {
  const response = await fetch(`${api}/live/pointer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Live-Client': client },
    body: typeof event === 'string' ? event : JSON.stringify(event),
  });
  assert.equal(response.headers.get('cache-control'), 'no-store');
  return response;
}

async function* frames(body) {
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    let boundary;
    while ((boundary = buffer.indexOf('\n\n')) >= 0) {
      yield buffer.slice(0, boundary + 2);
      buffer = buffer.slice(boundary + 2);
    }
  }
}

async function subscribe(t) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  function close() {
    clearTimeout(timeout);
    controller.abort();
  }
  t.after(close);
  const response = await fetch(`${api}/live`, { signal: controller.signal });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'text/event-stream');
  assert.equal(response.headers.get('cache-control'), 'no-cache, no-transform');
  assert.equal(response.headers.get('connection'), 'keep-alive');
  assert.equal(response.headers.get('x-accel-buffering'), 'no');
  const stream = frames(response.body);
  assert.match((await stream.next()).value, /^retry: 2[0-4]\d{2}\n\n$/);
  return {
    close,
    async expect(event) {
      assert.equal((await stream.next()).value, `event: pointer\ndata: ${JSON.stringify(event)}\n\n`);
    },
  };
}

test('ordered broadcast strips extras and never replays to new subscribers', async (t) => {
  const a = await subscribe(t);
  const b = await subscribe(t);
  assert.equal((await post({ ...ping, extra: 'ignore' })).status, 204);
  const late = await subscribe(t);
  const laser = { ...ping, kind: 'laser', x: 42 };
  const end = { kind: 'laser-end', id: 'id', boardId: 'board', t: 4 };
  assert.equal((await post(laser)).status, 204);
  assert.equal((await post(end)).status, 204);
  for (const client of [a, b]) await client.expect(ping);
  for (const client of [a, b, late]) {
    await client.expect(laser);
    await client.expect(end);
  }
});

test('invalid bodies return JSON, oversized bodies are rejected before parsing', async () => {
  for (const event of [
    '{', JSON.stringify(ping).replace('"x":1', '"x":1e999'), { ...ping, kind: 'x' },
    { ...ping, id: 'a'.repeat(37) }, { ...ping, boardId: 'a'.repeat(65) },
    { ...ping, y: null }, { ...ping, t: null }, { ...ping, x: 1e7 },
  ]) {
    const response = await post(event);
    assert.equal(response.status, 400);
    assert.ok((await response.json()).error);
  }
  assert.equal((await post('x'.repeat(513))).status, 413);
  assert.equal((await post(JSON.stringify(ping).padEnd(512))).status, 204);
  const chunked = await fetch(`${api}/live/pointer`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, duplex: 'half',
    body: (async function* () {
      yield JSON.stringify(ping);
      yield ' '.repeat(512);
    })(),
  });
  assert.equal(chunked.status, 413);
  assert.ok((await chunked.json()).error);
  assert.equal((await post({ ...ping, boardId: '界'.repeat(64) })).status, 413);
  const head = await fetch(`${api}/live`, { method: 'HEAD' });
  assert.equal(head.status, 405);
  assert.equal(head.headers.get('allow'), 'GET');
  assert.equal((await fetch(`${api}/live/pointer`)).status, 404);
  assert.equal((await fetch(`${api}/live`, { method: 'POST' })).status, 404);
});

test('the 31st event is dropped, another client succeeds and the window recovers', async (t) => {
  const client = await subscribe(t);
  const key = 'a'.repeat(64);
  for (let i = 0; i < 30; i++) {
    assert.equal((await post({ ...ping, t: i }, key)).status, 204);
  }
  const excess = await post({ ...ping, id: 'different' }, key + 'suffix');
  assert.equal(excess.status, 429);
  assert.equal(excess.headers.get('retry-after'), '1');
  const other = { ...ping, t: 32 };
  assert.equal((await post(other, 'b')).status, 204);
  for (let i = 0; i < 30; i++) await client.expect({ ...ping, t: i });
  await client.expect(other);
  await wait(1050);
  assert.equal((await post(ping, key)).status, 204);
  await client.expect(ping);
});

async function tree(dir) {
  const stat = await fs.stat(dir, { bigint: true });
  const entries = {};
  if (stat.isDirectory()) {
    for (const name of await fs.readdir(dir)) entries[name] = await tree(path.join(dir, name));
  }
  return { mtime: stat.mtimeNs, entries };
}

test('100 posts leave the project tree, response and conditional polling unchanged', async () => {
  const url = `${api}/projects`;
  const created = await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(makeProject()),
  });
  assert.equal(created.status, 201);
  const before = await fetch(url);
  const etag = before.headers.get('etag');
  assert.ok(etag);
  const body = await before.text();
  const snapshot = await tree(dataDir);
  for (let i = 0; i < 100; i++) {
    assert.equal((await post({ ...ping, t: i }, `gm-${i % 4}`)).status, 204);
  }
  assert.deepEqual(await tree(dataDir), snapshot);
  const after = await fetch(url);
  assert.equal(after.headers.get('etag'), etag);
  assert.equal(await after.text(), body);
  assert.equal((await fetch(url, { headers: { 'If-None-Match': etag } })).status, 304);
});

test('after 50 disconnects a fresh subscriber gets a single copy', async (t) => {
  for (let i = 0; i < 50; i++) (await subscribe(t)).close();
  assert.equal((await post(ping)).status, 204);
  const client = await subscribe(t);
  for (const t of [10, 11]) {
    const event = { ...ping, t };
    assert.equal((await post(event)).status, 204);
    await client.expect(event);
  }
});

// The relay uses LF and single-line data. Retry EOF like native EventSource,
// and report CLOSED on a failed connection to exercise the controller fallback.
class StreamingSource extends EventTarget {
  controller = new AbortController();
  readyState = 0;

  constructor(url) {
    super();
    this.read(url);
  }

  async read(url) {
    let retry = 3000;
    while (this.readyState !== 2) {
      try {
        const response = await fetch(url, { signal: this.controller.signal });
        if (response.status !== 200 || response.headers.get('content-type') !== 'text/event-stream') {
          throw new Error('Invalid stream');
        }
        this.readyState = 1;
        this.onopen();
        for await (const frame of frames(response.body)) {
          if (frame.startsWith('retry: ')) retry = Number(frame.slice(7));
          if (frame.startsWith(':') || frame.startsWith('retry: ')) continue;
          const [name, data] = frame.split('\n');
          this.dispatchEvent(new MessageEvent(name.slice(7), { data: data.slice(6) }));
        }
        if (this.controller.signal.aborted) return;
        this.readyState = 0;
        this.onerror();
        await wait(retry, undefined, { signal: this.controller.signal });
      } catch {
        if (this.controller.signal.aborted) return;
        this.readyState = 2;
        this.onerror();
      }
    }
  }

  close() {
    this.readyState = 2;
    this.controller.abort();
  }
}

test('the controller reconnects across a server restart on the assigned port', { timeout: 12000 }, async (t) => {
  const events = new EventTarget();
  const opened = () => once(events, 'open');
  const first = opened();
  const client = createLiveChannelClient({
    url: `${api}/live`, EventSourceImpl: StreamingSource,
    onConnected: (connected) => { if (connected) events.dispatchEvent(new Event('open')); },
    onEvent: (event) => events.dispatchEvent(new MessageEvent('pointer', { data: event })),
  });
  t.after(() => client.close());
  await first;
  const again = opened();
  await stop();
  await start(port);
  await again;
  const received = once(events, 'pointer');
  client.publish(ping);
  assert.deepEqual((await received)[0].data, ping);
});
