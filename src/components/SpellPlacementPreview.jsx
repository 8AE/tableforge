import React, { useCallback, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { isHexBoard } from '../lib/board.js';
import { areaSpec } from '../lib/spellGeometry.js';
import { effectGeometry, formatSpellEffectLabel, spellSideHint } from '../lib/spellEffects.js';
import { spellById } from '../lib/spellLibrary.js';
import {
  isDirectionalSpell, placementCaster, placementGeometryInput, rotateSpellAngle, spellArrowDeltas, spellEffectId,
  spellTokenCenter,
} from '../lib/spellPlacement.js';
import { SpellEffect, familyColors, useMapArtTone } from './SpellEffectsLayer.jsx';

export function SpellPlacementPreview({
  controller, boardRef, placement, board, tile, scale, width, height, backgroundSrc, onReadout, onCommit,
}) {
  const boundsId = useId();
  const mapTone = useMapArtTone(backgroundSrc);
  const pointer = useRef(null);
  const pendingPointer = useRef(null);
  const drag = useRef(null);
  const committed = useRef(false);
  const modifiers = useRef({});
  const keyboardAngle = useRef(null);
  const frame = useRef(0);
  const [preview, setPreview] = useState(null);
  const { spellId, variant } = placement;
  const spec = areaSpec(spellById(spellId), { variant, sizeOverrideFt: placement.sizeFt });
  const caster = placementCaster(board, placement.casterId);
  const casterAims = isDirectionalSpell(spec) && spec.shape !== 'wall' && caster;
  const getPointer = useCallback(() => {
    if (pointer.current) return pointer.current;
    if (casterAims) {
      const center = spellTokenCenter(caster, board);
      return { x: center.x + 1, y: center.y };
    }
    return { x: Math.floor(width / tile / 2), y: Math.floor(height / tile / 2) };
  }, [board, caster, casterAims, width, height, tile]);
  const draft = useCallback(() => placementGeometryInput(placement, board, getPointer(), {
    ...modifiers.current,
    start: drag.current?.origin ? drag.current : undefined,
    angle: keyboardAngle.current ?? placement.angle,
  }), [placement, board, getPointer]);

  const redraw = useCallback(() => {
    const next = draft();
    if (!next) {
      setPreview(null);
      onReadout(null, 0);
      return;
    }
    const { effect, pointerHint } = next;
    const sideHint = spellSideHint(effect, board, tile, pointerHint);
    const geometry = effectGeometry(effect, board, tile, { pointerHint: sideHint, preview: true });
    const labelPoint = getPointer();
    setPreview((previous) => ({
      effect: previous?.geometry === geometry ? previous.effect : effect, geometry, pointer: labelPoint,
    }));
    onReadout(geometry.cells.length, effect.angle, labelPoint);
  }, [board, draft, getPointer, onReadout, tile]);
  const schedule = () => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      flushPointer();
      redraw();
    });
  };
  useLayoutEffect(() => { keyboardAngle.current = null; }, [placement.angle, placement.snap, placement.casterId]);

  // Drop queued work on prop changes so a frame can't restore stale geometry.
  useLayoutEffect(() => {
    redraw();
    return () => {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      pendingPointer.current = null;
    };
  }, [redraw]);

  const updatePointer = (point, event) => {
    const previous = getPointer();
    pointer.current = point;
    modifiers.current = { altKey: event.altKey, shiftKey: event.shiftKey };
    if (previous.x !== point.x || previous.y !== point.y) keyboardAngle.current = null;
  };
  const flushPointer = () => {
    const pending = pendingPointer.current;
    pendingPointer.current = null;
    if (pending) updatePointer(pending.point(), pending.event);
  };
  const place = () => {
    if (committed.current) return;
    const next = draft();
    if (!next) return;
    const sideHint = spellSideHint(next.effect, board, tile, next.pointerHint);
    const id = spellEffectId(globalThis.crypto);
    committed.current = true;
    onCommit({ id, ...next.effect, ...(sideHint ? { sideHint } : {}) });
  };
  useImperativeHandle(controller, () => ({
    move(point, event) {
      if (drag.current && drag.current.id !== event.pointerId) return;
      pendingPointer.current = { point, event };
      schedule();
    },
    down(point, event) {
      if (drag.current) return false;
      pendingPointer.current = null;
      updatePointer(point, event);
      const effect = draft()?.effect;
      if (!effect) return false;
      schedule();
      const origin = isDirectionalSpell(spec) && !casterAims ? { x: effect.x, y: effect.y } : null;
      drag.current = { origin, pointer: point, id: event.pointerId };
      return true;
    },
    up(point, event) {
      if (drag.current?.id !== event.pointerId) return;
      pendingPointer.current = null;
      updatePointer(point, event);
      const onBoard = point.x >= 0 && point.x <= width / tile && point.y >= 0 && point.y <= height / tile;
      if (drag.current.origin || onBoard) place();
      else schedule();
      drag.current = null;
    },
    cancel(pointerId) {
      if (drag.current?.id !== pointerId) return;
      drag.current = null;
      schedule();
    },
    key(action, event) {
      flushPointer();
      if (action === 'move') {
        const [dx, dy] = spellArrowDeltas[event.key];
        const { x, y } = getPointer();
        pointer.current = {
          x: Math.max(0, Math.min(width / tile, x + dx)),
          y: Math.max(0, Math.min(height / tile, y + dy)),
        };
      } else if (action === 'rotate') {
        const angle = draft()?.effect.angle ?? 0;
        keyboardAngle.current = rotateSpellAngle(angle, event.shiftKey, spec, isHexBoard(board));
      } else if (action === 'place') {
        place();
        return;
      }
      schedule();
    },
    modifiers(event) {
      flushPointer();
      if (modifiers.current.altKey === event.altKey && modifiers.current.shiftKey === event.shiftKey) return;
      modifiers.current = { altKey: event.altKey, shiftKey: event.shiftKey };
      schedule();
    },
  }));

  const cells = preview?.geometry.cells;
  const cellPath = useMemo(() => cells?.map(([x, y]) => `M${x * tile} ${y * tile}h${tile}v${tile}h${-tile}Z`).join(''), [cells, tile]);
  if (!preview) return null;
  const { effect, geometry, pointer: labelPoint } = preview;
  const { spell, spec: resolvedSpec } = geometry;
  const { name, size } = formatSpellEffectLabel(spell, resolvedSpec);
  const colors = familyColors(spell.effect.family);
  const label = boardRef.current && createPortal(
    <div className="spell-effect-labels" aria-hidden="true">
      <div className="spell-effect-label spell-placement-label" style={{
        ...colors, left: labelPoint.x * tile, top: labelPoint.y * tile,
        '--spell-label-gap': `${12 / scale}px`,
      }}>
        <span className="spell-effect-label-name">{name}</span>
        <span className="spell-effect-label-size">{size}</span>
        {isDirectionalSpell(resolvedSpec) && <span className="spell-effect-label-size">
          · {Number(effect.angle.toFixed(1))}° <span className="spell-aim-modifier">{placement.snap === 'free' ? 'Shift snap' : 'Alt free'}</span>
        </span>}
      </div>
    </div>, boardRef.current,
  );
  return (
    <g className="spell-effects-layer spell-placement-preview" aria-hidden="true" data-map-tone={mapTone || undefined}
      clipPath={`url(#${boundsId})`} data-x={effect.x} data-y={effect.y} data-angle={effect.angle}>
      <clipPath id={boundsId}><rect width={width} height={height} /></clipPath>
      <SpellEffect effect={effect} geometry={geometry} isGm preview phase="preview" />
      {cellPath && <path className="spell-preview-cells" style={colors} d={cellPath} />}
      {label}
    </g>
  );
}
