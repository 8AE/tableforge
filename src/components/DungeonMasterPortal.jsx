import { setTvStage } from '../lib/projectSync.js';
import { ImagePickerGrid } from './ImagePickerGrid.jsx';
import { Handouts } from './HandoutDialog.jsx';
import { SplashDialog } from './SplashDialog.jsx';
import { ConcentrationChecks, TokenCombatFields } from './TokenCombatFields.jsx';
import { InitiativeImportDialog, InitiativeNotice } from './InitiativeImportDialog.jsx';
import { applyInitiative, placeCombatant } from '../lib/fiveEToolsInitiative.js';
import { initiativeTemplates } from '../lib/fiveEToolsMonsters.js';
import { addCombatants, combatMembers, entryId, concentrationDc, manualDeath, withBestiaryHp, endCombat, nextTurn, previousTurn, startCombat, turnAvailability } from '../lib/combat.js';
import { useSpellMotion } from '../hooks/useSpellMotion.js';
import { CombatTracker } from './CombatTracker.jsx';
import { useFileDrop } from '../lib/useFileDrop';
import { Slider } from './Slider';
import { prepareUploadedImage } from '../lib/canvasImage';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Brush,
  Check,
  Circle,
  Clipboard,
  Copy,
  Eraser,
  Eye,
  EyeOff,
  Film,
  FolderOpen,
  Grid2X2,
  Image,
  Library,
  Lightbulb,
  MousePointer2,
  Music,
  Plus,
  Square,
  Trash2,
  Triangle,
  Swords,
  Upload,
  Volume2,
  VolumeX,
  WandSparkles,
  X,
  RotateCw,
} from 'lucide-react';
import { BoardCanvas } from './BoardCanvas';
import { SpellLibraryDialog } from './SpellLibraryDialog.jsx';
import { createSpellReadout, SpellPicker, SpellPlacementInspector, SpellPlacementTray } from './SpellPlacementControls.jsx';
import { EndedSpellNotices } from './EndedSpellNotices.jsx';
import { SpellEffectInspector, SpellInspectorFooter } from './SpellEffectInspector.jsx';
import { advanceSpellRound, changePlacedSpell, duplicateSpellEffect, editSpellEffect, effectsAfterDelete, isEffectEditShortcutTarget, nudgeSpellEffect, pasteSpellEffect, previousSpellRound, resetSpellRound, rotatePlacedEffect, spellDefaults } from '../lib/spellInspector.js';
import { addRecentSpell, isSpellShortcutTarget, placementKey, spellEffectId } from '../lib/spellPlacement.js';
import { spellById } from '../lib/spellLibrary.js';
import { ToolGrid, toolByKey } from './ToolGrid';
import { GridSettings } from './GridSettings';
import { KeyboardShortcutsDialog } from './KeyboardShortcutsDialog';
import { SettingsDialog } from './SettingsDialog';
import { useSettings } from '../hooks/useSettings';
import { DecimalInput } from './DecimalInput';
import { Dialog, DialogHeader } from './Dialog';
import { FiveEToolsMapImporter } from './FiveEToolsMapImporter';
import { Panel } from './Panel';
import { InspectorItemRow } from './InspectorItems';
import { layerLabel, TokenAvatar } from './TokenAvatar';
import { AMBIENT_OPTIONS, normalizeAmbient } from '../lib/lighting5e';
import { LayerSwitcher, Topbar } from './Topbar';
import { ProjectSidebar } from './ProjectSidebar';
import { usePlayerMove } from '../hooks/usePlayerMove';
import { TokenCreateModal, TokenLibraryModal } from './TokenLibrary';
import { areTokenAndBoardCompatible, boxesOverlap, defaultLighting, getBoard, getBoardEntity, GRID_HEX_50FT, incompatibleTokenGridMessage, isHexBoard, makeBoard, normalizeDoors, normalizeGrid, normalizeLibraryToken, normalizeSpellTemplates, normalizeWall, offsetEntity, offsetDrawing, revealBox, tokenFootprint, uid, updateActiveBoard } from '../lib/board';
import { InkarnateImporter } from './InkarnateImporter';
import { DungeonScrawlImporter } from './DungeonScrawlImporter';
import { requestImportJson, ImportError } from '../lib/importErrors';
import { useImportAttempt } from '../hooks/useImportAttempt';
import { ImportFeedback } from './ImportFeedback';
import { LightSourcesFields, TokenLightingFields, WorldLightingFields } from './LightingControls';

const sidebarTabs = [
  ['journal', 'Board items'],
  ['library', 'Assets'],
  ['soundboard', 'Audio'],
  ['settings', 'Board setup'],
  ['combat', 'Combat'],
];

