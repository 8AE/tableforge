import React from 'react';
import {
  AMBIENT_OPTIONS,
  DEVILS_SIGHT_FEET,
  getLightingScene,
  ILLUMINATION_TEXT,
  LIGHT_PRESETS,
  lightPresetFor,
  isPartyViewer,
  normalizeAmbient,
  tokenIllumination,
  tokenPerception,
} from '../lib/lighting5e';
import { uid } from '../lib/board';

const feetValue = (value) => Math.max(0, Math.min(1000, Math.round(Number(value) || 0)));

function FeetInput({ label, title, value, onChange }) {
  return (
    <label title={title}>
      {label}
      <input type="number" min="0" max="1000" step="5" value={value || 0} onChange={(event) => onChange(feetValue(event.target.value))} />
    </label>
  );
}

function PresetSelect({ brightFeet, dimFeet, onPick, noneLabel = 'Custom' }) {
  return (
    <select
      value={lightPresetFor(brightFeet, dimFeet)}
      onChange={(event) => {
        const preset = LIGHT_PRESETS.find((item) => item.id === event.target.value);
        onPick(preset || null);
      }}
    >
      <option value="">{brightFeet || dimFeet ? noneLabel : 'No light'}</option>
      {LIGHT_PRESETS.map((preset) => (
        <option key={preset.id} value={preset.id}>{preset.label} ({preset.brightFeet}/{preset.dimFeet} ft)</option>
      ))}
    </select>
  );
}

