export const PLAYER_ACK_POLL_MS = 400;
export const PLAYER_ACK_TIMEOUT_MS = 10000;

export function confirmedLocation(locations) {
  const [first] = locations;
  return first && locations.every(([projectId, boardId]) => projectId === first[0] && boardId === first[1])
    ? first
    : null;
}

export function playerAction(locations, projectId, boardId, attempt) {
  if (attempt?.status === 'pending') return 'pending';
  if (attempt?.status === 'failed') return 'failed';
  if (!locations.length) return 'no-player-view';
  const location = confirmedLocation(locations);
  return location?.[0] === projectId && location[1] === boardId ? 'confirmed' : 'ready';
}

export function playerAttemptStatus({ locations, projectId, boardId, now, deadline, publishFailed }) {
  if (publishFailed || now >= deadline) return 'failed';
  return playerAction(locations, projectId, boardId) === 'confirmed' ? 'confirmed' : 'pending';
}
