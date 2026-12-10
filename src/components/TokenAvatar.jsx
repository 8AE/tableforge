import React, { memo } from 'react';

export const layerLabel = (layer) => layer === 'dm' ? 'DM' : 'Player';

function hasLightFill(color) {
  if (typeof color !== 'string' || !/^#[\da-f]{6}$/i.test(color)) return false;
  const channels = color.slice(1).match(/../g).map((hex) => {
    const value = Number.parseInt(hex, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722 > 0.18;
}

export const TokenAvatar = memo(function TokenAvatar({ label, color, image, thumbnail, badge = true, onImageError, layer = 'player', hidden, size = 44 }) {
  return (
    <span className={`tok tok-${size}${hidden ? ' tok-hidden' : ''}${hasLightFill(color) ? ' tok-dark-text' : ''}`} style={{ backgroundColor: color }}>
      <span className="tok-face" aria-hidden="true">
        {String(label ?? '').trim().slice(0, 2) || '?'}
        {image && <img key={thumbnail || image} src={thumbnail || image} alt="" decoding="async" loading="lazy"
          onError={(event) => {
            if (event.currentTarget.getAttribute('src') !== image) {
              event.currentTarget.src = image;
            } else {
              event.currentTarget.hidden = true;
              onImageError?.();
            }
          }} />}
      </span>
      {badge && <span className={`tok-badge tok-badge-${layer ?? 'player'}`}>{layer === 'dm' ? 'DM' : 'P'}</span>}
    </span>
  );
});
