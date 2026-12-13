import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowLeft, ChevronDown, Dices, Ellipsis, EllipsisVertical, EyeOff, GripVertical, Plus, Sparkles, Swords,
} from 'lucide-react';
import {
  addCombatants, combatMembers, entryId, healthState, isConcentrating, moveCombatant, parseInitiativeEntry, removeCombatant,
  rollInitiative, setInitiative, skipsTurn, sortCombatOrder, canRollFoe,
} from '../lib/combat.js';
import { TokenAvatar } from './TokenAvatar.jsx';
import { conditionIcons } from './conditionIcons.js';

function CombatMenu({ label, children, items, className, tabIndex, triggerRef }) {
  const [open, setOpen] = useState(false);
  const local = useRef(null);
  const trigger = triggerRef || local;
  const menu = useRef(null);
  useLayoutEffect(() => {
    if (!open) return;
    const panel = menu.current;
    const rect = trigger.current.getBoundingClientRect();
    panel.style.left = Math.max(8, Math.min(rect.left, window.innerWidth - panel.offsetWidth - 8)) + 'px';
    panel.style.top = (rect.bottom + panel.offsetHeight + 8 > window.innerHeight
      ? Math.max(8, rect.top - panel.offsetHeight - 4) : rect.bottom + 4) + 'px';
    panel.querySelector('button').focus({ preventScroll: true });
    const close = (event) => {
      if (!panel.contains(event.target) && !trigger.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('scroll', close, true);
    };
  }, [open, trigger]);
  const dismiss = () => {
    setOpen(false);
    trigger.current.focus();
  };
  return <>
    <button type="button" ref={trigger} className={className} aria-label={label} aria-haspopup="menu"
      aria-expanded={open} tabIndex={tabIndex} onClick={() => setOpen(!open)}>{children}</button>
    {open && <div ref={menu} className="combat-menu" role="menu" aria-label={label}
      onBlur={(event) => {
        if (event.relatedTarget !== trigger.current && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') { event.preventDefault(); dismiss(); }
        if (['ArrowUp', 'ArrowDown'].includes(event.key)) {
          event.preventDefault();
          const buttons = [...menu.current.children];
          buttons[(buttons.indexOf(event.target) + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length].focus();
        }
      }}>
      {items.map(([text, run]) => <button type="button" role="menuitem" key={text} tabIndex={-1}
        onClick={() => { dismiss(); run(); }}>{text}</button>)}
    </div>}
  </>;
}

function TokenStatus({ token, health, concentrating }) {
  const conditions = [...(token.conditions || [])];
  if (token.invisible) conditions.push('invisible');
  if (token.exhaustion) conditions.push('exhaustion');
  const hidden = conditions.slice(2);
  const summary = `${hidden.length} more conditions: ${hidden.join(', ')}`;
  return <div className="combat-name">
    <b><span title={token.label}>{token.label}</span>
      {(!token.visible || token.layer === 'dm') && <EyeOff size={14} aria-label="Hidden from players" />}</b>
    <div className="combat-status" title={conditions.join(', ')}>
      {health !== 'none' && <span className="combat-health" title={health}>{health[0].toUpperCase() + health.slice(1)}</span>}
      {concentrating && <span className="combat-concentration" title="Concentrating"><Sparkles size={12} aria-label="Concentrating" /></span>}
      {conditions.slice(0, 2).map((id) => {
        const Glyph = conditionIcons[id];
        return <Glyph key={id} size={13} aria-label={id} />;
      })}
      {hidden.length > 0 && <span className="combat-more" title={summary} aria-label={summary}>+{hidden.length}</span>}
    </div>
  </div>;
}

function InitiativeRow({ token, entry, active, selected, concentrating, updateBoard, onSelect, onPlace, onRemove, onNavigate, tabIndex, onFocus, drag }) {
  const [draft, setDraft] = useState(null);
  const [invalid, setInvalid] = useState(false);
  const input = useRef(null);
  const menu = useRef(null);
  const submitting = useRef(false);
  const row = useRef(null);
  const health = healthState(token);
  const select = () => entry.tokenId && onSelect({ type: 'token', id: token.id });
  const edit = () => { input.current.focus(); input.current.select(); };
  const setScore = (value) => {
    setInvalid(false);
    setDraft(null);
    updateBoard((board) => sortCombatOrder(setInitiative(board, token.id, value)));
  };
  const roll = () => setScore(rollInitiative());
  const commit = (text) => {
    const value = parseInitiativeEntry(text);
    if (value === null) {
      setDraft(null);
      setInvalid(true);
    } else setScore(value);
  };
  const keys = (event) => {
    if (event.target !== row.current) return;
    if (event.key === 'Enter') select();
    else if (event.key === ' ') selected ? onSelect(null) : select();
    else if (event.key === 'F2') edit();
    else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) menu.current.click();
    else if (['ArrowUp', 'ArrowDown'].includes(event.key)) onNavigate(event.key === 'ArrowDown' ? 1 : -1, event.altKey);
    else return;
    event.preventDefault();
  };
  const empty = entry.initiative === null && draft === null;
  return <li ref={row} tabIndex={tabIndex} onFocus={onFocus} onKeyDown={keys}
    aria-label={token.label} aria-current={active ? 'step' : undefined}
    aria-keyshortcuts="F2 Shift+F10 Alt+ArrowUp Alt+ArrowDown"
    aria-description="F2 to edit initiative, Shift+F10 for actions, Alt+Up or Alt+Down to reorder"
    className={['combat-row', selected && 'selected', skipsTurn(entry, token) && 'skipped', drag.state].filter(Boolean).join(' ')}
    style={{ '--health': `var(--hs-${health})`, '--health-soft': `var(--hs-${health}-soft)` }}
    onDragOver={drag.over} onDrop={drag.drop}
    onClick={(event) => {
      if (event.target.closest('input, button, [role=menu]')) return;
      row.current.focus();
      select();
    }}>
    {drag.line && <span className={drag.line} />}
    <span draggable className="combat-grip" title="Drag or use Alt + ↑ / ↓ to reorder" onDragStart={drag.start} onDragEnd={drag.end}>
      <GripVertical size={16} />
    </span>
    <TokenAvatar {...token} size={32} badge={false} />
    <TokenStatus token={token} health={health} concentrating={concentrating} />
    <div className="combat-score">
      <input ref={input} tabIndex={-1} aria-label={`Initiative for ${token.label}`} aria-invalid={invalid}
        title="Enter a score, a signed modifier, or press Enter to roll" placeholder="-" value={draft ?? entry.initiative ?? ''}
        onFocus={(event) => event.target.select()}
        onChange={(event) => { setInvalid(false); setDraft(event.target.value); }}
        onBlur={() => {
          if (!submitting.current && draft?.trim()) commit(draft);
          else setDraft(null);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== 'Escape') return;
          event.preventDefault();
          const text = event.currentTarget.value;
          submitting.current = true;
          row.current.focus();
          submitting.current = false;
          if (event.key === 'Enter') commit(text);
        }} />
      {empty && <button type="button" tabIndex={-1} aria-label={`Roll initiative for ${token.label}`} onClick={roll}><Dices size={15} /></button>}
    </div>
    <span className="combat-hp">{token.hp ? <><i /><span>{token.hp.cur}<small>/{token.hp.max}</small></span></> : '-'}</span>
    <CombatMenu className="btn btn-icon combat-kebab" triggerRef={menu} tabIndex={-1} label={`Actions for ${token.label}`}
      items={[
        ['Roll initiative', roll], ['Set initiative', edit], entry.combatantId ? ['Place on board', onPlace] : ['Select token', select],
        [entry.skip ? 'Stop skipping' : 'Skip turn', () => updateBoard(({ combat }) => ({
          combat: { ...combat, order: combat.order.map((item) => entryId(item) === token.id ? { ...item, skip: !item.skip } : item) },
        }))],
        ['Remove from combat', onRemove],
      ]}><EllipsisVertical size={16} /></CombatMenu>
  </li>;
}

export function CombatTracker({ board, currentToken, canAdvance, canGoBack, onRoundChange, updateBoard, selected, onSelect, mode, onImport, onPlace, picking, onPick, onDone }) {
  const { active, order, turn, showOnTv } = board.combat;
  const tokens = combatMembers(board.tokens, board.combat);
  const selection = selected?.type === 'multi' ? selected.items : [selected];
  const missing = order.filter(({ initiative }) => initiative === null).length;
  const list = useRef(null);
  const [focusId, setFocusId] = useState(null);
  const focusIndex = Math.max(0, order.findIndex((entry) => entryId(entry) === focusId));
  const [drag, setDrag] = useState(null);
  const [announcement, setAnnouncement] = useState('');
  const addButton = useRef(null);
  const removedIndex = useRef(null);
  useLayoutEffect(() => {
    if (removedIndex.current === null) return;
    const next = list.current.children[removedIndex.current] || list.current.lastElementChild;
    (next || addButton.current)?.focus();
    removedIndex.current = null;
  }, [order]);
  const moved = useRef(null);
  useEffect(() => {
    if (currentToken) list.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', behavior: mode === 'full' ? 'smooth' : 'instant' });
  }, [currentToken?.id, mode]);
  useLayoutEffect(() => {
    if (!moved.current) return;
    const { from, to } = moved.current;
    moved.current = null;
    const row = list.current.children[to];
    row.focus();
    if (mode === 'full') {
      row.style.setProperty('--move-y', (from - to) * row.offsetHeight + 'px');
      row.classList.remove('settle');
      void row.offsetWidth;
      row.classList.add('settle');
    }
  }, [order, mode]);
  const navigate = (from, to, reorder) => {
    if (!order[from] || !order[to] || from === to) return;
    if (!reorder) return list.current.children[to].focus();
    moved.current = { from, to };
    updateBoard((current) => moveCombatant(current, from, to));
    setAnnouncement(`Moved ${tokens.get(entryId(order[from])).label} to position ${to + 1} of ${order.length}`);
  };
  const dragProps = (index) => ({
    state: drag?.from === index ? 'dragging' : '',
    line: drag?.line === index ? 'drop-before'
      : drag?.line === order.length && index === order.length - 1 ? 'drop-after' : '',
    start(event) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('application/x-combat-row', String(index));
      event.dataTransfer.setDragImage(event.currentTarget.parentElement, 14, 26);
      setDrag({ from: index });
    },
    over(event) {
      if (!drag) return;
      event.preventDefault();
      const rect = event.currentTarget.getBoundingClientRect();
      const midpoint = rect.top + rect.height / 2;
      const below = event.clientY > midpoint || (event.clientY === midpoint && drag.from < index);
      const line = index + Number(below);
      if (drag.line !== line) setDrag({ ...drag, line });
    },
    drop(event) {
      if (!drag) return;
      event.preventDefault();
      navigate(drag.from, drag.line > drag.from ? drag.line - 1 : drag.line, true);
      setDrag(null);
    },
    end: () => setDrag(null),
  });
  const add = (primary) => <CombatMenu triggerRef={primary ? undefined : addButton} className={`btn ${primary ? 'btn-primary' : 'btn-secondary btn-sm'}`} label="Add tokens"
    items={[
      ['All tokens on board', () => updateBoard((current) => addCombatants(current, board.tokens.map(({ id }) => id)))],
      ['Pick on board', onPick],
    ]}><Plus size={15} />Add tokens<ChevronDown size={14} /></CombatMenu>;
  const foes = order.filter((entry) => canRollFoe(entry, tokens.get(entryId(entry))));
  const rollFoes = () => {
    const scores = new Map(foes.map((entry) => [entryId(entry), rollInitiative()]));
    updateBoard((current) => {
      const rolled = current.combat.order.map((entry) => scores.has(entryId(entry))
        ? { ...entry, initiative: scores.get(entryId(entry)) } : entry);
      return sortCombatOrder({ ...current, combat: { ...current.combat, order: rolled } });
    });
  };

  return <section id="inspector-panel-combat" role="tabpanel" aria-labelledby="inspector-tab-combat">
    <div className="combat-head">
      <div className="combat-round">Round {board.round}
        {currentToken && <span title={currentToken.label}><b>{currentToken.label}</b>'s turn</span>}
      </div>
      <div className="combat-actions">
        {active ? <>
          <button className="btn btn-primary" disabled={!canAdvance} onClick={() => onRoundChange('nextTurn')}>Next turn <kbd>N</kbd></button>
          <button className="btn btn-icon btn-secondary" aria-label="Previous turn" title="Previous turn (Shift+N)" disabled={!canGoBack}
            onClick={() => onRoundChange('previousTurn')}><ArrowLeft size={16} /></button>
          <CombatMenu label="Combat options" className="btn btn-icon" items={[['End combat', () => onRoundChange('end')]]}><Ellipsis size={18} /></CombatMenu>
        </> : <button className="btn btn-primary" disabled={!order.length} onClick={() => onRoundChange('start')}>Start combat</button>}
      </div>
      <div className="combat-tools">
        {picking ? <button className="btn btn-secondary btn-sm" ref={addButton} onClick={onDone}>Done</button> : add(false)}
        <button className="btn btn-secondary btn-sm" disabled={!foes.length} onClick={rollFoes}><Dices size={15} />Roll all foes</button>
        <button className="btn btn-secondary btn-sm" onClick={onImport}>Import 5e.tools</button>
      </div>
      {picking && <small>Click tokens on the board to add them. Press Esc or Done to finish.</small>}
      <label className="combat-switch">
        <input type="checkbox" className="toggle" role="switch" aria-label="Show turn order on TV" checked={showOnTv}
          onChange={() => updateBoard(({ combat }) => ({ combat: { ...combat, showOnTv: !combat.showOnTv } }))} />
        <span>Show turn order on TV<small>Players see portraits and whose turn it is.</small></span>
      </label>
    </div>
    <div className="combat-heading">Initiative order <span>{order.length}</span></div>
    <div className="combat-scroll">
      {!order.length && <div className="combat-empty">
        <Swords size={24} /><strong>No combatants yet</strong>
        Add the tokens on this board, then roll or type initiative.
        {!picking && add(true)}
      </div>}
      <ol ref={list} className="combat-list" aria-label="Initiative order">
        {order.map((entry, index) => <InitiativeRow key={entryId(entry)} entry={entry} token={tokens.get(entryId(entry))}
          selected={selection.some((item) => item?.type === 'token' && item.id === entry.tokenId)}
          active={active && turn === index} concentrating={isConcentrating(board, entry.tokenId)}
          tabIndex={index === focusIndex ? 0 : -1} onFocus={() => setFocusId(entryId(entry))} drag={dragProps(index)}
          onPlace={() => onPlace(tokens.get(entry.combatantId))}
          onRemove={() => {
            removedIndex.current = index;
            updateBoard((current) => removeCombatant(current, entryId(entry)));
          }}
          onNavigate={(delta, reorder) => navigate(index, index + delta, reorder)}
          onSelect={onSelect} updateBoard={updateBoard} />)}
      </ol>
      {!active && missing > 0 && <small>{missing} have no initiative and go last.</small>}
    </div>
    <span className="combat-announcement" aria-live="polite">{announcement}</span>
  </section>;
}
