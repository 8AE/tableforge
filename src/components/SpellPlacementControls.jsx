import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { BookOpen, Flame, Search, Snowflake, WandSparkles, X, Zap } from 'lucide-react';
import { areaSpec } from '../lib/spellGeometry.js';
import { formatSpellEffectLabel } from '../lib/spellEffects.js';
import { isDirectionalSpell, isSpellShortcutTarget, placementCaster, wrapAngle } from '../lib/spellPlacement.js';
import { spellById, spells } from '../lib/spellLibrary.js';
import { familyColors } from './SpellEffectsLayer.jsx';
export const familyIcons = { fire: Flame, cold: Snowflake, lightning: Zap };

function details({ spellId, variant, sizeFt, widthFt }) {
  const spell = spellById(spellId);
  const spec = areaSpec(spell, { variant, sizeOverrideFt: sizeFt, widthOverrideFt: widthFt });
  return { spell, spec, label: formatSpellEffectLabel(spell, spec), colors: familyColors(spell.effect.family) };
}

function SpellRow({ item, onPick, menu }) {
  const { label, colors } = details(item);
  return (
    <button type="button" className="spell-row" style={colors} role={menu ? 'menuitem' : undefined}
      tabIndex={menu ? -1 : undefined} onClick={() => onPick(item)}>
      <span className="spell-family-dot" aria-hidden="true" />
      <span className="spell-row-name">{label.name}</span>
      <span className="spell-row-size">{label.size}</span>
    </button>
  );
}

