import { spellEnded } from './spellState.js';
import { spellAnimations } from './spellLibrary.js';

export const DISMISS_MS = 320;
export const HOLD_MS = 1500;
export const LOOP_LIMIT = 8;
export const MAX_DRIFT_PX = 14;

export function spellLoop(spell) {
  return spell.magicalDarkness ? 'void-drift' : spell.effect.animation || spellAnimations[spell.effect.family];
}

export function spellMotionFor(effect, spell, spec, radial, phase, mode, opaque = false) {
  const { family, render_mode: renderMode } = spell.effect;
  const occluder = spec.shape !== 'wall' && renderMode === 'occluder';
  const instant = spell.duration.kind === 'instant' && effect.pinned !== true;
  const variant = spec.shape === 'wall' ? 'cast-wall' : occluder ? 'cast-spread'
    : family === 'lightning' ? 'cast-strike' : ['cone', 'line'].includes(spec.shape) ? 'cast-sweep' : '';
  const castMs = mode === 'reduced' ? 150 : mode === 'low-power' ? 200
    : variant === 'cast-spread' ? 600 : variant === 'cast-strike' ? 300 : 420;
  let loop = spellLoop(spell);
  if (!radial && ['orbit', 'orbit-slow'].includes(loop)) loop = 'phase';

  const active = phase === 'cast' || phase === 'loop';
  if (opaque || !active || mode === 'low-power') loop = null;
  if (loop && mode === 'reduced') loop = spell.duration.kind === 'instant' || occluder || spec.ring ? null : 'slow-pulse';
  const classes = [
    phase === 'preview' && 'is-preview',
    !opaque && phase === 'cast' && 'is-cast',
    !opaque && phase === 'cast' && variant,
    phase === 'dismiss' && 'is-dismiss',
    !opaque && phase === 'fade' && 'is-fading',
    !opaque && phase === 'spent' && 'is-spent',
    instant && !opaque && 'is-instant',
    loop && `anim-${loop}`,
  ].filter(Boolean);
  return { classes, castMs, loop, instant };
}

export function resolveSpellMotion(choice, { reduced, isGm, cores, downgraded }) {
  if (choice === 'full' || choice === 'reduced') return choice;
  if (reduced) return 'reduced';
  if (choice === 'low-power' || downgraded || (!isGm && cores <= 4)) return 'low-power';
  return 'full';
}

export function sampleFrame(previous, timestamp) {
  const gap = timestamp - previous?.timestamp;
  if (!(gap > 0 && gap <= 250)) return { timestamp, frames: [timestamp], start: 0, slowGaps: 0, downgrade: false };

  // Keep the shortest full-frame window covering at least two seconds.
  // Track the mean and the number of slow gaps in amortized O(1) time.
  let { frames, start, slowGaps } = previous;
  frames.push(timestamp);
  if (gap > 24) slowGaps++;
  while (timestamp - frames[start + 1] >= 2000) {
    if (frames[start + 1] - frames[start] > 24) slowGaps--;
    start++;
  }
  const elapsed = timestamp - frames[start];
  const gaps = frames.length - start - 1;
  const downgrade = elapsed >= 2000 && elapsed / gaps > 24 && slowGaps > gaps / 2;
  if (start > 128 && start * 2 >= frames.length) {
    frames = frames.slice(start);
    start = 0;
  }
  return { timestamp, frames, start, slowGaps, downgrade };
}

export function spellPhaseAt(entry, now) {
  const { effect, geometry: { spell }, castEnd, dismissAt } = entry;
  if (dismissAt !== undefined) return ['dismiss', dismissAt + DISMISS_MS];
  const instant = spell.duration.kind === 'instant' && effect.pinned !== true;
  if (spellEnded(effect, spell)) return ['spent'];
  if (now < castEnd) return ['cast', castEnd];
  if (!instant) return ['loop'];
  const fadeAt = entry.fadeAt ?? (castEnd === undefined ? undefined : castEnd + HOLD_MS);
  if (fadeAt === undefined) return ['spent'];
  if (now < fadeAt) return ['loop', fadeAt];
  if (now < fadeAt + DISMISS_MS) return ['fade', fadeAt + DISMISS_MS];
  return ['spent'];
}

