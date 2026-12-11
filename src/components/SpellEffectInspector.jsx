import React, { useEffect, useId, useRef, useState } from 'react';
import { Copy, Eye, EyeOff, Timer, Trash2, WandSparkles } from 'lucide-react';
import { boardPixelSize } from '../lib/board.js';
import { formatAreaSize } from '../lib/spellGeometry.js';
import { canRotateEffect, casterAimsEffect, placedSpellSpec } from '../lib/spellInspector.js';
import { spellById, spells } from '../lib/spellLibrary.js';
import { placementCaster } from '../lib/spellPlacement.js';
import { familyLabel, fixedSpellFamily, normalizeSpellRound, roundsRemaining, spellDuration, spellEnded, spellFamilies, spellFamily, spellVisible } from '../lib/spellState.js';
import { familyColors } from './SpellEffectsLayer.jsx';
import { Panel } from './Panel.jsx';
import { familyIcons } from './SpellPlacementControls.jsx';

const choices = [...spells].sort((a, b) => a.name.localeCompare(b.name)).flatMap((spell) =>
  (spell.area.alt ? ['main', 'alt'] : ['main']).map((variant) => ({
    value: `${spell.id}:${variant}`,
    label: spell.area.alt ? `${spell.name} · ${formatAreaSize(placedSpellSpec({ variant }, spell))}` : spell.name,
  })));

function NumberField({ label, value, min, max, step = 'any', digits, suffix, description, onChange }) {
  const [draft, setDraft] = useState(null);
  const commit = () => {
    if (draft !== null && draft.trim() !== '') {
      const number = Number(draft);
      if (Number.isFinite(number) && number >= min && number <= max) onChange(number);
    }
    setDraft(null);
  };
  return <label className="spell-inspector-field">
    <span>{label}</span>
    <span className={`spell-measurement${suffix ? ' has-suffix' : ''}`}>
      <input type="number" aria-label={label} aria-describedby={description} value={draft ?? (digits === undefined ? value : value.toFixed(digits))}
        min={min} max={max} step={step} onChange={(event) => setDraft(event.target.value)} onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
          if (event.key === 'Escape') { event.preventDefault(); setDraft(null); }
        }} />
      {suffix && <span aria-hidden="true">{suffix}</span>}
    </span>
  </label>;
}

function EffectToggle({ label, hint, checked, onChange }) {
  const hintId = useId();
  return <label className="spell-placement-toggle">
    <span>{label}<small id={hintId}>{hint}</small></span>
    <input type="checkbox" className="toggle" aria-label={label} aria-describedby={hintId} checked={checked}
      onChange={(event) => onChange(event.target.checked)} />
  </label>;
}

function EffectRow({ effect, selected, onSelect, onEdit }) {
  const spell = spellById(effect.spellId);
  const name = spell?.name ?? effect.spellId;
  const family = spell ? spellFamily(effect, spell) : 'force';
  const visible = spell ? spellVisible(effect, spell) : Boolean(effect.visibleToPlayers);
  const rounds = roundsRemaining(effect, spell);
  const chip = rounds === undefined ? (effect.pinned && 'Pinned') : spellEnded(effect, spell) ? 'Ended' : `${rounds} ${rounds === 1 ? 'round' : 'rounds'}`;
  return <li className={selected ? 'selected' : undefined}>
    <button type="button" className="spell-inspector-row" aria-current={selected || undefined}
      style={familyColors(family)} onClick={() => onSelect(effect.id)}>
      <span className="spell-family-dot" aria-hidden="true" />
      <span className="spell-row-name">{name}</span>
      {chip && <span className="spell-inspector-chip">{chip}</span>}
    </button>
    <button type="button" className="btn btn-icon btn-sm" aria-pressed={visible} disabled={!spell}
      aria-label={visible ? `Hide ${name} from players` : `Show ${name} to players`}
      onClick={() => onEdit(effect.id, 'visibleToPlayers', !visible)}>
      {visible ? <Eye size={15} /> : <EyeOff size={15} />}
    </button>
  </li>;
}