export function DungeonMasterPortal({ state, projects = [], locations, updateLocations, openProjectId, setState, spellDispelNotices, leaveProject, publishProjectToPlayers, deleteBoard, importFiveEToolsMaps, importBestiaryToken, undo, redo, canUndo, canRedo, importDungeonScrawl, importInkarnate, desktopUpdates }) {
  const [tool, setTool] = useState('select');
  const [activeLayer, setActiveLayer] = useState('token');
  const [layerNotice, setLayerNotice] = useState('');
  const [tokenDraft, setTokenDraft] = useState({ label: 'Bandit', color: '#df5d52', size: 1, tokenKind: 'creature', vehicle: { width: 4, height: 3, backgroundImage: '', rotation: 0 } });
  const [tokenGridError, setTokenGridError] = useState('');
  const [drawColor, setDrawColor] = useState('#36d399');
  const [drawLayer, setDrawLayer] = useState('player');
  const [selected, setSelected] = useState(null);
  const [effectNotice, setEffectNotice] = useState(null);
  const [clipboard, setClipboard] = useState(null);
  const [tokensExpanded, setTokensExpanded] = useState(true);
  const [drawingsExpanded, setDrawingsExpanded] = useState(true);
  const [activeSidebarTab, setActiveSidebarTab] = useState('journal');
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [handoutsOpen, setHandoutsOpen] = useState(false);
  const [splashOpen, setSplashOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const settingsOpenerRef = useRef(null);
  const { settings, update: updateSettings, error: settingsError } = useSettings();
  const [isInspectorHidden, setIsInspectorHidden] = useState(() => window.localStorage.getItem('tableforge-inspector-hidden') === 'true');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => window.localStorage.getItem('tableforge-project-sidebar-collapsed') === 'true');
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const saved = Number(window.localStorage.getItem('tableforge-dm-sidebar-width'));
    return Number.isFinite(saved) && saved >= 300 ? saved : 380;
  });
  const [libraryMode, setLibraryMode] = useState(null);
  const libraryOpenerRef = useRef(null);
  const openTokenLibrary = (event) => {
    libraryOpenerRef.current = event.currentTarget;
    setLibraryMode('manage');
  };
  const [pendingTokenCell, setPendingTokenCell] = useState(null);
  const [isCreateTokenOpen, setIsCreateTokenOpen] = useState(false);
  const [vehicleImageAdjustTokenId, setVehicleImageAdjustTokenId] = useState(null);
  const [assets, setAssets] = useState([]);
  const [assetCategory, setAssetCategory] = useState('token');
  const assetAttempts = useImportAttempt();
  const [isUploadingAsset, setIsUploadingAsset] = useState(false);
  const [mapImportKind, setMapImportKind] = useState(false);
  const MapImporter = mapImportKind === 'inkarnate' ? InkarnateImporter : DungeonScrawlImporter;
  const [isFiveEToolsMapImportOpen, setIsFiveEToolsMapImportOpen] = useState(false);
  const [isBackgroundPickerOpen, setIsBackgroundPickerOpen] = useState(false);
  const backgroundPickerRef = useRef(null);
  const backgroundPickerToggleRef = useRef(null);
  const closeBackgroundPicker = (focusToggle) => {
    setIsBackgroundPickerOpen(false);
    if (focusToggle) backgroundPickerToggleRef.current?.focus();
  };
  // An outside click closes the background picker without changing anything.
  useEffect(() => {
    if (!isBackgroundPickerOpen) return undefined;
    const onPointerDown = (event) => {
      if (backgroundPickerRef.current?.contains(event.target) || backgroundPickerToggleRef.current?.contains(event.target)) return;
      setIsBackgroundPickerOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [isBackgroundPickerOpen]);
  const [boardDeleteTarget, setBoardDeleteTarget] = useState(null);
  const [boardDeleteError, setBoardDeleteError] = useState('');
  const board = getBoard(state, state.activeBoardId);
  const [importBoard, setImportBoard] = useState(null);
  const [importNotice, setImportNotice] = useState(null);
  const dismissImport = useCallback(() => setImportNotice(null), []);
  const viewportRef = useRef(null);
  const importing = importBoard === board.id;
  const motion = useSpellMotion(settings.spellMotion, true);
  const [pickBoard, setPickBoard] = useState(null);
  const picking = pickBoard === board.id && activeSidebarTab === 'combat' && !isInspectorHidden && tool === 'select';
  useEffect(() => {
    if (!picking) setPickBoard(null);
  }, [picking]);
  const [armedSpell, setArmedSpell] = useState(null);
  const [spellPicker, setSpellPicker] = useState(null);
  const [spellLibrary, setSpellLibrary] = useState(null);
  const spellController = useRef(null);
  const spellArmId = useRef(0);
  const [spellReadout] = useState(createSpellReadout);
  const recentSpellKey = `tableforge-recent-spells:${JSON.stringify([openProjectId, board.id])}`;
  const placement = tool === 'spell' && armedSpell?.key === recentSpellKey ? armedSpell : null;
  const isSpellLibraryOpen = spellLibrary?.key === recentSpellKey;
  const pickerMode = spellPicker?.key === recentSpellKey ? spellPicker.mode : null;
  const [storedRecents, setStoredRecents] = useState(null);
  const recentSpells = useMemo(() => {
    if (storedRecents?.key === recentSpellKey) return storedRecents.items;
    try {
      const items = JSON.parse(window.localStorage.getItem(recentSpellKey));
      return Array.isArray(items) ? items.filter((item) => spellById(item?.spellId)
        && (item.variant === 'main' || (item.variant === 'alt' && spellById(item.spellId).area.alt))).slice(0, 6) : [];
    } catch {
      return [];
    }
  }, [recentSpellKey, storedRecents]);
  useEffect(() => {
    setArmedSpell((current) => current?.key === recentSpellKey ? current : null);
    setSpellPicker((current) => current?.key === recentSpellKey ? current : null);
    setSpellLibrary((current) => current?.key === recentSpellKey ? current : null);
  }, [recentSpellKey]);
  const boardNavigationFocus = useRef(false);
  const shellRef = useRef(null);
  const playerMove = usePlayerMove({
    projectId: openProjectId, boardId: board.id, savedBoardId: state.playerBoardId, projects, locations, updateLocations,
    publish: publishProjectToPlayers,
  });
  const tokenLibrary = state.tokenLibrary || [];
  const libraryAssets = assets.filter((asset) => !isThumbnailAsset(asset) && asset.category !== 'handout');
  const imageAssets = libraryAssets.filter((asset) => asset.type === 'image');
  const backgroundAssets = libraryAssets.filter((asset) => asset.type === 'video' || asset.type === 'image');
  const handouts = assets.filter((asset) => asset.category === 'handout' && asset.type === 'image');
  const audioAssets = assets.filter((asset) => asset.type === 'audio');
  const sidebarStyle = { '--dm-sidebar-width': `${sidebarWidth}px` };
  const toggleSidebar = () => {
    setIsSidebarCollapsed((collapsed) => {
      window.localStorage.setItem('tableforge-project-sidebar-collapsed', String(!collapsed));
      return !collapsed;
    });
  };
  const toggleInspector = () => {
    setIsInspectorHidden((hidden) => {
      window.localStorage.setItem('tableforge-inspector-hidden', String(!hidden));
      return !hidden;
    });
  };
  const openBoardSettings = (id) => {
    setState((current) => ({ ...current, activeBoardId: id }), { skipHistory: true });
    setActiveSidebarTab('settings');
    if (isInspectorHidden) toggleInspector();
  };

  const startSidebarResize = (event) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = sidebarWidth;
    const minWidth = 300;
    const maxWidth = Math.min(620, Math.floor(window.innerWidth * 0.42) - 30);

    const onPointerMove = (moveEvent) => {
      const nextWidth = Math.max(minWidth, Math.min(maxWidth, startWidth + startX - moveEvent.clientX));
      setSidebarWidth(nextWidth);
    };
    const onPointerUp = (upEvent) => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      const nextWidth = Math.max(minWidth, Math.min(maxWidth, startWidth + startX - upEvent.clientX));
      window.localStorage.setItem('tableforge-dm-sidebar-width', String(Math.round(nextWidth)));
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp, { once: true });
  };

  const updateBoard = (patch) => {
    setState((current) => updateActiveBoard(current, (active) => ({
      ...active, ...(typeof patch === 'function' ? patch(active) : patch),
    })));
  };
  const changeRound = (action) => updateBoard({
    start: startCombat,
    end: endCombat,
    nextTurn,
    previousTurn,
    next: advanceSpellRound,
    previous: previousSpellRound,
    reset: resetSpellRound,
  }[action]);
  const { active, order, turn } = board.combat;
  const currentToken = active && combatMembers(board.tokens, board.combat).get(entryId(order[turn]));
  const importInitiative = (tracker, plan, mode) => {
    const viewport = viewportRef.current();
    let summary;
    setState((current) => updateActiveBoard(current, (target) => {
      if (target.id !== board.id || (mode === 'replace' && target.combat.active && !active)) {
        throw new Error('Combat changed during import. Check the preview and try again.');
      }
      const result = applyInitiative(target, tracker, plan, mode, viewport);
      summary = result.summary;
      return result.board;
    }));
    setImportNotice({ boardId: board.id, summary, id: uid('notice') });
    setImportBoard(null);
  };
  const placeRow = async (row) => {
    const [template] = await initiativeTemplates([row], state.fiveEToolsBaseUrl);
    const viewport = viewportRef.current?.();
    if (!viewport) return;
    setState((current) => {
      const target = getBoard(current, current.activeBoardId);
      if (target.id !== board.id || !target.combat.combatants?.some(({ id }) => id === row.id)) return current;
      return updateActiveBoard(current, () => placeCombatant(target, row.id, { id: uid('token'), template }, viewport));
    });
  };
  const roundControls = {
    board, currentToken, onRoundChange: changeRound,
    ...turnAvailability(board),
  };
  const removeEndedEffects = (ids) => {
    const removed = new Set(ids);
    updateBoard((active) => ({ effects: active.effects.filter(({ id }) => !removed.has(id)) }));
    if (selected?.type === 'effect' && removed.has(selected.id)) selectTarget(null);
  };
  const updateBackground = (patch) => {
    setState((current) => updateActiveBoard(current, (active) => ({ ...active, background: { ...active.background, ...patch } })));
  };
  const toggleBackgroundFit = (enabled) => {
    updateBackground(enabled ? { fitToBoard: true, x: 0, y: 0, scale: 1 } : { fitToBoard: false });
  };
  const updateLighting = (patch) => {
    setState((current) => updateActiveBoard(current, (active) => ({
      ...active,
      lighting: { ...defaultLighting, ...active.lighting, ...patch },
    })));
  };
  const toggleLighting = (enabled) => {
    const currentDarkness = board.lighting?.darkness;
    updateLighting({
      enabled,
      ...(enabled && (currentDarkness == null || currentDarkness === 0.86) ? { darkness: defaultLighting.darkness } : {}),
    });
  };
  const updateToken = (id, patch) => {
    setState((current) => updateActiveBoard(current, (active) => ({
      ...active,
      tokens: active.tokens.map((token) => token.id === id ? { ...token, ...patch } : token),
    })));
  };
  const updateVehicleImage = (id, patch) => {
    updateToken(id, {
      vehicle: {
        ...(board.tokens.find((token) => token.id === id)?.vehicle || {}),
        ...patch,
      },
    });
  };
  const moveToken = (id, point) => {
    setState((current) => updateActiveBoard(current, (active) => {
      const source = active.tokens.find((token) => token.id === id);
      if (!source) return active;
      const dx = point.x - source.x;
      const dy = point.y - source.y;
      const passengerIds = source.tokenKind === 'vehicle'
        ? vehiclePassengerIds(active.tokens, source, new Set([id]))
        : new Set();
      return {
        ...active,
        tokens: active.tokens.map((token) => {
          if (token.id === id) return { ...token, ...point };
          if (passengerIds.has(token.id)) return offsetEntity(token, 'token', dx, dy);
          return token;
        }),
      };
    }));
  };
  const updateDrawing = (id, patch) => {
    setState((current) => updateActiveBoard(current, (active) => ({
      ...active,
      drawings: active.drawings.map((drawing) => drawing.id === id ? { ...drawing, ...patch, fill: patch.color ? `${patch.color}22` : drawing.fill } : drawing),
    })));
  };
  const updateDoor = (id, patch) => {
    setState((current) => updateActiveBoard(current, (active) => ({
      ...active,
      doors: (active.doors || []).map((door) => door.id === id ? mergeDoorPatch(door, patch) : door),
    })));
  };
  const updateTokenLibrary = (updater) => {
    setState((current) => ({
      ...current,
      tokenLibrary: typeof updater === 'function' ? updater(current.tokenLibrary || []) : updater,
    }));
  };
  const updateFiveEToolsBaseUrl = (baseUrl) => {
    setState((current) => ({ ...current, fiveEToolsBaseUrl: baseUrl }), { skipHistory: true });
  };
  const updateLiveMeasurement = (measurement) => {
    setState((current) => ({
      ...current,
      boards: current.boards.map((item) => item.id === board.id ? { ...item, liveMeasurement: measurement } : item),
    }), { skipHistory: true });
  };
  const toolLayer = {
    token: 'token',
    draw: 'token',
    shape: 'token',
    square: 'token',
    circle: 'token',
    cone: 'token',
    ruler: 'token',
    light: 'walls',
    wall: 'walls',
    door: 'walls',
  };
  const layerForSelection = (target) => {
    if (!target || target.type === 'multi') return null;
    if (target.type === 'effect') return 'token';
    if (target.type === 'token') {
      const token = board.tokens.find((item) => item.id === target.id);
      return token?.layer === 'dm' ? 'gm' : 'token';
    }
    if (target.type === 'drawing') {
      const drawing = board.drawings.find((item) => item.id === target.id);
      return drawing?.layer === 'dm' ? 'gm' : 'token';
    }
    if (['wall', 'door'].includes(target.type)) return 'walls';
    return null;
  };
  const switchActiveLayer = (layer, nextTool = tool) => {
    setActiveLayer(layer);
    setDrawLayer(layer === 'gm' ? 'dm' : 'player');
    if (layer === 'map') setTool('background');
    if (layer === 'walls' && !['select', 'wall', 'door', 'light'].includes(nextTool)) setTool('wall');
    if (['token', 'gm'].includes(layer) && ['background', 'wall', 'door', 'light'].includes(nextTool)) setTool('select');
    const label = { map: 'Map & Background', token: 'Tokens & Objects', gm: 'GM Info Layer', walls: 'Wall/Lighting' }[layer] || layer;
    setLayerNotice(label);
    window.setTimeout(() => setLayerNotice(''), 1100);
  };
  const selectTarget = (target, fallbackLayer = null) => {
    const nextLayer = layerForSelection(target) || fallbackLayer;
    if (nextLayer && nextLayer !== activeLayer) switchActiveLayer(nextLayer, tool);
    if (target?.type === 'effect') setActiveSidebarTab('journal');
    setSelected(target);
  };
  const activateTool = (nextTool) => {
    if (nextTool === 'spell') {
      toggleSpellPicker();
      return;
    }
    setArmedSpell(null);
    setSpellPicker(null);
    if (nextTool === 'pointer') setSelected(null);
    const nextLayer = toolLayer[nextTool];
    if (nextLayer && nextLayer !== activeLayer) switchActiveLayer(nextLayer, nextTool);
    setTool(nextTool);
  };
  const assetTypeForFile = (file) => {
    const extension = file.name.toLowerCase().split('.').pop();
    if (file.type.startsWith('audio/') || ['mp3', 'wav'].includes(extension)) return 'audio';
    if (file.type.startsWith('video/') || ['mp4', 'webm', 'mov'].includes(extension)) return 'video';
    return 'image';
  };
  const fetchProjectAssets = async () => {
    if (!openProjectId) return;
    const attempt = assetAttempts.begin('Load campaign assets');
    try {
      const data = await requestImportJson(`/api/projects/${encodeURIComponent(openProjectId)}/assets`, { signal: attempt.controller.signal });
      if (!assetAttempts.isCurrent(attempt)) return;
      setAssets(data.assets || []);
      assetAttempts.clear();
    } catch (error) { assetAttempts.fail(attempt, error); }
  };

  useEffect(() => {
    setAssets([]);
    fetchProjectAssets();
  }, [openProjectId]);

  useEffect(() => {
    setTokenGridError('');
    setTokenDraft((draft) => {
      if (isHexBoard(board) && draft.tokenKind !== 'hex50') return { ...draft, tokenKind: 'hex50', label: draft.label === 'Bandit' ? 'Ship' : draft.label, size: 1 };
      if (!isHexBoard(board) && draft.tokenKind === 'hex50') return { ...draft, tokenKind: 'creature', label: draft.label === 'Ship' ? 'Bandit' : draft.label };
      return draft;
    });
  }, [board.id, board.grid?.mode]);

  const uploadProjectAsset = async (file, category = assetCategory, name) => {
    if (!openProjectId || !file) return null;
    const endpoint = `/api/projects/${encodeURIComponent(openProjectId)}/assets`;
    const uploadFile = async (image, thumbnailFor) => {
      const form = new FormData();
      form.append('file', image);
      form.append('category', category);
      if (name && !thumbnailFor) form.append('name', name);
      form.append('assetType', assetTypeForFile(image));
      if (thumbnailFor) form.append('thumbnailFor', thumbnailFor);
      const data = await requestImportJson(endpoint, { method: 'POST', body: form });
      setAssets(data.assets || []);
      return data;
    };

    const isImage = /\.(png|jpe?g|webp)$/i.test(file.name);
    const upload = category === 'map' && isImage
      ? await prepareUploadedImage(file, undefined, { keepOriginal: true })
      : file;
    const { asset } = await uploadFile(upload);
    const thumbnailEdge = { token: 192, map: 256, image: 256, handout: 256 }[category];
    if (thumbnailEdge && asset.type === 'image') {
      try {
        const thumbnail = await prepareUploadedImage(file, thumbnailEdge);
        const { assets: updated } = await uploadFile(thumbnail, asset.id);
        return updated.find((entry) => entry.id === asset.id) || asset;
      } catch {
        // Full artwork is already saved and pickers fall back to it.
      }
    }
    return asset;
  };

  const uploadProjectAssets = async (files) => {
    const fileList = Array.from(files || []);
    if (!openProjectId || !fileList.length || isUploadingAsset) return;
    const attempt = assetAttempts.begin('Upload campaign assets');
    setIsUploadingAsset(true);
    let completed = 0;
    try {
      for (const file of fileList) { await uploadProjectAsset(file, assetCategory); completed++; }
      assetAttempts.finish(attempt, `Saved ${completed} asset${completed === 1 ? '' : 's'} to this campaign.`);
    } catch (error) {
      assetAttempts.fail(attempt, new ImportError(error.code || 'ASSET_UPLOAD_FAILED', `${completed} of ${fileList.length} files saved. ${error.message}`, { requestId: error.requestId }));
    } finally { setIsUploadingAsset(false); }
  };

  const uploadAssetForUse = async (event, category, onAssetReady) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || isUploadingAsset) return;
    const attempt = assetAttempts.begin(`Upload ${file.name}`);
    setIsUploadingAsset(true);
    try {
      const asset = await uploadProjectAsset(file, category);
      if (asset) onAssetReady(asset);
      assetAttempts.finish(attempt, `${file.name} saved to this campaign.`);
    } catch (error) { assetAttempts.fail(attempt, error); }
    finally { setIsUploadingAsset(false); }
  };

  const requestNewToken = (cell) => {
    setPendingTokenCell(cell);
    setIsCreateTokenOpen(true);
  };

  const requestLibraryToken = (cell) => {
    setPendingTokenCell(cell);
    setLibraryMode('pick');
  };

  const createTokenAt = (cell, draft) => {
    const isVehicle = draft.tokenKind === 'vehicle';
    const isHexToken = draft.tokenKind === 'hex50';
    if (isHexBoard(board) !== isHexToken) {
      setTokenGridError(incompatibleTokenGridMessage(draft, board));
      return;
    }
    const draftVehicle = {
      width: Number(draft.vehicle?.width) || 4,
      height: Number(draft.vehicle?.height) || 3,
      backgroundImage: draft.vehicle?.backgroundImage || draft.image || '',
      rotation: Number(draft.vehicle?.rotation) || 0,
    };
    const token = {
      id: uid('token'),
      x: cell.x,
      y: cell.y,
      tokenKind: isHexToken ? 'hex50' : isVehicle ? 'vehicle' : 'creature',
      label: draft.label || (isHexToken ? 'Ship' : isVehicle ? 'Vehicle' : 'Token'),
      color: draft.color,
      layer: activeLayer === 'gm' ? 'dm' : 'player',
      size: isHexToken ? 1 : isVehicle ? Math.max(draftVehicle.width, draftVehicle.height) : Number(draft.size) || 1,
      visible: true,
      visionEnabled: true,
      lightingRules: '5e',
      darkvisionFeet: 0,
      blindsightFeet: 0,
      truesightFeet: 0,
      devilsSight: false,
      lightBrightFeet: 0,
      lightDimFeet: 0,
      image: draft.image || '',
      thumbnail: draft.thumbnail || '',
      vehicle: draftVehicle,
    };
    setTokenGridError('');
    setState((current) => updateActiveBoard(current, (active) => ({ ...active, tokens: [...active.tokens, token] })));
    selectTarget({ type: 'token', id: token.id }, activeLayer === 'gm' ? 'gm' : 'token');
  };

  const handleCreateToken = (draft) => {
    setTokenDraft(draft);
    createTokenAt(pendingTokenCell || { x: 0, y: 0 }, draft);
    setIsCreateTokenOpen(false);
    setPendingTokenCell(null);
  };

  const saveSelectedTokenToLibrary = () => {
    if (!selectedToken) return;
    const libraryToken = normalizeLibraryToken({
      ...selectedToken,
      id: uid('library-token'),
    });
    updateTokenLibrary((items) => [...items, libraryToken]);
  };

  const importLibraryToken = (libraryToken, cell = null) => {
    if (!areTokenAndBoardCompatible(libraryToken, board)) {
      setTokenGridError(incompatibleTokenGridMessage(libraryToken, board));
      return;
    }
    const token = {
      ...withBestiaryHp(normalizeLibraryToken(libraryToken)),
      id: uid('token'),
      x: cell?.x ?? 0,
      y: cell?.y ?? 0,
      visible: true,
    };
    setTokenGridError('');
    setState((current) => updateActiveBoard(current, (active) => ({ ...active, tokens: [...active.tokens, token] })));
    selectTarget({ type: 'token', id: token.id }, token.layer === 'dm' ? 'gm' : 'token');
    if (libraryMode === 'pick' || libraryMode === 'create') {
      setLibraryMode(null);
      setPendingTokenCell(null);
    }
  };

  const updateLibraryToken = (id, patch) => {
    updateTokenLibrary((items) => items.map((token) => token.id === id ? normalizeLibraryToken({ ...token, ...patch }) : token));
  };

  const deleteLibraryToken = (id) => {
    updateTokenLibrary((items) => items.filter((token) => token.id !== id));
  };

  const importFiveEToolsMapSelection = async (maps, options) => {
    const result = await importFiveEToolsMaps(maps, {
      ...options,
    });
    if (result.ok) {
      setAssets(result.assets || []);
      setIsFiveEToolsMapImportOpen(false);
    }
    return result;
  };

  const useAssetAsMap = (asset) => {
    updateBackground({ src: asset.path, type: asset.type === 'video' ? 'video' : 'image', muted: true, opacity: 1, fitToBoard: true, x: 0, y: 0, scale: 1 });
  };

  const useAssetForTokenDraft = (asset) => {
    setTokenDraft((draft) => ({ ...draft, image: asset.path, thumbnail: asset.thumbnail || '', vehicle: { ...(draft.vehicle || {}), backgroundImage: asset.path } }));
  };

  const useAssetForSelectedToken = (asset) => {
    const artwork = { image: asset.path, thumbnail: asset.thumbnail || '' };
    if (selectedToken.tokenKind === 'vehicle') artwork.vehicle = { ...selectedToken.vehicle, backgroundImage: asset.path };
    updateToken(selectedToken.id, artwork);
  };

  const addDrawing = (drawing) => {
    setState((current) => updateActiveBoard(current, (active) => ({ ...active, drawings: [...active.drawings, drawing] })));
    selectTarget({ type: 'drawing', id: drawing.id }, drawing.layer === 'dm' ? 'gm' : 'token');
  };

  const addBoard = (gridMode = 'square-5ft') => {
    const next = makeBoard(`Board ${state.boards.length + 1}`, gridMode);
    next.tokens = [];
    next.drawings = [];
    if (gridMode === GRID_HEX_50FT) {
      next.columns = 18;
      next.rows = 14;
      next.tileSize = 56;
      next.name = `Hex Board ${state.boards.length + 1}`;
    }
    setState((current) => ({ ...current, boards: [...current.boards, next], activeBoardId: next.id }));
  };

  const duplicateBoard = (boardId = board.id) => {
    const sourceBoard = state.boards.find((item) => item.id === boardId) || board;
    const next = {
      ...structuredClone(sourceBoard),
      id: uid('board'),
      name: `${sourceBoard.name} Copy`,
      tokens: sourceBoard.tokens.map((token) => ({ ...token, id: uid('token') })),
      drawings: sourceBoard.drawings.map((drawing) => ({ ...drawing, id: uid('drawing') })),
    };
    setState((current) => ({ ...current, boards: [...current.boards, next], activeBoardId: next.id }));
  };

  const requestDeleteBoard = (item) => {
    setBoardDeleteTarget(item);
    setBoardDeleteError('');
  };

  const confirmDeleteBoard = async () => {
    if (!boardDeleteTarget) return;
    const result = await deleteBoard?.(openProjectId, boardDeleteTarget.id);
    if (result?.ok === false) {
      setBoardDeleteError(result.error || 'Unable to delete board.');
      return;
    }
    setBoardDeleteTarget(null);
  };

  const selectBoard = (id) => {
    setState((current) => ({ ...current, activeBoardId: id }), { skipHistory: true });
  };

  const revealBoardNavigation = () => {
    if (!isSidebarCollapsed) {
      shellRef.current?.querySelector('.project-board-select[aria-current]')?.focus();
      return;
    }
    boardNavigationFocus.current = true;
    toggleSidebar();
  };

  useEffect(() => {
    if (isSidebarCollapsed || !boardNavigationFocus.current) return;
    boardNavigationFocus.current = false;
    shellRef.current?.querySelector('.project-board-select[aria-current]')?.focus();
  }, [isSidebarCollapsed]);

  const addLightReveal = (reveal) => {
    const revealArea = revealBox(reveal);
    setState((current) => updateActiveBoard(current, (active) => ({
      ...active,
      lighting: {
        ...{ ...defaultLighting, ...active.lighting },
        reveals: [...(active.lighting?.reveals || []), reveal],
        hiddenReveals: (active.lighting?.hiddenReveals || []).filter((hidden) => !boxesOverlap(revealBox(hidden), revealArea)),
      },
    })));
  };

  const addLightWall = (wall) => {
    setState((current) => updateActiveBoard(current, (active) => ({
      ...active,
      lighting: {
        ...{ ...defaultLighting, ...active.lighting },
        walls: [...(active.lighting?.walls || []), normalizeWall(wall)],
      },
    })));
  };

  const addDoor = (door) => {
    const edgeKey = (edge) => `${edge?.x},${edge?.y},${edge?.orientation}`;
    setState((current) => updateActiveBoard(current, (active) => {
      const normalizedDoor = normalizeDoors([door])[0];
      const existing = (active.doors || []).find((item) => edgeKey(item.edge) === edgeKey(normalizedDoor.edge));
      if (existing) {
        return {
          ...active,
          doors: (active.doors || []).map((item) => item.id === existing.id ? { ...item, state: 'closed', isLocked: false } : item),
        };
      }
      return {
        ...active,
        doors: [...(active.doors || []), normalizedDoor],
      };
    }));
    selectTarget(null);
  };

  const moveLightWall = (id, wall) => {
    updateLighting({ walls: (board.lighting?.walls || []).map((item) => item.id === id ? wall : item) });
  };

  const moveDoor = (id, door) => {
    setState((current) => updateActiveBoard(current, (active) => ({
      ...active,
      doors: (active.doors || []).map((item) => item.id === id ? door : item),
    })));
  };

  const toggleDoor = (id) => {
    setState((current) => updateActiveBoard(current, (active) => ({
      ...active,
      doors: (active.doors || []).map((door) => {
        if (door.id !== id) return door;
        if (door.state === 'locked' || door.isLocked) return door;
        return { ...door, state: door.state === 'open' ? 'closed' : 'open' };
      }),
    })));
  };

  const removeLightReveal = (area) => {
    setState((current) => updateActiveBoard(current, (active) => ({
      ...active,
      lighting: {
        ...{ ...defaultLighting, ...active.lighting },
        hiddenReveals: [...(active.lighting?.hiddenReveals || []), { id: uid('hidden-reveal'), ...area }],
      },
    })));
  };

  const clearLightReveals = () => {
    updateLighting({ reveals: [], hiddenReveals: [] });
  };

  const clearLightWalls = () => {
    updateLighting({ walls: [] });
  };

  const patchEffects = (ids, buildPatch) => {
    setState((current) => {
      const active = getBoard(current, current.activeBoardId);
      let changed = false;
      const effects = (active.effects || []).map((effect) => {
        if (!ids.includes(effect.id) || !spellById(effect.spellId)) return effect;
        const next = { ...effect, ...buildPatch(effect, active) };
        if (next.endedRound === undefined) delete next.endedRound;
        if (JSON.stringify(effect) === JSON.stringify(next)) return effect;
        changed = true;
        return next;
      });
      return changed ? updateActiveBoard(current, (item) => ({ ...item, effects })) : current;
    });
  };
  const patchEffect = (id, buildPatch) => patchEffects([id], buildPatch);
  const [checks, setChecks] = useState([]);
  const checkId = useRef(0);
  useEffect(() => { setChecks([]); }, [openProjectId, board.id]);
  const dismissCheck = (tokenId) => setChecks((items) => items.filter((item) => item.tokenId !== tokenId));
  const endConcentration = (ids) => {
    patchEffects(ids, (effect, active) => editSpellEffect(effect, active, 'roundsLeft', 0));
    setChecks((items) => items.map((item) => ({
      ...item, ids: item.ids.filter((id) => !ids.includes(id)),
    })).filter((item) => item.ids.length));
  };
  const checkConcentration = (damage, spells) => {
    const check = { id: ++checkId.current, tokenId: selectedToken.id, ids: spells.map(({ id }) => id), dc: concentrationDc(damage) };
    setChecks((items) => [...items.filter((item) => item.tokenId !== check.tokenId), check]);
  };
  const editEffect = (id, field, value) => patchEffect(id, (effect, active) => editSpellEffect(effect, active, field, value));
  const rotateEffect = (id, backwards) => patchEffect(id, (effect, active) => rotatePlacedEffect(effect, active, backwards));
  const announceEffect = (effect, action) => {
    setEffectNotice((previous) => ({ id: (previous?.id ?? 0) + 1, message: `${spellById(effect?.spellId)?.name ?? 'Effect'} ${action}` }));
  };

  const nudgeSelection = (dx, dy) => {
    if (!selected) return;
    if (selected.type === 'effect') { moveSelection([selected], dx, dy); return; }
    const amount = selected.type === 'wall' ? 0.2 : 1;
    if (selected.type === 'token' && selectedToken) moveToken(selected.id, { x: Math.max(0, selectedToken.x + dx * amount), y: Math.max(0, selectedToken.y + dy * amount) });
    if (selected.type === 'drawing' && selectedDrawing) updateDrawing(selected.id, offsetDrawing(selectedDrawing, dx * amount, dy * amount));
    if (selected.type === 'door' && selectedDoor) updateDoor(selected.id, offsetEntity(selectedDoor, 'door', dx * amount, dy * amount));
    if (selected.type === 'wall') {
      updateLighting({
        walls: (board.lighting?.walls || []).map((wall) => wall.id === selected.id
          ? {
              ...wall,
              start: { x: wall.start.x + dx * amount, y: wall.start.y + dy * amount },
              end: { x: wall.end.x + dx * amount, y: wall.end.y + dy * amount },
            }
          : wall),
      });
    }
  };

  const selectedItems = selected?.type === 'multi' ? selected.items : selected ? [selected] : [];

  const moveSelection = (items, dx, dy) => {
    if (!items?.length) return;
    const tokenIds = new Set(items.filter((item) => item.type === 'token').map((item) => item.id));
    const drawingIds = new Set(items.filter((item) => item.type === 'drawing').map((item) => item.id));
    const wallIds = new Set(items.filter((item) => item.type === 'wall').map((item) => item.id));
    const doorIds = new Set(items.filter((item) => item.type === 'door').map((item) => item.id));
    if (items.length === 1 && items[0].type === 'effect') {
      patchEffect(items[0].id, (effect, active) => nudgeSpellEffect(effect, active, dx, dy));
      return;
    }
    setState((current) => updateActiveBoard(current, (active) => {
      const passengerIds = active.tokens.reduce((ids, token) => {
        if (tokenIds.has(token.id) && token.tokenKind === 'vehicle') {
          vehiclePassengerIds(active.tokens, token, tokenIds).forEach((id) => ids.add(id));
        }
        return ids;
      }, new Set());
      return {
        ...active,
        tokens: active.tokens.map((token) => tokenIds.has(token.id) || passengerIds.has(token.id) ? offsetEntity(token, 'token', dx, dy) : token),
        drawings: active.drawings.map((drawing) => drawingIds.has(drawing.id) ? offsetEntity(drawing, 'drawing', dx, dy) : drawing),
        doors: (active.doors || []).map((door) => doorIds.has(door.id) ? offsetEntity(door, 'door', dx, dy) : door),
        lighting: {
          ...defaultLighting,
          ...active.lighting,
          walls: (active.lighting?.walls || []).map((wall) => wallIds.has(wall.id)
            ? {
                ...wall,
                start: { x: wall.start.x + dx, y: wall.start.y + dy },
                end: { x: wall.end.x + dx, y: wall.end.y + dy },
              }
            : wall),
        },
      };
    }));
  };

  const selectMultiple = (items, mode = 'replace') => {
    const keyFor = (item) => `${item.type}:${item.id}`;
    const currentItems = selectedItems.filter((item) => item.type !== 'effect');
    let nextItems = items;
    if (mode === 'add') {
      const merged = new Map(currentItems.map((item) => [keyFor(item), item]));
      items.forEach((item) => merged.set(keyFor(item), item));
      nextItems = [...merged.values()];
    }
    if (mode === 'subtract') {
      const remove = new Set(items.map(keyFor));
      nextItems = currentItems.filter((item) => !remove.has(keyFor(item)));
    }
    if (nextItems.length === 0) selectTarget(null);
    else if (nextItems.length === 1) selectTarget(nextItems[0]);
    else setSelected({ type: 'multi', items: nextItems });
  };

  const copySelection = () => {
    const item = getBoardEntity(board, selected);
    if (item) setClipboard({ type: selected.type, item: structuredClone(item), boardId: board.id });
  };

  const pasteSelection = () => {
    if (!clipboard) return;
    if (clipboard.type === 'effect') { addEffectCopy(clipboard.item, clipboard.boardId !== board.id); return; }
    if (clipboard.type === 'token') {
      if (!areTokenAndBoardCompatible(clipboard.item, board)) {
        setTokenGridError(incompatibleTokenGridMessage(clipboard.item, board));
        return;
      }
      const token = { ...clipboard.item, id: uid('token'), x: clipboard.item.x + 1, y: clipboard.item.y + 1 };
      setTokenGridError('');
      setState((current) => updateActiveBoard(current, (active) => ({ ...active, tokens: [...active.tokens, token] })));
      selectTarget({ type: 'token', id: token.id }, token.layer === 'dm' ? 'gm' : 'token');
    }
    if (clipboard.type === 'drawing') {
      const drawing = { ...structuredClone(clipboard.item), ...offsetDrawing(clipboard.item, 1, 1), id: uid('drawing') };
      setState((current) => updateActiveBoard(current, (active) => ({ ...active, drawings: [...active.drawings, drawing] })));
      selectTarget({ type: 'drawing', id: drawing.id }, drawing.layer === 'dm' ? 'gm' : 'token');
    }
    if (clipboard.type === 'door') {
      const door = { ...offsetEntity(clipboard.item, 'door', 1, 1), id: uid('door') };
      setState((current) => updateActiveBoard(current, (active) => ({ ...active, doors: [...(active.doors || []), door] })));
      selectTarget({ type: 'door', id: door.id }, 'walls');
    }
  };

  const deleteSelection = (target = selected) => {
    if (!target || (target.type === 'effect' && !getBoardEntity(board, target))) return;
    const targets = target.type === 'multi' ? target.items : [target];
    const tokenIds = new Set(targets.filter((item) => item.type === 'token').map((item) => item.id));
    const drawingIds = new Set(targets.filter((item) => item.type === 'drawing').map((item) => item.id));
    const wallIds = new Set(targets.filter((item) => item.type === 'wall').map((item) => item.id));
    const doorIds = new Set(targets.filter((item) => item.type === 'door').map((item) => item.id));
    const effectIds = new Set(targets.filter((item) => item.type === 'effect').map((item) => item.id));
    setState((current) => updateActiveBoard(current, (active) => ({
      ...active,
      effects: effectsAfterDelete(active, effectIds, tokenIds),
      tokens: tokenIds.size ? active.tokens.filter((token) => !tokenIds.has(token.id)) : active.tokens,
      drawings: drawingIds.size ? active.drawings.filter((drawing) => !drawingIds.has(drawing.id)) : active.drawings,
      doors: doorIds.size ? (active.doors || []).filter((door) => !doorIds.has(door.id)) : active.doors,
      lighting: wallIds.size
        ? { ...defaultLighting, ...active.lighting, walls: (active.lighting?.walls || []).filter((wall) => !wallIds.has(wall.id)) }
        : active.lighting,
    })));
    selectTarget(null);
    if (effectIds.size) {
      announceEffect(getBoardEntity(board, target), 'removed');
      focusSpellBoard();
    }
  };

  const addEffectCopy = (source, crossBoard = false) => {
    const id = spellEffectId(window.crypto);
    const copyEffect = crossBoard ? pasteSpellEffect : duplicateSpellEffect;
    updateBoard((active) => ({ effects: [...(active.effects || []), copyEffect(source, active, id)] }));
    selectTarget({ type: 'effect', id });
    announceEffect(source, 'duplicated');
    focusSpellBoard();
  };

  const duplicateSelection = (target = selected) => {
    if (!target) return;
    const targets = target.type === 'multi' ? target.items : [target];
    if (target.type === 'effect') {
      const source = getBoardEntity(board, target);
      if (source) addEffectCopy(source);
      return;
    }
    const copies = targets.flatMap((item) => {
      const source = getBoardEntity(board, item);
      if (!source) return [];
      return [{ type: item.type, entity: { ...offsetEntity(structuredClone(source), item.type, 1, 1), id: uid(item.type) } }];
    });
    if (!copies.length) return;
    setState((current) => updateActiveBoard(current, (active) => ({
      ...active,
      tokens: [...active.tokens, ...copies.filter((item) => item.type === 'token').map((item) => item.entity)],
      drawings: [...active.drawings, ...copies.filter((item) => item.type === 'drawing').map((item) => item.entity)],
      doors: [...(active.doors || []), ...copies.filter((item) => item.type === 'door').map((item) => item.entity)],
      lighting: {
        ...defaultLighting,
        ...active.lighting,
        walls: [...(active.lighting?.walls || []), ...copies.filter((item) => item.type === 'wall').map((item) => item.entity)],
      },
    })));
    const selection = copies.map((item) => ({ type: item.type, id: item.entity.id }));
    selectTarget(selection.length === 1 ? selection[0] : { type: 'multi', items: selection });
  };

  const changeSelectionLayer = (target, layer) => {
    if (!target) return;
    const items = target.type === 'multi' ? target.items : [target];
    const tokenIds = new Set(items.filter((item) => item.type === 'token').map((item) => item.id));
    const drawingIds = new Set(items.filter((item) => item.type === 'drawing').map((item) => item.id));
    if (!tokenIds.size && !drawingIds.size) return;
    setState((current) => updateActiveBoard(current, (active) => ({
      ...active,
      tokens: tokenIds.size ? active.tokens.map((token) => tokenIds.has(token.id) ? { ...token, layer } : token) : active.tokens,
      drawings: drawingIds.size ? active.drawings.map((drawing) => drawingIds.has(drawing.id) ? { ...drawing, layer } : drawing) : active.drawings,
    })));
    switchActiveLayer(layer === 'dm' ? 'gm' : 'token');
  };

  const moveDoorToPosition = (door, position) => {
    const dx = Number(position.x) - door.position.x;
    const dy = Number(position.y) - door.position.y;
    updateDoor(door.id, offsetEntity(door, 'door', dx, dy));
  };

  const effectSelection = selected?.type === 'effect' ? getBoardEntity(board, selected) : null;
  const selectedEffect = spellById(effectSelection?.spellId) ? effectSelection : null;
  const selectedDrawing = selected?.type === 'drawing' ? board.drawings.find((drawing) => drawing.id === selected.id) : null;
  const selectedToken = selected?.type === 'token' ? board.tokens.find((token) => token.id === selected.id) : null;
  // Match the native color input's default when a board token has no valid hex color.
  const tokenColor = selectedToken?.color;
  const selectedTokenColor = typeof tokenColor === 'string' && /^#[\da-f]{6}$/i.test(tokenColor) ? tokenColor : '#000000';
  const selectedWall = selected?.type === 'wall' ? board.lighting?.walls?.find((wall) => wall.id === selected.id) : null;
  const selectedDoor = selected?.type === 'door' ? board.doors?.find((door) => door.id === selected.id) : null;
  const boardSetupOpen = activeSidebarTab === 'settings';
  const grid = boardSetupOpen ? normalizeGrid(board.grid) : null;
  const ambient = boardSetupOpen ? AMBIENT_OPTIONS.find(({ value }) => value === normalizeAmbient(board.lighting?.ambient)) : null;
  const lights = board.lighting?.lights || [];
  const backgroundAsset = boardSetupOpen ? backgroundAssets.find((asset) => asset.path === board.background.src) : null;
  const backgroundName = boardSetupOpen && board.background.src
    ? backgroundAsset?.name || (board.background.src.startsWith('data:') ? 'Background media' : board.background.src.split('/').at(-1))
    : '';
  const rowActions = useRef(null);
  // Rows keep a stable handler while each action uses the current board and selection.
  useLayoutEffect(() => {
    rowActions.current = (action, type, id, patch) => {
      if (action === 'select') selectTarget({ type, id });
      else if (action === 'delete') deleteSelection({ type, id });
      else if (type === 'token') updateToken(id, patch);
      else updateDrawing(id, patch);
    };
  });
  const onRowAction = useCallback((...args) => rowActions.current(...args), []);
  const focusSpellBoard = () => shellRef.current?.querySelector('.board-shell-gm')?.focus({ preventScroll: true });
  const dismissSpellPicker = useCallback(() => setSpellPicker(null), []);
  const closeSpellPicker = () => {
    dismissSpellPicker();
    if (placement) focusSpellBoard();
    else shellRef.current?.querySelector('[aria-label="Spell effects"]')?.focus();
  };
  const openSpellSearch = () => setSpellPicker({ key: recentSpellKey, mode: 'search' });
  const openSpellLibrary = (opener = document.activeElement) => {
    const returnTo = opener?.closest('.spell-picker')
      ? shellRef.current?.querySelector('[aria-label="Spell effects"]') : opener;
    dismissSpellPicker();
    setSpellLibrary({ key: recentSpellKey, opener: returnTo });
  };
  const toggleSpellPicker = () => {
    if (pickerMode) closeSpellPicker();
    else setSpellPicker({ key: recentSpellKey, mode: 'recent' });
  };
  const armSpell = ({ spellId, variant, visibleToPlayers = Boolean(spellById(spellId).effect.visible_to_players_default), pinned = false }) => {
    setArmedSpell({
      key: recentSpellKey, armId: ++spellArmId.current, spellId, variant, snap: '15',
      casterId: selectedToken?.id, visibleToPlayers, pinned,
    });
    dismissSpellPicker();
    if (selected?.type === 'effect') selectTarget(null);
    setTool('spell');
    setActiveSidebarTab('journal');
    if (isInspectorHidden) toggleInspector();
    focusSpellBoard();
  };
  const changePlacement = (patch) => setArmedSpell((current) => ({ ...current, ...patch }));
  const cancelPlacement = () => {
    activateTool('select');
    focusSpellBoard();
  };
  const commitPlacement = (effect) => {
    const { roundsLeft, concentration } = spellDefaults(spellById(effect.spellId));
    updateBoard((active) => ({ effects: [...(active.effects || []), { ...effect, roundsLeft, concentration }] }));
    const items = addRecentSpell(recentSpells, effect);
    setStoredRecents({ key: recentSpellKey, items });
    try {
      window.localStorage.setItem(recentSpellKey, JSON.stringify(items));
    } catch {
      // The current board session still retains its recent spells.
    }
    cancelPlacement();
  };
  const tokenFooter = activeSidebarTab === 'journal' && selectedToken && !placement;
  useEffect(() => {
    if (vehicleImageAdjustTokenId && selectedToken?.id !== vehicleImageAdjustTokenId) {
      setVehicleImageAdjustTokenId(null);
    }
  }, [selectedToken?.id, vehicleImageAdjustTokenId]);

  const previousTab = useRef('journal');
  const hpShortcut = useRef(null);
  useLayoutEffect(() => {
    if (activeSidebarTab !== 'combat') previousTab.current = activeSidebarTab;
  }, [activeSidebarTab]);
  const showStage = (mode, splash) => setTvStage(setState, mode, splash);

  const keyboardHandler = useRef(null);
  useLayoutEffect(() => {
    keyboardHandler.current = (event) => {
      const mod = event.metaKey || event.ctrlKey;
      if (event.defaultPrevented || isSpellLibraryOpen || splashOpen || handoutsOpen || importing) return;
      if (event.key === 'Escape') {
        const openMenus = shellRef.current?.querySelectorAll('.project-sidebar details[open]');
        if (openMenus?.length && event.target?.closest?.('.project-sidebar')) {
          for (const menu of openMenus) menu.open = false;
          event.target?.closest?.('details')?.querySelector('summary')?.focus();
          return;
        }
        if (isShortcutsOpen) { setIsShortcutsOpen(false); return; }
        if (isSettingsOpen) { setIsSettingsOpen(false); return; }
        if (isCreateTokenOpen) { setIsCreateTokenOpen(false); setPendingTokenCell(null); }
        else if (libraryMode) { setLibraryMode(null); setPendingTokenCell(null); }
        else if (mapImportKind) return;
        else if (isFiveEToolsMapImportOpen) setIsFiveEToolsMapImportOpen(false);
        else if (boardDeleteTarget) setBoardDeleteTarget(null);
        else if (picking) setPickBoard(null);
        else if (pickerMode) { event.preventDefault(); closeSpellPicker(); }
        else if (!isSpellShortcutTarget(event.target)) event.target.blur?.();
        else if (placement) { event.preventDefault(); cancelPlacement(); }
        else if (selected) {
          selectTarget(null);
          if (selectedEffect) focusSpellBoard();
        }
        else if (tool !== 'select') activateTool('select');
        return;
      }
      // Ignore board shortcuts while a modal is open.
      if (isSettingsOpen) return;
      if (!isSpellShortcutTarget(event.target)) return;
      if (isShortcutsOpen || isCreateTokenOpen || libraryMode || mapImportKind || isFiveEToolsMapImportOpen || boardDeleteTarget || event.target?.closest?.('[role=dialog], dialog, [role=menu]')) return;
      if (!mod && !event.altKey && ['a', 'c', 'n', 'k'].includes(event.key.toLowerCase())) {
        if (event.repeat || document.querySelector('dialog[open], [role="dialog"]')) return;
        if (event.shiftKey && event.key.toLowerCase() !== 'n') return;
        if (event.key.toLowerCase() === 'k') {
          event.preventDefault();
          showStage(state.tvStage.mode === 'board' ? 'blackout' : 'board');
          return;
        }
        if (event.key.toLowerCase() === 'a') {
          if (!selectedToken) return;
          event.preventDefault();
          if (placement) activateTool('select');
          setActiveSidebarTab('journal');
          if (isInspectorHidden) toggleInspector();
          requestAnimationFrame(() => hpShortcut.current?.focus());
        } else if (event.key.toLowerCase() === 'c') {
          event.preventDefault();
          setActiveSidebarTab(activeSidebarTab === 'combat' && !isInspectorHidden ? previousTab.current : 'combat');
          if (isInspectorHidden) toggleInspector();
        } else if (active && (event.shiftKey ? roundControls.canGoBack : roundControls.canAdvance)) {
          event.preventDefault();
          changeRound(event.shiftKey ? 'previousTurn' : 'nextTurn');
        }
        return;
      }
      if (!mod && !event.altKey && event.key.toLowerCase() === 'e') {
        event.preventDefault();
        if (!event.repeat) {
          if (event.shiftKey) openSpellLibrary();
          else toggleSpellPicker();
        }
        return;
      }
      const spellAction = placement && !pickerMode && placementKey(event);
      if (spellAction) {
        event.preventDefault();
        spellController.current?.key(spellAction, event);
        return;
      }
      if (selectedEffect && tool !== 'pointer' && !placement && !mod && !event.altKey) {
        const key = event.key.toLowerCase();
        if (key === 'r' || key === 'p') {
          event.preventDefault();
          if (!event.repeat) {
            if (key === 'r') rotateEffect(selectedEffect.id, event.shiftKey);
            else editEffect(selectedEffect.id, 'pinned', !selectedEffect.pinned);
          }
          return;
        }
      }
      if (!mod && !event.altKey && event.key === '?') {
        event.preventDefault();
        setIsShortcutsOpen(true);
        return;
      }
      if (!mod && !event.altKey && event.key.toLowerCase() === 'b') {
        event.preventDefault();
        toggleSidebar();
        return;
      }
      if (!mod && !event.altKey && event.key.toLowerCase() === 'i') {
        event.preventDefault();
        toggleInspector();
        return;
      }
      if (!mod && !event.altKey && toolByKey[event.key.toLowerCase()]) {
        if (document.querySelector('dialog[open], [role="dialog"]')) return;
        event.preventDefault();
        activateTool(toolByKey[event.key.toLowerCase()]);
        return;
      }
      const arrowDeltas = {
        arrowup: [0, -1],
        arrowdown: [0, 1],
        arrowleft: [-1, 0],
        arrowright: [1, 0],
      };
      const arrowDelta = arrowDeltas[event.key.toLowerCase()];
      const canEditSelection = tool !== 'pointer' && (selected?.type === 'effect'
        ? isEffectEditShortcutTarget(event.target)
        : !event.target?.closest?.('.sidebar, .topbar, .project-sidebar, .layer-switcher'));
      if (arrowDelta && selected && !mod && !event.altKey && canEditSelection) {
        event.preventDefault();
        if (selected.type === 'multi') moveSelection(selected.items, arrowDelta[0], arrowDelta[1]);
        else nudgeSelection(arrowDelta[0], arrowDelta[1]);
        return;
      }
      if (['backspace', 'delete'].includes(event.key.toLowerCase()) && selected && canEditSelection) {
        event.preventDefault();
        deleteSelection();
        return;
      }
      if (!mod || event.altKey) return;
      if (event.key.toLowerCase() === 'd' && selected) {
        event.preventDefault();
        duplicateSelection();
      }
      if (event.key.toLowerCase() === 'c') {
        event.preventDefault();
        copySelection();
      }
      if (event.key.toLowerCase() === 'v') {
        event.preventDefault();
        pasteSelection();
      }
      if (event.key.toLowerCase() === 'z' && event.shiftKey) {
        event.preventDefault();
        redo();
      } else if (event.key.toLowerCase() === 'z') {
        event.preventDefault();
        undo();
      }
      if (event.key.toLowerCase() === 'y') {
        event.preventDefault();
        redo();
      }
    };
  });

  useEffect(() => {
    const updateModifiers = (event) => {
      if (!event || ['Alt', 'Shift'].includes(event.key)) {
        spellController.current?.modifiers(event || { altKey: false, shiftKey: false });
      }
    };
    const onPress = (event) => {
      if (isSpellShortcutTarget(event.target)) updateModifiers(event);
      keyboardHandler.current(event);
    };
    const onBlur = () => updateModifiers();
    window.addEventListener('keydown', onPress);
    window.addEventListener('keyup', updateModifiers);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onPress);
      window.removeEventListener('keyup', updateModifiers);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  const assetDrop = useFileDrop(uploadProjectAssets, isUploadingAsset);

  return (
    <>
      {assetAttempts.feedback && (
        <div className="asset-feedback-toast">
          <button className="asset-feedback-dismiss btn btn-icon btn-sm" aria-label="Dismiss asset message" onClick={assetAttempts.clear}><X size={16} /></button>
          <ImportFeedback feedback={assetAttempts.feedback} />
        </div>
      )}
      <div className={`gm-shell${isInspectorHidden ? ' inspector-hidden' : ''}`} data-motion={motion.mode} style={sidebarStyle} ref={shellRef} inert={isSettingsOpen || splashOpen || handoutsOpen || importing}>
        <ProjectSidebar
          name={projects.find((project) => project.id === openProjectId)?.name}
          boards={state.boards}
          boardId={board.id}
          startingBoardId={playerMove.hasPlayers ? null : state.playerBoardId}
          confirmedBoardId={playerMove.confirmedBoardId}
          collapsed={isSidebarCollapsed}
          onToggle={toggleSidebar}
          onHome={leaveProject}
          onLibrary={openTokenLibrary}
          spellLibraryOpen={isSpellLibraryOpen}
          onSpellLibrary={(event) => openSpellLibrary(event.currentTarget)}
          onShortcuts={() => setIsShortcutsOpen(true)}
          onOpenSettings={(event) => {
            settingsOpenerRef.current = event.currentTarget;
            setIsSettingsOpen(true);
          }}
          addOptions={[
            ['5 ft Square Board', () => addBoard('square-5ft')],
            ['50 ft Hex Board', () => addBoard('hex-50ft')],
            ['Import Dungeon Scrawl (.ds)', () => setMapImportKind('dungeon-scrawl')],
            ['Import Inkarnate (.ink)', () => setMapImportKind('inkarnate')],
            ['Import from 5e.tools', () => setIsFiveEToolsMapImportOpen(true)],
          ]}
          onSelect={selectBoard}
          onSettings={openBoardSettings}
          onDuplicate={duplicateBoard}
          onDelete={requestDeleteBoard}
          onPublish={playerMove.movePlayers}
          canPublish={!playerMove.busy}
        />
        <Topbar
          stage={state.tvStage.mode}
          onStage={showStage}
          onSplash={() => setSplashOpen(true)}
          onHandout={() => setHandoutsOpen(true)}
          {...roundControls}
          revealBoardNavigation={revealBoardNavigation}
          action={playerMove.action}
          moveNotice={playerMove.notice}
          onDismissMoveNotice={playerMove.dismissNotice}
          onPublishBoard={() => playerMove.movePlayers(board.id)}
          moveBusy={playerMove.busy}
          inspectorHidden={isInspectorHidden}
          onToggleInspector={toggleInspector}
          onUndo={undo}
          onRedo={redo}
          canUndo={canUndo}
          canRedo={canRedo}
        />
      <section className="workspace">
        <LayerSwitcher activeLayer={activeLayer} onLayerChange={switchActiveLayer} />
        <div className="map-viewport">
          <div className="spell-effect-notice" role="status">{effectNotice && <span key={effectNotice.id}>{effectNotice.message}</span>}</div>
          {layerNotice && <div className="layer-notice" role="status">{layerNotice}</div>}
          <BoardCanvas viewportRef={viewportRef}
            spellNotices={<EndedSpellNotices key={JSON.stringify([openProjectId, board.id])} board={board}
              dispels={spellDispelNotices.filter((notice) => notice.projectId === openProjectId && notice.boardId === board.id)}
              onRemove={removeEndedEffects}>
              {importNotice?.boardId === board.id && <InitiativeNotice key={importNotice.id} summary={importNotice.summary} onDismiss={dismissImport} />}
              <ConcentrationChecks board={board} checks={checks} onDismiss={dismissCheck} onEnd={endConcentration} />
            </EndedSpellNotices>}
            onPickToken={picking ? (id) => {
              if (!order.some(({ tokenId }) => tokenId === id)) updateBoard((current) => addCombatants(current, [id]));
            } : null}
            spellMotion={motion}
            selectedEffect={selectedEffect}
            onPatchEffect={patchEffect}
            onRotateEffect={rotateEffect}
            onPinEffect={(id) => editEffect(id, 'pinned', !selectedEffect?.pinned)}
            board={board}
            view="dm"
            tool={tool === 'spell' && !placement ? 'select' : tool}
            toolbar={<ToolGrid value={placement ? 'spell' : tool === 'spell' ? 'select' : tool} onChange={activateTool}
              onShortcuts={() => setIsShortcutsOpen(true)}
              spellPicker={pickerMode && <SpellPicker key={recentSpellKey} mode={pickerMode} recent={recentSpells}
                onPick={armSpell} onOpenSearch={openSpellSearch} onOpenLibrary={openSpellLibrary} onDismiss={dismissSpellPicker} onClose={closeSpellPicker} />} />}
            spellPlacement={placement && {
              controller: spellController, placement, onReadout: spellReadout.update, onCommit: commitPlacement,
            }}
            spellTray={placement && <SpellPlacementTray placement={placement} hex={isHexBoard(board)}
              readout={spellReadout} onCancel={cancelPlacement} />}
            toolOptions={['draw', 'shape', 'square', 'circle', 'cone', 'light', 'wall', 'door'].includes(tool) && (
              <div className="map-tool-options">
                <div className="tool-popout" role="group" aria-label={`${tool} options`}>
                  {['draw', 'shape', 'square', 'circle', 'cone'].includes(tool) && (
                    <>
                      <button type="button" className="btn btn-icon" aria-pressed={tool === 'draw'} title="Freehand" aria-label="Freehand" onClick={() => activateTool('draw')}><Brush size={18} /></button>
                      <button type="button" className="btn btn-icon" aria-pressed={tool === 'shape'} title="Rectangle" aria-label="Rectangle" onClick={() => activateTool('shape')}><Square size={18} /></button>
                      <button type="button" className="btn btn-icon" aria-pressed={tool === 'circle'} title="Circle" aria-label="Circle" onClick={() => activateTool('circle')}><Circle size={18} /></button>
                      <button type="button" className="btn btn-icon" aria-pressed={tool === 'cone'} title="Cone" aria-label="Cone" onClick={() => activateTool('cone')}><Triangle size={18} /></button>
                      <input aria-label="Stroke color" type="color" value={drawColor} onChange={(event) => setDrawColor(event.target.value)} />
                    </>
                  )}
                  {['light', 'wall', 'door'].includes(tool) && (
                    <>
                      <button type="button" className="btn btn-secondary btn-sm" aria-pressed={tool === 'wall'} onClick={() => activateTool('wall')}>Wall</button>
                      <button type="button" className="btn btn-secondary btn-sm" aria-pressed={tool === 'door'} onClick={() => activateTool('door')}>Door</button>
                      <button type="button" className="btn btn-secondary btn-sm" aria-pressed={tool === 'light'} onClick={() => activateTool('light')}>Reveal / Hide</button>
                    </>
                  )}
                </div>
                {['light', 'wall', 'door'].includes(tool) && (
                  <div className="lighting-tool-options" role="group" aria-label="Lighting settings">
                    <label className="check-row compact-check" title="Darken the player board and reveal only lit areas">
                      <input className="toggle" type="checkbox" checked={Boolean(board.lighting?.enabled)} onChange={(event) => toggleLighting(event.target.checked)} />
                      Enable lighting
                    </label>
                    <label className="check-row compact-check" title="Snap lighting wall endpoints to grid cells">
                      <input className="checkbox" type="checkbox" checked={Boolean(board.lighting?.snapWallsToGrid)} onChange={(event) => updateLighting({ snapWallsToGrid: event.target.checked })} />
                      Snap to grid
                    </label>
                  </div>
                )}
              </div>
            )}
            onToolChange={activateTool}
            selected={selected}
            setSelected={selectTarget}
            activeLayer={activeLayer}
            drawLayer={drawLayer}
            drawColor={drawColor}
            onRequestNewToken={requestNewToken}
            onRequestLibraryToken={requestLibraryToken}
            onMoveToken={moveToken}
            onMoveSelection={moveSelection}
            vehicleImageAdjustTokenId={vehicleImageAdjustTokenId}
            onAdjustVehicleImage={updateVehicleImage}
            onAddDoor={addDoor}
            onMoveDoor={moveDoor}
            onMoveDrawing={(id, dx, dy) => updateDrawing(id, offsetDrawing(board.drawings.find((drawing) => drawing.id === id), dx, dy))}
            onAddDrawing={addDrawing}
            onMoveBackground={updateBackground}
            onAddLightReveal={addLightReveal}
            onAddLightWall={addLightWall}
            onMoveLightWall={moveLightWall}
            onRemoveLightReveal={removeLightReveal}
            onLiveMeasurement={updateLiveMeasurement}
            onSelectMultiple={selectMultiple}
            onToggleDoor={toggleDoor}
            onSetDead={(token, dead) => updateToken(token.id, manualDeath(token, dead))}
            onDeleteSelection={deleteSelection}
            onDuplicateSelection={duplicateSelection}
            onChangeSelectionLayer={changeSelectionLayer}
          />
        </div>
      </section>

      <aside className="sidebar" aria-label="Board inspector" hidden={isInspectorHidden}>
        <button
          className="sidebar-resize-handle"
          type="button"
          aria-label="Resize right sidebar"
          title="Resize sidebar"
          onPointerDown={startSidebarResize}
          onKeyDown={(event) => {
            if (!['ArrowLeft', 'ArrowRight', 'Home'].includes(event.key)) return;
            event.preventDefault();
            const maxWidth = Math.min(620, Math.floor(window.innerWidth * 0.42) - 30);
            const nextWidth = event.key === 'Home' ? Math.min(380, maxWidth) : Math.max(300, Math.min(maxWidth, sidebarWidth + (event.key === 'ArrowLeft' ? 20 : -20)));
            setSidebarWidth(nextWidth);
            window.localStorage.setItem('tableforge-dm-sidebar-width', String(nextWidth));
          }}
        />
        <div className="sidebar-tabs" role="tablist" aria-label="Dungeon master controls">
          {sidebarTabs.map(([id, label], index) => (
            <button
              key={id}
              id={`inspector-tab-${id}`}
              type="button"
              className="tab"
              role="tab"
              aria-label={id === 'combat' ? label : undefined}
              title={id === 'combat' ? 'Combat (C)' : undefined}
              aria-selected={activeSidebarTab === id}
              aria-controls={`inspector-panel-${id}`}
              tabIndex={activeSidebarTab === id ? 0 : -1}
              onClick={() => setActiveSidebarTab(id)}
              onKeyDown={(event) => {
                const last = sidebarTabs.length - 1;
                const targets = { ArrowRight: (index + 1) % sidebarTabs.length, ArrowLeft: (index + last) % sidebarTabs.length, Home: 0, End: last };
                if (!Object.hasOwn(targets, event.key)) return;
                event.preventDefault();
                event.stopPropagation();
                const next = targets[event.key];
                setActiveSidebarTab(sidebarTabs[next][0]);
                event.currentTarget.parentElement.children[next].focus();
              }}
            >
              {id === 'combat' ? <>
                <Swords size={16} /><span className="combat-tab-label">Combat</span>
                {active && <span className="combat-dot" />}
              </> : label}
            </button>
          ))}
        </div>

        <div className="inspector-scroll">
          {activeSidebarTab === 'combat' && <CombatTracker key={board.id} {...roundControls}
            mode={motion.mode} selected={selected} onSelect={selectTarget} updateBoard={updateBoard}
            onImport={() => { setPickBoard(null); setImportBoard(board.id); }} onPlace={placeRow}
            picking={picking} onPick={() => { activateTool('select'); setPickBoard(board.id); }}
            onDone={() => setPickBoard(null)} />}
          {sidebarTabs.filter(([id]) => id !== activeSidebarTab).map(([id]) => (
            <div key={id} id={`inspector-panel-${id}`} role="tabpanel" aria-labelledby={`inspector-tab-${id}`} hidden />
          ))}
          {activeSidebarTab === 'library' && (
            <div id="inspector-panel-library" role="tabpanel" aria-labelledby="inspector-tab-library">
              <Panel title="Asset manager" collapsible icon={<Upload size={16} />}>
                <label>
                  Upload as
                  <select value={assetCategory} onChange={(event) => setAssetCategory(event.target.value)}>
                    <option value="token">Token</option>
                    <option value="map">Map</option>
                    <option value="music">Background music</option>
                    <option value="image">Image</option>
                    <option value="video">Video</option>
                    <option value="audio">Audio</option>
                  </select>
                </label>
                <label
                  className="asset-dropzone dropzone"
                  {...assetDrop}
                >
                  <Upload size={18} />
                  <span>{isUploadingAsset ? 'Uploading...' : 'Choose files or drop them here'}</span>
                  <input type="file" multiple accept=".png,.jpg,.jpeg,.webp,.mp4,.webm,.mov,.mp3,.wav,image/png,image/jpeg,image/webp,video/mp4,video/webm,video/quicktime,audio/mpeg,audio/wav" disabled={isUploadingAsset} onChange={(event) => { const files = Array.from(event.target.files || []); event.target.value = ''; uploadProjectAssets(files); }} />
                </label>
                <>
                  {libraryAssets.map((asset) => (
                    <div className="project-asset-card" key={asset.id}>
                      <div className="project-asset-preview">
                        {asset.type === 'image' && <img decoding="async" loading="lazy" src={asset.thumbnail || asset.path} onError={(event) => { if (event.currentTarget.getAttribute('src') !== asset.path) event.currentTarget.src = asset.path; }} alt="" />}
                        {asset.type === 'video' && <Film size={16} />}
                        {asset.type === 'audio' && <Music size={16} />}
                      </div>
                      <div className="inspector-asset-name">
                        <strong title={asset.name}>{asset.name}</strong>
                        <small>{asset.category === 'music' ? 'Background music' : asset.category || asset.type}</small>
                      </div>
                      {(asset.type === 'image' || asset.type === 'video') && (
                        <div className="project-asset-actions">
                          {asset.type === 'image' && <button className="btn btn-secondary btn-sm" title="Use this image for new tokens" onClick={() => useAssetForTokenDraft(asset)}>Token</button>}
                          <button className="btn btn-secondary btn-sm" title={`Use this ${asset.type} as the active board background`} onClick={() => useAssetAsMap(asset)}>Map</button>
                        </div>
                      )}
                    </div>
                  ))}
                  {!libraryAssets.length && <p className="empty-note">No project assets uploaded yet.</p>}
                </>
              </Panel>

              <Panel title="Import map" collapsible defaultOpen={false} summary="Dungeon Scrawl · Inkarnate · 5e.tools" icon={<Grid2X2 size={16} />}>
                <button className="command btn btn-secondary" onClick={() => setMapImportKind('dungeon-scrawl')}><Upload size={16} /> Import Dungeon Scrawl (.ds)</button>
                <button className="command btn btn-secondary" onClick={() => setMapImportKind('inkarnate')}><Upload size={16} /> Import Inkarnate (.ink)</button>
                <button className="command btn btn-secondary" onClick={() => setIsFiveEToolsMapImportOpen(true)}><Upload size={16} /> Import from 5e.tools</button>
              </Panel>
            </div>
          )}

          {boardSetupOpen && (
            <div id="inspector-panel-settings" className="board-setup" role="tabpanel" aria-labelledby="inspector-tab-settings">
              <Panel title="Board settings" collapsible icon={<Grid2X2 size={16} />}>
                <label>
                  Name
                  <input value={board.name} onChange={(event) => updateBoard({ name: event.target.value })} />
                </label>
                <label>
                  Grid
                  <select value={board.grid?.mode || 'square-5ft'} onChange={(event) => updateBoard({ grid: { ...board.grid, mode: event.target.value } })}>
                    <option value="square-5ft">Standard 5 ft square grid</option>
                    <option value="hex-50ft">50 ft hex grid</option>
                  </select>
                </label>
                <div className="split">
                  <label>
                    Cells wide
                    <ClampedNumberInput min={4} max={200} value={board.columns} onCommit={(value) => updateBoard({ columns: value })} />
                  </label>
                  <label>
                    Cells high
                    <ClampedNumberInput min={4} max={200} value={board.rows} onCommit={(value) => updateBoard({ rows: value })} />
                  </label>
                </div>
                <label>
                  Cell pixels
                  <Slider min="24" max="72" value={board.tileSize} onChange={(event) => updateBoard({ tileSize: Number(event.target.value) })} />
                </label>
              </Panel>

              <Panel title="Spell templates" collapsible icon={<WandSparkles size={16} />}>
                <label>Diagonals
                  <select value={normalizeSpellTemplates(board.spellTemplates).metric}
                    onChange={(event) => updateBoard({ spellTemplates: { ...normalizeSpellTemplates(board.spellTemplates), metric: event.target.value } })}>
                    <option value="euclid">Euclidean</option>
                    <option value="555">5-5-5</option>
                    <option value="5105">5-10-5</option>
                  </select>
                </label>
                <label>Squares count when
                  <select value={normalizeSpellTemplates(board.spellTemplates).rule}
                    onChange={(event) => updateBoard({ spellTemplates: { ...normalizeSpellTemplates(board.spellTemplates), rule: event.target.value } })}>
                    <option value="center">Centre inside</option>
                    <option value="touch">Any overlap</option>
                  </select>
                </label>
              </Panel>

              <Panel title="Background layer" collapsible icon={<Image size={16} />}>
                <div className="inspector-button-row">
                  <label className="inspector-file-button btn btn-secondary btn-sm">
                    <Image size={16} />
                    {isUploadingAsset ? 'Uploading background...' : 'Background media'}
                    <input type="file" accept="image/*,video/mp4,video/webm,video/quicktime" onChange={(event) => uploadAssetForUse(event, 'map', useAssetAsMap)} />
                  </label>
                  {backgroundAssets.length > 0 && (
                    <button ref={backgroundPickerToggleRef} type="button" className="btn btn-secondary btn-sm" aria-expanded={isBackgroundPickerOpen} aria-controls="background-asset-picker" onClick={() => setIsBackgroundPickerOpen(!isBackgroundPickerOpen)}
                      onKeyDown={(event) => { if (event.key === 'Escape' && isBackgroundPickerOpen) { event.preventDefault(); closeBackgroundPicker(true); } }}>
                      <FolderOpen size={14} /> Choose from Project Assets
                    </button>
                  )}
                </div>
                {isBackgroundPickerOpen && backgroundAssets.length > 0 && (
                  <ul ref={backgroundPickerRef} id="background-asset-picker" className="background-picker" aria-label="Project backgrounds" onKeyDown={(event) => {
                    if (event.key !== 'Escape') return;
                    event.preventDefault();
                    closeBackgroundPicker(true);
                  }}>
                    {backgroundAssets.map((asset) => (
                      <li key={asset.id}>
                        <button type="button" className="background-picker-option" aria-pressed={asset.path === board.background.src} title={`Use ${asset.name} as the active board background`} onClick={() => { useAssetAsMap(asset); closeBackgroundPicker(true); }}>
                          <span className="background-thumb">
                            {asset.type === 'video' ? <video src={asset.path} muted playsInline preload="metadata" /> : <img decoding="async" loading="lazy" src={asset.thumbnail || asset.path} onError={(event) => { if (event.currentTarget.getAttribute('src') !== asset.path) event.currentTarget.src = asset.path; }} alt="" />}
                          </span>
                          <span className="inspector-asset-name">
                            <strong>{asset.name}</strong>
                            <small>{asset.type === 'video' ? 'Video' : 'Image'}</small>
                          </span>
                          {asset.path === board.background.src && <Check size={16} aria-hidden="true" className="background-picker-check" />}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {board.background.src && (
                  <div className="inspector-background-asset">
                    <span className="background-thumb">
                      {board.background.type === 'video' ? <Film size={16} /> : (
                        <img src={backgroundAsset?.thumbnail || board.background.src} alt="" loading="lazy" />
                      )}
                    </span>
                    <div className="inspector-asset-name">
                      <strong title={backgroundName}>{backgroundName}</strong>
                      <small>{board.background.type === 'video' ? 'Video' : 'Image'}</small>
                    </div>
                  </div>
                )}
                {board.background.type === 'video' && (
                  <label className="check-row" title="Mute or unmute the looping video background">
                    <input className="checkbox" type="checkbox" checked={board.background.muted !== false} onChange={(event) => updateBackground({ muted: event.target.checked })} />
                    {board.background.muted === false ? <Volume2 size={15} /> : <VolumeX size={15} />}
                    Mute background video
                  </label>
                )}
                <label className="check-row" title="Keep the background image stretched to the board's full width and height">
                  <input className="checkbox" type="checkbox" checked={Boolean(board.background.fitToBoard)} onChange={(event) => toggleBackgroundFit(event.target.checked)} />
                  Fit background to board
                </label>
                <div className="split">
                  <label>
                    Scale
                    <DecimalInput step="0.05" min="0.1" max="5" value={board.background.scale} onValueChange={(scale) => updateBackground({ scale })} disabled={Boolean(board.background.fitToBoard)} />
                  </label>
                  <label>
                    Opacity
                    <DecimalInput step="0.05" min="0" max="1" value={board.background.opacity} onValueChange={(opacity) => updateBackground({ opacity })} />
                  </label>
                </div>
                <div className="split">
                  <label>
                    X offset
                    <span className="field">
                      <input type="number" value={Math.round(board.background.x)} onChange={(event) => updateBackground({ x: Number(event.target.value) })} disabled={Boolean(board.background.fitToBoard)} />
                      <span className="field-unit" aria-hidden="true">px</span>
                    </span>
                  </label>
                  <label>
                    Y offset
                    <span className="field">
                      <input type="number" value={Math.round(board.background.y)} onChange={(event) => updateBackground({ y: Number(event.target.value) })} disabled={Boolean(board.background.fitToBoard)} />
                      <span className="field-unit" aria-hidden="true">px</span>
                    </span>
                  </label>
                </div>
                {board.background.fitToBoard && <p className="empty-note">Turn off Fit to set scale and offsets.</p>}
              </Panel>

              <Panel title="Grid appearance" icon={<Grid2X2 size={16} />} collapsible defaultOpen={false}
                summary={`${grid.visibleToDm ? (grid.visibleToPlayers ? 'DM and player view' : 'DM view') : (grid.visibleToPlayers ? 'Player view' : 'Hidden')} · ${grid.thickness} px`}>
                <GridSettings grid={board.grid} onChange={(grid) => updateBoard({ grid })} />
              </Panel>

              <Panel title="Lighting" collapsible defaultOpen={false} summary={board.lighting?.enabled ? `On · ${ambient.label.toLowerCase()}` : 'Off'} icon={<EyeOff size={16} />}>
                <label className="check-row" title="Darken the player board and reveal only lit areas">
                  <input className="toggle" type="checkbox" checked={Boolean(board.lighting?.enabled)} onChange={(event) => toggleLighting(event.target.checked)} />
                  Enable board lighting
                </label>
                <WorldLightingFields lighting={board.lighting} onChange={updateLighting} />
                <label title="How dark areas the party can't see are drawn; dim light is shaded about half as much">
                  Darkness shade
                  <Slider min="0.35" max="1" step="0.01" value={board.lighting?.darkness ?? defaultLighting.darkness} onChange={(event) => updateLighting({ darkness: Number(event.target.value) })} />
                </label>
                <label className="check-row" title="When disabled, wall endpoints can be placed anywhere on the map">
                  <input className="checkbox" type="checkbox" checked={Boolean(board.lighting?.snapWallsToGrid)} onChange={(event) => updateLighting({ snapWallsToGrid: event.target.checked })} />
                  Snap lighting walls to grid
                </label>
                <div className="inspector-button-row">
                  <button type="button" className="btn btn-secondary btn-sm" title="Remove all manually revealed lighting areas" onClick={clearLightReveals}><Eraser size={14} /> Clear reveal areas</button>
                  <button type="button" className="btn btn-secondary btn-sm" title="Remove all lighting walls from this board" onClick={clearLightWalls}><Eraser size={14} /> Clear light walls</button>
                </div>
              </Panel>

              <Panel title="Light sources" collapsible defaultOpen={false}
                summary={lights.length === 1 && lights[0].name ? `1 ${lights[0].name.toLowerCase()}` : lights.length > 0 ? `${lights.length} sources` : undefined} icon={<Lightbulb size={16} />}>
                <LightSourcesFields board={board} onChange={updateLighting} />
              </Panel>

              {selectedWall && (
                <Panel title="Selected Wall" icon={<EyeOff size={16} />}>
                  <div className="inspector-actions">
                    <button className="command btn" title="Duplicate the selected light-blocking wall" onClick={() => duplicateSelection()}><Copy size={16} /> Duplicate</button>
                    <button className="command btn btn-danger" title="Delete the selected light-blocking wall" onClick={() => deleteSelection()}><Trash2 size={16} /> Delete</button>
                  </div>
                </Panel>
              )}

              {selectedDoor && (
                <Panel title="Selected Door" icon={<MousePointer2 size={16} />}>
                  <div className="split">
                    <label>
                      X center
                      <input type="number" step="0.5" value={selectedDoor.position.x} onChange={(event) => moveDoorToPosition(selectedDoor, { x: Number(event.target.value), y: selectedDoor.position.y })} />
                    </label>
                    <label>
                      Y center
                      <input type="number" step="0.5" value={selectedDoor.position.y} onChange={(event) => moveDoorToPosition(selectedDoor, { x: selectedDoor.position.x, y: Number(event.target.value) })} />
                    </label>
                  </div>
                  <label>
                    Door state
                    <select value={selectedDoor.state} onChange={(event) => updateDoor(selectedDoor.id, { state: event.target.value })}>
                      <option value="closed">Closed</option>
                      <option value="open">Open</option>
                      <option value="locked">Locked</option>
                    </select>
                  </label>
                  <label className="check-row">
                    <input className="checkbox" type="checkbox" checked={selectedDoor.state === 'locked' || selectedDoor.isLocked} onChange={(event) => updateDoor(selectedDoor.id, { isLocked: event.target.checked })} />
                    Locked
                  </label>
                  <div className="inspector-actions">
                    <button className="command btn" title="Duplicate the selected door" onClick={() => duplicateSelection()}><Copy size={16} /> Duplicate</button>
                    <button className="command btn btn-danger" title="Delete the selected door" onClick={() => deleteSelection()}><Trash2 size={16} /> Delete</button>
                  </div>
                </Panel>
              )}
              <Panel title="Clipboard" collapsible defaultOpen={false} icon={<Clipboard size={16} />}>
                <div className="inspector-actions">
                  <button className="command btn btn-secondary" title="Copy the selected token or drawing" onClick={copySelection} disabled={!selected}><Copy size={16} /> Copy</button>
                  <button className="command btn btn-secondary" title="Paste the copied token or drawing" onClick={pasteSelection} disabled={!clipboard}><Clipboard size={16} /> Paste</button>
                </div>
              </Panel>
            </div>
          )}

          {activeSidebarTab === 'journal' && placement && (
            <div id="inspector-panel-journal" role="tabpanel" aria-labelledby="inspector-tab-journal">
              <SpellPlacementInspector key={placement.armId} placement={placement} board={board}
                recent={recentSpells} readout={spellReadout} onChange={changePlacement} onPick={armSpell} />
            </div>
          )}
          {activeSidebarTab === 'journal' && !placement && selectedEffect && (
            <div id="inspector-panel-journal" role="tabpanel" aria-labelledby="inspector-tab-journal">
              <SpellEffectInspector board={board} projectId={openProjectId} effect={selectedEffect} onEdit={editEffect}
                onChangeSpell={(id, spellId, variant) => patchEffect(id, (effect, active) => changePlacedSpell(effect, active, spellId, variant))}
                onSelect={(id) => selectTarget({ type: 'effect', id })}
                onDuplicate={() => duplicateSelection()} onNextRound={() => changeRound('next')} />
            </div>
          )}
          {activeSidebarTab === 'journal' && !placement && !selectedEffect && (
            <div id="inspector-panel-journal" role="tabpanel" aria-labelledby="inspector-tab-journal">
              {selectedToken && (
                <section className="inspector-section inspector-token" aria-label="Selected token">
                  <header className="inspector-token-header">
                    <TokenAvatar label={selectedToken.label} color={selectedTokenColor}
                      image={selectedToken.thumbnail || selectedToken.image || selectedToken.vehicle?.backgroundImage}
                      layer={selectedToken.layer} hidden={!selectedToken.visible} />
                    <div>
                      <h2>{selectedToken.label || 'Unnamed token'}</h2>
                      <p>Selected token · {layerLabel(selectedToken.layer)} layer</p>
                    </div>
                    <button type="button" className="btn btn-icon btn-sm" aria-label="Duplicate token" title="Duplicate token (Ctrl+D)" onClick={() => duplicateSelection()}><Copy size={16} /></button>
                  </header>
                  <label>
                    Label
                    <input value={selectedToken.label ?? ''} onChange={(event) => updateToken(selectedToken.id, { label: event.target.value })} />
                  </label>
                  <div className="split">
                    <label>
                      Color
                      <span className="field inspector-color">
                        <input type="color" value={selectedTokenColor} onChange={(event) => updateToken(selectedToken.id, { color: event.target.value })} />
                        <span aria-hidden="true">{selectedTokenColor.toUpperCase()}</span>
                      </span>
                    </label>
                    <label>
                      Size
                      <span className="field">
                        <input type="number" min="1" max="6" value={selectedToken.tokenKind === 'hex50' ? 1 : Number(selectedToken.size) || 1} onChange={(event) => updateToken(selectedToken.id, { size: Number(event.target.value) })} disabled={selectedToken.tokenKind === 'vehicle' || selectedToken.tokenKind === 'hex50'} />
                        <span className="field-unit" aria-hidden="true">cells</span>
                      </span>
                    </label>
                  </div>
                  <TokenCombatFields key={selectedToken.id} board={board} token={selectedToken} shortcutRef={hpShortcut}
                    onUpdate={(patch) => updateToken(selectedToken.id, patch)} onDamage={checkConcentration} onEnd={endConcentration} />
                  <TokenLightingFields board={board} token={selectedToken} onUpdate={(patch) => updateToken(selectedToken.id, patch)} />
                  {selectedToken.tokenKind === 'hex50' && <p className="empty-note">50 ft hex token · occupies one hex cell</p>}
                  {selectedToken.tokenKind === 'vehicle' && (
                    <div className="vehicle-editor">
                      <div className="split">
                        <label>
                          Grid width
                          <input type="number" min="1" max="30" value={selectedToken.vehicle?.width || 1} onChange={(event) => updateToken(selectedToken.id, { vehicle: { ...(selectedToken.vehicle || {}), width: Number(event.target.value) } })} />
                        </label>
                        <label>
                          Grid height
                          <input type="number" min="1" max="30" value={selectedToken.vehicle?.height || 1} onChange={(event) => updateToken(selectedToken.id, { vehicle: { ...(selectedToken.vehicle || {}), height: Number(event.target.value) } })} />
                        </label>
                      </div>
                      <button className="command btn btn-secondary" title="Rotate this vehicle token 90 degrees" onClick={() => updateToken(selectedToken.id, { vehicle: { ...(selectedToken.vehicle || {}), rotation: (((selectedToken.vehicle?.rotation || 0) + 90) % 360) } })}>
                        <RotateCw size={16} /> Rotate {selectedToken.vehicle?.rotation || 0} degrees
                      </button>
                      <label>
                        Image scale
                        <Slider min="0.25" max="4" step="0.05" value={selectedToken.vehicle?.imageScale || 1} onChange={(event) => updateVehicleImage(selectedToken.id, { imageScale: Number(event.target.value) })} />
                      </label>
                      <label>
                        Scale value
                        <input type="number" min="0.25" max="4" step="0.05" value={selectedToken.vehicle?.imageScale || 1} onChange={(event) => updateVehicleImage(selectedToken.id, { imageScale: Number(event.target.value) })} />
                      </label>
                      <div className="inspector-actions">
                        <button className="command btn btn-secondary" aria-pressed={vehicleImageAdjustTokenId === selectedToken.id} title="Drag this vehicle on the board to reposition its image" onClick={() => setVehicleImageAdjustTokenId((id) => id === selectedToken.id ? null : selectedToken.id)}>
                          <MousePointer2 size={16} /> {vehicleImageAdjustTokenId === selectedToken.id ? 'Done adjusting' : 'Adjust image'}
                        </button>
                        <button className="command btn btn-secondary" title="Reset this vehicle image position and scale" onClick={() => updateVehicleImage(selectedToken.id, { imageOffsetX: 0, imageOffsetY: 0, imageScale: 1 })}>
                          Reset image
                        </button>
                      </div>
                    </div>
                  )}
                  <label className="inspector-file-button btn btn-secondary btn-sm">
                    <Image size={16} />
                    {isUploadingAsset ? 'Uploading image...' : selectedToken.tokenKind === 'vehicle' ? 'Vehicle background' : selectedToken.tokenKind === 'hex50' ? '50 ft token image' : 'Token image'}
                    <input type="file" accept="image/*" onChange={(event) => uploadAssetForUse(event, 'token', useAssetForSelectedToken)} />
                  </label>
                  {imageAssets.length > 0 && (
                    <details className="asset-picker">
                      <summary>Pick image from project assets</summary>
                      <ImagePickerGrid images={imageAssets} title={(asset) => `Use ${asset.name} for this token`} onPick={useAssetForSelectedToken} />
                    </details>
                  )}
                </section>
              )}

              <section className="inspector-item-list">
                <h2>
                  <button type="button" aria-expanded={tokensExpanded} aria-controls="inspector-token-list" onClick={() => setTokensExpanded(!tokensExpanded)}>
                    Tokens on this board <span>{board.tokens.length}</span>
                  </button>
                </h2>
                <div id="inspector-token-list" hidden={!tokensExpanded}>
                  {tokensExpanded && board.tokens.map((token) => (
                    <InspectorItemRow key={token.id} id={token.id} type="token" name={token.label} color={token.color}
                      layer={token.layer} visible={Boolean(token.visible)} selected={selectedToken?.id === token.id} onAction={onRowAction} />
                  ))}
                </div>
              </section>

              <section className="inspector-item-list">
                <h2>
                  <button type="button" aria-expanded={drawingsExpanded} aria-controls="inspector-drawing-list" onClick={() => setDrawingsExpanded(!drawingsExpanded)}>
                    Drawings <span>{board.drawings.length}</span>
                  </button>
                </h2>
                <div id="inspector-drawing-list" hidden={!drawingsExpanded}>
                  {drawingsExpanded && board.drawings.map((drawing, index) => (
                    <InspectorItemRow key={drawing.id} id={drawing.id} type="drawing" color={drawing.color}
                      name={`${drawing.type === 'measurement' ? 'Measurement' : drawing.type === 'path' ? 'Freehand' : drawing.shape || 'Shape'} ${index + 1}`}
                      layer={drawing.layer} visible={drawing.visible !== false} selected={selectedDrawing?.id === drawing.id} onAction={onRowAction} />
                  ))}
                </div>
              </section>

              {tokenGridError && <p className="form-error inspector-message">{tokenGridError}</p>}
              <Panel title="Add tokens" collapsible defaultOpen={false} icon={<Plus size={16} />}>
                <p className="empty-note">Use the Place Token tool (T) and click a cell — you'll be asked to create a new token or pick one from the library.</p>
              </Panel>

              <Panel title="Token library" collapsible icon={<Library size={16} />}>
                <button className="command btn btn-secondary" title="Open the project-wide token library" onClick={openTokenLibrary}>
                  <Library size={16} /> Open token library ({tokenLibrary.length})
                </button>
              </Panel>

              <Panel title="Drawing" collapsible defaultOpen={!selectedToken || Boolean(selectedDrawing)} revealKey={selectedDrawing?.id} icon={<Brush size={16} />}>
                <div className="split">
                  <label>
                    Color
                    <input type="color" value={drawColor} onChange={(event) => setDrawColor(event.target.value)} />
                  </label>
                  <label>
                    Layer
                    <select value={drawLayer} onChange={(event) => setDrawLayer(event.target.value)}>
                      <option value="player">Player</option>
                      <option value="dm">DM</option>
                    </select>
                  </label>
                </div>
                {selectedDrawing && (
                  <div className="selection-editor">
                    <strong>Selected drawing</strong>
                    <div className="split">
                      <label>
                        Color
                        <input type="color" value={selectedDrawing.color} onChange={(event) => updateDrawing(selectedDrawing.id, { color: event.target.value })} />
                      </label>
                      <label>
                        Layer
                        <select value={selectedDrawing.layer} onChange={(event) => updateDrawing(selectedDrawing.id, { layer: event.target.value })}>
                          <option value="player">Player</option>
                          <option value="dm">DM</option>
                        </select>
                      </label>
                    </div>
                    <button className="command btn btn-secondary" onClick={() => updateDrawing(selectedDrawing.id, { visible: !selectedDrawing.visible })}>
                      {selectedDrawing.visible ? <Eye size={16} /> : <EyeOff size={16} />} {selectedDrawing.visible ? 'Hide drawing' : 'Reveal drawing'}
                    </button>
                  </div>
                )}
              </Panel>
            </div>
          )}

          {activeSidebarTab === 'soundboard' && (
            <div id="inspector-panel-soundboard" role="tabpanel" aria-labelledby="inspector-tab-soundboard">
              <Panel title="Soundboard" icon={<Music size={16} />}>
                {audioAssets.length > 0 ? (
                  <div className="soundboard-list">
                    {audioAssets.map((asset) => (
                      <div className="soundboard-track" key={asset.id}>
                        <strong title={asset.name}>{asset.name}</strong>
                        <audio controls src={asset.path} />
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="empty-note">Upload audio files from the Assets tab to build the soundboard.</p>
                )}
              </Panel>
            </div>
          )}
        </div>
        {activeSidebarTab === 'journal' && !placement && selectedEffect && (
          <SpellInspectorFooter onDuplicate={() => duplicateSelection()} onDelete={() => deleteSelection()} />
        )}
        {tokenFooter && (
          <footer className="inspector-footer">
            <button className="btn btn-secondary btn-danger" onClick={() => deleteSelection()}><Trash2 size={16} /> Delete</button>
          </footer>
        )}
      </aside>
      </div>

      {importing && <InitiativeImportDialog board={board} baseUrl={state.fiveEToolsBaseUrl}
        onClose={() => setImportBoard(null)} onImport={importInitiative} />}
      <Handouts key={openProjectId} projectId={openProjectId} open={handoutsOpen} onClose={() => setHandoutsOpen(false)}
        stage={state.tvStage} setState={setState} images={handouts} setAssets={setAssets} upload={uploadProjectAsset} />
      {splashOpen && <SplashDialog stage={state.tvStage} images={[...handouts, ...imageAssets]} textSize={settings.tvTextSize}
        upload={uploadProjectAsset} onClose={() => setSplashOpen(false)}
        onShow={(splash) => { showStage('splash', splash); setSplashOpen(false); }} />}
      {isSettingsOpen && (
        <SettingsDialog settings={settings} onChange={updateSettings} error={settingsError}
          onClose={() => setIsSettingsOpen(false)} returnFocusTo={settingsOpenerRef.current} updates={desktopUpdates} />
      )}
      {isShortcutsOpen && <KeyboardShortcutsDialog onClose={() => setIsShortcutsOpen(false)} />}

      {isSpellLibraryOpen && <SpellLibraryDialog effects={board.effects} motion={settings.spellMotion}
        opener={spellLibrary.opener} onClose={() => setSpellLibrary(null)}
        onPick={(item) => {
          setSpellLibrary(null);
          armSpell(item);
          // The shared dialog restores opener focus on unmount.
          requestAnimationFrame(focusSpellBoard);
        }} />}

      {libraryMode && (
        <TokenLibraryModal
          mode={libraryMode}
          opener={libraryMode === 'manage' ? libraryOpenerRef.current : undefined}
          board={board}
          tokenLibrary={tokenLibrary}
          selectedToken={selectedToken}
          onSaveSelectedToken={saveSelectedTokenToLibrary}
          fiveEToolsBaseUrl={state.fiveEToolsBaseUrl}
          onChangeFiveEToolsBaseUrl={updateFiveEToolsBaseUrl}
          imageAssets={imageAssets}
          isUploadingAsset={isUploadingAsset}
          onUploadImage={(event, onAssetReady) => uploadAssetForUse(event, 'token', onAssetReady)}
          onImportToken={(libraryToken) => importLibraryToken(libraryToken, libraryMode === 'pick' || libraryMode === 'create' ? pendingTokenCell : null)}
          onUpdateToken={updateLibraryToken}
          onDeleteToken={deleteLibraryToken}
          onAddLibraryToken={async (libraryToken, options) => {
            const result = await importBestiaryToken(libraryToken, options);
            setAssets(result.assets || []);
            return result;
          }}
          onClose={() => { setLibraryMode(null); setPendingTokenCell(null); }}
        />
      )}

      {isCreateTokenOpen && (
        <TokenCreateModal
          board={board}
          initialDraft={tokenDraft}
          imageAssets={imageAssets}
          isUploadingAsset={isUploadingAsset}
          onUploadImage={(event, onAssetReady) => uploadAssetForUse(event, 'token', onAssetReady)}
          onCancel={() => { setIsCreateTokenOpen(false); setPendingTokenCell(null); }}
          onCreate={handleCreateToken}
          onImportFromFiveETools={(draft) => {
            setTokenDraft(draft);
            setIsCreateTokenOpen(false);
            setLibraryMode('create');
          }}
        />
      )}

      {mapImportKind && (
        <MapImporter
          onImport={async (map, options) => {
            const result = await (mapImportKind === 'inkarnate' ? importInkarnate : importDungeonScrawl)(map, options);
            if (result.ok) {
              setAssets(result.assets);
              setSelected(null);
              setActiveSidebarTab('settings');
            }
            return result;
          }}
          onClose={() => setMapImportKind(false)}
        />
      )}

      {isFiveEToolsMapImportOpen && (
        <div className="dialog-scrim">
          <div className="dialog fiveetools-dialog" role="dialog" aria-modal="true" aria-label="Import from 5e.tools">
            <DialogHeader title="Import from 5e.tools" caption="Import one map or every selected DM and player map from a campaign book."
              closeLabel="Close map import" onClose={() => setIsFiveEToolsMapImportOpen(false)} />
            <div className="dialog-body">
              <FiveEToolsMapImporter
                baseUrl={state.fiveEToolsBaseUrl || 'https://5e.tools/'}
                onBaseUrlChange={updateFiveEToolsBaseUrl}
                onImportMaps={importFiveEToolsMapSelection}
              />
            </div>
          </div>
        </div>
      )}

      {boardDeleteTarget && (
        <Dialog label="Delete board" onClose={() => setBoardDeleteTarget(null)}>
          <header className="dialog-header"><div className="dialog-title"><h2>Delete Board</h2></div></header>
          <div className="dialog-body">
            <p>
              Delete '{boardDeleteTarget.name}'? This will remove the board, including its tokens, drawings, walls, lighting, and map configuration.
            </p>
            {boardDeleteError && <p className="form-error">{boardDeleteError}</p>}
          </div>
          <footer className="dialog-footer">
            <button type="button" className="btn btn-secondary" onClick={() => setBoardDeleteTarget(null)} autoFocus>Cancel</button>
            <button type="button" className="btn btn-danger-solid" onClick={confirmDeleteBoard}>
              Delete Board
            </button>
          </footer>
        </Dialog>
      )}

    </>
  );
}

function ClampedNumberInput({ value, min, max, onCommit }) {
  const [draft, setDraft] = useState(null);
  const commit = () => {
    if (draft === null) return;
    const parsed = Math.round(Number(draft));
    if (Number.isFinite(parsed) && draft !== '') {
      onCommit(Math.max(min, Math.min(max, parsed)));
    }
    setDraft(null);
  };
  return (
    <input
      type="number"
      min={min}
      max={max}
      value={draft ?? value}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => { if (event.key === 'Enter') event.target.blur(); }}
    />
  );
}

function mergeDoorPatch(door, patch) {
  const next = { ...door, ...patch };
  if (patch.state) {
    next.isLocked = patch.state === 'locked';
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'isLocked')) {
    next.isLocked = Boolean(patch.isLocked);
    if (next.isLocked) next.state = 'locked';
    else if (door.state === 'locked') next.state = 'closed';
  }
  return next;
}

function vehiclePassengerIds(tokens, vehicle, excludedIds = new Set()) {
  const footprint = tokenFootprint(vehicle);
  const bounds = { x: vehicle.x, y: vehicle.y, w: footprint.width, h: footprint.height };
  return tokens.reduce((ids, token) => {
    if (excludedIds.has(token.id) || token.tokenKind === 'vehicle') return ids;
    if (token.x >= bounds.x && token.x < bounds.x + bounds.w && token.y >= bounds.y && token.y < bounds.y + bounds.h) ids.add(token.id);
    return ids;
  }, new Set());
}

function isThumbnailAsset(asset) {
  return asset.category === 'token-thumbnail' || asset.category === 'map-thumbnail';
}
