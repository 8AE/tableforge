import React, { useEffect, useRef } from 'react';
import { Keyboard, X } from 'lucide-react';

const shortcuts = [
  ['Select objects', 'V'],
  ['Hand / pan tool', 'H'],
  ['Temporary pan', 'Space + drag'],
  ['Pan with any tool', 'Middle / right drag'],
  ['Scroll board', 'Scroll / trackpad'],
  ['Scroll horizontally', 'Shift + scroll'],
  ['Zoom at pointer', 'Alt / Ctrl / ⌘ + scroll'],
  ['Zoom in / out', '+ / −'],
  ['Fit board to viewport', '0'],
  ['Place token', 'T'],
  ['Draw', 'D'],
  ['Spell effects', 'E'],
  ['Open spell library', 'Shift + E'],
  ['Move spell preview', 'Arrow keys'],
  ['Rotate spell preview 45°', 'R / Shift + R in Free'],
  ['Free spell aim / Snap Free aim to 15°', 'Alt / Shift'],
  ['Place spell at preview', 'Enter'],
  ['Close spell picker / Cancel placement', 'Esc'],
  ['Measure distance', 'M'],
  ['Pointer (click to ping, hold for laser)', 'G'],
  ['Ping at last pointer position on focused board', 'Enter'],
  ['Lighting / reveal', 'L'],
  ['Hide area with reveal tool', 'Right drag'],
  ['Add / subtract selection', 'Shift / Alt + drag'],
  ['Move selected objects', 'Arrow keys'],
  ['Arrows nudge one square (free effects)', 'Arrow keys'],
  ['Rotate selected effect / Reverse rotation', 'R / Shift + R'],
  ['Pin selected instant effect', 'P'],
  ['Copy / paste', 'Ctrl / ⌘ + C / V'],
  ['Duplicate selection or placed effect', 'Ctrl / ⌘ + D'],
  ['Delete selection or placed effect', 'Delete / Backspace'],
  ['Undo / redo', 'Ctrl / ⌘ + Z / Shift + Z'],
  ['Show / hide board list', 'B'],
  ['Show / hide inspector', 'I'],
  ['Keyboard shortcuts', '?'],
  ['Cancel / deselect', 'Escape'],
];

export function KeyboardShortcutsDialog({ onClose }) {
  const dialogRef = useRef(null);

  useEffect(() => {
    const previousFocus = document.activeElement;
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => {
      dialog.close();
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="shortcuts-dialog"
      aria-labelledby="shortcuts-title"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget && event.clientX !== 0 && event.clientY !== 0) {
        const rect = event.currentTarget.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose();
      } }}
    >
      <div className="shortcuts-header">
        <h2 id="shortcuts-title"><Keyboard size={20} /> Keyboard shortcuts</h2>
        <button type="button" className="btn btn-icon" aria-label="Close keyboard shortcuts" onClick={onClose} autoFocus><X size={18} /></button>
      </div>
      <p className="empty-note">Board navigation keys work while the board is focused. Click the board to return to it.</p>
      <dl className="shortcut-list">
        {shortcuts.map(([label, keys]) => (
          <div className="shortcut-row" key={label}>
            <dt>{label}</dt>
            <dd><kbd>{keys}</kbd></dd>
          </div>
        ))}
      </dl>
      <h3>TV</h3>
      <dl className="shortcut-list">
        <div className="shortcut-row"><dt>Blackout / Return to board</dt><dd><kbd>K</kbd></dd></div>
      </dl>
      <h3>Combat</h3>
      <dl className="shortcut-list">
        <div className="shortcut-row"><dt>Toggle Combat tab</dt><dd><kbd>C</kbd></dd></div>
        <div className="shortcut-row"><dt>Adjust HP of selected token</dt><dd><kbd>A</kbd></dd></div>
        <div className="shortcut-row"><dt>Next turn</dt><dd><kbd>N</kbd></dd></div>
        <div className="shortcut-row"><dt>Previous turn</dt><dd><kbd>Shift+N</kbd></dd></div>
      </dl>
    </dialog>
  );
}
