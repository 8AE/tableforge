import React, { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { lightBlockingWalls } from '../lib/lighting5e.js';
import { mapArtToneForSource } from '../lib/mapArtTone.js';
import { boardPixelSize, normalizeGrid } from '../lib/board.js';
import { effectGeometry, formatSpellEffectLabel, spellCasterCenter, spellWallSignature } from '../lib/spellEffects.js';
import { spellById } from '../lib/spellLibrary.js';
import { layoutSpellLabels } from '../lib/spellLabelLayout.js';
import { toWorld } from '../lib/spellGeometry.js';

function useMapArtTone(src) {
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

function familyColors(family) {
  return { '--fx-deep': `var(--fx-${family}-deep)`, '--fx-tint': `var(--fx-${family}-tint)` };
}

function Effect({ effect, geometry, tile, isGm, hatchId, opaque }) {
  const clipId = useId();
  const { spell, spec, outline, clip } = geometry;
  const { family, render_mode: mode } = spell.effect;
  const isWall = spec.shape === 'wall';
  const occluder = !isWall && mode === 'occluder';
  const d = `M${outline.map((point) => point.join(' ')).join('L')}Z`;
  const style = opaque ? undefined : familyColors(family);
  const className = [
    'fx', spec.shape === 'emanation' && 'fx-emanation', isWall && 'fx-barrier',
    occluder && (spell.magicalDarkness ? 'fx-void' : 'fx-fog'),
    spell.blocks_vision === 'lightly_obscured' && 'fx-light-obscure',
  ].filter(Boolean).join(' ');
  const accessible = isGm
    ? { role: 'img', 'aria-label': formatSpellEffectLabel(spell, spec).ariaLabel }
    : { 'aria-hidden': true };

  const cx = effect.x * tile;
  const cy = effect.y * tile;
  const radius = spec.ring ? Math.hypot(outline[0][0] - cx, outline[0][1] - cy) : undefined;

  return (
    <g className={className} style={style} {...accessible}>
      {clip && <clipPath id={clipId}><polygon points={clip.map((point) => point.join(',')).join(' ')} /></clipPath>}
      <g clipPath={clip ? `url(#${clipId})` : undefined}>
        {spec.ring ? (
          <>
            {spec.enclosesInterior && <circle className="fx-enclosed" cx={cx} cy={cy} r={radius} />}
            <circle className="fx-ring" cx={cx} cy={cy} r={radius}
              style={{ '--fx-band': `${radius * spec.thickness_ft / spec.ring_radius_ft}px` }} />
            <circle className="fx-edge" cx={cx} cy={cy} r={radius} />
          </>
        ) : (
          <>
            <path className="fx-fill" d={d} />
            {!isWall && !occluder && (spell.difficult_terrain || family === 'control')
              && <path d={d} fill={`url(#${hatchId})`} />}
            {!opaque && <><path className="fx-halo" d={d} /><path className="fx-edge" d={d} /></>}
          </>
        )}
      </g>
    </g>
  );
}

function sameEffects(a, b) {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

function sameGeometryInputs(a, b) {
  return a.tile === b.tile && a.board.columns === b.board.columns && a.board.rows === b.board.rows
    && normalizeGrid(a.board.grid || { mode: a.board.gridMode }).mode === normalizeGrid(b.board.grid || { mode: b.board.gridMode }).mode
    && sameEffects(a.board.effects, b.board.effects);
}

export const SpellEffectsLayer = memo(function SpellEffectsLayer({ board, tile, isGm, backgroundSrc, opaque = false, mask }) {
  const tone = useMapArtTone(backgroundSrc);
  const hatchId = useId();
  const boardClipId = useId();
  const entries = (board.effects || []).flatMap((effect) => {
    const spell = spellById(effect.spellId);
    if (!spell) return [];
    const occluder = Boolean(spell.magicalDarkness) || spell.blocks_vision === 'heavily_obscured';
    if (!isGm && (!(effect.visibleToPlayers ?? spell.effect.visible_to_players_default) || occluder !== opaque)) return [];
    return [[effect, effectGeometry(effect, board, tile)]];
  });
  if (!entries.length) return null;
  const { width, height } = boardPixelSize(board);

  return (
    <g className="spell-effects-layer" mask={mask} clipPath={`url(#${boardClipId})`} data-map-tone={tone || undefined} aria-hidden={isGm ? undefined : true}>
      <clipPath id={boardClipId}>
        <rect width={width} height={height} />
      </clipPath>
      {entries.some(([, { spell, spec }]) => {
        return spec.shape !== 'wall' && spell.effect.render_mode !== 'occluder' && (spell.difficult_terrain || spell.effect.family === 'control');
      }) && (
        <pattern id={hatchId} width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <path d="M0 0V12" stroke="var(--ink)" strokeOpacity="0.22" strokeWidth="2" />
        </pattern>
      )}
      {entries.map(([effect, geometry], index) => (
        <Effect key={`${effect.id}:${index}`} effect={effect} geometry={geometry} tile={tile} isGm={isGm} hatchId={hatchId} opaque={opaque} />
      ))}
    </g>
  );
}, (a, b) => a.board.id === b.board.id && a.mask === b.mask && a.opaque === b.opaque && a.isGm === b.isGm && a.backgroundSrc === b.backgroundSrc && sameGeometryInputs(a, b)
  && (a.board.tokens === b.board.tokens || (a.board.effects || []).every((effect) => {
    if (!effect.casterId) return true;
    const previous = spellCasterCenter(effect, a.board);
    const next = spellCasterCenter(effect, b.board);
    return previous?.x === next?.x && previous?.y === next?.y;
  }))
  && ((a.board.lighting?.walls === b.board.lighting?.walls && a.board.doors === b.board.doors)
    || spellWallSignature(lightBlockingWalls(a.board)) === spellWallSignature(lightBlockingWalls(b.board))));

const LABEL_GAP = 12;

export const SpellEffectLabels = memo(function SpellEffectLabels({ board, tile, scale, strokeZoom }) {
  const layer = useRef(null);
  const [layout, setLayout] = useState(null);
  const labels = useMemo(() => (board.effects || []).flatMap((effect, index) => {
    const geometry = effectGeometry(effect, board, tile);
    if (!geometry) return [];
    const { spell, spec, outline } = geometry;
    const { name, size } = formatSpellEffectLabel(spell, spec);
    const x = effect.x * tile;
    const y = effect.y * tile;
    const directional = ['line', 'cone'].includes(spec.shape) || spec.selfOrigin || (spec.shape === 'wall' && !spec.ring);
    const radians = (effect.angle % 360) * Math.PI / 180;
    const reach = Math.max(...outline.map(([px, py]) => (px - x) * Math.cos(radians) + (py - y) * Math.sin(radians)));
    const offset = directional ? Math.min(reach / 2, tile * 3) : 0;
    const [[left, top]] = toWorld([[offset, 0]], x, y, effect.angle);
    return [{ id: `${effect.id}:${index}`, left, top, name, size, family: spell.effect.family }];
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
      {labels.map(({ id, left, top, name, size, family }) => {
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
          </div>
        );
      })}
    </div>
  );
}, (a, b) => a.scale === b.scale && a.strokeZoom === b.strokeZoom && sameGeometryInputs(a, b));
