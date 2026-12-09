import React, { useEffect, useState } from 'react';
import { BoardCanvas } from './BoardCanvas';
import { Expand, Hand, RotateCcw, RotateCw } from 'lucide-react';
import { boardGridLabel, getBoard, updateActiveBoard } from '../lib/board';
import { boardPlayers, nameKey } from '../lib/lighting5e';

export function PlayerViewer({ state, projectId, reportPlayerBoard, updateProjectState }) {
  const [isFullscreen, setIsFullscreen] = useState(Boolean(document.fullscreenElement));
  const [showNavigation, setShowNavigation] = useState(true);
  const [rotation, setRotation] = useState(0);
  // Which player this screen belongs to (?player=Name). Only matters when the
  // DM turns on per-player vision; blank means the whole party's view.
  const [player, setPlayer] = useState(() => new URLSearchParams(window.location.search).get('player') || '');
  useEffect(() => {
    const url = new URL(window.location.href);
    if (player) url.searchParams.set('player', player);
    else url.searchParams.delete('player');
    window.history.replaceState({}, '', url);
  }, [player]);
  const enterFullscreen = () => document.documentElement.requestFullscreen?.();
  const rotateBoard = (degrees) => setRotation((current) => (current + degrees + 360) % 360);

  useEffect(() => {
    const onFullscreen = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFullscreen);
    return () => document.removeEventListener('fullscreenchange', onFullscreen);
  }, []);

  const board = state ? getBoard(state, state.playerBoardId) : null;
  const shownBoardId = board?.id || null;
  useEffect(() => {
    reportPlayerBoard(shownBoardId ? projectId : null, shownBoardId);
  }, [projectId, shownBoardId, reportPlayerBoard]);

  if (!state) {
    return (
      <section className="player-screen empty-player">
        <div>
          <strong>No project open</strong>
          <span>The DM needs to open a project before the table display can show a board.</span>
        </div>
      </section>
    );
  }

  const perPlayer = board?.lighting?.enabled && board.lighting.partyVision === 'per-player';
  const players = perPlayer ? boardPlayers(board) : [];
  const toggleDoor = (id) => {
    if (!projectId || !updateProjectState) return;
    updateProjectState(projectId, (current) => updateActiveBoard(
      { ...current, activeBoardId: current.playerBoardId },
      (active) => ({
        ...active,
        doors: (active.doors || []).map((door) => {
          if (door.id !== id || door.state === 'locked' || door.isLocked) return door;
          return { ...door, state: door.state === 'open' ? 'closed' : 'open' };
        }),
      }),
    ));
  };

  return (
    <section className={`player-screen ${isFullscreen ? 'fullscreen-active' : ''}`}>
      <div className="top-hover-zone" />
      <header className="player-controls">
        <div className="board-title-button">
          <strong>{board.name}</strong>
          <span>{board.columns} × {board.rows} cells · {boardGridLabel(board)}</span>
        </div>
        <div className="top-actions">
          <button className="btn btn-secondary" type="button" aria-pressed={showNavigation} onClick={() => setShowNavigation((shown) => !shown)}><Hand size={16} /> Navigation</button>
          <button className="btn btn-secondary" type="button" aria-label="Rotate board counter-clockwise" onClick={() => rotateBoard(-90)}><RotateCcw size={16} /> Rotate left</button>
          <button className="btn btn-secondary" type="button" aria-label="Rotate board clockwise" onClick={() => rotateBoard(90)}><RotateCw size={16} /> Rotate right</button>
          <button className="btn btn-secondary" type="button" onClick={enterFullscreen}><Expand size={16} /> Full screen</button>
        </div>
      </header>
      {perPlayer && (
        <label className="player-vision-picker" title="Each player sees only what their own tokens see. Pick who is using this screen.">
          Seeing as
          <select value={player} onChange={(event) => setPlayer(event.target.value)}>
            <option value="">Whole party</option>
            {players.map((name) => <option key={name} value={name}>{name}</option>)}
            {player && !players.some((name) => nameKey(name) === nameKey(player)) && <option value={player}>{player}</option>}
          </select>
        </label>
      )}
      <div className="map-viewport">
        <BoardCanvas board={board} view="player" tool="viewer" fitToViewport showNavigation={showNavigation} playerRotation={rotation} onToggleDoor={toggleDoor} player={perPlayer ? player : ''} />
      </div>
    </section>
  );
}
