import React from 'react';
import { X } from 'lucide-react';

// Title, caption and close button shared by the app's dialogs.
export function DialogHeader({ title, caption, titleId, closeLabel, closeDisabled = false, onClose, children }) {
  return (
    <header className="dialog-header">
      <div className="dialog-title">
        <h2 id={titleId}>{title}</h2>
        {caption && <p>{caption}</p>}
      </div>
      {children}
      <button type="button" className="btn btn-icon" aria-label={closeLabel} title={closeLabel} disabled={closeDisabled} onClick={onClose}><X size={18} /></button>
    </header>
  );
}
