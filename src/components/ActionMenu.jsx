import React, { useLayoutEffect, useRef, useState } from 'react';

export function ActionMenu({ label, heading, children, items, className, tabIndex, triggerRef }) {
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
    {open && <div ref={menu} className="combat-menu" role="menu" aria-label={heading || label}
      onBlur={(event) => {
        if (event.relatedTarget !== trigger.current && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') { event.preventDefault(); dismiss(); }
        if (['ArrowUp', 'ArrowDown'].includes(event.key)) {
          event.preventDefault();
          const buttons = [...menu.current.querySelectorAll('button')];
          buttons[(buttons.indexOf(event.target) + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length].focus();
        }
      }}>
      {heading && <h3>{heading}</h3>}
      {items.map(([text, run, Icon, shortcut]) => <button type="button" role="menuitem" key={text} tabIndex={-1}
        onClick={() => { dismiss(); run(); }}>{Icon && <Icon size={16} />}{text}
        {shortcut && <kbd aria-hidden="true">{shortcut}</kbd>}
      </button>)}
    </div>}
  </>;
}
