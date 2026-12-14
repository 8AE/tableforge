import React, { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, ExternalLink, PanelRight, Redo2, RefreshCw, Swords, Undo2, Users, X, Tv, MonitorOff, Presentation, Image, LayoutGrid } from 'lucide-react';
import { ActionMenu } from './ActionMenu.jsx';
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

export function Topbar({ stage, onStage, onHandout, onSplash, board, currentToken, canAdvance, canGoBack, onRoundChange, revealBoardNavigation, action, moveNotice, onDismissMoveNotice, onPublishBoard, onUndo, onRedo, canUndo, canRedo, moveBusy, inspectorHidden, onToggleInspector }) {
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
        <RoundStatus key={board.id} board={board} currentToken={currentToken} canAdvance={canAdvance} canGoBack={canGoBack} onRoundChange={onRoundChange} />
      </div>
      <div className="top-actions">
        <div className="history-actions">
          <button className="btn btn-icon" type="button" title="Undo (Ctrl/Cmd+Z)" aria-label="Undo" onClick={onUndo} disabled={!canUndo}><Undo2 size={16} /></button>
          <button className="btn btn-icon" type="button" title="Redo (Ctrl/Cmd+Shift+Z)" aria-label="Redo" onClick={onRedo} disabled={!canRedo}><Redo2 size={16} /></button>
        </div>
        <a className="btn btn-secondary" href={playerUrl} target="_blank" rel="noreferrer"><ExternalLink size={16} /> Open player view</a>
        <button className="btn btn-icon" type="button" title={`${inspectorLabel} (I)`} aria-label={inspectorLabel}
          aria-expanded={!inspectorHidden} onClick={onToggleInspector}><PanelRight size={16} /></button>
        <StageControl mode={stage} onStage={onStage} onHandout={onHandout} onSplash={onSplash} />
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

function StageControl({ mode, onStage, onHandout, onSplash }) {
  const covered = mode !== 'board';
  const label = mode[0].toUpperCase() + mode.slice(1);
  const resume = () => onStage('board');
  const items = [
    ['Blackout', () => onStage('blackout'), MonitorOff, !covered && 'K'],
    ['Splash card...', onSplash, Presentation],
    ['Handout...', onHandout, Image],
  ];
  if (covered) items.unshift(['Return to board', resume, LayoutGrid, 'K']);

  return <div className="stage-control" data-covered={covered}>
    {covered && <button className="stage-return" type="button" onClick={resume}
      aria-label={`TV is showing ${label}. Return to board.`}>
      <Tv size={16} /> TV: {label}<span />Return to board
    </button>}
    <ActionMenu className="stage-trigger" label={covered ? 'TV stage' : 'TV: Board'} heading="Show on TV" items={items}>
      {!covered && <><Tv size={16} /> TV: Board</>}
      <ChevronDown size={14} />
    </ActionMenu>
    <span className="stage-announcement" aria-live="polite" aria-atomic="true">TV showing {covered ? label : 'the board'}</span>
  </div>;
}

function RoundStatus({ board, currentToken, canAdvance, canGoBack, onRoundChange }) {
  const { round, combat } = board;
  const [open, setOpen] = useState(false);
  const host = useRef(null);
  const chip = useRef(null);
  const id = useId();

  useEffect(() => {
    if (!open) return undefined;
    host.current.querySelector('[role=dialog] button:enabled')?.focus();
    const outside = (event) => {
      if (!host.current?.contains(event.target)) setOpen(false);
    };
    const escape = (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
      chip.current?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape, true);
    };
  }, [open]);

  const run = (action) => {
    onRoundChange(action);
    setOpen(false);
    chip.current?.focus();
  };

  return <div ref={host} className="spell-round-status" onBlur={(event) => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }}>
    <button ref={chip} type="button" className="chip spell-round-chip" data-active={combat.active} title={currentToken?.label} aria-haspopup="dialog" aria-expanded={open}
      aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>
      <Swords size={16} />Round {round}{currentToken && <span> · {currentToken.label}</span>}
    </button>
    {open && <div id={id} className="spell-round-popover" role="dialog" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>Round {round}</h2>
      {combat.active ? <>
        <button type="button" className="btn btn-sm" disabled={!canAdvance} onClick={() => run('nextTurn')}>Next turn <kbd>N</kbd></button>
        <button type="button" className="btn btn-sm" disabled={!canGoBack} onClick={() => run('previousTurn')}>Previous turn <kbd>Shift+N</kbd></button>
        <button type="button" className="btn btn-sm" onClick={() => run('end')}>End combat</button>
      </> : <>
        <button type="button" className="btn btn-sm" onClick={() => run('next')}>Next round</button>
        <button type="button" className="btn btn-sm" disabled={round === 1} onClick={() => run('previous')}>Previous round</button>
        <button type="button" className="btn btn-sm" disabled={round === 1} onClick={() => run('reset')}>Reset to 1</button>
        <button type="button" className="btn btn-sm" disabled={!combat.order.length} onClick={() => run('start')}>Start combat</button>
      </>}
    </div>}
  </div>;
}