export function syncSpellTimeline(previous, boardId, current, known, mode, now, ending = new Set()) {
  if (boardId !== previous.boardId) return { boardId, entries: current, known, now };
  const active = previous.entries.filter(({ dismissAt }) => dismissAt === undefined);
  if (active.length === current.length
    && previous.entries.every(({ effect, dismissAt }) => dismissAt === undefined || !known.has(effect.id) || ending.has(effect.id))
    && known.size === previous.known.size
    && [...known].every((id) => previous.known.has(id))
    && current.every(({ effect, geometry }, i) => geometry === active[i].geometry
      && effect.id === active[i].effect.id && effect.pinned === active[i].effect.pinned
      && effect.family === active[i].effect.family && effect.roundsLeft === active[i].effect.roundsLeft
      && effect.visibleToPlayers === active[i].effect.visibleToPlayers)) return previous;

  const old = new Map(active.map((entry) => [entry.effect.id, entry]));
  const entries = current.map((entry) => {
    const { effect, geometry: { spell, spec, local } } = entry;
    const prior = old.get(effect.id);
    const castEnd = previous.known.has(effect.id) ? prior?.castEnd
      : now + spellMotionFor(effect, spell, spec, local.radial, 'cast', mode).castMs;
    let fadeAt;
    if (spell.duration.kind === 'instant' && effect.pinned !== true) {
      fadeAt = prior?.fadeAt;
      if (prior?.effect.pinned === true && (castEnd === undefined || now >= castEnd + HOLD_MS)) fadeAt = now;
    }
    return { ...entry, castEnd, fadeAt };
  });
  const activeIds = new Set(entries.map(({ effect }) => effect.id));
  for (const entry of previous.entries) {
    const { id } = entry.effect;
    // Visibility edits drop the snapshot, while ended effects can finish their exit.
    if (activeIds.has(id) || (known.has(id) && !ending.has(id))
      || (entry.dismissAt !== undefined && entry.dismissAt + DISMISS_MS <= now)) continue;
    const wasSpent = entry.wasSpent ?? (spellPhaseAt(entry, now)[0] === 'spent');
    entries.push({ ...entry, wasSpent, dismissAt: entry.dismissAt ?? now });
  }
  return { boardId, entries, known, now };
}

export function applyLoopBudget(entries) {
  const enabled = new Set(entries.filter(({ motion }) => motion.loop).slice(-LOOP_LIMIT));
  return entries.map((entry) => ({ ...entry, frozen: Boolean(entry.motion.loop && !enabled.has(entry)) }));
}

export function observeSpellLoops(probes, setPaused, Observer = globalThis.IntersectionObserver) {
  if (!Observer) return undefined;
  const ids = new Set(probes.values());
  setPaused((previous) => {
    const next = new Set([...previous].filter((id) => ids.has(id)));
    return next.size === previous.size ? previous : next;
  });
  if (!probes.size) return undefined;

  let current = true;
  const observer = new Observer((changes) => {
    if (!current) return;
    setPaused((previous) => {
      const next = new Set(previous);
      for (const { target, isIntersecting } of changes) {
        const id = probes.get(target);
        if (isIntersecting) next.delete(id);
        else next.add(id);
      }
      return next.size === previous.size && [...next].every((id) => previous.has(id)) ? previous : next;
    });
  });
  probes.forEach((id, node) => observer.observe(node));
  return () => {
    current = false;
    observer.disconnect();
  };
}

export function monitorSpellFrames(onDowngrade, requestFrame, cancelFrame) {
  let sample;
  const tick = (timestamp) => {
    sample = sampleFrame(sample, timestamp);
    if (sample.downgrade) onDowngrade();
    else frame = requestFrame(tick);
  };
  let frame = requestFrame(tick);
  return () => cancelFrame(frame);
}
