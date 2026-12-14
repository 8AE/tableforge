import { LIVE_LASER_STALE_MS } from './liveEvent.js';

export const HOLD_MS = 250;
const PING_MS = 2000;

export function classifyPointer(elapsed, distance) {
  if (elapsed >= HOLD_MS) return 'laser';
  return distance <= 6 ? 'ping' : null;
}

export function pointerBoardId(stage, playerBoardId, hidden) {
  return stage === 'board' && !hidden ? playerBoardId : null;
}

// Expire from local receipt time. The GM and TV clocks may differ.
export function prunePointers(items, now) {
  return items.filter((item) => item.expires > now);
}

export function applyPointer(items, event, now) {
  const live = prunePointers(items, now).filter((item) => item.id !== event.id);
  if (event.kind === 'laser-end') return live;
  if (event.kind === 'ping') {
    const pings = live.filter((item) => item.kind === 'ping');
    if (pings.length >= 5) live.splice(live.indexOf(pings[0]), 1);
    return [...live, { ...event, expires: now + PING_MS }];
  }
  return [...live, { ...event, expires: now + LIVE_LASER_STALE_MS }];
}
