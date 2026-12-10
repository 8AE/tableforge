import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { shouldDismissOnScrim } from '../lib/dialogDismissal';

const focusableSelector = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';
const focusables = (node) => [...node.querySelectorAll(focusableSelector)]
  .filter((element) => element.tabIndex >= 0 && !element.closest('[inert]')
    && element.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible');

// Title, caption and close button shared by the app's dialogs.
export function DialogHeader({ title, caption, titleId, icon, closeLabel, closeDisabled = false, onClose, children }) {
  return (
    <header className="dialog-header">
      <div className="dialog-title">
        <h2 id={titleId}>{icon && <span className="dialog-title-icon" aria-hidden="true">{icon}</span>}{title}</h2>
        {caption && <p>{caption}</p>}
      </div>
      {children}
      <button type="button" className="btn btn-icon" aria-label={closeLabel} title={closeLabel} disabled={closeDisabled} onClick={onClose}><X size={18} /></button>
    </header>
  );
}

// Scrim and modal card: keeps Tab inside, closes on Escape, and hands focus
// back to whatever opened it. Put autoFocus on the control that should start focused.
export function Dialog({ label, labelledBy, className = '', busy = false, dismissOnScrim = false, onClose, returnFocusTo, children }) {
  const ref = useRef(null);
  const downTarget = useRef(null);
  // Read during the first render: React's autoFocus moves focus before effects run.
  const openerRef = useRef(returnFocusTo ?? document.activeElement);
  useEffect(() => {
    const opener = openerRef.current;
    const node = ref.current;
    if (node && !node.contains(document.activeElement)) focusables(node)[0]?.focus();
    return () => { if (opener?.isConnected) opener.focus?.(); };
  }, []);

  const onKeyDown = (event) => {
    if (event.key === 'Escape') {
      if (event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      if (!busy) onClose?.();
      return;
    }
    if (event.key !== 'Tab') return;
    const items = focusables(ref.current);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (event.shiftKey && (document.activeElement === first || !ref.current.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  };

  return (
    <div className="dialog-scrim"
      onMouseDown={dismissOnScrim ? (event) => {
        downTarget.current = event.target;
        if (event.target === event.currentTarget) event.preventDefault();
      } : undefined}
      onMouseUp={dismissOnScrim ? (event) => {
        if (event.target !== event.currentTarget) downTarget.current = null;
      } : undefined}
      onClick={dismissOnScrim ? (event) => {
        const target = downTarget.current;
        downTarget.current = null;
        if (!busy && shouldDismissOnScrim(target, event.target, event.currentTarget)) onClose?.();
      } : undefined}>
      <div ref={ref} className={`dialog ${className}`.trim()} role="dialog" aria-modal="true" aria-label={label} aria-labelledby={labelledBy} aria-busy={busy || undefined} onKeyDown={onKeyDown}>
        {children}
      </div>
    </div>
  );
}
