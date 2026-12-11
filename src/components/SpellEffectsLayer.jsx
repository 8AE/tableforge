import { EyeOff } from 'lucide-react';
import { spellFamily, spellVisibleOnTv } from '../lib/spellState.js';
import React, { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { pointInPolygon } from '../lib/lighting5e.js';
import { mapArtToneForSource } from '../lib/mapArtTone.js';
import { boardPixelSize, normalizeGrid } from '../lib/board.js';
import { effectGeometry, formatSpellEffectLabel } from '../lib/spellEffects.js';
import { spellEntries, useSpellFrameMonitor } from '../hooks/useSpellMotion.js';
import { LOOP_LIMIT, MAX_DRIFT_PX, spellMotionFor, spellPhaseAt } from '../lib/spellMotion.js';
import { layoutSpellLabels } from '../lib/spellLabelLayout.js';
import { toWorld } from '../lib/spellGeometry.js';

export function useMapArtTone(src) {
  const [sample, setSample] = useState(null);
  useEffect(() => {
    if (!src) return;
    let current = true;
    mapArtToneForSource(src).then((tone) => {
      if (current) setSample({ src, tone });
    });
    return () => { current = false; };
  }, [src]);
  return sample?.src === src ? sample?.tone : undefined;
}

export function familyColors(family) {
  return { '--fx-deep': `var(--fx-${family}-deep)`, '--fx-tint': `var(--fx-${family}-tint)` };
}

const pathFor = (points) => `M${points.map((point) => point.join(' ')).join('L')}Z`;

function EffectLoop({ loop, local, d, shape, hatchClip }) {
  const [left, top, right, bottom] = local.bbox;
  if (loop === 'flicker') {
    return <g className="fx-anim">
      {shape === 'line' && <path d={`M0 0H${right}`} stroke="#fff" strokeWidth="3" fill="none" />}
      <path d={d} stroke="var(--fx-tint)" strokeWidth="3.5" fill="var(--fx-tint)" fillOpacity=".18" />
    </g>;
  }
  if (loop === 'hatch-slide' || loop === 'hatch-pulse') {
    const pitch = 14;
    const span = bottom - top;
    const lines = [];
    for (let x = left - span - pitch; x < right + pitch; x += pitch) {
      lines.push(<line key={x} x1={x} y1={bottom} x2={x + span} y2={top} />);
    }
    return <>
      <clipPath id={hatchClip}><path d={d} /></clipPath>
      <g clipPath={`url(#${hatchClip})`} className="fx-hatch">
        <g className="fx-anim" style={{ '--hp': loop === 'hatch-slide' ? '14px' : '0px' }}>{lines}</g>
      </g>
    </>;
  }
  const styles = {
    shockwave: { strokeWidth: 3 },
    'edge-shimmer': { stroke: '#fff', strokeWidth: 3.5, strokeDasharray: '1.5 9', strokeLinecap: 'round' },
    drift: { opacity: .28, '--d': `${Math.max(4, Math.min(MAX_DRIFT_PX, (local.r || 60) * .05)).toFixed(1)}px` },
    'void-drift': { stroke: '#000', strokeWidth: 10, strokeOpacity: .35, '--d': '3px' },
    'edge-breathe': { strokeWidth: 8 },
    orbit: { stroke: '#fff', strokeOpacity: .85, strokeDasharray: '3 11' },
    'orbit-slow': { stroke: '#fff', strokeOpacity: .85, strokeDasharray: '16 10' },
  };
  const solid = ['seep', 'phase', 'breathe', 'glow', 'drift'].includes(loop);
  return <path d={d} className={`fx-anim${solid ? ' solid' : ''}${loop === 'slow-pulse' ? ' fx-pulse-fill' : ''}`}
    transform={loop === 'glow' ? 'scale(.72)' : undefined} style={styles[loop]} />;
}

// Snapshot before React changes the cast or fade class on the enclosing group.
export class EffectBody extends React.Component {
  node = React.createRef();

  getSnapshotBeforeUpdate(previous) {
    if (this.props.phase === 'dismiss' && previous.phase !== 'dismiss') {
      const { opacity, transform } = getComputedStyle(this.node.current);
      return { opacity, transform };
    }
    return null;
  }

  componentDidUpdate(previous, state, snapshot) {
    const { style } = this.node.current;
    if (snapshot) {
      style.setProperty('--fx-fade-from', snapshot.opacity);
      style.setProperty('--fx-fade-from-transform', snapshot.transform);
    } else if (previous.phase === 'dismiss' && this.props.phase !== 'dismiss') {
      style.removeProperty('--fx-fade-from');
      style.removeProperty('--fx-fade-from-transform');
    }
  }

  render() {
    return <g ref={this.node} className="fx-body">{this.props.children}</g>;
  }
}

export const SpellEffect = memo(function SpellEffect({
  effect, geometry, isGm, hatchId, opaque, phase = 'loop', preview = false, mode = 'full',
  frozen = false, paused = false, wasSpent = false, motion, clearInterior = false,
}) {
  const clipId = useId();
  const { spell, spec, local, clip } = geometry;
  const { family, render_mode: renderMode } = spell.effect;
  const isWall = spec.shape === 'wall';
  const occluder = !isWall && renderMode === 'occluder';
  const d = pathFor(local.pts);
  const coloredFog = opaque && spell.blocks_vision === 'heavily_obscured' && family !== 'obscure';
  const { classes, loop } = preview || !motion
    ? spellMotionFor(effect, spell, spec, local.radial, preview ? 'preview' : phase, mode, opaque) : motion;
  const spent = wasSpent || (!opaque && phase === 'spent');
  const className = [
    'fx', spec.shape === 'emanation' && 'fx-emanation', isWall && 'fx-barrier',
    occluder && (spell.magicalDarkness ? 'fx-void' : 'fx-fog'),
    spell.blocks_vision === 'lightly_obscured' && 'fx-light-obscure',
    ...classes, wasSpent && 'is-spent', frozen && 'is-frozen', paused && 'is-paused',
  ].filter(Boolean).join(' ');
  const accessible = isGm && !preview ? {
    role: 'img', 'aria-label': formatSpellEffectLabel(spell, spec, effect).ariaLabel,
  } : { 'aria-hidden': true };
  const useFamilyColors = !spent && (!opaque || isWall || coloredFog || clearInterior);
  const showLoop = loop && !frozen;
  const pulse = showLoop && loop === 'slow-pulse';

  return (
    <g className={className} style={useFamilyColors ? familyColors(spellFamily(effect, spell)) : undefined} {...accessible}>
      {clip && <clipPath id={clipId}><polygon points={clip.map((point) => point.join(',')).join(' ')} /></clipPath>}
      <g clipPath={clip ? `url(#${clipId})` : undefined}>
        <g transform={`translate(${geometry.origin.x} ${geometry.origin.y}) rotate(${effect.angle ?? 0})`}>
          <EffectBody phase={phase}>
            {spec.ring ? (
              <>
                {spec.enclosesInterior && <circle className="fx-enclosed" r={local.r} />}
                <circle className="fx-ring" r={local.r} style={{ '--fx-band': `${local.thicknessPx}px` }} />
                {showLoop && <EffectLoop loop={loop} local={local} d={d} shape={spec.shape} hatchClip={`${clipId}-h`} />}
                <circle className="fx-edge" r={local.r} />
              </>
            ) : (
              <>
                {!pulse && !clearInterior && <path className="fx-fill" d={d} />}
                {coloredFog && <path className="fx-fog-wash" d={d} />}
                {clearInterior && <path className="fx-edge" d={d} />}
                {!preview && phase !== 'preview' && !isWall && !occluder && (spell.difficult_terrain || family === 'control')
                  && <path d={d} fill={`url(#${hatchId})`} />}
                {showLoop && <EffectLoop loop={loop} local={local} d={d} shape={spec.shape} hatchClip={`${clipId}-h`} />}
                {!opaque && <><path className="fx-halo" d={d} /><path className="fx-edge" d={d} /></>}
              </>
            )}
            {(['cone', 'line'].includes(spec.shape) || (spec.shape === 'cube' && spec.selfOrigin))
              && <circle className="fx-origin" r="4" />}
          </EffectBody>
        </g>
      </g>
    </g>
  );
});

function sameEffects(a, b) {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

function sameGeometryInputs(a, b) {
  return a.tile === b.tile && a.board.columns === b.board.columns && a.board.rows === b.board.rows
    && normalizeGrid(a.board.grid || { mode: a.board.gridMode }).mode === normalizeGrid(b.board.grid || { mode: b.board.gridMode }).mode
    && a.board.tokens === b.board.tokens && a.board.spellTemplates === b.board.spellTemplates
    && a.board.lighting?.walls === b.board.lighting?.walls && a.board.doors === b.board.doors
    && sameEffects(a.board.effects, b.board.effects);
}

function useOffscreenLoops(layer, entries) {
  const [paused, setPaused] = useState(() => new Set());
  useEffect(() => {
    if (!layer.current || typeof IntersectionObserver === 'undefined') return undefined;
    const probes = layer.current.querySelectorAll('[data-fx-probe]');
    const ids = new Set(Array.from(probes, (probe) => entries[Number(probe.dataset.fxProbe)].effect.id));
    setPaused((previous) => {
      const next = new Set([...previous].filter((id) => ids.has(id)));
      return next.size === previous.size ? previous : next;
    });
    if (!probes.length) return undefined;
    let current = true;
    const observer = new IntersectionObserver((changes) => {
      if (!current) return;
      setPaused((previous) => {
        const next = new Set(previous);
        let changed = false;
        for (const { target, isIntersecting } of changes) {
          const id = entries[Number(target.dataset.fxProbe)].effect.id;
          if (isIntersecting) changed = next.delete(id) || changed;
          else if (!next.has(id)) {
            next.add(id);
            changed = true;
          }
        }
        return changed ? next : previous;
      });
    });
    probes.forEach((probe) => observer.observe(probe));
    return () => {
      current = false;
      observer.disconnect();
    };
  }, [layer, entries]);
  return paused;
}

function useRunningMotion(layer, monitor, entries, paused) {
  const [running, setRunning] = useState(false);
  useEffect(() => {
    const node = layer.current;
    if (!monitor || !node?.getAnimations) return undefined;
    // Check on commits and animation events. The frame monitor only reads timestamps.
    const sync = () => setRunning(node.getAnimations({ subtree: true }).some(({ effect, playState }) =>
      playState === 'running' && effect?.target?.matches('.fx-anim, .is-cast .fx-body')));
    sync();
    node.addEventListener('animationend', sync);
    node.addEventListener('animationcancel', sync);
    return () => {
      node.removeEventListener('animationend', sync);
      node.removeEventListener('animationcancel', sync);
    };
  }, [layer, monitor, entries, paused]);
  return monitor && entries.length > 0 && running;
}

function LoopProbe({ outline, index }) {
  const x = outline.map(([px]) => px);
  const y = outline.map(([, py]) => py);
  const left = Math.min(...x);
  const top = Math.min(...y);
  // This unanimated world-space box keeps animation transforms out of visibility tracking.
  return <rect data-fx-probe={index} x={left} y={top}
    width={Math.max(...x) - left} height={Math.max(...y) - top} opacity="0" aria-hidden="true" />;
}

export const SpellEffectsLayer = memo(function SpellEffectsLayer({
  board, tile, isGm, backgroundSrc, opaque = false, mask, darknessMask, lightMask, darknessZones, timeline, seenTokenIds, occluderIds, openHuts,
  mode = 'full', motionOk = false, monitor = false, setDowngraded,
}) {
  const tone = useMapArtTone(backgroundSrc);
  const hatchId = useId();
  const boardClipId = useId();
  const layer = useRef(null);
  const snapshots = useMemo(() => timeline ?? spellEntries(board, tile, isGm, opaque), [timeline, board, tile, isGm, opaque]);
  const entries = useMemo(() => {
    const list = snapshots.flatMap((entry) => {
      const { effect, geometry: { spell, spec, local } } = entry;
      const phase = entry.phase ?? spellPhaseAt(entry, 0)[0];
      if (lightMask && spell.effect_kind === 'light' && darknessZones.some((zone) => pointInPolygon(entry.geometry.origin, zone))) return [];
      if (!isGm && (!spellVisibleOnTv(effect, spell, board, entry.wasSpent ? 'spent' : phase, seenTokenIds)
        || (opaque && occluderIds && !occluderIds.has(effect.id)))) return [];
      return [{ ...entry, phase, motion: spellMotionFor(effect, spell, spec, local.radial, phase, mode, opaque) }];
    });
    const enabled = new Set(list.filter(({ motion }) => motion.loop).slice(-LOOP_LIMIT));
    return list.map((entry) => ({ ...entry, frozen: Boolean(entry.motion.loop && !enabled.has(entry)) }));
  }, [snapshots, board, isGm, opaque, mode, seenTokenIds, occluderIds, lightMask, darknessZones]);
  const paused = useOffscreenLoops(layer, entries);
  const running = useRunningMotion(layer, monitor, entries, paused);
  useSpellFrameMonitor(running, setDowngraded);
  if (!entries.length) return null;
  const { width, height } = boardPixelSize(board);

  return (
    <g ref={layer} className={`spell-effects-layer ${mode}${motionOk ? ' motion-ok' : ''}`}
      mask={mask} clipPath={`url(#${boardClipId})`} data-map-tone={tone || undefined} aria-hidden={isGm ? undefined : true}>
      <clipPath id={boardClipId}>
        <rect width={width} height={height} />
      </clipPath>
      {entries.some(({ geometry: { spell, spec } }) => {
        return spec.shape !== 'wall' && spell.effect.render_mode !== 'occluder' && (spell.difficult_terrain || spell.effect.family === 'control');
      }) && (
        <pattern id={hatchId} width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <path d="M0 0V12" stroke="var(--ink)" strokeOpacity="0.22" strokeWidth="2" />
        </pattern>
      )}
      {entries.map(({ effect, geometry, phase, motion, frozen, wasSpent }, index) => (
        <g key={effect.id} mask={geometry.spell.magicalDarkness ? darknessMask : geometry.spell.effect_kind === 'light' ? lightMask : undefined}>
          {motion.loop && !frozen && <LoopProbe outline={geometry.outline} index={index} />}
          <SpellEffect effect={effect} geometry={geometry} isGm={isGm} hatchId={hatchId}
            opaque={opaque} clearInterior={openHuts?.has(effect.id)} phase={phase} mode={mode} motion={motion} wasSpent={wasSpent} frozen={frozen} paused={paused.has(effect.id)} />
        </g>
      ))}
    </g>
  );
});

const LABEL_GAP = 12;

export const SpellEffectLabels = memo(function SpellEffectLabels({ board, tile, scale, strokeZoom }) {
  const layer = useRef(null);
  const [layout, setLayout] = useState(null);
  const labels = useMemo(() => (board.effects || []).flatMap((effect, index) => {
    const geometry = effectGeometry(effect, board, tile);
    if (!geometry) return [];
    const { spell, spec, outline } = geometry;
    const label = formatSpellEffectLabel(spell, spec, effect);
    const { x, y } = geometry.origin;
    const directional = ['line', 'cone'].includes(spec.shape) || spec.selfOrigin || (spec.shape === 'wall' && !spec.ring);
    const angle = effect.angle ?? 0;
    const radians = (angle % 360) * Math.PI / 180;
    const reach = Math.max(...outline.map(([px, py]) => (px - x) * Math.cos(radians) + (py - y) * Math.sin(radians)));
    const offset = directional ? Math.min(reach / 2, tile * 3) : 0;
    const [[left, top]] = toWorld([[offset, 0]], x, y, angle);
    return [{ id: `${effect.id}:${index}`, left, top, ...label }];
  }), [board, tile]);

  useLayoutEffect(() => {
    if (!layer.current) return;
    const nodes = layer.current.querySelectorAll('.spell-effect-label');
    const items = labels.map(({ id, left, top }, i) => {
      const { width, height } = nodes[i].getBoundingClientRect();
      return { id, anchor: { x: left * scale, y: (top + LABEL_GAP / strokeZoom) * scale }, width, height };
    });
    setLayout(new Map(layoutSpellLabels(items).map((position) => [position.id, position])));
  }, [labels, scale, strokeZoom]);

  if (!labels.length) return null;
  return (
    <div className="spell-effect-labels" ref={layer} aria-hidden="true">
      <svg className="spell-effect-leaders">
        {labels.map(({ id }) => {
          const position = layout?.get(id);
          if (!position?.leader) return null;
          return <line key={id} x1={position.x1 / scale} y1={position.y1 / scale - LABEL_GAP / strokeZoom}
            x2={position.x2 / scale} y2={position.y2 / scale} />;
        })}
      </svg>
      {labels.map(({ id, left, top, name, size, family, hidden, ended }) => {
        const position = layout?.get(id);
        return (
          <div className="spell-effect-label" key={id} style={{
            left: left + (position?.dx || 0) / scale,
            top: top + (position?.dy || 0) / scale,
            '--spell-label-gap': `${LABEL_GAP}px`,
            ...familyColors(family),
          }}>
            <span className="spell-effect-label-name">{name}</span>
            <span className="spell-effect-label-size">{size}</span>
            {ended && <span className="spell-inspector-chip">Ended</span>}
            {hidden && <EyeOff size={13} />}
          </div>
        );
      })}
    </div>
  );
}, (a, b) => a.scale === b.scale && a.strokeZoom === b.strokeZoom && sameGeometryInputs(a, b));
