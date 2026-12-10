import React from 'react';
import { ChevronDown, ExternalLink, PanelRight, Redo2, RefreshCw, Undo2, Users, X } from 'lucide-react';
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

export function Topbar({ board, revealBoardNavigation, action, moveNotice, onDismissMoveNotice, onPublishBoard, onUndo, onRedo, canUndo, canRedo, moveBusy, inspectorHidden, onToggleInspector }) {
  const playerUrl = `${window.location.origin}${window.location.pathname}?view=player`;
  const pending = action === 'pending';
  const failed = action === 'failed';
  const inspectorLabel = inspectorHidden ? 'Show inspector' : 'Hide inspector';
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
        <button className="btn btn-icon" type="button" title={`${inspectorLabel} (I)`} aria-label={inspectorLabel}
          aria-expanded={!inspectorHidden} onClick={onToggleInspector}><PanelRight size={16} /></button>
        <div className="player-action" aria-live="polite">
          {(action === 'confirmed' || action === 'will-start') ? (
            <span className={`players-tag${action === 'will-start' ? ' players-tag-neutral' : ''}`}>
              <Users size={16} /> {action === 'confirmed' ? 'Players live here' : 'Players will start here'}
            </span>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              aria-busy={pending}
              aria-describedby={failed ? 'player-action-notice' : undefined}
              disabled={moveBusy}
              draggable={action === 'ready'}
              onDragStart={startPlayerDrag}
              onClick={onPublishBoard}
            >
              {!pending && (failed ? <RefreshCw size={16} /> : <Users size={16} />)}
              {pending ? 'Moving players…' : failed ? 'Try again' : 'Bring players here'}
            </button>
          )}
        </div>
      </div>
      {moveNotice && (
        <div className="player-action-notice-overlay">
          <div className="player-action-error">
            <span id="player-action-notice" role="status" title={moveNotice.message}>{moveNotice.message}</span>
            {moveNotice.dismissible && (
              <button type="button" className="btn btn-icon btn-sm" aria-label="Dismiss player move notice" onClick={onDismissMoveNotice}>
                <X size={14} />
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
