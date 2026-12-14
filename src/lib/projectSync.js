import { migrateState, normalizeTvStage } from './board.js';

export function isProjectPayload(payload) {
  return Array.isArray(payload?.projects);
}

function isNewer(a, b) {
  return new Date(a?.updatedAt || 0).getTime() > new Date(b?.updatedAt || 0).getTime();
}

export function pollRequestEtag(validator, pendingProjectId) {
  // A pending save can mask server data. Recheck when that save settles.
  return validator && validator.pendingProjectId === pendingProjectId ? validator.etag : null;
}

function playerBoard(board) {
  if (!board?.combat) return board;
  const { combatants, order, turn, turnIndex, ...combat } = board.combat;
  const entries = Array.isArray(order) ? order : [];
  const current = entries[turn ?? turnIndex ?? 0];
  const tokenOrder = entries.filter((entry) => entry?.tokenId && entry.combatantId == null);
  // -1 keeps the round strip up without highlighting a replacement token.
  return { ...board, combat: { ...combat, order: tokenOrder, turn: tokenOrder.indexOf(current) } };
}

export function setTvStage(setState, mode, splash) {
  setState((current) => ({
    ...current, tvStage: { ...current.tvStage, mode, splash: splash ?? current.tvStage.splash },
  }), { skipHistory: true });
}

export function shouldFadeStage(current, next) {
  if (!current || !next || current.mode === 'blackout' || next.mode === 'blackout') return false;
  if (current.mode !== next.mode) return current.mode === 'splash' || next.mode === 'splash';
  return next.mode === 'splash' && ['title', 'subtitle', 'assetId'].some((key) => current.splash[key] !== next.splash[key]);
}

export function historySnapshot({ tvStage, ...snapshot }) {
  return snapshot;
}

export function restoreSnapshot(snapshot, current) {
  return { ...snapshot, tvStage: current.tvStage };
}

export function stageForPlayer(project) {
  const stage = project.state?.tvStage;
  const assets = Array.isArray(project.assets) ? project.assets : [];
  const { mode, splash } = normalizeTvStage(stage, assets);
  const shown = mode === 'splash' && splash.assetId && assets.find((asset) => asset?.id === splash.assetId);
  // A projected handout has already lost the private reference used to validate its mode.
  const projectedHandout = assets.length === 0 && stage?.mode === 'handout' && Object.keys(stage).length === 1;
  const tvStage = mode === 'splash' ? { mode, splash } : { mode: projectedHandout ? 'handout' : mode };
  return { tvStage, assets: shown ? [shown] : [] };
}

export function projectForPlayer(project) {
  const { tvStage, assets } = stageForPlayer(project);
  const state = { ...project.state, tvStage };
  if (Array.isArray(state.boards)) state.boards = state.boards.map(playerBoard);
  if (state.board) state.board = playerBoard(state.board);
  return { ...project, state, assets };
}

function migratePlayerProject(project) {
  const copy = projectForPlayer(project);
  const { state } = copy;
  const migrated = migrateState(state, copy.assets);
  // GM migration repairs missing turns by selecting another combatant.
  const boards = state.boards?.length ? state.boards : [state.board];
  migrated.boards.forEach((board, index) => {
    const source = boards[index]?.combat;
    if (!source) return;
    const activeId = source.order[source.turn]?.tokenId;
    if (!activeId || board.combat.order[board.combat.turn]?.tokenId !== activeId) board.combat.turn = -1;
  });
  return { ...copy, state: migrated };
}

export function mergeProjects(current, incoming, pendingProjectId, mode = 'dm') {
  const byId = new Map(current.map((project) => [project.id, project]));
  const next = incoming.map((project) => {
    const local = byId.get(project.id);
    if (local && ((local.updatedAt && local.updatedAt === project.updatedAt)
      || (pendingProjectId === project.id && isNewer(local, project)))) return local;
    if (local && pendingProjectId === project.id) {
      // An upload can bump the stamp while a local edit is still waiting to be
      // sent. Keep the unsaved state and take the server's asset list and stamp.
      return {
        ...local,
        updatedAt: project.updatedAt || local.updatedAt,
        assets: Array.isArray(project.assets) ? project.assets : local.assets,
      };
    }
    if (mode === 'player') return migratePlayerProject(project);
    return { ...project, state: migrateState(project.state, project.assets ?? []) };
  });
  return next.length === current.length && next.every((project, index) => project === current[index])
    ? current
    : next;
}
