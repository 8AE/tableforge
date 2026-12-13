import { useSpellMotion } from '../hooks/useSpellMotion.js';
import React, { useEffect, useState } from 'react';
import { BoardCanvas } from './BoardCanvas';
import { Expand, Hand, RotateCcw, RotateCw, Shrink } from 'lucide-react';
import { boardGridLabel, getBoard, updateActiveBoard } from '../lib/board';
import { boardPlayers, nameKey } from '../lib/lighting5e';
import { useSettings } from '../hooks/useSettings';

export function PlayerViewer({ state, projectId, reportPlayerBoard, updateProjectState }) {
  const [isFullscreen, setIsFullscreen] = useState(Boolean(document.fullscreenElement));
  const motion = new URLSearchParams(window.location.search).get('motion')?.toLowerCase();
  const { settings } = useSettings({ poll: true });
  const spellMotion = useSpellMotion(['full', 'low-power', 'reduced'].includes(motion) ? motion : settings.spellMotion, false);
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
  const toggleFullscreen = () => (document.fullscreenElement ? document.exitFullscreen?.() : document.documentElement.requestFullscreen?.());
  const rotateBoard = (degrees) => setRotation((current) => (current + degrees + 360) % 360);

  useEffect(() => {
    const onFullscreen = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFullscreen);
    return () => document.removeEventListener('fullscreenchange', onFullscreen);
  }, []);

  // Start in full screen: try at once, which some hosts allow, and otherwise on the first
  // click or key press on the board, since browsers only grant it after one.
  const { startFullScreen } = settings;
  useEffect(() => {
    if (!startFullScreen || document.fullscreenElement) return undefined;
    const enter = () => document.documentElement.requestFullscreen?.().catch(() => {});
    const arm = (event) => {
      if (document.fullscreenElement || event.target.closest?.('button, a, input, select, textarea')) return;
      enter();
      stop();
    };
    const stop = () => {
      window.removeEventListener('click', arm, true);
      window.removeEventListener('keydown', arm, true);
      document.removeEventListener('fullscreenchange', onFullscreen);
    };
    const onFullscreen = () => { if (document.fullscreenElement) stop(); };
    window.addEventListener('click', arm, true);
    window.addEventListener('keydown', arm, true);
    document.addEventListener('fullscreenchange', onFullscreen);
    enter();
    return stop;
  }, [startFullScreen]);

  const board = state ? getBoard(state, state.playerBoardId) : null;
  const shownBoardId = board?.id || null;
  useEffect(() => {
    reportPlayerBoard(shownBoardId ? projectId : null, shownBoardId);
  }, [projectId, shownBoardId, reportPlayerBoard]);

  if (!state) {
    return (
      <section data-motion={spellMotion.mode} className="player-screen empty-player">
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
    <section className={`player-screen ${isFullscreen ? 'fullscreen-active' : ''}`} data-motion={spellMotion.mode} data-tv-text={settings.tvTextSize}>
      <header className="player-controls player-hud">
        <div className="board-title-button player-pill">
          <strong>{board.name}</strong>
          <span>{board.columns} × {board.rows} cells · {boardGridLabel(board)}</span>
        </div>
        <div className="top-actions player-pill">
          <button className="btn btn-sm" type="button" aria-pressed={showNavigation} onClick={() => setShowNavigation((shown) => !shown)}><Hand size={16} aria-hidden="true" /> Navigation</button>
          <button className="btn btn-sm" type="button" aria-label="Rotate board counter-clockwise" onClick={() => rotateBoard(-90)}><RotateCcw size={16} aria-hidden="true" /> Rotate left</button>
          <button className="btn btn-sm" type="button" aria-label="Rotate board clockwise" onClick={() => rotateBoard(90)}><RotateCw size={16} aria-hidden="true" /> Rotate right</button>
          <span className="player-pill-divider" aria-hidden="true" />
          <button className="btn btn-sm" type="button" onClick={toggleFullscreen}>
            {isFullscreen ? <Shrink size={16} aria-hidden="true" /> : <Expand size={16} aria-hidden="true" />} {isFullscreen ? 'Exit full screen' : 'Full screen'}
          </button>
        </div>
      </header>
      {perPlayer && (
        <label className="player-vision-picker player-hud player-pill" title="Each player sees only what their own tokens see. Pick who is using this screen.">
          Seeing as
          <select value={player} onChange={(event) => setPlayer(event.target.value)}>
            <option value="">Whole party</option>
            {players.map((name) => <option key={name} value={name}>{name}</option>)}
            {player && !players.some((name) => nameKey(name) === nameKey(player)) && <option value={player}>{player}</option>}
          </select>
        </label>
      )}
      <div className="map-viewport">
        <BoardCanvas spellMotion={spellMotion} board={board} view="player" tool="viewer" fitToViewport showNavigation={showNavigation} playerRotation={rotation} onToggleDoor={toggleDoor} player={perPlayer ? player : ''} />
      </div>
    </section>
  );
}
