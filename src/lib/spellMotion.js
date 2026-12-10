import { spellAnimations } from './spellLibrary.js';

export const DISMISS_MS = 320;
export const HOLD_MS = 1500;
export const LOOP_LIMIT = 8;

export function spellMotionFor(effect, spell, spec, radial, phase, mode, opaque = false) {
  const { family, animation, render_mode: renderMode } = spell.effect;
  const occluder = spec.shape !== 'wall' && renderMode === 'occluder';
  const instant = spell.duration.kind === 'instant' && effect.pinned !== true;
  const variant = spec.shape === 'wall' ? 'cast-wall' : occluder ? 'cast-spread'
    : family === 'lightning' ? 'cast-strike' : ['cone', 'line'].includes(spec.shape) ? 'cast-sweep' : '';
  const castMs = mode === 'reduced' ? 150 : mode === 'low-power' ? 200
    : variant === 'cast-spread' ? 600 : variant === 'cast-strike' ? 300 : 420;
  let loop = spell.magicalDarkness ? 'void-drift' : animation || spellAnimations[family];
  if (!radial && ['orbit', 'orbit-slow'].includes(loop)) loop = 'phase';

  const active = phase === 'cast' || phase === 'loop';
  if (opaque || !active || mode === 'low-power') loop = null;
  if (loop && mode === 'reduced') loop = spell.duration.kind === 'instant' || occluder || spec.ring ? null : 'slow-pulse';
  const classes = [
    phase === 'preview' && 'is-preview',
    !opaque && phase === 'cast' && 'is-cast',
    !opaque && phase === 'cast' && variant,
    !opaque && phase === 'dismiss' && 'is-dismiss',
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
  const slowMs = gap > 24 && gap <= 250 ? previous.slowMs + gap : 0;
  return { timestamp, slowMs, downgrade: slowMs >= 2000 };
}

export function spellPhaseAt(entry, now) {
  const { effect, geometry: { spell }, castEnd, dismissAt } = entry;
  if (dismissAt !== undefined) return ['dismiss', dismissAt + DISMISS_MS];
  const instant = spell.duration.kind === 'instant' && effect.pinned !== true;
  if (castEnd === undefined) return [instant ? 'spent' : 'loop'];
  if (now < castEnd) return ['cast', castEnd];
  if (!instant) return ['loop'];
  const fadeAt = castEnd + HOLD_MS;
  if (now < fadeAt) return ['loop', fadeAt];
  if (now < fadeAt + DISMISS_MS) return ['fade', fadeAt + DISMISS_MS];
  return ['spent'];
}

export function syncSpellTimeline(previous, boardId, current, known, mode, now) {
  if (boardId !== previous.boardId) return { boardId, entries: current, known, now };
  const active = previous.entries.filter(({ dismissAt }) => dismissAt === undefined);
  if (active.length === current.length && known.size === previous.known.size
    && [...known].every((id) => previous.known.has(id))
    && current.every(({ effect, geometry }, i) => geometry === active[i].geometry
      && effect.id === active[i].effect.id && effect.pinned === active[i].effect.pinned)) return previous;

  const old = new Map(active.map((entry) => [entry.effect.id, entry]));
  const entries = current.map((entry) => {
    const { effect, geometry: { spell, spec, local } } = entry;
    const castEnd = previous.known.has(effect.id) ? old.get(effect.id)?.castEnd
      : now + spellMotionFor(effect, spell, spec, local.radial, 'cast', mode).castMs;
    return { ...entry, castEnd };
  });
  for (const entry of previous.entries) {
    // A visibility edit takes effect immediately on the TV.
    if (known.has(entry.effect.id) || (entry.dismissAt !== undefined && entry.dismissAt + DISMISS_MS <= now)) continue;
    const wasSpent = entry.wasSpent ?? (spellPhaseAt(entry, now)[0] === 'spent');
    entries.push({ ...entry, wasSpent, dismissAt: entry.dismissAt ?? now });
  }
  return { boardId, entries, known, now };
}