export function SpellEffectInspector({ board, projectId, effect, onEdit, onChangeSpell, onSelect, onDuplicate, onNextRound }) {
  const durationId = useId();
  const listKey = `tableforge-spell-list-${JSON.stringify([projectId, board.id])}`;
  const spell = spellById(effect.spellId);
  const spec = placedSpellSpec(effect, spell);
  const defaults = placedSpellSpec({ variant: effect.variant }, spell);
  const size = spec.ring ? spec.ring_radius_ft : spec.radius_ft ?? spec.size_ft ?? spec.length_ft ?? spec.panels * spec.panel_ft;
  const width = spec.shape === 'line' ? spec.width_ft : spec.shape === 'wall' ? spec.thickness_ft : undefined;
  const caster = placementCaster(board, effect.casterId);
  const casterName = caster?.label || (caster ? 'Unnamed token' : 'the caster');
  const casterOriginLabel = caster && (spec.shape === 'emanation' ? 'Follows' : casterAimsEffect(effect, board, spec) && 'Aims from');
  const family = spellFamily(effect, spell);
  const FamilyIcon = familyIcons[family] ?? WandSparkles;
  const lockedColour = fixedSpellFamily(spell);
  const duration = spellDuration(spell);
  const instant = spell.duration.kind === 'instant';
  const pixels = boardPixelSize(board);
  const change = (field) => (value) => onEdit(effect.id, field, value);

  return <section className="spell-effect-inspector" aria-label="Placed effect">
    <div className="inspector-section-body spell-inspector-fields" key={`fields-${effect.id}`}>
      <header className="spell-placement-heading" style={familyColors(family)}>
        <span className="spell-placement-icon"><FamilyIcon size={22} className="spell-family-icon" aria-hidden="true" /></span>
        <div><h2>{spell.name}</h2><small>Placed effect · {familyLabel(family)} · {spell.level ? `Level ${spell.level}` : 'Cantrip'}</small></div>
        <button type="button" className="btn btn-icon btn-sm" aria-label="Duplicate effect" title="Duplicate (Ctrl+D)" onClick={onDuplicate}><Copy size={16} /></button>
      </header>
      <label>Spell
        <select aria-label="Spell" value={`${spell.id}:${spell.area.alt && effect.variant === 'alt' ? 'alt' : 'main'}`}
          onChange={(event) => onChangeSpell(effect.id, ...event.target.value.split(':'))}>
          {choices.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <div>
        <div className="split">
          <NumberField label="Size (ft)" value={size} min={0.1} max={1000} suffix="ft" onChange={change('sizeFt')} />
          <label>Colour
            <span className="spell-inspector-colour" style={familyColors(family)}>
              <span className="spell-family-dot" aria-hidden="true" />
              <select aria-label="Colour" value={lockedColour ? '' : effect.family ?? ''} disabled={lockedColour} onChange={(event) => change('family')(event.target.value)}>
                <option value="">Default ({familyLabel(spell.effect.family)})</option>
                {spellFamilies.map((item) => <option key={item} value={item}>{familyLabel(item)}</option>)}
              </select>
            </span>
          </label>
        </div>
        <p className="spell-placement-help">Default {formatAreaSize(defaults)}.{spell.note?.includes('Necrotic for evil casters') && ' Necrotic for evil casters: pick it in Colour.'}
          {lockedColour && <>{' '}<span>Fixed so players' sight stays accurate</span></>}</p>
      </div>
      {width !== undefined && <NumberField label="Width (ft)" value={width} min={0.1} max={1000} suffix="ft" onChange={change('widthFt')} />}
      {duration !== undefined && <div className="spell-inspector-round">
        <NumberField label="Rounds left" value={roundsRemaining(effect, spell)} min={0} max={duration} step={1} description={durationId} onChange={change('roundsLeft')} />
        <span id={durationId}>of {duration} · {spell.duration.text}</span>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onNextRound}><Timer size={14} /> Next round</button>
      </div>}
      <div>
        <label>Attached to
          <select aria-label="Attached to" value={caster?.id ?? ''} onChange={(event) => change('casterId')(event.target.value)}>
            <option value="" disabled={spec.shape === 'emanation'}>No caster</option>
            {board.tokens.map(({ id, label }) => <option key={id} value={id}>{label || 'Unnamed token'}</option>)}
          </select>
        </label>
        {spec.shape === 'emanation' && <p className="spell-placement-help">Emanations require a caster.</p>}
      </div>
      <div>
        {!instant && <EffectToggle label="Concentration" hint={`Ends if ${casterName} drops concentration`}
          checked={effect.concentration ?? Boolean(spell.concentration)} onChange={change('concentration')} />}
        <EffectToggle label="Visible to players" hint="Shown on the player view where they can see it"
          checked={spellVisible(effect, spell)} onChange={change('visibleToPlayers')} />
        <EffectToggle label="Walls block it" hint="Clip to what the origin can reach"
          checked={effect.wallsBlock !== false} onChange={change('wallsBlock')} />
        {instant && <EffectToggle label="Keep on the board" hint="Instant spells fade after 1.5 s"
          checked={Boolean(effect.pinned)} onChange={change('pinned')} />}
      </div>
    </div>
    <Panel key={`advanced-${effect.id}`} title="Advanced" collapsible defaultOpen={false}>
      <div className="spell-inspector-fields spell-advanced-fields">
        {casterOriginLabel ? <p className="spell-placement-help">{casterOriginLabel} {casterName}</p> : <div className="split">
          <NumberField label="Origin X" value={effect.x} min={0} max={pixels.width / board.tileSize} digits={1} onChange={change('x')} />
          <NumberField label="Origin Y" value={effect.y} min={0} max={pixels.height / board.tileSize} digits={1} onChange={change('y')} />
        </div>}
        {canRotateEffect(spec) && <NumberField label="Angle (deg)" value={effect.angle ?? 0} min={-360} max={360} suffix="°" onChange={change('angle')} />}
      </div>
    </Panel>
    <Panel key={listKey} title="Effects on this board" summary={String(board.effects.length)} collapsible storageKey={listKey}>
      <div className="spell-inspector-list">
        <ul aria-label="Effects on this board">
          {board.effects.map((item) => <EffectRow key={item.id} effect={item} selected={item.id === effect.id} onSelect={onSelect} onEdit={onEdit} />)}
        </ul>
      </div>
    </Panel>
  </section>;
}

export function SpellInspectorFooter({ onDuplicate, onDelete }) {
  return <footer className="inspector-footer">
    <button type="button" className="btn btn-secondary" onClick={onDuplicate}><Copy size={16} /> Duplicate</button>
    <button type="button" className="btn btn-secondary btn-danger" onClick={onDelete}><Trash2 size={16} /> Delete</button>
  </footer>;
}

export function SpellBoardStatus({ board, onRoundChange }) {
  const count = board.effects?.length;
  return count ? <>
    <li className="legend-spell-status"><WandSparkles size={12} aria-hidden="true" />{count} {count === 1 ? 'effect' : 'effects'}</li>
    <RoundStatus key={board.id} round={normalizeSpellRound(board.round)} onRoundChange={onRoundChange} />
  </> : null;
}

function RoundStatus({ round, onRoundChange }) {
  const [open, setOpen] = useState(false);
  const host = useRef(null);
  const chip = useRef(null);
  const next = useRef(null);
  const id = useId();

  useEffect(() => {
    if (!open) return undefined;
    next.current?.focus();
    const outside = (event) => {
      if (!host.current?.contains(event.target)) setOpen(false);
    };
    const escape = (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
      chip.current?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape, true);
    };
  }, [open]);

  const run = (action) => {
    onRoundChange(action);
    setOpen(false);
    chip.current?.focus();
  };

  return <li ref={host} className="legend-spell-status spell-round-status" onBlur={(event) => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }}>
    <button ref={chip} type="button" className="spell-round-chip" aria-haspopup="dialog" aria-expanded={open}
      aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>Round {round}</button>
    {open && <div id={id} className="spell-round-popover" role="dialog" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>Round {round}</h2>
      <button ref={next} type="button" className="btn btn-sm" onClick={() => run('next')}>Next round</button>
      <button type="button" className="btn btn-sm" disabled={round === 1} onClick={() => run('previous')}>Previous round</button>
      <button type="button" className="btn btn-sm" disabled={round === 1} onClick={() => run('reset')}>Reset to 1</button>
    </div>}
  </li>;
}
