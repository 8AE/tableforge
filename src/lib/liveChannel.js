import { LIVE_PAYLOAD_MAX_BYTES, shouldAcceptLiveEvent, validateLiveEvent } from './liveEvent.js';

export function createLaserPublisher({
  send, now = Date.now, schedule = setTimeout, cancel = clearTimeout,
}) {
  // Leave headroom under the 30/s server window for network jitter.
  const clientLimit = 25;
  const sent = [];
  const queue = [];
  let lastLaser = -Infinity;
  let busy = false;
  let timer;
  let closed = false;

  function rateDelay(time) {
    while (sent[0] <= time - 1000) sent.shift();
    return sent.length < clientLimit ? 0 : sent[0] + 1000 - time;
  }

  async function post(frame) {
    try {
      await send(frame.event, frame.data);
    } catch {
      // A transient pointer is never retried.
    }
  }

  function drain() {
    if (closed || busy || !queue.length) return;
    cancel(timer);
    const time = now();
    const laser = queue[0].event.kind === 'laser';
    // A queued release bypasses the frame interval, but still waits for the
    // previous POST and a free slot in the shared one-second window.
    const delay = Math.max(rateDelay(time), laser && queue.length === 1 ? lastLaser + 50 - time : 0);
    if (delay > 0) {
      timer = schedule(drain, delay);
      return;
    }
    if (laser) lastLaser = time;
    sent.push(time);
    busy = true;
    post(queue.shift()).then(() => {
      busy = false;
      drain();
    });
  }

  function publish(input) {
    if (closed) return;
    const frame = validateLiveEvent(input);
    if (frame.status === 413 && import.meta.env?.DEV) {
      console.warn(`Dropped pointer event at or above ${LIVE_PAYLOAD_MAX_BYTES} bytes.`);
    }
    if (frame.error) return;
    if (frame.event.kind === 'ping') {
      const time = now();
      if (!rateDelay(time)) {
        sent.push(time);
        post(frame);
      }
      return;
    }
    if (frame.event.kind === 'laser' && queue.at(-1)?.event.kind === 'laser') queue.pop();
    queue.push(frame);
    drain();
  }

  return {
    publish,
    close() {
      closed = true;
      cancel(timer);
      queue.length = 0;
    },
  };
}

export function createLiveChannelClient({
  url = '/api/live', EventSourceImpl = globalThis.EventSource, fetchImpl = globalThis.fetch,
  random = Math.random, onEvent, onConnected = () => {}, boardId, schedule = setTimeout, cancel = clearTimeout,
}) {
  const clientId = globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2);
  const publisher = createLaserPublisher({
    schedule, cancel,
    send: (_event, body) => fetchImpl(`${url}/pointer`, {
      method: 'POST',
      signal: AbortSignal.timeout(1500),
      headers: { 'Content-Type': 'application/json', 'X-Live-Client': clientId },
      body,
    }),
  });
  let source;
  let timer;
  let delay = 500;

  function connect() {
    const current = new EventSourceImpl(url);
    source = current;
    current.onopen = () => {
      if (source !== current) return;
      delay = 500;
      onConnected(true);
    };
    current.onerror = () => {
      if (source !== current) return;
      onConnected(false);
      // CONNECTING means the browser is already retrying.
      if (current.readyState !== 2) return;
      source = null;
      current.close();
      timer = schedule(connect, delay + Math.floor(random() * 250));
      delay = Math.min(5000, delay * 2);
    };
    current.addEventListener('pointer', ({ data }) => {
      if (source !== current) return;
      let input;
      try {
        input = JSON.parse(data);
      } catch {
        return;
      }
      const { event } = validateLiveEvent(input);
      if (event && shouldAcceptLiveEvent(event, boardId)) onEvent?.(event);
    });
  }

  // HTTP/1.1 typically allows six connections per origin across tabs. Only
  // TVs need a persistent SSE connection. GM publishers pass null here.
  if (EventSourceImpl) connect();
  return {
    publish: publisher.publish,
    close() {
      cancel(timer);
      const current = source;
      source = null;
      current?.close();
      publisher.close();
    },
  };
}
