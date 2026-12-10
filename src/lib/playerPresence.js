export function sameLocations(previous, next) {
  const previousKeys = new Set(previous.map((location) => JSON.stringify(location)));
  const nextKeys = new Set(next.map((location) => JSON.stringify(location)));
  return previousKeys.size === nextKeys.size && [...nextKeys].every((key) => previousKeys.has(key));
}

export function parsePlayerLocations(header) {
  if (header === null) return null;
  try {
    const locations = JSON.parse(decodeURIComponent(header));
    return Array.isArray(locations) && locations.every((pair) => Array.isArray(pair)
      && pair.length === 2 && (pair.every((id) => typeof id === 'string') || pair.every((id) => id === null)))
      ? locations : null;
  } catch {
    return null;
  }
}

export function playerAckTiming(timing) {
  const { timeoutMs, pollMs } = timing ?? {};
  return {
    timeoutMs: Number.isFinite(timeoutMs) ? Math.min(30000, Math.max(1000, timeoutMs)) : 10000,
    pollMs: Number.isFinite(pollMs) ? Math.max(50, pollMs) : 400,
  };
}

export function confirmedLocation(locations) {
  const [first] = locations;
  return first && locations.every(([projectId, boardId]) => projectId === first[0] && boardId === first[1])
    ? first
    : null;
}

export function playerAction(locations, projectId, boardId, attempt, savedBoardId) {
  const currentAttempt = attempt?.boardId === boardId ? attempt : null;
  if (currentAttempt?.status === 'save-failed') return 'failed';
  if (currentAttempt?.status === 'pending') return 'pending';
  const location = confirmedLocation(locations);
  if (location?.[0] === projectId && location[1] === boardId) return 'confirmed';
  if (currentAttempt?.status === 'timed-out') return 'failed';
  return !locations.length && savedBoardId === boardId ? 'will-start' : 'ready';
}

export function restorePlayerBoard(state, attemptedBoardId, previousBoardId) {
  return state.playerBoardId === attemptedBoardId ? { ...state, playerBoardId: previousBoardId } : state;
}
