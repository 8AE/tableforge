export const LIVE_EVENT_KINDS = Object.freeze(['ping', 'laser', 'laser-end']);
export const LIVE_PAYLOAD_MAX_BYTES = 200;
export const LIVE_RATE_LIMIT_PER_SEC = 30;
export const LIVE_KEEPALIVE_MS = 15000;
export const LIVE_LASER_STALE_MS = 1500;

const encoder = new TextEncoder();

function validId(value, max) {
  return typeof value === 'string' && value.length <= max && value.trim().length > 0;
}

// Measure the exact UTF-8 bytes that will go on the wire, after stripping extras.
export function validateLiveEvent(input) {
  const invalid = { status: 400, error: 'Invalid pointer event.' };
  if (!input || typeof input !== 'object' || Array.isArray(input)) return invalid;
  const { kind, id, boardId, x, y, t } = input;
  if (!LIVE_EVENT_KINDS.includes(kind) || !validId(id, 36) || !validId(boardId, 64)
    || !Number.isFinite(t)) return invalid;
  for (const value of [x, y]) {
    if (kind === 'laser-end' && value === undefined) continue;
    if (!Number.isFinite(value) || Math.abs(value) > 1e6) return invalid;
  }
  const event = { kind, id, boardId };
  if (x !== undefined) event.x = Math.round(x * 1000) / 1000;
  if (y !== undefined) event.y = Math.round(y * 1000) / 1000;
  event.t = t;
  const data = JSON.stringify(event);
  if (encoder.encode(data).length >= LIVE_PAYLOAD_MAX_BYTES) {
    return { status: 413, error: 'Pointer event too large.' };
  }
  return { event, data };
}

export function shouldAcceptLiveEvent(event, boardId) {
  return boardId === undefined || event.boardId === boardId;
}
