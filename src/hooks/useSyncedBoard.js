import { flushSync } from 'react-dom';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CHANNEL_KEY, makeProject, migrateState } from '../lib/board';
import { importFiveEToolsSelection, normalizeFiveEToolsBaseUrl } from '../lib/fiveETools';
import { makeDungeonScrawlBoard } from '../lib/dungeonScrawl';
import { renderDungeonScrawlImage } from '../lib/dungeonScrawlImage';
import { ImportError, requestImportJson } from '../lib/importErrors';
import { makeInkarnateBoard } from '../lib/inkarnate';
import { renderInkarnateImage } from '../lib/inkarnateImage';
import { parsePlayerLocations, restorePlayerBoard, sameLocations } from '../lib/playerPresence';
import { applyBoardSpellDispels } from '../lib/spellDispels.js';
import { shouldFadeStage, historySnapshot, restoreSnapshot, isProjectPayload, mergeProjects, pollRequestEtag } from '../lib/projectSync';

function editedAt(project) {
  return new Date(Math.max(Date.now(), (Date.parse(project.updatedAt) || 0) + 1)).toISOString();
}

export function useSyncedBoard(mode) {
  const playerReportRef = useRef(null);
  const [spellDispelNotices, setSpellDispelNotices] = useState([]);
  const dispelNoticeId = useRef(0);
  const checkedDispelState = useRef(null);
  // A duplicated tab gets its own presence identity, including on its first poll.
  const [playerClientId] = useState(() => mode === 'player'
    ? Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('')
    : null);

  const reportPlayerBoard = useCallback((projectId, boardId) => {
    // A delayed heartbeat or POST must not overwrite a newer rendered board.
    const version = Math.max(Date.now(), (playerReportRef.current?.version || 0) + 1);
    playerReportRef.current = { clientId: playerClientId, projectId, boardId, version };
    fetch('/api/players', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(playerReportRef.current),
      signal: AbortSignal.timeout(2500),
    }).catch(() => {});
  }, [playerClientId]);
  useEffect(() => {
    if (mode !== 'player') return;
    const leave = () => {
      const report = playerReportRef.current;
      if (!report) return;
      const version = Math.max(Date.now(), report.version + 1);
      playerReportRef.current = { ...report, version };
      navigator.sendBeacon('/api/players', new Blob([
        JSON.stringify({ clientId: report.clientId, version, gone: true }),
      ], { type: 'application/json' }));
    };
    const restore = (event) => {
      const report = playerReportRef.current;
      if (event.persisted && report) reportPlayerBoard(report.projectId, report.boardId);
    };
    window.addEventListener('pagehide', leave);
    window.addEventListener('pageshow', restore);
    return () => {
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('pageshow', restore);
    };
  }, [mode, reportPlayerBoard]);

  const [locations, setLocations] = useState([]);
  const locationReadRef = useRef(-1);
  const updateLocations = useCallback((next, startedAt) => {
    // The project poll and acknowledgement poll can complete out of order.
    if (startedAt < locationReadRef.current) return;
    locationReadRef.current = startedAt;
    setLocations((previous) => sameLocations(previous, next) ? previous : next);
  }, []);

  const [projects, setProjects] = useState([]);
  const [playerProjectId, setPlayerProjectId] = useState(null);
  const [selectedProjectId, setSelectedProjectId] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [past, setPast] = useState([]);
  const [future, setFuture] = useState([]);
  const channelRef = useRef(null);
  const saveTimerRef = useRef(null);
  const pendingSaveRef = useRef(null);
  const saveInFlightRef = useRef(Promise.resolve());
  const payloadRevisionRef = useRef(0);
  const projectsRef = useRef(projects);
  const playerProjectIdRef = useRef(playerProjectId);
  const loadingRef = useRef(true);
  const pollValidatorRef = useRef(null);
  const pollInFlightRef = useRef(false);
  const refreshQueuedRef = useRef(false);
  const selectedProjectIdRef = useRef(selectedProjectId);

  useEffect(() => {
    selectedProjectIdRef.current = selectedProjectId;
  }, [selectedProjectId]);

  const state = projects.find((project) => project.id === selectedProjectId)?.state || null;
  const playerProject = projects.find((project) => project.id === playerProjectId);

  const finishLoading = useCallback(() => {
    if (!loadingRef.current) return;
    loadingRef.current = false;
    setIsLoading(false);
  }, []);

  const applyProjectPayload = useCallback((payload) => {
    if (!isProjectPayload(payload)) return false;
    const nextProjects = mergeProjects(projectsRef.current, payload.projects, pendingSaveRef.current, mode);
    if (nextProjects !== projectsRef.current) {
      projectsRef.current = nextProjects;
      setProjects(nextProjects);
    }
    const openProjectId = payload.openProjectId || null;
    if (openProjectId !== playerProjectIdRef.current) {
      playerProjectIdRef.current = openProjectId;
      setPlayerProjectId(openProjectId);
    }
    finishLoading();
    return true;
  }, [finishLoading, mode]);

  const invalidateProjectPoll = useCallback(() => {
    payloadRevisionRef.current += 1;
    pollValidatorRef.current = null;
  }, []);

  const acceptProjectPayload = useCallback((payload) => {
    if (!applyProjectPayload(payload)) return false;
    invalidateProjectPoll();
    return true;
  }, [applyProjectPayload, invalidateProjectPoll]);

  const fetchProjects = useCallback(async function pollProjects(queueIfInFlight = false) {
    if (pollInFlightRef.current) {
      if (queueIfInFlight) refreshQueuedRef.current = true;
      return;
    }
    pollInFlightRef.current = true;
    const startedAt = performance.now();
    const revision = payloadRevisionRef.current;
    const etag = pollRequestEtag(pollValidatorRef.current, pendingSaveRef.current);
    const headers = etag ? { 'If-None-Match': etag } : {};
    if (mode === 'dm') headers['X-Tableforge-GM-Presence'] = '1';
    if (mode === 'player') headers['X-Tableforge-Player-Id'] = playerClientId;
    const report = playerReportRef.current;
    if (report) {
      headers['X-Tableforge-Player-Version'] = String(report.version);
      if (report.projectId) headers['X-Tableforge-Player-Project'] = report.projectId;
      if (report.boardId) headers['X-Tableforge-Player-Board'] = encodeURIComponent(report.boardId);
    }
    try {
      const response = await fetch('/api/projects', {
        cache: 'no-store',
        headers,
        signal: AbortSignal.timeout(10000),
      });
      if (mode === 'dm' && (response.ok || response.status === 304)) {
        const next = parsePlayerLocations(response.headers.get('X-Tableforge-Player-Locations'));
        if (next) updateLocations(next, startedAt);
      }
      if (response.status === 304 || revision !== payloadRevisionRef.current) return;
      if (!response.ok) throw new Error('Unable to fetch projects.');
      const payload = await response.json();
      // A poll started before an import/save must not replace its newer result.
      if (revision !== payloadRevisionRef.current) return;
      const apply = () => {
        if (revision === payloadRevisionRef.current && applyProjectPayload(payload)) {
          pollValidatorRef.current = { etag: response.headers.get('ETag'), pendingProjectId: pendingSaveRef.current };
        }
      };
      // Blend snapshots without retaining a live BoardCanvas. Blackout cuts
      // immediately, even when the previous stage was a splash.
      if (mode === 'player' && document.startViewTransition && isProjectPayload(payload)) {
        const current = projectsRef.current.find(({ id }) => id === playerProjectIdRef.current)?.state.tvStage;
        const next = payload.projects.find(({ id }) => id === payload.openProjectId)?.state?.tvStage;
        if (shouldFadeStage(current, next) && document.querySelector('.player-screen[data-motion="full"]')) {
          await document.startViewTransition(() => flushSync(apply)).updateCallbackDone;
          return;
        }
      }
      apply();
    } finally {
      pollInFlightRef.current = false;
      if (refreshQueuedRef.current) {
        refreshQueuedRef.current = false;
        pollProjects().catch(() => {});
      }
    }
  }, [applyProjectPayload, mode, playerClientId, updateLocations]);

  useEffect(() => {
    const channel = new BroadcastChannel(CHANNEL_KEY);
    channelRef.current = channel;
    channel.onmessage = (event) => {
      if (event.data?.type === 'projects') acceptProjectPayload(event.data.payload);
      if (event.data?.type === 'refresh') {
        invalidateProjectPoll();
        fetchProjects(true).catch(() => {});
      }
    };
    fetchProjects().catch(finishLoading);
    const poll = window.setInterval(() => {
      if (mode === 'dm' && document.visibilityState === 'hidden') return;
      fetchProjects().catch(() => {});
    }, 2500);
    const refreshOnVisible = () => {
      if (document.visibilityState === 'visible') fetchProjects(true).catch(() => {});
    };
    if (mode === 'dm') document.addEventListener('visibilitychange', refreshOnVisible);
    return () => {
      document.removeEventListener('visibilitychange', refreshOnVisible);
      channel.close();
      refreshQueuedRef.current = false;
      window.clearInterval(poll);
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [acceptProjectPayload, fetchProjects, finishLoading, invalidateProjectPoll, mode]);

  const commitPayload = (payload) => {
    // Other tabs fetch their own role's representation.
    if (acceptProjectPayload(payload)) channelRef.current?.postMessage({ type: 'refresh' });
  };

  const saveProject = (snapshot, { onFailure, latest = false, timeoutMs = 10000 } = {}) => {
    const save = async () => {
      const project = latest ? projectsRef.current.find(({ id }) => id === snapshot.id) : snapshot;
      if (!project) return { ok: true };
      pendingSaveRef.current = project.id;
      const localAtStart = projectsRef.current.find((item) => item.id === project.id);
      const response = await fetch(`/api/projects/${project.id}`, {
        method: 'PUT',
        signal: AbortSignal.timeout(timeoutMs),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(project),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || 'Unable to save project.');
      }
      const { updatedAt } = await response.json();
      invalidateProjectPoll();
      // A save can finish while a newer local edit is waiting to be sent.
      const current = projectsRef.current.find((item) => item.id === project.id);
      if (current === localAtStart && current?.state === project.state) {
        const saved = { ...current, name: project.name, updatedAt };
        projectsRef.current = projectsRef.current.map((item) => item === current ? saved : item);
        setProjects(projectsRef.current);
      }
      if (!saveTimerRef.current && saveInFlightRef.current === promise) pendingSaveRef.current = null;
      channelRef.current?.postMessage({ type: 'refresh' });
      return { ok: true };
    };
    const promise = saveInFlightRef.current.then(save).catch((saveError) => {
      if (onFailure) {
        onFailure();
        if (!saveTimerRef.current && saveInFlightRef.current === promise) pendingSaveRef.current = null;
        invalidateProjectPoll();
      } else setError(saveError.message || 'Unable to save project.');
      return { ok: false, error: saveError.message || 'Unable to save project.' };
    });
    saveInFlightRef.current = promise;
    return promise;
  };

  const persistProject = (project) => {
    pendingSaveRef.current = project.id;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      saveProject(project, { latest: true });
    }, 250);
  };

  const flushProjectSave = async (projectId, { recover = false } = {}) => {
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
      const latest = projectsRef.current.find((item) => item.id === projectId);
      if (latest) await saveProject(latest, { latest: true });
    }
    const result = await saveInFlightRef.current;
    if (result?.ok === false && !recover) throw new ImportError('CAMPAIGN_SAVE_FAILED', result.error || 'Save the campaign before importing.');
  };

  const importMapsIntoProject = async (project, maps, options = {}) => {
    if (project) await flushProjectSave(project.id);
    pendingSaveRef.current = project?.id || null;
    try {
      const result = await importFiveEToolsSelection({
        projectId: project?.id, campaignName: options.campaignName, maps,
        baseUrl: options.baseUrl, useRegionWalls: options.useRegionWalls,
      }, { signal: options.signal, onProgress: options.onProgress });
      pendingSaveRef.current = null;
      commitPayload(result.payload);
      return result;
    } finally { pendingSaveRef.current = null; }
  };

  const importBestiaryToken = async (token, { signal } = {}) => {
    const projectId = selectedProjectIdRef.current;
    if (!projectId) throw new ImportError('CAMPAIGN_NOT_FOUND', 'Open a campaign before saving a token.');
    await flushProjectSave(projectId);
    pendingSaveRef.current = projectId;
    try {
      const result = await requestImportJson(`/api/projects/${encodeURIComponent(projectId)}/tokens/remote`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }), signal,
      });
      pendingSaveRef.current = null;
      commitPayload(result.payload);
      return result;
    } finally { pendingSaveRef.current = null; }
  };

  const createProject = async (name, options = {}) => {
    setError('');
    if (options.maps?.length) {
      const result = await importMapsIntoProject(null, options.maps, { ...options, campaignName: name.trim() || 'New Campaign' });
      setSelectedProjectId(result.projectId);
      setPast([]);
      setFuture([]);
      return result;
    }
    const project = makeProject(name.trim() || 'New Campaign');
    if (options.baseUrl) {
      project.state.fiveEToolsBaseUrl = normalizeFiveEToolsBaseUrl(options.baseUrl);
    }
    const response = await fetch('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(project),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      setError(body.error || 'Unable to create project.');
      return { ok: false, error: body.error || 'Unable to create project.' };
    }
    const payload = await response.json();
    setSelectedProjectId(project.id);
    setPast([]);
    setFuture([]);
    commitPayload(payload);
    return { ok: true, projectId: project.id };
  };

  const importFiveEToolsMaps = async (maps, options = {}) => {
    setError('');
    const projectId = options.projectId || selectedProjectIdRef.current;
    const project = projectsRef.current.find((item) => item.id === projectId);
    if (!project) return { ok: false, error: 'Open a campaign before importing 5e.tools maps.' };
    const previousState = project.state;
    const result = await importMapsIntoProject(project, maps, options);
    if (result.ok) {
      setPast((items) => [...items.slice(-39), historySnapshot(previousState)]);
      setFuture([]);
    }
    return result;
  };

  const importMapFile = async (map, options = {}, { renderImage, makeBoard, endpoint }) => {
    setError('');
    const projectId = options.createCampaign ? null : selectedProjectIdRef.current;
    if (!options.createCampaign && !projectId) return { ok: false, error: 'Open a campaign before importing a map.' };
    try {
      // Render before changing campaign state. A failed image decode leaves the
      // campaign untouched. Drain delayed saves before the atomic board import.
      const image = await renderImage(map);
      const project = projectsRef.current.find((item) => item.id === projectId);
      const previousState = project?.state;
      const pendingProject = projectsRef.current.find((item) => item.id === pendingSaveRef.current);
      if (saveTimerRef.current) { window.clearTimeout(saveTimerRef.current); saveTimerRef.current = null; }
      const inFlight = await saveInFlightRef.current;
      if (inFlight?.ok === false && !pendingProject) throw new Error(inFlight.error);
      if (pendingProject) {
        const saved = await saveProject(pendingProject, { latest: true });
        if (!saved.ok) throw new Error(saved.error);
      }
      const board = makeBoard(map, '', options);
      const form = new FormData();
      form.append('file', image);
      form.append('board', JSON.stringify(board));
      if (projectId) form.append('projectId', projectId);
      else form.append('campaignName', options.campaignName?.trim() || board.name);
      const response = await fetch(endpoint, { method: 'POST', body: form });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'Unable to save the imported map.');
      pendingSaveRef.current = null;
      commitPayload(payload);
      setSelectedProjectId(payload.importedProjectId);
      setPast((items) => previousState ? [...items.slice(-39), historySnapshot(previousState)] : []);
      setFuture([]);
      return { ok: true, assets: payload.assets, boardId: payload.importedBoardId };
    } catch (importError) {
      return { ok: false, error: importError.message || 'Unable to import this map.' };
    }
  };

  const importDungeonScrawl = (map, options) => importMapFile(map, options, { renderImage: renderDungeonScrawlImage, makeBoard: makeDungeonScrawlBoard, endpoint: '/api/dungeon-scrawl/import' });
  const importInkarnate = (map, options) => importMapFile(map, options, { renderImage: renderInkarnateImage, makeBoard: makeInkarnateBoard, endpoint: '/api/inkarnate/import' });

  const openProject = async (id) => {
    const state = projectsRef.current.find((project) => project.id === id)?.state;
    checkedDispelState.current = { projectId: id, state };
    setSelectedProjectId(id);
    setPast([]);
    setFuture([]);
  };

  const leaveProject = () => {
    checkedDispelState.current = null;
    setSelectedProjectId(null);
    setPast([]);
    setFuture([]);
  };

  const renameProject = async (id, name) => {
    setError('');
    const project = projectsRef.current.find((item) => item.id === id);
    if (!project) return;
    await saveProject({ ...project, name: name.trim(), updatedAt: editedAt(project) });
  };

  const deleteProject = async (id) => {
    setError('');
    const response = await fetch(`/api/projects/${id}`, { method: 'DELETE' });
    if (!response.ok) {
      setError('Unable to delete project.');
      return;
    }
    const payload = await response.json();
    if (selectedProjectIdRef.current === id) setSelectedProjectId(null);
    setPast([]);
    setFuture([]);
    commitPayload(payload);
  };

  const deleteBoard = async (projectId, boardId) => {
    if (!projectId || !boardId) return { ok: false, error: 'No board selected.' };
    setError('');
    const response = await fetch(`/api/projects/${projectId}/boards/${boardId}`, { method: 'DELETE' });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = payload.error || 'Unable to delete board.';
      setError(message);
      return { ok: false, error: message };
    }
    if (selectedProjectIdRef.current === projectId) {
      setPast([]);
      setFuture([]);
    }
    commitPayload(payload);
    return { ok: true };
  };

  const togglePlayerDoor = async (projectId, boardId, doorId, player) => {
    try {
      const result = await fetch(`/api/projects/${encodeURIComponent(projectId)}/player-door`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ boardId, doorId, player }),
        signal: AbortSignal.timeout(10000),
      });
      if (result.ok) channelRef.current?.postMessage({ type: 'refresh' });
    } catch {
      // The next poll reconciles a click if the response was lost.
    }
    invalidateProjectPoll();
    fetchProjects(true).catch(() => {});
  };

  const importProject = async (file, options = {}) => {
    if (!file) return { ok: false };
    setError('');
    const form = new FormData();
    form.append('file', file);
    const response = await fetch(`/api/projects/import?overwrite=${options.overwrite ? 'true' : 'false'}`, {
      method: 'POST',
      body: form,
    });
    const body = await response.json().catch(() => ({}));
    if (response.status === 409) {
      return { ok: false, conflict: body.conflict || null, error: body.error || 'Project already exists.' };
    }
    // The launcher shows this message next to the import button, so it is not also set as the page error.
    if (!response.ok) return { ok: false, error: body.error || 'Unable to import project.' };
    setSelectedProjectId(body.importedProjectId || null);
    setPast([]);
    setFuture([]);
    commitPayload(body);
    return { ok: true, importedProjectId: body.importedProjectId };
  };

  const publishProjectToPlayers = async (id, boardId) => {
    await flushProjectSave(id, { recover: true });
    // Save through the same queue as board edits so a delayed autosave cannot
    // overwrite the newly selected player board.
    const current = projectsRef.current.find((project) => project.id === id);
    if (!current?.state.boards.some((board) => board.id === boardId)) throw new Error('Board not found.');
    const project = { ...current, updatedAt: editedAt(current), state: { ...current.state, playerBoardId: boardId } };
    projectsRef.current = projectsRef.current.map((item) => item === current ? project : item);
    setProjects(projectsRef.current);
    const saved = await saveProject(project, { timeoutMs: 60000, onFailure: () => {
      projectsRef.current = projectsRef.current.map((item) => {
        if (item.id !== id) return item;
        const state = restorePlayerBoard(item.state, boardId, current.state.playerBoardId);
        if (state === item.state) return item;
        return item === project ? current : { ...item, state };
      });
      setProjects(projectsRef.current);
      // Edits made during the PUT may have recorded the optimistic field.
      const restoreHistory = (items) => items.map((item) => restorePlayerBoard(item, boardId, current.state.playerBoardId));
      if (selectedProjectIdRef.current === id) {
        setPast(restoreHistory);
        setFuture(restoreHistory);
      }
    } });
    if (!saved.ok) throw new Error(saved.error);
    const response = await fetch(`/api/projects/${encodeURIComponent(id)}/open`, { method: 'POST', signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error('Unable to publish project.');
    commitPayload(await response.json());
  };

  const publishProjectState = (nextState) => {
    const nextProject = projectsRef.current.find((project) => project.id === selectedProjectIdRef.current);
    if (!nextProject) return;
    // Local changes and history playback have already chosen their outcome.
    checkedDispelState.current = { projectId: nextProject.id, state: nextState };
    const updatedProject = { ...nextProject, state: nextState, updatedAt: editedAt(nextProject) };
    const nextProjects = projectsRef.current.map((project) => project.id === updatedProject.id ? updatedProject : project);
    projectsRef.current = nextProjects;
    setProjects(nextProjects);
    persistProject(updatedProject);
  };

  const setState = (updater, options = {}) => {
    // An import may commit a new library/asset list before React renders again.
    // Follow-up placement must update that committed state, not the old render.
    const current = projectsRef.current.find((project) => project.id === selectedProjectIdRef.current)?.state;
    if (!current) return;
    const candidate = typeof updater === 'function' ? updater(current) : updater;
    if (candidate === current && !options.checkSpellDispels) return;
    const notices = [];
    const boards = candidate.boards.map((board) => {
      const before = options.previousSpellState || current;
      const previous = before.boards.find(({ id }) => id === board.id);
      if (board === previous && !options.checkSpellDispels) return board;
      const result = applyBoardSpellDispels(board, previous);
      for (const notice of result.notices) {
        notices.push({ ...notice, id: ++dispelNoticeId.current, projectId: selectedProjectIdRef.current, boardId: board.id });
      }
      return result.board;
    });
    if (candidate === current && !notices.length) return;
    const next = migrateState({ ...candidate, boards });
    if (notices.length) setSpellDispelNotices((items) => [
      ...items.filter((item) => !notices.some((notice) => notice.projectId === item.projectId
        && notice.boardId === item.boardId && notice.key === item.key)),
      ...notices,
    ].slice(-16));
    if (!options.skipHistory) {
      setPast((items) => [...items.slice(-39), historySnapshot(current)]);
      setFuture([]);
    }
    publishProjectState(next);
  };

  useEffect(() => {
    if (mode !== 'dm' || !selectedProjectId || !state) return;
    const previous = checkedDispelState.current;
    if (previous?.projectId === selectedProjectId && previous.state === state) return;
    checkedDispelState.current = { projectId: selectedProjectId, state };
    if (previous?.projectId !== selectedProjectId || !previous.state) return;
    setState((current) => current, {
      checkSpellDispels: true,
      previousSpellState: previous.state,
    });
  }, [mode, selectedProjectId, state, setState]);

  const undo = () => {
    setPast((items) => {
      if (!items.length || !state) return items;
      const previous = items[items.length - 1];
      setFuture((futureItems) => [historySnapshot(state), ...futureItems.slice(0, 39)]);
      publishProjectState(restoreSnapshot(previous, state));
      return items.slice(0, -1);
    });
  };

  const redo = () => {
    setFuture((items) => {
      if (!items.length || !state) return items;
      const next = items[0];
      setPast((pastItems) => [...pastItems.slice(-39), historySnapshot(state)]);
      publishProjectState(restoreSnapshot(next, state));
      return items.slice(1);
    });
  };

  return {
    state,
    playerState: playerProject?.state || null,
    playerAssets: playerProject?.assets,
    reportPlayerBoard,
    locations,
    updateLocations,
    projects,
    selectedProjectId,
    playerProjectId,
    isLoading,
    error,
    setState,
    spellDispelNotices,
    createProject,
    openProject,
    leaveProject,
    renameProject,
    deleteProject,
    deleteBoard,
    importProject,
    importFiveEToolsMaps,
    importBestiaryToken,
    importDungeonScrawl,
    importInkarnate,
    publishProjectToPlayers,
    togglePlayerDoor,
    undo,
    redo,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
  };
}
