import React, { memo } from 'react';
import { Eye, EyeOff, Trash2 } from 'lucide-react';

export const layerLabel = (layer) => layer === 'dm' ? 'DM' : 'Player';

function hasLightFill(color) {
  if (typeof color !== 'string' || !/^#[\da-f]{6}$/i.test(color)) return false;
  const channels = color.slice(1).match(/../g).map((hex) => {
    const value = Number.parseInt(hex, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722 > 0.18;
}

export const TokenAvatar = memo(function TokenAvatar({ label, color, image, layer = 'player', hidden, size = 44 }) {
  return (
    <span className={`tok tok-${size}${hidden ? ' tok-hidden' : ''}${hasLightFill(color) ? ' tok-dark-text' : ''}`} style={{ backgroundColor: color }}>
      <span className="tok-face" aria-hidden="true">
        {String(label ?? '').trim().slice(0, 2) || '?'}
        {image && <img key={image} src={image} alt="" onError={(event) => { event.currentTarget.hidden = true; }} />}
      </span>
      <span className={`tok-badge tok-badge-${layer ?? 'player'}`}>{layer === 'dm' ? 'DM' : 'P'}</span>
    </span>
  );
});

export const InspectorItemRow = memo(function InspectorItemRow({ id, type, name = '', color, layer = 'player', visible, selected, onAction }) {
  const label = name || type;
  return (
    <div className={`lrow${selected ? ' lrow-selected' : ''}${visible ? '' : ' lrow-hidden'}`}>
      <span className={`lrow-dot${type === 'drawing' ? ' lrow-square' : ''}`} style={{ backgroundColor: color }} />
      {type === 'token' ? (
        <input className="lrow-name" aria-label={`Rename ${label}`} value={name ?? ''}
          onFocus={() => onAction('select', type, id)}
          onChange={(event) => onAction('update', type, id, { label: event.target.value })} />
      ) : (
        <button type="button" className="lrow-name" title="Select drawing" onClick={() => onAction('select', type, id)}>{name}</button>
      )}
      <span className="lrow-layer">
        <label className={`tag tag-${layer ?? 'player'}`}>
          {layerLabel(layer)}
          <select aria-label={`Layer for ${label}`} value={layer ?? 'player'} onChange={(event) => onAction('update', type, id, { layer: event.target.value })}>
            <option value="player">Player</option>
            <option value="dm">DM</option>
          </select>
        </label>
      </span>
      <button className="btn btn-icon btn-sm" aria-pressed={!visible} aria-label={`${visible ? 'Hide' : 'Show'} ${label} ${visible ? 'from' : 'to'} players`}
        onClick={() => onAction('update', type, id, { visible: !visible })}>
        {visible ? <Eye size={15} /> : <EyeOff size={15} />}
      </button>
      <button className="btn btn-icon btn-sm btn-danger lrow-delete" aria-label={`Delete ${type}: ${label}`}
        onClick={() => onAction('delete', type, id)}><Trash2 size={15} /></button>
    </div>
  );
});
