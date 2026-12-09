export const PLAYER_TTL_MS = 7500;

export function createPlayerPresence({ now = Date.now, capacity = 32 } = {}) {
  const clients = new Map();

  function prune(time) {
    for (const [id, player] of clients) {
      if (time - player.seenAt >= PLAYER_TTL_MS) clients.delete(id);
    }
  }

  return {
    report(clientId, projectId, boardId, version) {
      const seenAt = now();
      prune(seenAt);
      if (clients.get(clientId)?.version > version) return;
      clients.delete(clientId);
      if (clients.size >= capacity) clients.delete(clients.keys().next().value);
      clients.set(clientId, { projectId, boardId, seenAt, version });
    },
    read() {
      prune(now());
      return Array.from(clients.values(), ({ projectId, boardId, seenAt }) => ({ projectId, boardId, seenAt }));
    },
  };
}
