import React from 'react';
import { BrickWall, Brush, DoorOpen, Hand, Keyboard, Lightbulb, MousePointer2, Plus, Ruler } from 'lucide-react';

const tools = [
  ['select', MousePointer2, 'Select', 'V'],
  ['pan', Hand, 'Pan board', 'H'],
  ['token', Plus, 'Place Token', 'T'],
  ['draw', Brush, 'Drawing & Shapes', 'D'],
  ['wall', BrickWall, 'Draw light-blocking wall'],
  ['door', DoorOpen, 'Place interactive door'],
  ['light', Lightbulb, 'Lighting & Vision', 'L'],
  ['ruler', Ruler, 'Ruler / Measurement', 'M'],
];

export const toolByKey = Object.fromEntries(tools.filter(([, , , key]) => key)
  .map(([id, , , key]) => [key.toLowerCase(), id]));

function ToolButton({ id, Icon, label, shortcut, pressed, onClick }) {
  return (
    <span className="map-tool">
      <button type="button" aria-label={label} aria-pressed={pressed} aria-describedby={`map-tool-tip-${id}`} onClick={onClick}>
        <Icon size={18} aria-hidden="true" />
      </button>
      <span className="map-tool-tooltip" id={`map-tool-tip-${id}`} role="tooltip">
        {label}{shortcut && <kbd>{shortcut}</kbd>}
      </span>
    </span>
  );
}

export function ToolGrid({ value, onChange, onShortcuts }) {
  const pressedTool = ['shape', 'square', 'circle', 'cone'].includes(value) ? 'draw' : value;
  return (
    <div className="map-toolbar" role="group" aria-label="Map quick access tools">
      {tools.map(([id, Icon, label, shortcut]) => (
        <ToolButton key={id} id={id} Icon={Icon} label={label} shortcut={shortcut} pressed={pressedTool === id} onClick={() => onChange(id)} />
      ))}
      <span className="map-toolbar-divider" aria-hidden="true" />
      <ToolButton id="shortcuts" Icon={Keyboard} label="Keyboard shortcuts" shortcut="?" onClick={onShortcuts} />
    </div>
  );
}
