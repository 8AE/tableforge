import React, { useId } from 'react';
import {
  AMBIENT_OPTIONS,
  CONE_5E_DEGREES,
  DARKNESS_SPELL_LEVEL,
  DEVILS_SIGHT_FEET,
  normalizeConeDegrees,
  normalizeFacing,
  normalizePartyVision,
  PARTY_VISION_OPTIONS,
  spellLevelOf,
  tokenAwareness,
  getLightingScene,
  ILLUMINATION_TEXT,
  LIGHT_PRESETS,
  lightPresetFor,
  isPartyViewer,
  normalizeAmbient,
  tokenIllumination,
} from '../lib/lighting5e';
import { Plus } from 'lucide-react';
import { shouldExplainLegacyVision, uid } from '../lib/board';

const feetValue = (value) => Math.max(0, Math.min(1000, Math.round(Number(value) || 0)));

function FeetInput({ label, title, value, onChange, onCommit, disabled }) {
  const committed = value || 0;
  const edit = onCommit ? {
    defaultValue: committed,
    onBlur: (event) => {
      const field = event.currentTarget;
      if (field.value === '') field.value = committed;
      else {
        const range = feetValue(field.value);
        field.value = range;
        if (range !== committed) onCommit(range);
      }
    },
    onKeyDown: (event) => { if (event.key === 'Enter') event.currentTarget.blur(); },
  } : { value: committed, onChange: (event) => onChange(feetValue(event.target.value)) };
  return (
    <label title={title}>
      {label}
      <span className="field">
        <input key={onCommit ? committed : undefined} type="number" aria-label={label} min="0" max="1000" step="5" disabled={disabled} {...edit} />
        <span className="field-unit" aria-hidden="true">ft</span>
      </span>
    </label>
  );
}

const COMPASS = [['North', 0], ['North-east', 45], ['East', 90], ['South-east', 135], ['South', 180], ['South-west', 225], ['West', 270], ['North-west', 315]];

/** Cone width and which way it points (compass degrees, 0 = up the board). */
function ConeFields({ coneDegrees, facingDegrees, onChange }) {
  const width = normalizeConeDegrees(coneDegrees);
  const facing = normalizeFacing(facingDegrees);
  return (
    <div className="split light-cone-fields">
      <label title={`Cone width in degrees; 360 lights all around. A 5e cone is ${CONE_5E_DEGREES}° (as wide as it is long).`}>
        Cone (°)
        <input type="number" min="1" max="360" step="1" value={width} onChange={(event) => onChange({ coneDegrees: normalizeConeDegrees(event.target.value) })} />
      </label>
      {width < 360 && (
        <label title="Which way the cone points: 0 is up the board, 90 is right">
          Facing
          <select value={COMPASS.some(([, value]) => value === facing) ? facing : 'custom'} onChange={(event) => event.target.value !== 'custom' && onChange({ facingDegrees: Number(event.target.value) })}>
            {COMPASS.map(([label, value]) => <option key={value} value={value}>{label}</option>)}
            {!COMPASS.some(([, value]) => value === facing) && <option value="custom">{facing}°</option>}
          </select>
          <input type="number" min="0" max="359" step="5" aria-label="Facing degrees" value={facing} onChange={(event) => onChange({ facingDegrees: normalizeFacing(event.target.value) })} />
        </label>
      )}
    </div>
  );
}

function SpellLevelSelect({ value, onChange, allowNone = true, title }) {
  return (
    <label title={title || 'Light and darkness spells that overlap: the higher level one dispels the other (Daylight, 3rd, dispels Darkness, 2nd)'}>
      Spell level
      <select value={value === null || value === undefined ? '' : value} onChange={(event) => onChange(event.target.value === '' ? null : Number(event.target.value))}>
        {allowNone && <option value="">Not a spell</option>}
        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((level) => <option key={level} value={level}>{level === 0 ? 'Cantrip' : `Level ${level}`}</option>)}
      </select>
    </label>
  );
}

