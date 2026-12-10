import React, { memo } from 'react';
import { Eye, EyeOff, Trash2 } from 'lucide-react';

import { layerLabel } from './TokenAvatar';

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
