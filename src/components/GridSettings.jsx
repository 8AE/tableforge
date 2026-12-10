import { Slider } from './Slider';
import React, { useEffect, useId, useState } from 'react';
import { normalizeGrid } from '../lib/board';

// The colour picker needs a hex value; with no colour of its own the grid uses the theme's --ov-grid.
const themeSwatch = '#808080';

export function GridSettings({ grid, onChange }) {
  const settings = normalizeGrid(grid);
  const thicknessId = useId();
  const [colorDraft, setColorDraft] = useState(settings.color);
  useEffect(() => setColorDraft(settings.color), [settings.color]);
  const update = (patch) => onChange(normalizeGrid({ ...settings, ...patch }));
  // An empty hex field clears the board's own colour, so the grid follows the theme again.
  const commitColor = () => {
    if (!colorDraft.trim()) update({ color: '' });
    else if (/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(colorDraft.trim())) update({ color: colorDraft.trim() });
    else setColorDraft(settings.color);
  };

  return (
    <div className="grid-settings">
      <div className="grid-settings-visibility">
        <label className="check-row">
          <input className="checkbox" type="checkbox" checked={settings.visibleToDm} onChange={(event) => update({ visibleToDm: event.target.checked })} />
          Show in DM view
        </label>
        <label className="check-row">
          <input className="checkbox" type="checkbox" checked={settings.visibleToPlayers} onChange={(event) => update({ visibleToPlayers: event.target.checked })} />
          Show in player view
        </label>
      </div>
      <div className="grid-settings-color">
        <label htmlFor={`${thicknessId}-color`}>Grid color</label>
        <span className="field inspector-color">
          <input id={`${thicknessId}-color`} aria-label="Grid color picker" type="color" value={settings.color || themeSwatch} onChange={(event) => update({ color: event.target.value })} />
          <input className="grid-settings-color-value" aria-label="Grid color hex" value={colorDraft} placeholder="Theme" maxLength={7} spellCheck={false} onChange={(event) => setColorDraft(event.target.value)} onBlur={commitColor} onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
            if (event.key === 'Escape') { setColorDraft(settings.color); event.stopPropagation(); }
          }} />
        </span>
      </div>
      <label className="grid-settings-thickness" htmlFor={thicknessId}>
        <span>Line thickness <output htmlFor={thicknessId}>{settings.thickness} px</output></span>
        <Slider id={thicknessId} min="0.5" max="4" step="0.25" value={settings.thickness} aria-valuetext={`${settings.thickness} pixels`} onChange={(event) => update({ thickness: Number(event.target.value) })} />
      </label>
    </div>
  );
}
