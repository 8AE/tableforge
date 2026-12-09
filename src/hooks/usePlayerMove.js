import { useEffect, useRef, useState } from 'react';
import { confirmedLocation, playerAction, playerAckTiming } from '../lib/playerPresence';

async function readLocations(signal = AbortSignal.timeout(2500)) {
  const response = await fetch('/api/players', { cache: 'no-store', signal });
  if (!response.ok) throw new Error('Unable to read player presence.');
  const { players } = await response.json();
  return players.map(({ projectId, boardId }) => [projectId, boardId]);
}

export function usePlayerMove({ projectId, boardId, savedBoardId, projects, locations, updateLocations, publish }) {
  const [attempt, setAttempt] = useState(null);
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  const waiting = attempt?.status === 'pending';
  const pollingForAck = waiting && Boolean(attempt.deadline);

  useEffect(() => {
    if (!pollingForAck) return;
    const controller = new AbortController();
    let timer;
    async function poll() {
      const startedAt = performance.now();
      try {
        const next = await readLocations(AbortSignal.any([controller.signal, AbortSignal.timeout(2500)]));
        if (!controller.signal.aborted) updateLocations(next, startedAt);
      } catch {
        // Keep the last presence snapshot until the next successful read.
      }
      if (!controller.signal.aborted) {
        timer = setTimeout(poll, playerAckTiming(window.tableforgePlayerAckTiming).pollMs);
      }
    }
    poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [pollingForAck, updateLocations]);

  const liveLocation = confirmedLocation(locations);
  const confirmedBoardId = liveLocation?.[0] === projectId ? liveLocation[1] : null;
  useEffect(() => {
    if (!attempt || confirmedBoardId !== attempt.boardId) return;
    if (!saving || attempt.status === 'timed-out') setAttempt(null);
  }, [attempt, confirmedBoardId, saving]);

  useEffect(() => {
    if (!waiting || !attempt.deadline) return;
    const timer = setTimeout(() => {
      setAttempt((current) => current === attempt ? { ...current, status: 'timed-out' } : current);
    }, Math.max(0, attempt.deadline - Date.now()));
    return () => clearTimeout(timer);
  }, [attempt, waiting]);

  async function movePlayers(targetId) {
    if (inFlight.current || waiting) return;
    inFlight.current = true;
    setSaving(true);
    const targetName = projects.find(({ id }) => id === projectId)
      ?.state.boards.find(({ id }) => id === targetId)?.name;
    const move = { boardId: targetId, targetName, status: 'pending' };
    setAttempt(move);
    try {
      const currentLocations = await readLocations().catch(() => locations);
      const previous = confirmedLocation(currentLocations) || currentLocations.find(([id, shown]) => id && shown);
      const previousBoardName = projects.find(({ id }) => id === previous?.[0])
        ?.state.boards.find(({ id }) => id === previous[1])?.name;
      const { timeoutMs } = playerAckTiming(window.tableforgePlayerAckTiming);
      if (currentLocations.length) {
        setAttempt((current) => current === move
          ? { ...move, deadline: Date.now() + timeoutMs, previousBoardName }
          : current);
      }
      await publish(projectId, targetId);
      if (!currentLocations.length) setAttempt((current) => current === move ? null : current);
    } catch {
      setAttempt((current) => current?.boardId === targetId ? { ...current, status: 'save-failed' } : current);
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  const action = playerAction(locations, projectId, boardId, attempt, savedBoardId);
  const offBoard = attempt && attempt.boardId !== boardId;
  const failed = attempt?.status === 'save-failed' || attempt?.status === 'timed-out';
  let notice = null;
  if (failed && (action === 'failed' || (offBoard && !attempt.noticeDismissed))) {
    let message = offBoard
      ? `Couldn't move players to ${attempt.targetName || 'the requested board'}.`
      : attempt.status === 'timed-out' ? "Couldn't reach the player view." : "Couldn't move players.";
    if (attempt.previousBoardName) message += ` Players are still on ${attempt.previousBoardName}.`;
    notice = { message, dismissible: offBoard };
  }

  return {
    action,
    notice,
    dismissNotice: () => setAttempt((current) => current === attempt ? { ...current, noticeDismissed: true } : current),
    movePlayers,
    busy: saving || waiting,
    confirmedBoardId,
    hasPlayers: locations.length > 0,
  };
}
