import React, { useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';

export function Panel({ title, icon, summary, collapsible = false, defaultOpen = true, children }) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  const heading = <>{icon}<span>{title}</span></>;

  return (
    <section className="inspector-section">
      <h2 className="inspector-section-heading">
        {collapsible ? (
          <button type="button" aria-label={title} aria-expanded={open} aria-controls={id} aria-describedby={summary ? `${id}-summary` : undefined} onClick={() => setOpen(!open)}>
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
