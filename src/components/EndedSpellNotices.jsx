import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Timer, X } from 'lucide-react';
import { endedSpellNotices, summarizeEndedSpellNotices } from '../lib/spellInspector.js';
import { spellById } from '../lib/spellLibrary.js';
import { spellEnded } from '../lib/spellState.js';

const emptyEffects = [];

export function EndedSpellNotices({ board, host, onRemove }) {
  const effects = board.effects ?? emptyEffects;
  const previous = useRef(effects);
  const [pending, setPending] = useState([]);
  useEffect(() => {
    const before = previous.current;
    previous.current = effects;
    if (before !== effects) setPending((ids) => endedSpellNotices(before, effects, ids));
  }, [effects]);

  const ended = new Map(effects.filter((effect) => spellEnded(effect, spellById(effect.spellId)))
    .map(({ id, spellId }) => [id, spellById(spellId).name]));
  const ids = pending.filter((id) => ended.has(id));
  const { visible, overflow } = summarizeEndedSpellNotices(ids);
  if (!host || ids.length === 0) return null;
  return createPortal(
    <div className="spell-notice-region" role="status" aria-live="polite" aria-atomic="false"
      onMouseDown={(event) => {
        if (document.activeElement?.closest('[aria-modal="true"]')) event.preventDefault();
      }}>
      {visible.map((id) => <EndedToast key={id} title={`${ended.get(id)} ended`} action="Remove"
        onRemove={() => onRemove([id])} onDismiss={() => setPending((items) => items.filter((item) => item !== id))} />)}
      {overflow > 0 && <EndedToast title={`${overflow} ${overflow === 1 ? 'effect' : 'effects'} ended`}
        action="Remove all" onRemove={() => onRemove(ids)} />}
    </div>,
    host,
  );
}

function EndedToast({ title, action, onDismiss, onRemove }) {
  return <div className="spell-notice-card">
    <span className="update-icon" aria-hidden="true"><Timer size={18} /></span>
    <div className="update-content">
      <strong className="update-title">{title}</strong>
      <div className="update-actions">
        <button type="button" className="btn btn-secondary btn-sm" onClick={onRemove}>{action}</button>
      </div>
    </div>
    {onDismiss && <button type="button" className="btn btn-icon btn-sm update-close" aria-label={`Dismiss ${title} notification`}
      title="Dismiss" onClick={onDismiss}><X size={16} /></button>}
  </div>;
}