function PresetSelect({ brightFeet, dimFeet, onPick, noneLabel = 'Custom', presetId, coneDegrees, spellLevel }) {
  return (
    <select
      value={lightPresetFor(brightFeet, dimFeet, { presetId, coneDegrees, spellLevel })}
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
      <label title="Whose eyes a player screen uses">
        Party vision
        <select value={normalizePartyVision(lighting?.partyVision)} onChange={(event) => onChange({ partyVision: event.target.value })}>
          {PARTY_VISION_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>
      {normalizePartyVision(lighting?.partyVision) === 'per-player' && (
        <p className="empty-note">Set <strong>Player</strong> on each party token, then pick the player on each player screen (or open it with <code>?view=player&amp;player=Name</code>). A screen with no player picked shows the whole party's view.</p>
      )}
    </>
  );
}

function dispelNote(scene, key, board) {
  const entry = scene.dispelled?.find((item) => item.key === key);
  if (!entry) return null;
  const [kind, id] = entry.by.key.split(':');
  const name = kind === 'token'
    ? `${board.tokens?.find((token) => token.id === id)?.label || 'a token'}'s light`
    : board.lighting?.lights?.find((light) => light.id === id)?.name || 'another spell';
  return <p className="empty-note light-dispelled">Dispelled by {name} (level {entry.by.level}): the overlapping higher level spell wins.</p>;
}

export function LightSourcesFields({ board, onChange }) {
  const lights = board.lighting?.lights || [];
  const scene = getLightingScene(board, Number(board.tileSize) || 42);
  const update = (id, patch) => onChange({ lights: lights.map((light) => light.id === id ? { ...light, ...patch } : light) });
  const add = (kind) => onChange({
    lights: [...lights, kind === 'darkness'
      ? { id: uid('light'), kind: 'darkness', name: 'Darkness (spell)', x: board.columns / 2, y: board.rows / 2, radiusFeet: 15, brightFeet: 0, color: '#000000', intensity: 1, visible: true, spellLevel: DARKNESS_SPELL_LEVEL }
      : { id: uid('light'), kind: 'light', name: 'Torch', x: board.columns / 2, y: board.rows / 2, radiusFeet: 40, brightFeet: 20, color: '#ffcc80', intensity: 1, visible: true }],
  });
  return (
    <>
      <div className="inspector-button-row">
        <button type="button" className="btn btn-secondary btn-sm" title="Place a light source in the middle of the board" onClick={() => add('light')}><Plus size={14} aria-hidden="true" />Add light</button>
        <button type="button" className="btn btn-secondary btn-sm" title="Place a 15 ft sphere of magical darkness (the Darkness spell)" onClick={() => add('darkness')}><Plus size={14} aria-hidden="true" />Add magical darkness</button>
      </div>
      {!lights.length && <p className="empty-note">No placed lights. Token lights are set on each token.</p>}
      {lights.map((light) => {
        const isDarkness = light.kind === 'darkness';
        const dimFeet = Math.max(0, (light.radiusFeet || 0) - (light.brightFeet || 0));
        return (
          <div className="light-source-card" key={light.id}>
            <div className="light-source-header">
              <label className="check-row"><input className="checkbox" type="checkbox" checked={light.visible !== false} onChange={(event) => update(light.id, { visible: event.target.checked })} />{light.name}</label>
              <button type="button" className="btn btn-danger btn-sm" title="Remove this light source" onClick={() => onChange({ lights: lights.filter((item) => item.id !== light.id) })}>Remove</button>
            </div>
            {isDarkness ? (
              <div className="split">
                <FeetInput label="Radius (ft)" title="Magical darkness: no light illuminates it and darkvision can't see through it" value={light.radiusFeet} onChange={(radiusFeet) => update(light.id, { radiusFeet })} />
                <SpellLevelSelect allowNone={false} value={spellLevelOf(light)} onChange={(spellLevel) => update(light.id, { spellLevel })} title="Darkness is 2nd level. A light spell of a higher level that overlaps it dispels it; it dispels overlapping light spells of a lower level." />
              </div>
            ) : (
              <>
                <label>
                  Preset
                  <PresetSelect
                    brightFeet={light.brightFeet}
                    dimFeet={dimFeet}
                    presetId={light.preset}
                    coneDegrees={light.coneDegrees}
                    spellLevel={spellLevelOf(light)}
                    onPick={(preset) => preset && update(light.id, {
                      name: preset.label, preset: preset.id, brightFeet: preset.brightFeet, radiusFeet: preset.brightFeet + preset.dimFeet,
                      coneDegrees: normalizeConeDegrees(preset.coneDegrees), spellLevel: preset.spellLevel ?? null,
                    })}
                  />
                </label>
                <div className="split">
                  <FeetInput label="Bright (ft)" title="Radius of bright light" value={light.brightFeet} onChange={(brightFeet) => update(light.id, { brightFeet, radiusFeet: brightFeet + dimFeet })} />
                  <FeetInput label="Dim, beyond (ft)" title="Dim light for this many feet beyond the bright radius" value={dimFeet} onChange={(dim) => update(light.id, { radiusFeet: (light.brightFeet || 0) + dim })} />
                </div>
                <ConeFields coneDegrees={light.coneDegrees} facingDegrees={light.facingDegrees} onChange={(patch) => update(light.id, patch)} />
                <SpellLevelSelect value={spellLevelOf(light)} onChange={(spellLevel) => update(light.id, { spellLevel })} />
              </>
            )}
            {dispelNote(scene, `light:${light.id}`, board)}
            <div className="split">
              <label>X (cells)<input type="number" step="0.5" value={light.x} onChange={(event) => update(light.id, { x: Number(event.target.value) || 0 })} /></label>
              <label>Y (cells)<input type="number" step="0.5" value={light.y} onChange={(event) => update(light.id, { y: Number(event.target.value) || 0 })} /></label>
            </div>
            {!isDarkness && (
              <label>
                Colour
                <span className="field inspector-color">
                  <input type="color" value={light.color} onChange={(event) => update(light.id, { color: event.target.value })} />
                  <span aria-hidden="true">{String(light.color).toUpperCase()}</span>
                </span>
              </label>
            )}
          </div>
        );
      })}
    </>
  );
}


/** Party vision and 5e senses; shared by the board token panel and the token library. */
export function SenseFields({ token, onUpdate }) {
  const visionHelpId = useId();
  const darknessHelpId = useId();
  const preset = token.devilsSight ? 'devilsSight' : token.truesightFeet ? 'truesightFeet' : token.blindsightFeet ? 'blindsightFeet' : 'off';
  const presets = [
    ['off', 'Off', 0],
    ['devilsSight', "Devil's Sight", DEVILS_SIGHT_FEET],
    ['truesightFeet', 'Truesight', 120],
    ['blindsightFeet', 'Blindsight', 30],
  ];
  const setPreset = (next) => {
    if (next === preset) return;
    const range = token[next] || presets.find(([id]) => id === next)[2];
    onUpdate({ devilsSight: next === 'devilsSight', truesightFeet: next === 'truesightFeet' ? range : 0,
      blindsightFeet: next === 'blindsightFeet' ? range : 0, lightingRules: '5e' });
  };
  return (
    <>
      <label className="inspector-toggle-row">
        <span>Party vision <small id={visionHelpId}>Players see what this token sees when it's on the player layer (its senses shade the player screen).</small></span>
        <input className="toggle" type="checkbox" aria-label="Party vision" aria-describedby={visionHelpId}
          checked={token.visionEnabled !== false} onChange={(event) => onUpdate({ visionEnabled: event.target.checked })} />
      </label>
      <div className="split">
        <FeetInput label="Darkvision (ft)" title="Sees dim light as bright and darkness as dim (in grey) within this range" value={token.darkvisionFeet} onChange={(darkvisionFeet) => onUpdate({ darkvisionFeet, visionFeet: darkvisionFeet, lightingRules: '5e' })} />
        <FeetInput label="Tremorsense (ft)" title="Senses nearby creatures touching the ground. Walls block it." value={token.tremorsenseFeet} onChange={(tremorsenseFeet) => onUpdate({ tremorsenseFeet, lightingRules: '5e' })} />
      </div>
      <div className="magical-darkness-fields">
        <label>
          Sees through magical darkness
          <select value={preset} onChange={(event) => setPreset(event.target.value)} aria-describedby={darknessHelpId}>
            {presets.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <FeetInput label="Range (ft)" value={preset === 'devilsSight' ? DEVILS_SIGHT_FEET : token[preset]}
          disabled={preset === 'off' || preset === 'devilsSight'}
          onCommit={(range) => range ? onUpdate({ [preset]: range, lightingRules: '5e' }) : setPreset('off')} />
        <div className="magical-darkness-presets" role="group" aria-label="Magical darkness presets">
          {presets.map(([id, label, range]) => (
            <button key={id} type="button" className="chip" aria-pressed={preset === id} onClick={() => setPreset(id)}>
              {label} · {id === 'off' || id === 'devilsSight' ? range : 'X'} ft
            </button>
          ))}
        </div>
        <small id={darknessHelpId}>Devil’s Sight is fixed at 120 ft. Walls block these senses. Darkvision never sees through magical darkness.</small>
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
  const seen = tokenAwareness(token, board, tile, scene);
  const viewer = isPartyViewer(token);
  const legacy = token.legacyVision;
  const showLegacy = shouldExplainLegacyVision(legacy);
  return (
    <div className="token-lighting-fields">
      <SenseFields token={token} onUpdate={onUpdate} />
      <label className="check-row" title="Only truesight sees it; blindsight and tremorsense still sense where it is. The DM sees it faded.">
        <input className="checkbox" type="checkbox" checked={Boolean(token.invisible)} onChange={(event) => onUpdate({ invisible: event.target.checked })} />
        Invisible
      </label>
      <label title="A light this token carries or sheds">
        Carried light
        <PresetSelect
          brightFeet={token.lightBrightFeet}
          dimFeet={token.lightDimFeet}
          presetId={token.lightPreset}
          coneDegrees={token.lightConeDegrees}
          spellLevel={spellLevelOf(token, 'lightSpellLevel')}
          onPick={(preset) => onUpdate({
            lightBrightFeet: preset?.brightFeet || 0, lightDimFeet: preset?.dimFeet || 0, lightPreset: preset?.id || '',
            lightConeDegrees: normalizeConeDegrees(preset?.coneDegrees), lightSpellLevel: preset?.spellLevel ?? null, lightingRules: '5e',
          })}
        />
      </label>
      <div className="split">
        <FeetInput label="Bright light (ft)" title="Radius of bright light this token sheds" value={token.lightBrightFeet} onChange={(lightBrightFeet) => onUpdate({ lightBrightFeet, lightingRules: '5e' })} />
        <FeetInput label="Dim, beyond (ft)" title="Dim light for this many feet beyond the bright radius (a torch is 20 + 20)" value={token.lightDimFeet} onChange={(lightDimFeet) => onUpdate({ lightDimFeet, lightingRules: '5e' })} />
      </div>
      {(token.lightBrightFeet > 0 || token.lightDimFeet > 0) && (
        <>
          <ConeFields coneDegrees={token.lightConeDegrees} facingDegrees={token.facingDegrees} onChange={(patch) => onUpdate({ ...('coneDegrees' in patch ? { lightConeDegrees: patch.coneDegrees } : {}), ...('facingDegrees' in patch ? { facingDegrees: patch.facingDegrees } : {}), lightingRules: '5e' })} />
          <SpellLevelSelect value={spellLevelOf(token, 'lightSpellLevel')} onChange={(lightSpellLevel) => onUpdate({ lightSpellLevel, lightingRules: '5e' })} />
          {dispelNote(scene, `token:${token.id}`, board)}
        </>
      )}
      {token.layer === 'dm' && (token.lightBrightFeet > 0 || token.lightDimFeet > 0) && (
        <p className="empty-note">GM-layer light only shows on the player screen once the party can see this token.</p>
      )}
      {viewer && (
        <label title="The player who controls this token. With per-player vision, that player's screen sees only through their own tokens.">
          Controlled by
          <input type="text" maxLength={60} placeholder="e.g. Sam" value={token.controlledBy || ''} onChange={(event) => onUpdate({ controlledBy: event.target.value })} />
        </label>
      )}
      {showLegacy && (
        <p className="empty-note token-legacy-vision">
          Updated from the old vision setting{legacy.mode ? ` (${legacy.mode})` : ''}: bright {legacy.brightFeet} ft / dim {legacy.dimFeet} ft {LEGACY_TEXT[legacy.convertedTo] || ''}.
          {' '}<button type="button" className="link-button" onClick={() => onUpdate({ legacyVision: null })}>Dismiss</button>
        </p>
      )}
      {board.lighting?.enabled && (
        <p className="empty-note token-light-readout" data-illumination={illumination}>
          {ILLUMINATION_TEXT[illumination]}.{!viewer && ` The party sees it ${SIGHT_TEXT[seen.level]}${seen.grayscale ? ', in grey (darkvision)' : ''}${seen.sensed ? ', but senses where it is' : ''}.`}{token.invisible && !viewer && ' Invisible: only truesight sees it.'}
        </p>
      )}
    </div>
  );
}
