import React, { useEffect, useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';

// revealKey: whenever it changes to a truthy value (for example the id of a
// newly selected item), the panel opens. The user can still collapse it.
export function Panel({ title, icon, summary, collapsible = false, defaultOpen = true, revealKey, storageKey, children }) {
  const [open, setOpen] = useState(() => storageKey ? (localStorage.getItem(storageKey) ?? String(defaultOpen)) === 'true' : defaultOpen);
  useEffect(() => { if (revealKey) setOpen(true); }, [revealKey]);
  const id = useId();
  const heading = <>{icon}<span>{title}</span></>;

  return (
    <section className="inspector-section">
      <h2 className="inspector-section-heading">
        {collapsible ? (
          <button type="button" aria-label={title} aria-expanded={open} aria-controls={id} aria-describedby={summary ? `${id}-summary` : undefined} onClick={() => {
            setOpen(!open);
            if (storageKey) localStorage.setItem(storageKey, String(!open));
          }}>
            {heading}
            {summary && <small id={`${id}-summary`}>{summary}</small>}
            <ChevronDown className="inspector-chevron" size={14} aria-hidden="true" />
          </button>
        ) : heading}
      </h2>
      <div id={id} className="inspector-section-body" hidden={collapsible && !open}>
        {(!collapsible || open) && children}
      </div>
    </section>
  );
}
