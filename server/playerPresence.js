export const PLAYER_TTL_MS = 7500;

export function playerLocationsHeader(players) {
  // Keep the two newest distinct locations to bound the header. Two distinct
  // locations already tell the GM that live windows disagree.
  const newestFirst = players.toReversed().sort((a, b) => b.seenAt - a.seenAt);
  const locations = new Set();
  for (const { projectId, boardId } of newestFirst) {
    locations.add(JSON.stringify([projectId, boardId]));
    if (locations.size === 2) break;
  }
  return encodeURIComponent(`[${[...locations].sort().join(',')}]`);
}

export function createPlayerPresence({ now = Date.now, capacity = 32 } = {}) {
  const clients = new Map();
  const departures = new Map();

  function prune(time) {
    for (const [id, { seenAt }] of departures) {
      if (time - seenAt >= PLAYER_TTL_MS) departures.delete(id);
    }
    for (const [id, player] of clients) {
      if (time - player.seenAt >= PLAYER_TTL_MS) clients.delete(id);
    }
  }

  return {
    report(clientId, projectId, boardId, version) {
      const seenAt = now();
      prune(seenAt);
      if (departures.get(clientId)?.version >= version || clients.get(clientId)?.version > version) return;
      departures.delete(clientId);
      clients.delete(clientId);
      if (clients.size >= capacity) clients.delete(clients.keys().next().value);
      clients.set(clientId, { projectId, boardId, seenAt, version });
    },
    remove(clientId, version) {
      const seenAt = now();
      prune(seenAt);
      if (clients.get(clientId)?.version > version || departures.get(clientId)?.version >= version) return;
      clients.delete(clientId);
      if (departures.size >= capacity) departures.delete(departures.keys().next().value);
      departures.set(clientId, { version, seenAt });
    },
    read() {
      prune(now());
      return Array.from(clients.values(), ({ projectId, boardId, seenAt }) => ({ projectId, boardId, seenAt }));
    },
  };
}
