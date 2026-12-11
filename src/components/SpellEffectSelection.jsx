import React, { useLayoutEffect, useRef } from 'react';
import { Copy, Move, Pin, RotateCw, Trash2 } from 'lucide-react';
import { canRotateEffect, casterAimsEffect, followsCaster } from '../lib/spellInspector.js';
import { spellFamily } from '../lib/spellState.js';
import { familyColors, SpellEffect } from './SpellEffectsLayer.jsx';

export function SpellSelectionOutline({ geometry, board, effect, preview, width, height, scale, onDrag }) {
  const { outline, spec, local, spell, origin } = geometry;
  const follows = followsCaster(effect, board, spec);
  const angle = (effect.angle ?? 0) * Math.PI / 180;
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const reach = Math.max(0, ...outline.map(([x, y]) => (x - origin.x) * dx + (y - origin.y) * dy));
  const margin = 6 / scale;
  const distance = Math.max(28 / scale, reach + 12 / scale);
  const outerX = origin.x + dx * distance;
  const outerY = origin.y + dy * distance;
  // Keep the grip within reach if the spell extends past the board.
  const outside = outerX < margin || outerX > width - margin || outerY < margin || outerY > height - margin;
  const handleX = outside ? Math.max(margin, Math.min(width - margin, origin.x + dx * 28 / scale)) : outerX;
  const handleY = outside ? Math.max(margin, Math.min(height - margin, origin.y + dy * 28 / scale)) : outerY;
  const points = outline.map((point) => point.join(',')).join(' ');
  return <svg className="spell-selection-outline fx-ui" width={width} height={height} aria-hidden="true"
    style={familyColors(spellFamily(effect, spell))}>
    {preview && <SpellEffect effect={effect} geometry={geometry} preview isGm />}
    {spec.ring ? <circle className="spell-selection-edge" cx={origin.x} cy={origin.y} r={local.r} />
      : <polygon className="spell-selection-edge" points={points} />}
    <circle className={follows ? 'spell-selection-dot' : 'spell-selection-dot spell-move-handle'}
      cx={origin.x} cy={origin.y} r={5 / scale} onPointerDown={follows ? undefined : (event) => onDrag(event, 'move')} />
    {canRotateEffect(spec) && <circle className="spell-selection-dot spell-rotate-handle"
      cx={handleX} cy={handleY}
      r={5 / scale} onPointerDown={(event) => onDrag(event, 'rotate')} />}
  </svg>;
}

export function SpellEffectFloatBar({ board, effect, geometry, shellRef, boardRef, scale, onDrag, onRotate, onPin, onDuplicate, onDelete }) {
  const ref = useRef(null);
  const { outline, spec, spell } = geometry;
  const xs = outline.map(([x]) => x);
  const centre = (Math.min(...xs) + Math.max(...xs)) / 2;
  const top = Math.min(...outline.map(([, y]) => y));
  useLayoutEffect(() => {
    const bar = ref.current;
    const shell = shellRef.current;
    const position = () => {
      const rect = boardRef.current.getBoundingClientRect();
      const viewport = shell.getBoundingClientRect();
      const host = bar.offsetParent.getBoundingClientRect();
      const left = Math.max(viewport.left + 6, Math.min(rect.left + centre * scale - bar.offsetWidth / 2, viewport.right - bar.offsetWidth - 6));
      const y = Math.max(viewport.top + 6, Math.min(rect.top + top * scale - bar.offsetHeight - 8, viewport.bottom - bar.offsetHeight - 6));
      bar.style.left = `${left - host.left}px`;
      bar.style.top = `${y - host.top}px`;
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(shell);
    observer.observe(bar);
    shell.addEventListener('scroll', position, { passive: true });
    return () => {
      shell.removeEventListener('scroll', position);
      observer.disconnect();
    };
  }, [centre, top, scale, shellRef, boardRef]);
  const aims = casterAimsEffect(effect, board, spec);
  return <div ref={ref} className="spell-effect-floatbar" role="group" aria-label="Placed effect actions">
    {!followsCaster(effect, board, spec) && <button type="button" className="btn btn-icon btn-sm spell-move-handle"
      aria-label={aims ? "Aim" : "Move"} title={aims ? "Aim (drag)" : "Move (drag or Arrow keys)"} onPointerDown={(event) => onDrag(event, 'move')}
      onClick={() => shellRef.current?.focus({ preventScroll: true })}><Move size={16} /></button>}
    {canRotateEffect(spec) && <button type="button" className="btn btn-icon btn-sm" aria-label="Rotate" title="Rotate (R)"
      onClick={(event) => onRotate(effect.id, event.shiftKey)}><RotateCw size={16} /></button>}
    <button type="button" className="btn btn-icon btn-sm" aria-label="Duplicate" title="Duplicate (Ctrl+D)" onClick={onDuplicate}><Copy size={16} /></button>
    {spell.duration.kind === 'instant' && <button type="button" className="btn btn-icon btn-sm" aria-label="Pin" title="Pin (P)"
      aria-pressed={Boolean(effect.pinned)} onClick={() => onPin(effect.id)}><Pin size={16} /></button>}
    <button type="button" className="btn btn-icon btn-sm btn-danger" aria-label="Delete" title="Delete (Del)" onClick={onDelete}><Trash2 size={16} /></button>
  </div>;
}
