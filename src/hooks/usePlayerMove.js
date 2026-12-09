import { useEffect, useRef, useState } from 'react';
import { confirmedLocation, playerAction, playerAttemptStatus, PLAYER_ACK_POLL_MS, PLAYER_ACK_TIMEOUT_MS } from '../lib/playerPresence';

export function usePlayerMove({ projectId, boardId, locations, projects, publish, updateLocations }) {
  const [attempt, setAttempt] = useState(null);
  const inFlight = useRef(null);

  useEffect(() => () => inFlight.current?.abort(), []);

  async function movePlayers(targetId) {
    if (inFlight.current) return;
    const previous = confirmedLocation(locations) || locations.find(([id, shown]) => id && shown);
    const previousBoardName = projects.find(({ id }) => id === previous?.[0])
      ?.state.boards.find(({ id }) => id === previous[1])?.name;
    const controller = new AbortController();
    inFlight.current = controller;
    const { signal } = controller;
    const timeoutMs = window.tableforgePlayerAckTiming?.timeoutMs ?? PLAYER_ACK_TIMEOUT_MS;
    const pollMs = window.tableforgePlayerAckTiming?.pollMs ?? PLAYER_ACK_POLL_MS;
    const deadline = Date.now() + timeoutMs;
    let timer;

    const complete = (status) => {
      clearTimeout(timer);
      controller.abort();
      if (inFlight.current === controller) inFlight.current = null;
      setAttempt(status === 'failed' ? { status, boardId: targetId, previousBoardName } : null);
    };
    async function readLocations() {
      const response = await fetch('/api/players', { cache: 'no-store', signal });
      if (!response.ok) throw new Error('Unable to read player presence.');
      const { players } = await response.json();
      return players.map((player) => [player.projectId, player.boardId]);
    }

    setAttempt({ status: 'pending', boardId: targetId });
    timer = setTimeout(() => complete('failed'), timeoutMs);
    signal.addEventListener('abort', () => clearTimeout(timer), { once: true });

    try {
      const currentLocations = await readLocations();
      if (signal.aborted) return;
      if (!currentLocations.length) {
        updateLocations(currentLocations);
        complete('no-player-view');
        return;
      }
      await publish(projectId, targetId, signal);
    } catch {
      if (!signal.aborted) complete(playerAttemptStatus({
        locations, projectId, boardId: targetId, now: Date.now(), deadline, publishFailed: true,
      }));
      return;
    }
    while (!signal.aborted) {
      try {
        const nextLocations = await readLocations();
        if (signal.aborted) return;
        const status = playerAttemptStatus({ locations: nextLocations, projectId, boardId: targetId,
          now: Date.now(), deadline });
        if (status !== 'pending') {
          updateLocations(nextLocations);
          complete(status);
          return;
        }
      } catch {
        // A transient read failure can recover on the next poll before the deadline.
      }
      if (!signal.aborted) await new Promise((resolve) => setTimeout(resolve, pollMs));
    }
  }

  return {
    action: playerAction(locations, projectId, boardId, attempt),
    previousBoardName: attempt?.previousBoardName,
    movePlayers,
    pending: attempt?.status === 'pending',
    retryBoardId: attempt?.status === 'failed' ? attempt.boardId : null,
  };
}
