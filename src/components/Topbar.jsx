import React from 'react';
import { ChevronDown, ExternalLink, Redo2, RefreshCw, Undo2, Users } from 'lucide-react';
import { boardGridLabel } from '../lib/board';

const layerOptions = [
  ['map', 'Map'],
  ['token', 'Token'],
  ['gm', 'GM'],
  ['walls', 'Wall/Lighting'],
];

export function LayerSwitcher({ activeLayer, onLayerChange }) {
  return (
    <div className="layer-switcher" aria-label="Active layer">
      <span>Active layer</span>
      <div>
        {layerOptions.map(([id, label]) => (
          <button key={id} type="button" className="chip" aria-pressed={activeLayer === id} onClick={() => onLayerChange(id)}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function startPlayerDrag(event) {
  event.dataTransfer.setData('application/x-tableforge-players', 'players');
  event.dataTransfer.effectAllowed = 'move';
}

export function Topbar({ board, revealBoardNavigation, action, previousBoardName, onPublishBoard, onUndo, onRedo, canUndo, canRedo }) {
  const playerUrl = `${window.location.origin}${window.location.pathname}?view=player`;
  const pending = action === 'pending';
  const failed = action === 'failed';
  const disconnected = action === 'no-player-view';
  const notice = disconnected
    ? 'No player view is open. Use Open player view first.'
    : previousBoardName
      ? `Couldn't reach the player view. Players are still on ${previousBoardName}.`
      : "Couldn't reach the player view.";

  return (
    <header className="topbar gm-topbar">
      <div className="topbar-main">
        <button className="gm-board-title" type="button" onClick={revealBoardNavigation} title="Go to board navigation">
          <strong>{board.name}</strong>
          <ChevronDown size={14} aria-hidden="true" />
        </button>
        <span className="board-grid-meta">{board.columns} × {board.rows} cells · {boardGridLabel(board)}</span>
      </div>
      <div className="top-actions">
        <div className="history-actions">
          <button className="btn btn-icon" type="button" title="Undo (Ctrl/Cmd+Z)" aria-label="Undo" onClick={onUndo} disabled={!canUndo}><Undo2 size={16} /></button>
          <button className="btn btn-icon" type="button" title="Redo (Ctrl/Cmd+Shift+Z)" aria-label="Redo" onClick={onRedo} disabled={!canRedo}><Redo2 size={16} /></button>
        </div>
        <a className="btn btn-secondary" href={playerUrl} target="_blank" rel="noreferrer"><ExternalLink size={16} /> Open player view</a>
        <div className="player-action" aria-live="polite">
          {action === 'confirmed' ? (
            <span className="players-tag"><Users size={16} /> Players live here</span>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              aria-busy={pending}
              aria-describedby={failed || disconnected ? 'player-action-notice' : undefined}
              disabled={pending || disconnected}
              draggable={action === 'ready'}
              onDragStart={startPlayerDrag}
              onClick={onPublishBoard}
            >
              {!pending && (failed ? <RefreshCw size={16} /> : <Users size={16} />)}
              {pending ? 'Moving players…' : failed ? 'Try again' : 'Bring players here'}
            </button>
          )}
          {(failed || disconnected) && (
            <div id="player-action-notice" className={failed ? 'player-action-error' : 'player-action-hint'}>{notice}</div>
          )}
        </div>
      </div>
    </header>
  );
}
