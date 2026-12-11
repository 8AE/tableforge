import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { effectGeometry } from '../lib/spellEffects.js';
import { spellVisible } from '../lib/spellState.js';
import { spellById } from '../lib/spellLibrary.js';
import { DISMISS_MS, resolveSpellMotion, sampleFrame, spellPhaseAt, syncSpellTimeline } from '../lib/spellMotion.js';

const motionQuery = '(prefers-reduced-motion: reduce)';
let sessionDowngraded = false;

export function useSpellMotion(choice, isGm) {
  const [reduced, setReduced] = useState(() => window.matchMedia(motionQuery).matches);
  const [downgraded, setDowngraded] = useState(() => sessionDowngraded);
  useEffect(() => {
    const media = window.matchMedia(motionQuery);
    const sync = () => setReduced(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);
  const mode = resolveSpellMotion(choice, { reduced, isGm, cores: navigator.hardwareConcurrency, downgraded });
  return { mode, motionOk: choice === 'full', monitor: choice === 'auto' && mode === 'full', setDowngraded };
}

export function useSpellFrameMonitor(active, setDowngraded) {
  useEffect(() => {
    if (!active) return undefined;
    let sample;
    let frame;
    const tick = (timestamp) => {
      sample = sampleFrame(sample, timestamp);
      if (sample.downgrade) {
        sessionDowngraded = true;
        setDowngraded(true);
      } else {
        frame = requestAnimationFrame(tick);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [active, setDowngraded]);
}

export function spellEntries(board, tile, isGm, opaque = false) {
  return (board.effects || []).flatMap((effect) => {
    const spell = spellById(effect.spellId);
    if (!spell) return [];
    const occluder = Boolean(spell.magicalDarkness) || spell.blocks_vision === 'heavily_obscured';
    if (!isGm && (!spellVisible(effect, spell) || occluder !== opaque)) return [];
    return [{ effect, geometry: effectGeometry(effect, board, tile), tile }];
  });
}

// Keep the timeline above the SVG layers so changing the lighting stack does
// not turn previously observed spells into new casts or lose dismissal snapshots.
export function useSpellTimeline(board, tile, isGm, mode) {
  const current = useMemo(() => spellEntries(board, tile, isGm), [board, tile, isGm]);
  const [timeline, setTimeline] = useState(() => ({
    boardId: board.id, entries: current, known: new Set((board.effects || []).map(({ id }) => id)), now: 0,
  }));
  useLayoutEffect(() => {
    const now = performance.now();
    const known = new Set((board.effects || []).map(({ id }) => id));
    setTimeline((previous) => syncSpellTimeline(previous, board.id, current, known, mode, now));
  }, [board.id, board.effects, current, mode]);

  const { now } = timeline;
  const snapshots = timeline.boardId === board.id ? timeline.entries : current;
  const { entries, deadline } = useMemo(() => {
    let deadline = Infinity;
    const entries = snapshots.flatMap((entry) => {
      const [phase, end] = spellPhaseAt(entry, now);
      if (phase === 'dismiss' && end <= now) return [];
      if (end !== undefined) deadline = Math.min(deadline, end);
      return [{ ...entry, phase }];
    });
    return { entries, deadline };
  }, [snapshots, now]);
  useEffect(() => {
    if (!Number.isFinite(deadline)) return undefined;
    const timer = setTimeout(() => {
      const time = performance.now();
      setTimeline((previous) => {
        const entries = previous.entries.filter(({ dismissAt }) => dismissAt === undefined || dismissAt + DISMISS_MS > time);
        return { ...previous, entries, now: time };
      });
    }, Math.ceil(Math.max(0, deadline - performance.now())));
    return () => clearTimeout(timer);
  }, [deadline, now]);

  return entries;
}
