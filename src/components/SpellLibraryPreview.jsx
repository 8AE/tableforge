import React, { memo, useId, useMemo } from 'react';
import { areaSpec, outline } from '../lib/spellGeometry.js';
import { SpellEffect } from './SpellEffectsLayer.jsx';

export const SpellLibraryPreview = memo(function SpellLibraryPreview({ spell, variant = 'main', animated, detail = false }) {
  const hatchId = useId();
  const geometry = useMemo(() => {
    const spec = areaSpec(spell, { variant });
    const [left, top, right, bottom] = outline(spec, 5).bbox;
    const tile = 5 * Math.min(188 / (right - left), 84 / (bottom - top));
    const local = outline(spec, tile);
    const [x0, y0, x1, y1] = local.bbox;
    return { spell, spec, local, origin: { x: 110 - (x0 + x1) / 2, y: 56 - (y0 + y1) / 2 } };
  }, [spell, variant]);

  return (
    <div className={`spell-library-preview${detail ? ' is-detail' : ''}${animated ? ' motion-ok' : ''}`}>
      <svg aria-hidden="true" viewBox="0 0 220 112">
        <defs>
          <pattern id={hatchId} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
            <path d="M0 0V7" stroke="var(--fx-tint)" strokeOpacity=".35" />
          </pattern>
        </defs>
        <SpellEffect effect={{ pinned: true }} geometry={geometry} hatchId={hatchId}
          mode={animated ? 'full' : 'low-power'} />
      </svg>
    </div>
  );
});