export function SpellPicker({ mode, recent, onPick, onOpenSearch, onOpenLibrary, onDismiss, onClose }) {
  const root = useRef(null);
  const search = useRef(null);
  const [query, setQuery] = useState('');
  const searching = mode === 'search' || !recent.length;
  const searchResults = useRef(null);
  const items = searching ? spells.filter((spell) => spell.name.toLowerCase().includes(query.trim().toLowerCase()))
    .flatMap((spell) => (spell.area.alt ? ['main', 'alt'] : ['main']).map((variant) => ({ spellId: spell.id, variant }))) : recent;

  useLayoutEffect(() => {
    (searching ? search.current : root.current.querySelector('[role=menuitem]'))?.focus({ preventScroll: true });
  }, [searching]);

  useEffect(() => {
    const dismiss = (event) => {
      if (!root.current.parentElement.contains(event.target)) onDismiss();
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [onDismiss]);

  const onKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (!event.ctrlKey && !event.metaKey && !event.altKey && event.key.toLowerCase() === 'e' && isSpellShortcutTarget(event.target)) {
      event.preventDefault();
      if (event.repeat) return;
      if (event.shiftKey) onOpenLibrary(event.target);
      else onClose();
      return;
    }
    const buttons = [...root.current.querySelectorAll('[role=menuitem]')];
    if (!buttons.length) return;
    const index = buttons.indexOf(event.target);
    if (event.key === 'Enter' && event.target === search.current) {
      event.preventDefault();
      searchResults.current.querySelector('[role=menuitem]')?.click();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    if (event.target === search.current && ['Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' || (event.key === 'ArrowDown' && index < 0) ? 0
      : event.key === 'End' || (event.key === 'ArrowUp' && index < 0) ? buttons.length - 1
        : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
    if (index === 0 && event.key === 'ArrowUp' && searching) search.current.focus();
    else buttons[next].focus();
  };

  return (
    <div ref={root} className="spell-picker" data-mode={searching ? 'search' : 'recent'} onKeyDown={onKeyDown} onBlur={(event) => {
      if (!event.currentTarget.parentElement.contains(event.relatedTarget)) onDismiss();
    }}>
      {searching ? (
        <label className="spell-search"><Search size={16} aria-hidden="true" />
          <input ref={search} type="search" aria-label="Search spells" placeholder="Search spells" value={query}
            onChange={(event) => setQuery(event.target.value)} />
        </label>
      ) : <div className="spell-picker-heading">Recent spells</div>}
      <div ref={searchResults} className="spell-picker-list" role="menu" aria-label={searching ? 'Spell search results' : 'Recent spells'}>
        {items.map((item) => <SpellRow key={`${item.spellId}:${item.variant}`} item={item} onPick={onPick} menu />)}
      </div>
      {!items.length && <p className="empty-note" role="status">No spells found.</p>}
      <div role="menu" aria-label="Spell browsing">
        {!searching && <button className="spell-row spell-picker-footer" type="button" role="menuitem" onClick={onOpenSearch}>
          <Search size={16} aria-hidden="true" /> Search spells
        </button>}
        <button className="spell-row spell-picker-footer" type="button" role="menuitem" onClick={(event) => onOpenLibrary(event.currentTarget)}>
          <BookOpen size={16} aria-hidden="true" /> Open spell library <kbd>Shift E</kbd>
        </button>
      </div>
    </div>
  );
}

export function createSpellReadout() {
  let snapshot = { count: null, angle: 0 };
  const listeners = new Set();
  return {
    getSnapshot: () => snapshot,
    getAngle: () => snapshot.angle,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    update(count, angle, pointer) {
      if (snapshot.count === count && snapshot.angle === angle
        && snapshot.pointer?.x === pointer?.x && snapshot.pointer?.y === pointer?.y) return;
      snapshot = { count, angle, pointer };
      for (const listener of listeners) listener();
    },
  };
}

const squareCountText = (count) => count === null ? '' : `${count} ${count === 1 ? 'square' : 'squares'}`;

export function SpellPlacementTray({ placement, hex, readout, onCancel }) {
  const { spell, label, colors } = details(placement);
  const Icon = familyIcons[spell.effect.family] ?? WandSparkles;
  const { count, pointer } = useSyncExternalStore(readout.subscribe, readout.getSnapshot);
  const text = squareCountText(count);
  const [announcedText, setAnnouncedText] = useState('');
  useEffect(() => {
    if (hex || text === announcedText) return;
    const timer = setTimeout(() => setAnnouncedText(text), 250);
    return () => clearTimeout(timer);
  }, [hex, text, announcedText, pointer?.x, pointer?.y]);
  return (
    <div className="spell-placement-tray">
      <div className="spell-placement-pill" style={colors}>
        <Icon size={18} className="spell-family-icon" aria-hidden="true" />
        <strong>{label.name}</strong><span className="spell-row-size">{label.size}</span>
        <span className="spell-placement-instruction">Click to place · drag to rotate · Esc</span>
        <button type="button" className="btn btn-icon btn-sm" aria-label="Cancel spell placement" onClick={onCancel}><X size={15} /></button>
      </div>
      {!hex && <>
        <span className="spell-square-count" aria-hidden="true">{text}</span>
        <span className="spell-square-count-announcement" role="status">{announcedText}</span>
      </>}
    </div>
  );
}

function Measurement({ label, value, unit, onChange }) {
  const [draft, setDraft] = useState(null);
  const commit = () => {
    const number = Number(draft);
    if (draft !== null && draft.trim() && Number.isFinite(number) && (unit === '°' || number > 0)) onChange(number);
    setDraft(null);
  };
  return (
    <label>{label}<span className="spell-measurement">
      <input type="number" step="any" value={draft ?? value} onChange={(event) => setDraft(event.target.value)}
        onBlur={commit} onKeyDown={(event) => {
          if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
        }} />
      <span aria-hidden="true">{unit}</span>
    </span></label>
  );
}

function AimAngle({ readout, onChange }) {
  const angle = useSyncExternalStore(readout.subscribe, readout.getAngle);
  return <Measurement label="Angle" value={Number(angle.toFixed(1))} unit="°" onChange={onChange} />;
}

export function SpellPlacementInspector({ placement, board, recent, readout, onChange, onPick }) {
  const { spell, spec, colors } = details(placement);
  const caster = placementCaster(board, placement.casterId);
  const length = spec.length_ft ?? spec.panels * spec.panel_ft;
  const radius = spec.ring ? spec.ring_radius_ft : spec.radius_ft;
  const [sizeLabel, size] = spec.shape === 'cube' ? ['Size', spec.size_ft]
    : radius !== undefined ? ['Radius', radius] : ['Length', length];
  const Icon = familyIcons[spell.effect.family] ?? WandSparkles;
  const width = spec.shape === 'line' ? spec.width_ft : spec.shape === 'wall' ? spec.thickness_ft : undefined;
  return (
    <section className="inspector-section spell-placement-inspector" aria-label="Placing">
      <div className="inspector-section-body">
        <header className="spell-placement-heading" style={colors}>
          <span className="spell-placement-icon"><Icon size={22} className="spell-family-icon" aria-hidden="true" /></span>
          <div><h2>{spell.name}</h2>
            <small>{caster && spec.shape !== 'wall' && (isDirectionalSpell(spec) || spec.shape === 'emanation')
              ? `Placing · aim from ${caster.label || 'Unnamed token'}` : 'Placing'}</small>
          </div>
        </header>
        <label>Cast by
          <select value={caster?.id || ''} onChange={(event) => onChange({ casterId: event.target.value })}>
            <option value="">No caster</option>
            {board.tokens.map((token) => <option key={token.id} value={token.id}>{token.label || 'Unnamed token'}</option>)}
          </select>
        </label>
        {spec.shape === 'emanation' && !caster && <p className="spell-placement-help" role="status">Choose a caster to place this emanation.</p>}
        <div className="split">
          <Measurement label={sizeLabel} value={size} unit="ft" onChange={(sizeFt) => onChange({ sizeFt })} />
          {width !== undefined && <Measurement label="Width" value={width} unit="ft" onChange={(widthFt) => onChange({ widthFt })} />}
        </div>
        {(isDirectionalSpell(spec) || spec.shape === 'cube') && <div className="split">
          <AimAngle readout={readout} onChange={(angle) => onChange({ angle: wrapAngle(angle) })} />
          <div className="spell-snap-field"><span>Snap</span>
            <div className="segmented" role="group" aria-label="Snap">
              {[['15', '15°'], ['free', 'Free']].map(([snap, label]) => (
                <button key={snap} type="button" className="segment" aria-pressed={placement.snap === snap}
                  onClick={() => onChange({ snap, angle: undefined })}>{label}</button>
              ))}
            </div>
          </div>
        </div>}
        <div className="spell-placement-toggles">
          <label className="spell-placement-toggle">
            <span>Players see this effect<small>Only where their tokens can see it</small></span>
            <input className="toggle" type="checkbox" checked={placement.visibleToPlayers}
              onChange={(event) => onChange({ visibleToPlayers: event.target.checked })} />
          </label>
          {spell.duration.kind === 'instant' && <label className="spell-placement-toggle">
            <span>Keep on the board<small>Instant spells fade after 1.5 s</small></span>
            <input className="toggle" type="checkbox" checked={placement.pinned} onChange={(event) => onChange({ pinned: event.target.checked })} />
          </label>}
        </div>
        <p className="spell-placement-help">Click to place. Drag from the origin to rotate. {placement.snap === 'free'
          ? 'Hold Shift to snap to 15°.' : 'Hold Alt for a free angle.'} Esc cancels.</p>
        <div className="spell-placement-recents">
          <div className="spell-picker-heading">Recent spells <span>{recent.length}</span></div>
          {recent.map((item) => <SpellRow key={`${item.spellId}:${item.variant}`} item={item} onPick={onPick} />)}
        </div>
      </div>
    </section>
  );
}
