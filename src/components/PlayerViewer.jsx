import React, { useEffect, useState } from 'react';
import { BoardCanvas } from './BoardCanvas';
import { Topbar } from './Topbar';
import { getBoard, updateActiveBoard } from '../lib/board';
import { boardPlayers } from '../lib/lighting5e';

export function PlayerViewer({ state, projectId, updateProjectState }) {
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

  const board = getBoard(state, state.playerBoardId);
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
      <Topbar
        board={board}
        mode="player"
        onFullscreen={enterFullscreen}
        onToggleNavigation={() => setShowNavigation((shown) => !shown)}
        navigationVisible={showNavigation}
        onRotateLeft={() => rotateBoard(-90)}
        onRotateRight={() => rotateBoard(90)}
      />
      {perPlayer && (
        <label className="player-vision-picker" title="Each player sees only what their own tokens see. Pick who is using this screen.">
          Seeing as
          <select value={player} onChange={(event) => setPlayer(event.target.value)}>
            <option value="">Whole party</option>
            {players.map((name) => <option key={name} value={name}>{name}</option>)}
            {player && !players.some((name) => name.toLocaleLowerCase() === player.toLocaleLowerCase()) && <option value={player}>{player}</option>}
          </select>
        </label>
      )}
      <div className="map-viewport">
        <BoardCanvas board={board} view="player" tool="viewer" fitToViewport showNavigation={showNavigation} playerRotation={rotation} onToggleDoor={toggleDoor} player={perPlayer ? player : ''} />
      </div>
    </section>
  );
}
