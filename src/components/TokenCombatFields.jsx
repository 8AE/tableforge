import React, { useState } from 'react';
import { Minus, Plus, Sparkles, TriangleAlert } from 'lucide-react';
import {
  CONDITION_IDS, MAX_EXHAUSTION, adjustHp, concentratingSpells, healthState, parseHpAdjust,
  showStatusOnTv, toggleCondition, tokenSide,
} from '../lib/combat.js';
import { spellById } from '../lib/spellLibrary.js';
import { NoticeContent } from './EndedSpellNotices.jsx';
import { conditionIcons } from './conditionIcons.js';

export function ConcentrationChecks({ board, checks, onEnd, onDismiss }) {
  return checks.map(({ id: checkId, tokenId, ids, dc }) => {
    const token = board.tokens.find(({ id }) => id === tokenId);
    const spells = concentratingSpells(board, tokenId).filter(({ id }) => ids.includes(id));
    if (!token || !spells.length) return null;
    const names = spells.map(({ spellId }) => spellById(spellId).name).join(', ');
    return <div key={checkId} className="spell-notice-card toast warn" role="status">
      <NoticeContent icon={TriangleAlert} title={`${token.label}: Concentration check DC ${dc} (${names})`}
        action="End concentration" onRemove={() => onEnd(spells.map(({ id }) => id))}
        onDismiss={() => onDismiss(tokenId)} />
    </div>;
  });
}

const conditions = [...CONDITION_IDS, 'invisible'].sort();

function HpNumber({ label, value, onCommit, inputRef, disabled }) {
  const [draft, setDraft] = useState(null);
  const amount = Number(draft);
  const invalid = draft !== null && draft !== '' && (!Number.isSafeInteger(amount) || amount < 0);
  return <label>{label}
    <input ref={inputRef} type="number" min="0" aria-label={label} aria-invalid={invalid} className="field num" placeholder="-" disabled={disabled}
      value={draft ?? value ?? ''} onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (invalid) return;
        if (draft && amount !== value) onCommit(amount);
        setDraft(null);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
        if (event.key === 'Escape') { event.preventDefault(); setDraft(null); }
      }} />
    {invalid && <span className="hp-error">Use 0 or a positive whole number.</span>}
  </label>;
}

export function TokenCombatFields({ token, board, onUpdate, onDamage, onEnd, shortcutRef }) {
  const [text, setText] = useState('');
  const [invalid, setInvalid] = useState(false);
  const { hp, exhaustion = 0 } = token;
  const health = healthState(token);
  const spells = concentratingSpells(board, token.id);
  const apply = (adjustment) => {
    const { patch, damage } = adjustHp(token, adjustment);
    onUpdate(patch);
    if (damage && spells.length) onDamage(damage, spells);
  };
  return <div className="token-combat">
    <div className="token-combat-row">
      <strong>Hit points</strong>
      {health !== 'none' && <span className="combat-health" style={{ '--health': `var(--hs-${health})`, '--health-soft': `var(--hs-${health}-soft)` }}>
        {health[0].toUpperCase() + health.slice(1)}
      </span>}
    </div>
    <div className="hp-grid">
      <HpNumber label="Current" value={hp?.cur} disabled={!hp} onCommit={(amount) => apply({ kind: 'set', amount })} />
      <HpNumber label="Max" value={hp?.max} inputRef={!hp ? shortcutRef : null} onCommit={(amount) => apply({ kind: 'max', amount })} />
      <HpNumber label="Temp" value={hp?.temp} disabled={!hp} onCommit={(amount) => apply({ kind: 'temp', amount })} />
    </div>
    {hp && <div className="hp-bar"><i style={{ width: `${100 * hp.cur / hp.max}%`, background: `var(--hs-${health})` }} /></div>}
    <label>
      <span className="token-combat-row">Adjust HP <kbd aria-hidden="true">A</kbd></span>
      <input ref={hp ? shortcutRef : null} aria-label="Adjust HP" className="field" disabled={!hp}
        placeholder="-7, +5 or =20" value={text} aria-invalid={invalid}
        onChange={(event) => { setText(event.target.value); setInvalid(false); }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          const adjustment = parseHpAdjust(text);
          if (!adjustment) return setInvalid(true);
          apply(adjustment);
          setText('');
        }} />
      {invalid && <span className="hp-error">Use -7, +5 or =20</span>}
    </label>
    <strong>Conditions</strong>
    <div className="condition-chips">
      {conditions.map((id) => {
        const Icon = conditionIcons[id];
        const pressed = Boolean(id === 'invisible' ? token.invisible : token.conditions?.includes(id));
        return <button type="button" key={id} className={pressed ? 'chip on' : 'chip'} aria-pressed={pressed}
          onClick={() => onUpdate(toggleCondition(token, id))}>
          <Icon size={14} aria-hidden="true" />{id[0].toUpperCase() + id.slice(1)}
        </button>;
      })}
    </div>
    <div className="token-combat-row">Exhaustion
      <div className="exhaustion-stepper">
        <button type="button" className="btn btn-icon btn-sm" aria-label="Decrease exhaustion" disabled={!exhaustion}
          onClick={() => onUpdate({ exhaustion: exhaustion - 1 })}><Minus size={14} /></button>
        <span>{exhaustion}</span>
        <button type="button" className="btn btn-icon btn-sm" aria-label="Increase exhaustion" disabled={exhaustion >= MAX_EXHAUSTION}
          onClick={() => onUpdate({ exhaustion: exhaustion + 1 })}><Plus size={14} /></button>
      </div>
    </div>
    {spells.map(({ id, spellId }) => <div className="token-combat-row concentration-row" key={id}>
      <span className="cc"><Sparkles size={14} />Concentrating</span>
      <span title={spellById(spellId).name}>{spellById(spellId).name}</span>
      <button type="button" className="btn btn-sm" onClick={() => onEnd([id])}>End concentration</button>
    </div>)}
    <div className="token-combat-row">Side
      <div className="segmented" role="group" aria-label="Side">
        {['party', 'foe'].map((side) => <button className="segment" type="button" key={side}
          aria-pressed={tokenSide(token) === side} onClick={() => {
            if (side !== tokenSide(token)) onUpdate({ side, ...(token.autoDead && { dead: false, autoDead: false }) });
          }}>
          {side === 'party' ? 'Party' : 'Foe'}
        </button>)}
      </div>
    </div>
    <label className="combat-switch">
      <span>Show status on TV<small>Off hides this token's conditions and concentration on the TV. Health state still shows.</small></span>
      <input type="checkbox" className="toggle" role="switch" aria-label="Show status on TV" checked={showStatusOnTv(token)}
        onChange={(event) => onUpdate({ showStatusOnTv: event.target.checked })} />
    </label>
  </div>;
}
