import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import test from 'node:test';
import { setImmediate as settle } from 'node:timers/promises';
import { createLiveChannel } from '../server/liveChannel.js';
import { createLaserPublisher, createLiveChannelClient } from '../src/lib/liveChannel.js';
import {
  LIVE_EVENT_KINDS, LIVE_KEEPALIVE_MS, LIVE_LASER_STALE_MS, LIVE_PAYLOAD_MAX_BYTES,
  shouldAcceptLiveEvent, validateLiveEvent,
} from '../src/lib/liveEvent.js';
import { useLiveChannel } from '../src/hooks/useLiveChannel.js';

const ping = { kind: 'ping', id: 'p', boardId: 'b', x: 1, y: 2, t: 3 };
const laser = { ...ping, kind: 'laser' };
const end = { kind: 'laser-end', id: 'p', boardId: 'b', t: 4 };

test('shared wire format, board filtering and TV defaults', () => {
  assert.equal(typeof useLiveChannel, 'function');
  assert.equal(LIVE_LASER_STALE_MS, 1500);
  assert.equal(LIVE_KEEPALIVE_MS, 15000);
  assert.deepEqual(LIVE_EVENT_KINDS, ['ping', 'laser', 'laser-end']);
  for (const event of [ping, laser, end, { ...end, x: 1e6, y: -1e6 }]) {
    assert.deepEqual(validateLiveEvent({ ...event, extra: true }).event, event);
    assert.ok(shouldAcceptLiveEvent(event, 'b'));
    assert.ok(!shouldAcceptLiveEvent(event, null));
  }
  for (const patch of [
    { kind: 'other' }, { id: '' }, { boardId: ' ' }, { id: 1 }, { boardId: 'x'.repeat(65) },
    { id: 'x'.repeat(37) }, { x: Infinity }, { y: NaN }, { t: -Infinity }, { t: '1' },
    { x: -1000001 }, { y: 1000001 }, { x: undefined }, { ...end, y: null },
  ]) assert.equal(validateLiveEvent({ ...ping, ...patch }).status, 400);
  assert.equal(LIVE_PAYLOAD_MAX_BYTES, 200);
  const base = { ...ping, id: 'x'.repeat(36), boardId: '' };
  const padding = 199 - Buffer.byteLength(JSON.stringify(base));
  const boardId = 'é'.repeat(Math.floor(padding / 2)) + 'a'.repeat(padding % 2);
  assert.equal(Buffer.byteLength(validateLiveEvent({ ...base, boardId }).data), 199);
  assert.equal(validateLiveEvent({ ...base, boardId: boardId + 'a' }).status, 413);
});

function subscribe(relay) {
  const request = new EventEmitter();
  const frames = [];
  const response = Object.assign(new EventEmitter(), {
    writeHead() {}, flushHeaders() {},
    write(frame) { frames.push(frame); this.emit('frame', frame); return true; },
    end() { this.writableEnded = true; },
    destroy() { this.destroyed = true; },
  });
  relay.subscribe(request, response);
  return { request, response, frames };
}

test('disconnects, failed writes and shutdown release subscriptions', () => {
  const relay = createLiveChannel();
  for (let i = 0; i < 50; i++) {
    const { request } = subscribe(relay);
    request.emit(['close', 'aborted', 'error'][i % 3]);
    assert.equal(relay.size, 0);
  }
  const first = subscribe(relay);
  subscribe(relay).response.write = () => { throw new Error('closed'); };
  subscribe(relay).response.write = () => false;
  subscribe(relay).response.destroyed = true;
  subscribe(relay).response.writableEnded = true;
  const second = subscribe(relay);
  for (const event of [ping, laser, end]) relay.publish(event, 'a');
  assert.equal(relay.size, 2);
  for (const { frames } of [first, second]) {
    assert.match(frames[0], /^retry: 2[0-4]\d{2}\n\n$/);
    assert.deepEqual(frames.slice(1), [ping, laser, end].map((event) =>
      `event: pointer\ndata: ${JSON.stringify(event)}\n\n`));
  }
  relay.close();
  assert.equal(relay.size, 0);
  assert.ok(first.response.writableEnded && second.response.writableEnded);
});

test('keepalive comments are sent until disconnection', async () => {
  const relay = createLiveChannel({ keepAliveMs: 5 });
  const { response, request } = subscribe(relay);
  // Keep the loop alive while waiting for the unref'ed interval.
  const timeout = setTimeout(() => response.emit('frame', 'timeout'), 1000);
  try {
    assert.deepEqual(await once(response, 'frame'), [': keepalive\n\n']);
  } finally {
    clearTimeout(timeout);
    request.emit('close');
  }
  assert.equal(relay.size, 0);
});

test('sliding window expires individual sends and isolates keys', () => {
  let time = 0;
  const relay = createLiveChannel({ now: () => time });
  const { frames } = subscribe(relay);
  for (let i = 0; i < 30; i++, time += 10) assert.equal(relay.publish(ping, 'a').status, 204);
  time = 999;
  assert.equal(relay.publish(ping, 'a').status, 429);
  assert.equal(relay.publish(ping, 'b').status, 204);
  time++;
  assert.equal(relay.publish(ping, 'a').status, 204);
  assert.equal(relay.publish(ping, 'a').status, 429);
  assert.equal(frames.length, 33);
  relay.close();
});

