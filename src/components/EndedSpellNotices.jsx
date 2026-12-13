import React, { useEffect, useRef, useState } from 'react';
import { Timer, X } from 'lucide-react';
import { endedSpellNotices, summarizeEndedSpellNotices } from '../lib/spellInspector.js';
import { isSpellDispelNoticeActive } from '../lib/spellDispels.js';
import { spellById } from '../lib/spellLibrary.js';
import { spellEnded } from '../lib/spellState.js';

const emptyEffects = [];

export function EndedSpellNotices({ board, dispels = [], onRemove, children }) {
  const effects = board.effects ?? emptyEffects;
  const previous = useRef(effects);
  const [pending, setPending] = useState([]);
  const [dismissedDispels, setDismissedDispels] = useState(() => new Set());
  useEffect(() => {
    const before = previous.current;
    previous.current = effects;
    if (before !== effects) setPending((ids) => endedSpellNotices(before, effects, ids));
  }, [effects]);

  const ended = new Map(effects.filter((effect) => spellEnded(effect, spellById(effect.spellId)))
    .map(({ id, spellId }) => [id, spellById(spellId).name]));
  const dispelledEffects = new Set(dispels.filter(({ key }) => key.startsWith('effect:')).map(({ key }) => key.slice(7)));
  const ids = pending.filter((id) => ended.has(id) && !dispelledEffects.has(id));
  const visibleDispels = dispels.filter(({ id, key }) => !dismissedDispels.has(id)
    && isSpellDispelNoticeActive(board, key)).slice(-3);
  const { visible, total } = summarizeEndedSpellNotices(ids);
  return (
    <div className="spell-notice-region" aria-live="polite" aria-atomic="false"
      onMouseDown={(event) => {
        if (document.activeElement?.closest('[aria-modal="true"]')) event.preventDefault();
      }}>
      {children}
      {visibleDispels.map(({ id, key, title }) => <EndedToast key={`dispel-${id}`} title={title} action="Remove"
        onRemove={key.startsWith('effect:') ? () => onRemove([key.slice(7)]) : undefined}
        onDismiss={() => setDismissedDispels((items) => new Set([...items, id]))} />)}
      {visible.map((id) => <EndedToast key={id} title={`${ended.get(id)} ended`} action="Remove"
        onRemove={() => onRemove([id])} onDismiss={() => setPending((items) => items.filter((item) => item !== id))} />)}
      {total > visible.length && <EndedToast title={`${total} effects ended`}
        action="Remove all" onRemove={() => onRemove(ids)} />}
    </div>
  );
}

function EndedToast(props) {
  return <div className="spell-notice-card"><NoticeContent {...props} icon={Timer} /></div>;
}

export function NoticeContent({ title, action, onDismiss, onRemove, icon: Icon }) {
  return <>
    <span className="update-icon" aria-hidden="true"><Icon size={18} /></span>
    <div className="update-content">
      <strong className="update-title">{title}</strong>
      {onRemove && <div className="update-actions">
        <button type="button" className="btn btn-secondary btn-sm" onClick={onRemove}>{action}</button>
      </div>}
    </div>
    {onDismiss && <button type="button" className="btn btn-icon btn-sm update-close" aria-label={`Dismiss ${title} notification`}
      title="Dismiss" onClick={onDismiss}><X size={16} /></button>}
  </>;
}
