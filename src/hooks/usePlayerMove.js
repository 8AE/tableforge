import { useEffect, useRef, useState } from 'react';
import { confirmedLocation, playerAction, playerAckTiming } from '../lib/playerPresence';

async function readLocations(signal = AbortSignal.timeout(2500)) {
  const response = await fetch('/api/players', { cache: 'no-store', signal });
  if (!response.ok) throw new Error('Unable to read player presence.');
  const { players } = await response.json();
  return players.map(({ projectId, boardId }) => [projectId, boardId]);
}

export function usePlayerMove({ projectId, boardId, savedBoardId, projects, publish }) {
  const [locations, setLocations] = useState([]);
  const [attempt, setAttempt] = useState(null);
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  const waiting = attempt?.status === 'pending';

  useEffect(() => {
    const controller = new AbortController();
    let timer;
    async function poll() {
      try {
        const next = await readLocations(AbortSignal.any([controller.signal, AbortSignal.timeout(2500)]));
        if (!controller.signal.aborted) setLocations(next);
      } catch {
        // Keep the last presence snapshot until the next successful read.
      }
      if (!controller.signal.aborted) {
        timer = setTimeout(poll, waiting ? playerAckTiming(window.tableforgePlayerAckTiming).pollMs : 1000);
      }
    }
    poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [waiting]);

  useEffect(() => {
    setAttempt((current) => current?.boardId === boardId ? current : null);
  }, [boardId]);

  const liveLocation = confirmedLocation(locations);
  const confirmedBoardId = liveLocation?.[0] === projectId ? liveLocation[1] : null;
  useEffect(() => {
    if (!attempt || confirmedBoardId !== attempt.boardId) return;
    if (attempt.status === 'timed-out' || (attempt.status === 'pending' && !saving)) setAttempt(null);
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
    const move = { boardId: targetId, status: 'pending' };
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

  return {
    action: playerAction(locations, projectId, boardId, attempt, savedBoardId),
    previousBoardName: attempt?.boardId === boardId && attempt.status === 'timed-out' ? attempt.previousBoardName : null,
    movePlayers,
    busy: saving || waiting,
    confirmedBoardId,
    hasPlayers: locations.length > 0,
  };
}