export function WorldLightingFields({ lighting, onChange }) {
  const ambient = normalizeAmbient(lighting?.ambient);
  return (
    <>
      <label title="The board's 5e light level before any light sources">
        World light
        <select value={ambient} onChange={(event) => onChange({ ambient: event.target.value })}>
          {AMBIENT_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>
      <p className="empty-note">{AMBIENT_OPTIONS.find((option) => option.value === ambient)?.hint}. Players see bright areas clearly, dim areas shaded, and nothing in darkness unless a sense reaches it.</p>
    </>
  );
}

export function LightSourcesFields({ board, onChange }) {
  const lights = board.lighting?.lights || [];
  const update = (id, patch) => onChange({ lights: lights.map((light) => light.id === id ? { ...light, ...patch } : light) });
  const add = (kind) => onChange({
    lights: [...lights, kind === 'darkness'
      ? { id: uid('light'), kind: 'darkness', name: 'Darkness (spell)', x: board.columns / 2, y: board.rows / 2, radiusFeet: 15, brightFeet: 0, color: '#000000', intensity: 1, visible: true }
      : { id: uid('light'), kind: 'light', name: 'Torch', x: board.columns / 2, y: board.rows / 2, radiusFeet: 40, brightFeet: 20, color: '#ffcc80', intensity: 1, visible: true }],
  });
  return (
    <>
      <div className="shortcut-row">
        <button className="command" title="Place a light source in the middle of the board" onClick={() => add('light')}>Add light</button>
        <button className="command" title="Place a 15 ft sphere of magical darkness (the Darkness spell)" onClick={() => add('darkness')}>Add magical darkness</button>
      </div>
      {!lights.length && <p className="empty-note">No placed lights. Token lights are set on each token.</p>}
      {lights.map((light) => {
        const isDarkness = light.kind === 'darkness';
        const dimFeet = Math.max(0, (light.radiusFeet || 0) - (light.brightFeet || 0));
        return (
          <div className="lighting-source" key={light.id}>
            <label className="check-row"><input type="checkbox" checked={light.visible !== false} onChange={(event) => update(light.id, { visible: event.target.checked })} />{light.name}</label>
            {isDarkness ? (
              <FeetInput label="Radius (ft)" title="Magical darkness: no light illuminates it and darkvision can't see through it" value={light.radiusFeet} onChange={(radiusFeet) => update(light.id, { radiusFeet })} />
            ) : (
              <>
                <label>
                  Preset
                  <PresetSelect brightFeet={light.brightFeet} dimFeet={dimFeet} onPick={(preset) => preset && update(light.id, { name: preset.label, brightFeet: preset.brightFeet, radiusFeet: preset.brightFeet + preset.dimFeet })} />
                </label>
                <div className="split">
                  <FeetInput label="Bright (ft)" title="Radius of bright light" value={light.brightFeet} onChange={(brightFeet) => update(light.id, { brightFeet, radiusFeet: brightFeet + dimFeet })} />
                  <FeetInput label="Dim, beyond (ft)" title="Dim light for this many feet beyond the bright radius" value={dimFeet} onChange={(dim) => update(light.id, { radiusFeet: (light.brightFeet || 0) + dim })} />
                </div>
              </>
            )}
            <div className="split">
              <label>X (cells)<input type="number" step="0.5" value={light.x} onChange={(event) => update(light.id, { x: Number(event.target.value) || 0 })} /></label>
              <label>Y (cells)<input type="number" step="0.5" value={light.y} onChange={(event) => update(light.id, { y: Number(event.target.value) || 0 })} /></label>
            </div>
            <div className="split lighting-source-actions">
              {!isDarkness && <label>Colour<input type="color" value={light.color} onChange={(event) => update(light.id, { color: event.target.value })} /></label>}
              <button className="command danger" title="Remove this light source" onClick={() => onChange({ lights: lights.filter((item) => item.id !== light.id) })}>Remove</button>
            </div>
          </div>
        );
      })}
    </>
  );
}


/** Party vision and 5e senses; shared by the board token panel and the token library. */
export function SenseFields({ token, onUpdate }) {
  return (
    <>
      <label className="check-row" title="Players see what this token sees when it's on the player layer (its senses shade the player screen)">
        <input type="checkbox" checked={token.visionEnabled !== false} onChange={(event) => onUpdate({ visionEnabled: event.target.checked })} />
        Party vision
      </label>
      <div className="split">
        <FeetInput label="Darkvision (ft)" title="Sees dim light as bright and darkness as dim (in grey) within this range" value={token.darkvisionFeet} onChange={(darkvisionFeet) => onUpdate({ darkvisionFeet, visionFeet: darkvisionFeet, lightingRules: '5e' })} />
        <FeetInput label="Blindsight (ft)" title="Perceives surroundings without sight within this range" value={token.blindsightFeet} onChange={(blindsightFeet) => onUpdate({ blindsightFeet, lightingRules: '5e' })} />
      </div>
      <div className="split">
        <FeetInput label="Truesight (ft)" title="Sees normally in normal and magical darkness within this range" value={token.truesightFeet} onChange={(truesightFeet) => onUpdate({ truesightFeet, lightingRules: '5e' })} />
        <label className="check-row" title={`Sees normally in dim light and in normal or magical darkness to ${DEVILS_SIGHT_FEET} ft`}>
          <input type="checkbox" checked={Boolean(token.devilsSight)} onChange={(event) => onUpdate({ devilsSight: event.target.checked, lightingRules: '5e' })} />
          Devil's Sight
        </label>
      </div>
    </>
  );
}

const SIGHT_TEXT = { bright: 'clearly', dim: 'lightly obscured (dim)', dark: 'not at all' };
const LEGACY_TEXT = {
  darkvision: 'became darkvision',
  light: 'became a carried light with the same reach',
  none: 'has no 5e equivalent and was dropped',
};

export function TokenLightingFields({ board, token, onUpdate }) {
  const tile = Number(board.tileSize) || 42;
  const scene = getLightingScene(board, tile);
  const illumination = tokenIllumination(token, board, tile, scene);
  const seen = tokenPerception(token, board, tile, scene);
  const viewer = isPartyViewer(token);
  const legacy = token.legacyVision;
  // Only explain conversions that changed how the token looks or behaves: a plain
  // vision range that simply became darkvision of the same range needs no note.
  const legacySplit = legacy && legacy.brightFeet > 0 && legacy.brightFeet < legacy.dimFeet;
  const showLegacy = legacy && (legacy.brightFeet > 0 || legacy.dimFeet > 0 || legacy.mode)
    && (legacy.convertedTo === 'light' || legacy.convertedTo === 'none' || legacySplit);
  return (
    <div className="token-lighting-fields">
      <SenseFields token={token} onUpdate={onUpdate} />
      <label title="A light this token carries or sheds">
        Carried light
        <PresetSelect brightFeet={token.lightBrightFeet} dimFeet={token.lightDimFeet} onPick={(preset) => onUpdate({ lightBrightFeet: preset?.brightFeet || 0, lightDimFeet: preset?.dimFeet || 0, lightingRules: '5e' })} />
      </label>
      <div className="split">
        <FeetInput label="Bright light (ft)" title="Radius of bright light this token sheds" value={token.lightBrightFeet} onChange={(lightBrightFeet) => onUpdate({ lightBrightFeet, lightingRules: '5e' })} />
        <FeetInput label="Dim, beyond (ft)" title="Dim light for this many feet beyond the bright radius (a torch is 20 + 20)" value={token.lightDimFeet} onChange={(lightDimFeet) => onUpdate({ lightDimFeet, lightingRules: '5e' })} />
      </div>
      {token.layer === 'dm' && (token.lightBrightFeet > 0 || token.lightDimFeet > 0) && (
        <p className="empty-note">GM-layer light only shows on the player screen once the party can see this token.</p>
      )}
      {showLegacy && (
        <p className="empty-note token-legacy-vision">
          Updated from the old vision setting{legacy.mode ? ` (${legacy.mode})` : ''}: bright {legacy.brightFeet} ft / dim {legacy.dimFeet} ft {LEGACY_TEXT[legacy.convertedTo] || ''}.
          {' '}<button type="button" className="link-button" onClick={() => onUpdate({ legacyVision: null })}>Dismiss</button>
        </p>
      )}
      {board.lighting?.enabled && (
        <p className="empty-note token-light-readout" data-illumination={illumination}>
          {ILLUMINATION_TEXT[illumination]}.{!viewer && ` The party sees it ${SIGHT_TEXT[seen.level]}${seen.grayscale ? ', in grey (darkvision)' : ''}.`}
        </p>
      )}
    </div>
  );
}
