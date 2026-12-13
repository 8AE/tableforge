import { LIVE_KEEPALIVE_MS, LIVE_RATE_LIMIT_PER_SEC, validateLiveEvent } from '../src/lib/liveEvent.js';

export function createRateLimit(limit, now = Date.now) {
  const clients = new Map();

  return function allow(key) {
    const time = now();
    const cutoff = time - 1000;
    // Map order follows the last accepted message, so only visit expired keys.
    for (const [client, times] of clients) {
      if (times.at(-1) > cutoff) break;
      clients.delete(client);
    }
    const times = clients.get(key) ?? [];
    while (times[0] <= cutoff) times.shift();
    if (times.length >= limit || (!times.length && clients.size >= 4096)) return false;
    times.push(time);
    clients.delete(key);
    clients.set(key, times);
    return true;
  };
}

export function createLiveChannel({ now = Date.now, keepAliveMs = LIVE_KEEPALIVE_MS } = {}) {
  const subscribers = new Map();
  const allow = createRateLimit(LIVE_RATE_LIMIT_PER_SEC, now);

  function subscribe(request, response) {
    function remove() {
      clearInterval(timer);
      subscribers.delete(response);
    }
    function write(frame) {
      if (response.destroyed || response.writableEnded) return remove();
      try {
        if (response.write(frame) !== false) return;
      } catch {
        // A broken connection must not interrupt the other subscribers.
      }
      // Disconnect slow readers instead of buffering obsolete positions.
      remove();
      response.destroy();
    }
    const timer = setInterval(() => write(': keepalive\n\n'), keepAliveMs);
    timer.unref();
    subscribers.set(response, { write, remove });
    for (const name of ['close', 'aborted', 'error']) request.once(name, remove);
    response.once('close', remove);
    response.once('error', remove);
    response.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    response.flushHeaders();
    write('retry: 2000\n\n');
  }

  function publish(input, key) {
    const result = validateLiveEvent(input);
    if (result.error) return result;
    if (!allow(key)) return { status: 429, error: 'Too many pointer events.' };
    const frame = `event: pointer\ndata: ${result.data}\n\n`;
    for (const { write } of subscribers.values()) write(frame);
    return { status: 204 };
  }

  return {
    subscribe,
    publish,
    get size() { return subscribers.size; },
    close() {
      for (const [response, { remove }] of subscribers) {
        remove();
        response.end();
      }
    },
  };
}