function clock() {
  let time = 0;
  const timers = new Map();
  return {
    now: () => time,
    schedule(fn, delay) { timers.set(fn, time + delay); return fn; },
    cancel(fn) { timers.delete(fn); },
    get count() { return timers.size; },
    tick(ms) {
      time += ms;
      for (const [fn, due] of timers) {
        if (due <= time) {
          timers.delete(fn);
          fn();
        }
      }
    },
  };
}

test('laser coalesces at 20 Hz and flushes before release even while busy', async () => {
  const timer = clock();
  const sent = [];
  let finish;
  const publisher = createLaserPublisher({ ...timer, send(event) {
    sent.push(event);
    return new Promise((resolve) => { finish = resolve; });
  } });
  publisher.publish(laser);
  publisher.publish({ ...laser, x: 2 });
  finish();
  await settle();
  timer.tick(49);
  publisher.publish({ ...laser, x: 3 });
  assert.deepEqual(sent, [laser]);
  timer.tick(1);
  assert.equal(sent[1].x, 3);
  publisher.publish(laser);
  publisher.publish({ ...laser, x: 4 });
  publisher.publish(end);
  assert.equal(sent.length, 2);
  finish();
  await settle();
  assert.equal(sent[2].x, 4);
  assert.equal(sent.length, 3);
  finish();
  await settle();
  assert.deepEqual(sent[3], end);
  finish();
  publisher.close();
  assert.equal(timer.count, 0);
});

test('pings share the rate budget and a pending release survives saturation', async () => {
  const timer = clock();
  const sent = [];
  const publisher = createLaserPublisher({ ...timer, send: (event) => sent.push(event) });
  for (let i = 0; i < 35; i++) publisher.publish(ping);
  publisher.publish(laser);
  publisher.publish(end);
  timer.tick(999);
  assert.equal(sent.length, 25);
  timer.tick(1);
  await settle();
  assert.deepEqual(sent.slice(25), [laser, end]);
  publisher.close();
});

test('controller filters events, defers to native retries and backs off only on CLOSED', async () => {
  const timer = clock();
  const received = [];
  const states = [];
  const posts = [];
  let source;
  class Source {
    constructor(url) { assert.equal(url, '/api/live'); source = this; }
    addEventListener(kind, fn) { assert.equal(kind, 'pointer'); this.pointer = fn; }
    close() { this.closed = true; }
  }
  const client = createLiveChannelClient({
    ...timer, boardId: 'b', EventSourceImpl: Source, random: () => 0.5,
    onEvent: (event) => received.push(event), onConnected: (state) => states.push(state),
    fetchImpl: async (...args) => { posts.push(args); throw new Error('offline'); },
  });
  client.publish(ping);
  await settle();
  assert.equal(posts[0][0], '/api/live/pointer');
  assert.ok(posts[0][1].signal instanceof AbortSignal);
  assert.equal(posts[0][1].method, 'POST');
  assert.equal(posts[0][1].body, JSON.stringify(ping));
  source.onopen();
  for (const data of ['{', 'null', '{}', JSON.stringify({ ...ping, boardId: 'c' }), JSON.stringify(ping)]) {
    source.pointer({ data });
  }
  assert.deepEqual(received, [ping]);
  source.readyState = 0;
  source.onerror();
  assert.equal(timer.count, 0);
  assert.deepEqual(states, [true, false]);
  for (const delay of [500, 1000, 2000, 4000, 5000, 5000, 500]) {
    const old = source;
    if (delay === 500) source.onopen();
    source.readyState = 2;
    source.onerror();
    timer.tick(delay + 125 - 1);
    assert.equal(source, old);
    assert.ok(old.closed);
    timer.tick(1);
    assert.notEqual(source, old);
  }
  source.readyState = 2;
  source.onerror();
  client.close();
  assert.equal(timer.count, 0);
});

test('release cancels a scheduled frame and sends the latest position immediately', async () => {
  const timer = clock();
  const sent = [];
  const publisher = createLaserPublisher({ ...timer, send: (event) => sent.push(event) });
  publisher.publish(laser);
  await settle();
  publisher.publish({ ...laser, x: 2 });
  publisher.publish({ ...laser, x: 3 });
  assert.equal(timer.count, 1);
  publisher.publish(end);
  assert.equal(timer.count, 0);
  await settle();
  assert.deepEqual(sent, [laser, { ...laser, x: 3 }, end]);
  publisher.publish(laser);
  publisher.close();
  assert.equal(timer.count, 0);
});

test('client ids share an IP budget and expire with their last accepted event', () => {
  let now = 0;
  const relay = createLiveChannel({ now: () => now });
  for (let i = 0; i < 8; i++) assert.equal(relay.publish(ping, 'a', String(i)).status, 204);
  assert.equal(relay.publish(ping, 'a', 'new').status, 429);
  assert.equal(relay.publish(ping, 'b', 'new').status, 204);
  assert.equal(relay.publish(ping, 'a', '0').status, 204);
  now = 1000;
  for (let i = 0; i < 120; i++) assert.equal(relay.publish(ping, 'a', String(i % 4)).status, 204);
  assert.equal(relay.publish(ping, 'a', 'new').status, 429);
  now = 2000;
  assert.equal(relay.publish(ping, 'a', 'new').status, 204);
});

test('wire coordinates round to thousandths of a cell', () => {
  const { data } = validateLiveEvent({ ...laser, x: 1.234567, y: -0.87654 });
  assert.deepEqual(JSON.parse(data), { ...laser, x: 1.235, y: -0.877 });
});
