import { PointerOverlay } from './PointerOverlay.jsx';
import { healthState } from '../lib/combat.js';
import { playerCombat } from '../lib/playerCombat.js';
import { TokenMarks, TurnStrip } from './PlayerCombat.jsx';
import { getTvSpellVisibility } from '../lib/spellOccluders.js';
import { aimPlacedEffect, casterAimsEffect, hitSpellEffects, moveSpellEffect, nextHitEffect } from '../lib/spellInspector.js';
import { SpellBoardStatus } from './SpellEffectInspector.jsx';
import { effectGeometry } from '../lib/spellEffects.js';
import { SpellEffectFloatBar, SpellSelectionOutline } from './SpellEffectSelection.jsx';
import { useSpellTimeline } from '../hooks/useSpellMotion.js';
import React, { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { SpellPlacementPreview } from './SpellPlacementPreview.jsx';
import { SpellEffectsLayer, SpellEffectLabels } from './SpellEffectsLayer.jsx';
import { Minus, Plus, Scan } from 'lucide-react';
import { shouldKeepStrokePoint, simplifyStroke, STROKE_SIMPLIFICATION_EPSILON } from '../lib/strokes';
import { tokenInitials, tokenInitialsTone } from '../lib/playerTokens';
import { getTokenDragPlacement } from '../lib/tokenDrag';
import { useDevicePixelRatio } from '../hooks/useDevicePixelRatio';
import { doorHiddenByDarkness, playerCanSeeDoor, doorWall, getLightingScene, isPartyViewer, lightingMaskRecipe } from '../lib/lighting5e';
import {
  boardPixelSize,
  cellCenterPixels,
  coneTemplate,
  feetBetween,
  hexPolygonPoints,
  hexCellMetrics,
  isPointInDrawing,
  isPointNearWall,
  isHexBoard,
  normalizeBackground,
  defaultGridAppearance,
  normalizeGrid,
  offsetEntity,
  offsetDrawing,
  revealBox,
  selectableBounds,
  shapeBox,
  shapeMeasurement,
  snapToTile,
  tokenCenter,
  tokenFootprint,
  tokenPixelBox,
  uid,
  wallEndpoints,
} from '../lib/board';

const hexTokenRingPoints = '50,0 93,25 93,75 50,100 7,75 7,25';

// How long zoom must stay still before GM stroke widths catch up with it.
const STROKE_ZOOM_SETTLE_MS = 200;

export function BoardCanvas({
  viewportRef,
  stage,
  playerBoardId,
  board,
  view,
  toolbar,
  toolOptions,
  tool,
  selected,
  setSelected,
  activeLayer = 'token',
  drawLayer = 'player',
  drawColor = '#36d399',
  onRequestNewToken,
  onRequestLibraryToken,
  onMoveToken,
  onMoveSelection,
  vehicleImageAdjustTokenId,
  onAdjustVehicleImage,
  onAddDoor,
  onMoveDoor,
  onAddDrawing,
  onMoveDrawing,
  onMoveBackground,
  onAddLightReveal,
  onAddLightWall,
  onMoveLightWall,
  onRemoveLightReveal,
  onLiveMeasurement,
  onSelectMultiple,
  onToggleDoor,
  onSetDead,
  onDeleteSelection,
  onDuplicateSelection,
  onChangeSelectionLayer,
  onToolChange,
  fitToViewport = false,
  playerRotation = 0,
  showNavigation = true,
  // Player screen only: whose tokens it sees from when the DM turns on
  // per-player vision ('' = the whole party).
  player = '',
  spellMotion,
  spellPlacement,
  spellTray,
  spellNotices,
  selectedEffect,
  onPatchEffect,
  onRotateEffect,
  onPinEffect,
  onPickToken,
}) {
  const [drag, setDrag] = useState(null);
  const [contextMenu, setContextMenu] = useState(null);
  const [tokenPrompt, setTokenPrompt] = useState(null);
  const [lockedDoorAlert, setLockedDoorAlert] = useState(null);
  const shellRef = useRef(null);
  const backgroundVideoRef = useRef(null);
  const boardRef = useRef(null);
  const pointer = useRef(null);
  const menuRef = useRef(null);
  const panGestureRef = useRef(null);
  const suppressContextMenuRef = useRef(false);
  const dragRef = useRef(null);
  const effectClickRef = useRef(null);
  const pointerFrameRef = useRef({ id: null, latest: null, strokeSamples: [] });
  const liveStrokeRef = useRef(null);
  const renderedZoomRef = useRef(1);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const updateDrag = (next) => {
    dragRef.current = next;
    setDrag(next);
  };
  const [{ zoom, strokeZoom }, setZoomState] = useState({ zoom: 1, strokeZoom: 1 });
  const [autoFit, setAutoFit] = useState(fitToViewport);
  const devicePixelRatio = useDevicePixelRatio();
  const zoomAnchorRef = useRef(null);
  const tile = board.tileSize;
  const boardSize = boardPixelSize(board);
  const width = boardSize.width;
  const height = boardSize.height;
  const minimumZoom = Math.min(0.1, 64 / Math.max(width, height, 1));
  const maximumZoom = view === 'dm' ? 3 : 10;
  const hexBoard = isHexBoard(board);
  const grid = normalizeGrid(board.grid);
  const gridVisible = view === 'dm' ? grid.visibleToDm : grid.visibleToPlayers;
  const isGm = view === 'dm';
  const gridGeometry = useMemo(() => gridVisible ? renderBoardGrid(board, isGm) : null,
    [gridVisible, isGm, board.columns, board.rows, board.tileSize, grid.mode]);
  const scale = zoom;
  // GM and TV overlays divide their dimensions by --zoom to stay constant on
  // screen. --zoom inherits through the whole board, so changing it
  // restyles thousands of nodes: it follows the zoom only once a wheel or pinch
  // gesture has settled, and during the gesture strokes scale with the board.
  const setZoom = (value, deferStrokeZoom = false) => {
    setZoomState((current) => {
      const nextZoom = typeof value === 'function' ? value(current.zoom) : value;
      const nextStrokeZoom = deferStrokeZoom ? current.strokeZoom : nextZoom;
      if (nextZoom === current.zoom && nextStrokeZoom === current.strokeZoom) return current;
      return { zoom: nextZoom, strokeZoom: nextStrokeZoom };
    });
  };
  useLayoutEffect(() => {
    if (strokeZoom === zoom) return undefined;
    const timer = setTimeout(() => setZoomState((current) => (
      current.zoom === zoom ? { zoom, strokeZoom: zoom } : current
    )), STROKE_ZOOM_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [zoom, strokeZoom]);
  const normalizedRotation = ((playerRotation % 360) + 360) % 360;
  const isRotatedSideways = normalizedRotation === 90 || normalizedRotation === 270;
  const rotatedWidth = isRotatedSideways ? height : width;
  const rotatedHeight = isRotatedSideways ? width : height;
  const stageWidth = (isRotatedSideways ? height : width) * scale;
  const stageHeight = (isRotatedSideways ? width : height) * scale;
  const rotationOffset = getRotationOffset(normalizedRotation, width, height, scale);
  const background = { ...normalizeBackground(board.background), ...drag?.backgroundPatch };
  const mapMediaStyle = {
    left: background.fitToBoard ? 0 : background.x,
    top: background.fitToBoard ? 0 : background.y,
    width: background.fitToBoard ? width : width * background.scale,
    height: background.fitToBoard ? height : undefined,
    objectFit: background.fitToBoard ? 'fill' : undefined,
    opacity: background.opacity,
  };
  const lighting = { enabled: false, darkness: 0.86, ambient: 'dark', reveals: [], hiddenReveals: [], walls: [], lights: [], ...board.lighting };
  const doors = board.doors || [];
  const selectedItems = selected?.type === 'multi' ? selected.items : selected ? [selected] : [];
  const dmTokens = useMemo(
    () => board.tokens.filter((token) => view === 'dm' || (token.layer === 'player' && token.visible)),
    [board.tokens, view],
  );
  const visibleDrawings = useMemo(
    () => board.drawings.filter((drawing) => view === 'dm' || (drawing.layer === 'player' && drawing.visible !== false)),
    [board.drawings, view],
  );
  const activeCanvasDrawings = useMemo(() => (
    visibleDrawings.filter((drawing) => {
      if (activeLayer === 'gm') return drawing.layer === 'dm';
      if (activeLayer === 'token') return drawing.layer === 'player';
      return false;
    })
  ), [activeLayer, visibleDrawings]);
  const activeCanvasTokens = useMemo(() => (
    visibleTokensForLayer(dmTokens, activeLayer)
  ), [activeLayer, dmTokens]);
  const restartBackgroundVideo = (video) => {
    video.currentTime = 0.001;
    video.play().catch(() => {});
  };
  const loopBackgroundVideo = (video) => {
    if (!Number.isFinite(video.duration) || video.duration <= 0 || video.currentTime < 0.5) return;
    const loopAt = Math.min(10, Math.max(0.5, video.duration - 0.05));
    if (!video.ended && video.currentTime < loopAt) return;
    restartBackgroundVideo(video);
  };
  // 5e lighting: the player screen is shaded from what the party's tokens can
  // actually see, combining world (ambient) light, token and placed lights,
  // walls, magical darkness and each token's senses.
  // One shared, cached scene per lighting-relevant board state (see
  // getLightingScene); unrelated edits like renaming a token reuse it.
  const tvVisibility = useMemo(() => isGm ? null : getTvSpellVisibility(board, tile, player), [board, tile, isGm, player]);
  const lightingScene = useMemo(() => tvVisibility?.scene ?? getLightingScene(board, tile), [board, tile, tvVisibility]);
  const lightMarkers = useMemo(() => {
    if (!isGm || !lighting.enabled) return null;
    const visibleSources = new Set(lightingScene.tints.map((light) => light.id));
    return lighting.lights.filter((light) => visibleSources.has(`source-dim-${light.id}`)).map((light) => (
      <circle key={light.id} className="light-sconce" cx={light.x * tile} cy={light.y * tile} r="5" />
    ));
  }, [isGm, lighting.enabled, lighting.lights, lightingScene, tile]);
  const lightingKey = `${board.id}-${lightingScene.key}`;
  const lightingDefs = useMemo(() => lighting.enabled
    ? renderLightingDefs(lightingScene, lightingKey, width, height, tile, !isGm)
    : null, [lighting.enabled, lightingScene, lightingKey, width, height, tile, isGm]);
  const seenMask = !isGm && lighting.enabled ? `url(#seen-${lightingKey})` : undefined;
  const occluderMaskId = `occluder-los-${lightingKey}`;
  const occluderMask = !isGm && lighting.enabled ? `url(#${occluderMaskId})` : undefined;
  const seenTokenIds = lighting.enabled ? tvVisibility?.seenTokenIds : undefined;
  const darknessKey = tvVisibility?.darknessZones.length ? `tv-zone-${lightingKey}` : undefined;
  const hasDarknessReveal = Boolean(darknessKey && lightingScene.hasDarknessReveal);
  const darknessGrid = useMemo(() => hasDarknessReveal && gridVisible ? renderBoardGrid(board, true) : null,
    [hasDarknessReveal, gridVisible, board]);
  const darknessPaintMask = (part) => darknessKey ? `url(#${darknessKey}-${part})` : undefined;
  const spellBackgroundSrc = background.type === 'image' ? background.src : '';
  const { mode, motionOk, monitor, setDowngraded } = spellMotion;
  const timeline = useSpellTimeline(board, tile, isGm, mode, false, seenTokenIds);
  // Occluder admission uses caster visibility before each blocker takes effect.
  const occluderTimeline = useSpellTimeline(board, tile, isGm, mode, true, tvVisibility?.admittedCasters, tvVisibility?.occluderIds);
  const spellLightMask = darknessPaintMask('light');
  const spellEffects = useMemo(() => (
    <SpellEffectsLayer board={board} tile={tile} isGm={isGm} timeline={timeline}
      backgroundSrc={spellBackgroundSrc} mask={seenMask} lightMask={spellLightMask} darknessZones={tvVisibility?.darknessZones}
      seenTokenIds={seenTokenIds} mode={mode} motionOk={motionOk}
      monitor={monitor} setDowngraded={setDowngraded} />
  ), [board, tile, isGm, timeline, spellBackgroundSrc, seenMask, spellLightMask, tvVisibility?.darknessZones, seenTokenIds, mode, motionOk, monitor, setDowngraded]);
  const tvEffects = isGm ? null : spellEffects;
  const lightingOverlay = useMemo(() => lighting.enabled
    ? renderLightingOverlay(lightingScene, lightingKey, width, height, lighting.darkness, view, tvEffects, darknessKey)
    : null, [lighting.enabled, lightingScene, lightingKey, width, height, lighting.darkness, view, tvEffects, darknessKey]);
  const visibleDoors = useMemo(() => {
    if (view === 'dm' || !lighting.enabled) return doors;
    return doors.filter((door) => playerCanSeeDoor(door, lightingScene, tile));
  }, [doors, lighting.enabled, lightingScene, tile, view]);
  const visibleTokens = useMemo(() => tvVisibility
    ? dmTokens.filter(({ id }) => tvVisibility.seenTokenIds.has(id)) : dmTokens, [dmTokens, tvVisibility]);
  const tvCombat = useMemo(() => tvVisibility && playerCombat(board.combat, visibleTokens, tvVisibility.sight, board.effects),
    [board.combat, visibleTokens, tvVisibility, board.effects]);

  const zoomAt = (value, clientPoint, deferStrokeZoom = false) => {
    const shell = shellRef.current;
    if (!shell) return;
    const rect = shell.getBoundingClientRect();
    const padding = window.getComputedStyle(shell);
    zoomAnchorRef.current = {
      x: (clientPoint?.x ?? rect.left + shell.clientWidth / 2) - rect.left - parseFloat(padding.paddingLeft || 0),
      y: (clientPoint?.y ?? rect.top + shell.clientHeight / 2) - rect.top - parseFloat(padding.paddingTop || 0),
    };
    setAutoFit(false);
    setZoom((current) => Math.max(minimumZoom, Math.min(maximumZoom, typeof value === 'function' ? value(current) : value)), deferStrokeZoom);
  };

  const applyFit = () => {
    const shell = shellRef.current;
    if (!shell) return;
    const padding = window.getComputedStyle(shell);
    const availableWidth = shell.clientWidth - parseFloat(padding.paddingLeft || 0) - parseFloat(padding.paddingRight || 0);
    const availableHeight = shell.clientHeight - parseFloat(padding.paddingTop || 0) - parseFloat(padding.paddingBottom || 0);
    zoomAnchorRef.current = null;
    setZoom(Math.max(minimumZoom, Math.min(1, availableWidth / rotatedWidth, availableHeight / rotatedHeight)));
    shell.scrollLeft = 0;
    shell.scrollTop = 0;
  };

  const fitBoard = () => {
    setAutoFit(true);
    applyFit();
  };

  useLayoutEffect(() => {
    if (!autoFit || !shellRef.current) return undefined;
    const shell = shellRef.current;
    applyFit();
    const observer = new ResizeObserver(applyFit);
    observer.observe(shell);
    return () => observer.disconnect();
  }, [autoFit, rotatedWidth, rotatedHeight, normalizedRotation, minimumZoom, board.id, view]);

  useEffect(() => {
    if (!shellRef.current) return undefined;
    const shell = shellRef.current;
    const onWheel = (event) => {
      if (contextMenu || tokenPrompt || document.querySelector('[aria-modal="true"], dialog[open]')) return;
      event.preventDefault();
      if (event.altKey || event.ctrlKey || event.metaKey) {
        const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? shell.clientHeight : 1);
        zoomAt((current) => current * Math.exp(-delta * 0.002), { x: event.clientX, y: event.clientY }, true);
      } else {
        const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? shell.clientHeight : 1;
        shell.scrollLeft += (event.shiftKey && !event.deltaX ? event.deltaY : event.deltaX) * unit;
        shell.scrollTop += (event.shiftKey ? 0 : event.deltaY) * unit;
      }
    };
    shell.addEventListener('wheel', onWheel, { passive: false });
    return () => shell.removeEventListener('wheel', onWheel);
  }, [view, contextMenu, tokenPrompt, minimumZoom, maximumZoom]);

  useLayoutEffect(() => {
    const shell = shellRef.current;
    const anchor = zoomAnchorRef.current;
    const ratio = zoom / renderedZoomRef.current;
    renderedZoomRef.current = zoom;
    if (!shell || !anchor) return;
    zoomAnchorRef.current = null;
    shell.scrollLeft = (shell.scrollLeft + anchor.x) * ratio - anchor.x;
    shell.scrollTop = (shell.scrollTop + anchor.y) * ratio - anchor.y;
  }, [zoom]);

  useLayoutEffect(() => {
    setAutoFit(fitToViewport);
    if (fitToViewport) applyFit();
    else setZoom(1);
    clearPointerFrame(pointerFrameRef.current);
    clearTokenPreview(dragRef.current);
    dragRef.current?.liveRuler?.clear();
    updateDrag(null);
    setContextMenu(null);
    setTokenPrompt(null);
    setSpaceHeld(false);
    setIsPanning(false);
    panGestureRef.current = null;
    suppressContextMenuRef.current = false;
    zoomAnchorRef.current = null;
    if (shellRef.current) {
      shellRef.current.scrollLeft = 0;
      shellRef.current.scrollTop = 0;
    }
  }, [board.id, view, fitToViewport]);

  useLayoutEffect(() => {
    const frame = pointerFrameRef.current;
    return () => {
      clearPointerFrame(frame);
      dragRef.current?.liveRuler?.clear();
    };
  }, []);

  const cancelInteraction = () => {
    clearPointerFrame(pointerFrameRef.current);
    clearTokenPreview(dragRef.current);
    dragRef.current?.liveRuler?.clear();
    updateDrag(null);
    setIsPanning(false);
    const gesture = panGestureRef.current;
    panGestureRef.current = null;
    if (gesture && shellRef.current?.hasPointerCapture(gesture.pointerId)) {
      shellRef.current.releasePointerCapture(gesture.pointerId);
    }
  };

  useEffect(() => {
    const onKeyUp = (event) => {
      if (event.code === 'Space') setSpaceHeld(false);
    };
    const onBlur = () => {
      setSpaceHeld(false);
      cancelInteraction();
    };
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  const onViewportKeyDown = (event) => {
    if (isEditableTarget(event.target) || event.target.closest('[role="menu"], [role="dialog"]') || document.querySelector('[aria-modal="true"], dialog[open]')) return;
    if (event.code === 'Space' && !event.target.closest('button') && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      setSpaceHeld(true);
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey || contextMenu || tokenPrompt) return;
    if (tool === 'pointer' && event.key === 'Enter' && event.target === shellRef.current) {
      event.preventDefault();
      if (!event.repeat) pointer.current?.ping();
      return;
    }
    if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      zoomAt((current) => current * 1.2);
    } else if (event.key === '-' || event.key === '_') {
      event.preventDefault();
      zoomAt((current) => current / 1.2);
    } else if (event.key === '0') {
      event.preventDefault();
      fitBoard();
    }
  };

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!contextMenu || !menu) return;
    const rect = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(contextMenu.x, window.innerWidth - rect.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(contextMenu.y, window.innerHeight - rect.height - 8))}px`;
    menu.querySelector('button')?.focus();
  }, [contextMenu]);

  useEffect(() => {
    if (!contextMenu) return undefined;
    const dismiss = (event) => {
      if (!menuRef.current?.contains(event.target)) setContextMenu(null);
    };
    const close = () => setContextMenu(null);
    window.addEventListener('pointerdown', dismiss, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('pointerdown', dismiss, true);
      window.removeEventListener('resize', close);
    };
  }, [contextMenu]);

  useEffect(() => {
    if (!drag && !contextMenu && !tokenPrompt && !isPanning) return undefined;
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      if (document.querySelector('[aria-modal="true"], dialog[open]')) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      cancelInteraction();
      setContextMenu(null);
      setTokenPrompt(null);
      shellRef.current?.focus({ preventScroll: true });
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [drag, contextMenu, tokenPrompt, isPanning]);

  useEffect(() => {
    if (background.type !== 'video' || !background.src) return undefined;
    const video = backgroundVideoRef.current;
    if (!video) return undefined;

    video.loop = true;
    let frameId = 0;
    let lastTime = video.currentTime;
    let lastProgressAt = performance.now();
    const restart = () => loopBackgroundVideo(video);
    const resume = () => {
      if (video.ended) {
        restartBackgroundVideo(video);
        return;
      }
      if (video.paused) video.play().catch(() => {});
    };
    const monitor = () => {
      const now = performance.now();
      if (video.currentTime !== lastTime) {
        lastTime = video.currentTime;
        lastProgressAt = now;
      }
      loopBackgroundVideo(video);
      if (video.readyState >= 2 && now - lastProgressAt > 750) {
        resume();
        if (video.ended || (Number.isFinite(video.duration) && video.currentTime >= Math.min(10, Math.max(0.5, video.duration - 0.05)))) {
          restartBackgroundVideo(video);
          lastProgressAt = now;
        }
      }
      frameId = window.requestAnimationFrame(monitor);
    };

    video.addEventListener('ended', restart);
    video.addEventListener('pause', resume);
    video.play().catch(() => {});
    frameId = window.requestAnimationFrame(monitor);

    return () => {
      window.cancelAnimationFrame(frameId);
      video.removeEventListener('ended', restart);
      video.removeEventListener('pause', resume);
    };
  }, [background.src, background.type]);

  const pointFromEvent = (event, rect = event.currentTarget.getBoundingClientRect()) => {
    const hexMetrics = hexBoard ? hexCellMetrics(board) : null;
    const unitWidth = hexMetrics?.width || tile;
    const screenX = (event.clientX - rect.left) / scale;
    const screenY = (event.clientY - rect.top) / scale;
    const local = normalizedRotation === 90 ? { x: screenY, y: height - screenX }
      : normalizedRotation === 180 ? { x: width - screenX, y: height - screenY }
        : normalizedRotation === 270 ? { x: width - screenY, y: screenX }
          : { x: screenX, y: screenY };
    return {
      x: local.x / unitWidth,
      y: local.y / tile,
      px: local.x,
      py: local.y,
    };
  };

  useImperativeHandle(viewportRef, () => () => {
    const bounds = boardRef.current.getBoundingClientRect();
    const shell = shellRef.current.getBoundingClientRect();
    const unit = (hexBoard ? hexCellMetrics(board).width : tile) * scale;
    return {
      x: (shell.left - bounds.left) / unit,
      y: (shell.top - bounds.top) / (tile * scale * (hexBoard ? 0.75 : 1)),
      right: (shell.left + shellRef.current.clientWidth - bounds.left) / unit,
    };
  });

  const tokenHitTest = (tokens, point) => [...tokens]
    .filter((token) => {
      if (hexBoard && token.tokenKind === 'hex50') {
        const center = cellCenterPixels(token, board);
        return Math.hypot(point.px - center.x, point.py - center.y) <= tile / 2;
      }
      const footprint = tokenFootprint(token);
      return point.x >= token.x && point.x <= token.x + footprint.width && point.y >= token.y && point.y <= token.y + footprint.height;
    })
    .sort((a, b) => {
      const aFootprint = tokenFootprint(a);
      const bFootprint = tokenFootprint(b);
      return (aFootprint.width * aFootprint.height) - (bFootprint.width * bFootprint.height);
    })[0];

  const tokenAt = (point) => tokenHitTest(activeCanvasTokens, point);
  // On the token/GM layers, selection falls through to tokens and drawings on the
  // other of the two layers; the portal switches the active layer to match.
  const crossLayerTokenAt = (point) => ['token', 'gm'].includes(activeLayer) ? tokenHitTest(dmTokens, point) : null;
  const drawingAt = (point) => [...activeCanvasDrawings].reverse().find((drawing) => isPointInDrawing(point, drawing));
  const crossLayerDrawingAt = (point) => ['token', 'gm'].includes(activeLayer) ? [...visibleDrawings].reverse().find((drawing) => isPointInDrawing(point, drawing)) : null;
  const wallAt = (point, crossLayer = false) => activeLayer === 'walls' || crossLayer ? [...lighting.walls].reverse().find((wall) => isPointNearWall(point, wall)) : null;
  const doorAt = (point, crossLayer = false) => view === 'player' || activeLayer === 'walls' || crossLayer ? [...visibleDoors].reverse().find((door) => door.source === 'dungeon-scrawl'
    ? isPointNearWall({ x: point.px / tile, y: point.py / tile }, doorWall(door))
    : Math.hypot(point.px - door.position.x * tile, point.py - door.position.y * tile) <= tile * 0.45) : null;
  const isSelected = (type, id) => selectedItems.some((item) => item.type === type && item.id === id);

  const onPointerDown = (event) => {
    if (view !== 'dm') return;
    const activeDrag = dragRef.current;
    if (activeDrag) {
      if (event.currentTarget.hasPointerCapture(activeDrag.pointerId)) return;
      cancelInteraction();
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    if (event.button !== 0 && !(tool === 'light' && event.button === 2)) return;
    const beginDrag = (next) => updateDrag({ ...next, pointerId: event.pointerId });
    const point = pointFromEvent(event);
    if (onPickToken) {
      const picked = tokenHitTest(dmTokens, point);
      if (picked) onPickToken(picked.id);
      return;
    }
    const snapped = snapToTile(point, board);
    const wallPoint = lighting.snapWallsToGrid ? snapped : clampPoint(point, board);
    const token = tool === 'select' ? tokenAt(point) || crossLayerTokenAt(point) : tokenAt(point);
    const drawing = tool === 'select' ? drawingAt(point) || crossLayerDrawingAt(point) : drawingAt(point);
    const wall = wallAt(point);
    const door = doorAt(point);

    if (activeLayer !== 'map' && tool === 'background') {
      setSelected(null);
      return;
    }

    if (tool === 'background' && !background.fitToBoard) {
      const bgWidth = width * background.scale;
      const bgHeight = height * background.scale;
      const nearResize = point.px > background.x + bgWidth - 32 && point.py > background.y + bgHeight - 32;
      beginDrag({ type: nearResize ? 'background-resize' : 'background', start: { x: point.px, y: point.py }, original: background });
      setSelected(null);
      return;
    }

    if (tool === 'background') {
      setSelected(null);
      return;
    }

    if (tool === 'token' && ['token', 'gm'].includes(activeLayer)) {
      setTokenPrompt({ x: point.px, y: point.py, cell: snapped });
      return;
    }

    if (tool === 'door' && activeLayer === 'walls') {
      onAddDoor?.(doorFromPoint(point));
      return;
    }

    if (tool === 'select' && token) {
      if (token.tokenKind === 'vehicle' && vehicleImageAdjustTokenId === token.id) {
        setSelected({ type: 'token', id: token.id });
        beginDrag({
          type: 'vehicle-image',
          id: token.id,
          start: { x: point.px, y: point.py },
          rotation: token.vehicle?.rotation || 0,
          original: {
            imageOffsetX: Number(token.vehicle?.imageOffsetX) || 0,
            imageOffsetY: Number(token.vehicle?.imageOffsetY) || 0,
          },
        });
        return;
      }
      const isGroupDrag = isSelected('token', token.id) && selected?.type === 'multi';
      if (!isGroupDrag) setSelected({ type: 'token', id: token.id });
      const nextDrag = {
        type: 'token',
        id: token.id,
        token: structuredClone(token),
        startClient: { x: event.clientX, y: event.clientY },
        original: { x: token.x, y: token.y },
        moved: false,
        placement: null,
        group: isGroupDrag ? selected.items : null,
      };
      const items = nextDrag.group || [{ type: 'token', id: token.id }];
      nextDrag.previewElements = items.map(({ type, id }) => (
        boardRef.current.querySelector(`[data-drag-item="${CSS.escape(`${type}:${id}`)}"]`)
      )).filter(Boolean);
      beginDrag(nextDrag);
      return;
    }

    if (tool === 'select' && door) {
      const isGroupDrag = isSelected('door', door.id) && selected?.type === 'multi';
      if (!isGroupDrag) setSelected({ type: 'door', id: door.id });
      beginDrag({
        type: 'door',
        id: door.id,
        start: snapped,
        original: structuredClone(door),
        preview: structuredClone(door),
        group: isGroupDrag ? selected.items : null,
        dx: 0,
        dy: 0,
      });
      return;
    }

    if (tool === 'select' && drawing) {
      const isGroupDrag = isSelected('drawing', drawing.id) && selected?.type === 'multi';
      if (!isGroupDrag) setSelected({ type: 'drawing', id: drawing.id });
      beginDrag({ type: 'drawing', id: drawing.id, start: snapped, dx: 0, dy: 0, group: isGroupDrag ? selected.items : null });
      return;
    }

    if (tool === 'select' && wall) {
      const isGroupDrag = isSelected('wall', wall.id) && selected?.type === 'multi';
      if (!isGroupDrag) setSelected({ type: 'wall', id: wall.id });
      beginDrag({ type: 'wall-move', id: wall.id, start: wall.freeform ? clampPoint(point, board) : snapped, original: structuredClone(wall), preview: structuredClone(wall), group: isGroupDrag ? selected.items : null, dx: 0, dy: 0 });
      return;
    }

    if (tool === 'select') {
      beginDrag({
        type: 'marquee',
        start: point,
        end: point,
        mode: event.altKey ? 'subtract' : event.shiftKey ? 'add' : 'replace',
      });
      return;
    }

    if (['ruler', 'square', 'circle', 'cone', 'shape'].includes(tool) && !['token', 'gm'].includes(activeLayer)) {
      return;
    }

    if (['light', 'wall'].includes(tool) && activeLayer !== 'walls') {
      return;
    }

    if (['ruler', 'square', 'circle', 'cone', 'shape', 'light', 'wall'].includes(tool)) {
      const type = tool === 'light' && event.button === 2 ? 'light-hide' : tool;
      const start = type === 'wall' ? wallPoint : snapped;
      const liveRuler = type === 'ruler' && onLiveMeasurement
        ? createLiveRuler(start, onLiveMeasurement)
        : null;
      beginDrag({ type, start, end: start, liveRuler, freeform: type === 'wall' && !lighting.snapWallsToGrid });
      return;
    }

    if (tool === 'draw' && ['token', 'gm'].includes(activeLayer)) {
      beginDrag({ type: 'draw', points: [point] });
    }
  };

  const applyPointerMove = (event, rect, renderPreview) => {
    const drag = dragRef.current;
    const point = pointFromEvent(event, rect);
    let next;

    if (drag.type === 'effect') {
      if (!drag.patch && Math.hypot(event.clientX - drag.clientX, event.clientY - drag.clientY) < 3) return;
      const pointer = { x: point.px / tile, y: point.py / tile };
      const patch = drag.mode === 'rotate' || casterAimsEffect(drag.effect, board)
        ? aimPlacedEffect(drag.effect, board, pointer, event.altKey)
        : moveSpellEffect(drag.effect, board, { x: drag.effect.x + pointer.x - drag.start.x, y: drag.effect.y + pointer.y - drag.start.y });
      next = { ...drag, patch };
    } else if (drag.type === 'background') {
      next = { ...drag, backgroundPatch: {
        x: drag.original.x + point.px - drag.start.x,
        y: drag.original.y + point.py - drag.start.y,
      } };
    } else if (drag.type === 'background-resize') {
      const nextWidth = Math.max(tile, width * drag.original.scale + point.px - drag.start.x);
      next = { ...drag, backgroundPatch: { scale: nextWidth / width } };
    } else if (drag.type === 'vehicle-image') {
      const local = rotateDelta(point.px - drag.start.x, point.py - drag.start.y, -drag.rotation);
      next = { ...drag, vehicleImagePatch: {
        imageOffsetX: Math.round(drag.original.imageOffsetX + local.x),
        imageOffsetY: Math.round(drag.original.imageOffsetY + local.y),
      } };
    } else if (drag.type === 'token') {
      if (!drag.moved && Math.hypot(event.clientX - drag.startClient.x, event.clientY - drag.startClient.y) < 4) return;
      const placement = getTokenDragPlacement(drag.token, board, point);
      dragRef.current = { ...drag, moved: true, placement };
      if (renderPreview) {
        const { x, y } = placement.pixelDelta;
        for (const element of drag.previewElements) {
          element.style.translate = `${x}px ${y}px`;
          if (element.dataset.dragItem?.startsWith('token:')) element.classList.add('token-dragging');
        }
      }
      return;
    } else if (drag.type === 'marquee') {
      next = { ...drag, end: point };
    } else if (drag.type === 'door' || drag.type === 'drawing' || drag.type === 'wall-move') {
      const current = drag.type === 'wall-move' && drag.original.freeform ? clampPoint(point, board) : snapToTile(point, board);
      const dx = current.x - drag.start.x;
      const dy = current.y - drag.start.y;
      if (dx === drag.dx && dy === drag.dy) return;
      next = { ...drag, dx, dy };
      if (drag.type === 'door') next.preview = offsetEntity(drag.original, 'door', dx, dy);
      if (drag.type === 'wall-move') next.preview = offsetEntity(drag.original, 'wall', dx, dy);
    } else {
      const end = drag.type === 'wall' && drag.freeform ? clampPoint(point, board) : snapToTile(point, board);
      if (end.x === drag.end.x && end.y === drag.end.y) return;
      next = { ...drag, end };
    }

    if (renderPreview) {
      updateDrag(next);
      next.liveRuler?.update(next.end);
    } else dragRef.current = next;
  };

  const flushPointerMove = (finalPosition = null, renderPreview = true) => {
    const frame = pointerFrameRef.current;
    const { latest, strokeSamples } = frame;
    clearPointerFrame(frame);
    const drag = dragRef.current;
    if (!drag || (!latest && !finalPosition)) return;
    const rect = boardRef.current.getBoundingClientRect();

    if (drag.type === 'draw') {
      let changed = false;
      for (const sample of strokeSamples) {
        const point = pointFromEvent(sample, rect);
        if (!shouldKeepStrokePoint(drag.points.at(-1), point)) continue;
        drag.points.push(point);
        changed = true;
      }
      if (finalPosition) {
        const end = pointFromEvent(finalPosition, rect);
        const last = drag.points.at(-1);
        if (end.x !== last.x || end.y !== last.y) drag.points.push(end);
      }
      if (changed && renderPreview) liveStrokeRef.current?.show(drag.points);
      return;
    }

    applyPointerMove(finalPosition || latest, rect, renderPreview);
  };

  const cellPoint = (event) => {
    const point = pointFromEvent(event, boardRef.current.getBoundingClientRect());
    return { x: point.px / tile, y: point.py / tile };
  };

  const selectEffectAt = (boardPoint) => {
    const point = { x: boardPoint.px / tile, y: boardPoint.py / tile };
    const hits = hitSpellEffects(board, tile, point);
    if (!hits.length) return false;
    const token = tokenHitTest(dmTokens, boardPoint);
    const drawing = [...visibleDrawings].reverse().find((item) => isPointInDrawing(boardPoint, item));
    const door = doorAt(boardPoint, true);
    const wall = wallAt(boardPoint, true);
    const priority = [['token', token], ['door', door], ['drawing', drawing], ['wall', wall]].find(([, item]) => item);
    if (priority) {
      effectClickRef.current = null;
      setSelected({ type: priority[0], id: priority[1].id });
    } else {
      const previous = effectClickRef.current;
      const sameSelection = previous && selected?.type === 'effect' && selected.id === previous.id && previous.boardId === board.id;
      const effect = nextHitEffect(hits, point, sameSelection ? previous : null, 4 / (scale * tile));
      effectClickRef.current = { ...point, boardId: board.id, id: effect.id };
      setSelected({ type: 'effect', id: effect.id });
    }
    return true;
  };

  const beginEffectDrag = (event, mode) => {
    if (event.button !== 0 || dragRef.current || spaceHeld) return;
    event.stopPropagation();
    event.preventDefault();
    shellRef.current?.focus({ preventScroll: true });
    boardRef.current.setPointerCapture(event.pointerId);
    updateDrag({
      type: 'effect', mode, originHandle: event.currentTarget.tagName === 'circle',
      pointerId: event.pointerId, effect: selectedEffect,
      start: cellPoint(event), clientX: event.clientX, clientY: event.clientY,
    });
  };

  const onPointerMove = (event) => {
    if (tool === 'pointer') return pointer.current?.update(event, cellPoint(event));
    if (spellPlacement) {
      spellPlacement.controller.current?.move(() => cellPoint(event), event);
      return;
    }
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const frame = pointerFrameRef.current;
    frame.latest = { clientX: event.clientX, clientY: event.clientY, altKey: event.altKey };
    if (drag.type === 'draw') frame.strokeSamples.push(frame.latest);
    if (frame.id === null) frame.id = requestAnimationFrame(() => flushPointerMove());
  };

  const onPointerCancel = (event) => {
    pointer.current?.cancel(event.pointerId);
    spellPlacement?.controller.current?.cancel(event.pointerId);
    if (dragRef.current?.pointerId !== event.pointerId && panGestureRef.current?.pointerId !== event.pointerId) return;
    cancelInteraction();
  };

  const onViewportPointerDown = (event) => {
    if (event.target.closest('.context-menu')) return;
    shellRef.current?.focus({ preventScroll: true });
    suppressContextMenuRef.current = false;
    const isPan = event.button === 1 || (event.button === 2 && (spaceHeld || view === 'player' || tool !== 'light')) || (event.button === 0 && (view === 'player' || tool === 'pan' || spaceHeld));
    if (!isPan) return;
    event.preventDefault();
    event.stopPropagation();
    cancelInteraction();
    setContextMenu(null);
    setTokenPrompt(null);
    const shell = shellRef.current;
    const point = view === 'player' && event.button === 0 && !spaceHeld && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
      ? pointFromEvent(event, boardRef.current.getBoundingClientRect()) : null;
    shell.setPointerCapture(event.pointerId);
    panGestureRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      left: shell.scrollLeft,
      top: shell.scrollTop,
      moved: false,
      door: point ? doorAt(point) : null,
      point,
    };
    setIsPanning(true);
  };

  const onViewportPointerMove = (event) => {
    const gesture = panGestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    const dx = event.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;
    if (!gesture.moved && Math.hypot(dx, dy) < 4) return;
    gesture.moved = true;
    suppressContextMenuRef.current = true;
    setContextMenu(null);
    shellRef.current.scrollLeft = gesture.left - dx;
    shellRef.current.scrollTop = gesture.top - dy;
  };

  const onViewportPointerUp = (event) => {
    const gesture = panGestureRef.current;
    if (gesture?.pointerId !== event.pointerId) return;
    event.stopPropagation();
    const stationary = !gesture.moved && Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) < 4;
    if (stationary && gesture.door) {
      if (gesture.door.state === 'locked' || gesture.door.isLocked) {
        const id = gesture.door.id;
        setLockedDoorAlert({ x: gesture.point.px, y: gesture.point.py, id });
        window.setTimeout(() => setLockedDoorAlert((alert) => alert?.id === id ? null : alert), 1200);
      } else onToggleDoor?.(gesture.door.id);
    }
    cancelInteraction();
  };

  const onBoardPointerDown = (event) => {
    setContextMenu(null);
    setTokenPrompt(null);
    if (view === 'player') return;
    if (tool === 'pointer') return pointer.current?.down(event, cellPoint(event));
    if (spellPlacement || tool === 'spell') {
      if (event.button !== 0 || !event.isPrimary) return;
      event.preventDefault();
      shellRef.current?.focus({ preventScroll: true });
      if (spellPlacement?.controller.current?.down(cellPoint(event), event)) {
        event.currentTarget.setPointerCapture(event.pointerId);
      }
      return;
    }
    onPointerDown(event);
  };

  const onContextMenu = (event) => {
    event.preventDefault();
    if (tool === 'pointer' || (view === 'dm' && tool === 'light') || suppressContextMenuRef.current) return;
    if (view === 'player') {
      setContextMenu({ x: event.clientX, y: event.clientY, target: null });
      return;
    }
    const point = pointFromEvent(event, boardRef.current.getBoundingClientRect());
    const token = tokenAt(point) || crossLayerTokenAt(point);
    const drawing = drawingAt(point) || crossLayerDrawingAt(point);
    const wall = wallAt(point);
    const door = doorAt(point);
    const clicked = token ? { type: 'token', id: token.id } : drawing ? { type: 'drawing', id: drawing.id } : door ? { type: 'door', id: door.id } : wall ? { type: 'wall', id: wall.id } : null;
    const partOfSelection = clicked && isSelected(clicked.type, clicked.id);
    const target = partOfSelection && selected?.type === 'multi' ? selected : clicked;
    if (clicked && !partOfSelection) setSelected(clicked);
    setContextMenu({ x: event.clientX, y: event.clientY, target });
  };

  const onPointerUp = (event) => {
    if (tool === 'pointer') return pointer.current?.update(event, cellPoint(event));
    if (spellPlacement) {
      spellPlacement.controller.current?.up(cellPoint(event), event);
      return;
    }
    if (dragRef.current?.pointerId !== event.pointerId) return;
    flushPointerMove(event, false);
    const drag = dragRef.current;
    clearTokenPreview(drag);
    updateDrag(null);

    if (drag.type === 'effect') {
      if (drag.patch) onPatchEffect(drag.effect.id, () => drag.patch);
      else if (drag.mode === 'move' && drag.originHandle && !selectEffectAt(pointFromEvent(event))) setSelected(null);
    }
    if (drag.type === 'token' && drag.moved) {
      const { drop } = drag.placement;
      const dx = drop.x - drag.original.x;
      const dy = drop.y - drag.original.y;
      if (dx || dy) {
        if (drag.group?.length) onMoveSelection(drag.group, dx, dy);
        else onMoveToken(drag.id, { x: drop.x, y: drop.y });
      }
    }
    if (drag.backgroundPatch && Object.entries(drag.backgroundPatch).some(([key, value]) => value !== drag.original[key])) {
      onMoveBackground(drag.backgroundPatch);
    }
    if (drag.vehicleImagePatch && Object.entries(drag.vehicleImagePatch).some(([key, value]) => value !== drag.original[key])) {
      onAdjustVehicleImage?.(drag.id, drag.vehicleImagePatch);
    }
    if (drag.type === 'drawing' && (drag.dx || drag.dy)) {
      if (drag.group?.length) onMoveSelection(drag.group, drag.dx, drag.dy);
      else onMoveDrawing(drag.id, drag.dx, drag.dy);
    }
    if (drag.type === 'door' && (drag.dx || drag.dy)) {
      if (drag.group?.length) onMoveSelection(drag.group, drag.dx, drag.dy);
      else onMoveDoor(drag.id, drag.preview);
    }
    if (drag.type === 'wall-move' && (drag.dx || drag.dy)) {
      if (drag.group?.length) onMoveSelection(drag.group, drag.dx, drag.dy);
      else onMoveLightWall(drag.id, drag.preview);
    }
    if (drag.type === 'draw' && drag.points.length > 1) {
      onAddDrawing({
        id: uid('draw'),
        type: 'path',
        layer: drawLayer,
        color: drawColor,
        strokeWidth: 4,
        points: simplifyStroke(drag.points, Math.min(STROKE_SIMPLIFICATION_EPSILON, 1 / tile))
          .map(({ x, y }) => ({ x, y })),
        visible: true,
      });
    }
    if (drag.type === 'light') {
      onAddLightReveal({
        id: uid('reveal'),
        start: drag.start,
        end: drag.end,
      });
    }
    if (drag.type === 'light-hide') {
      onRemoveLightReveal({
        start: drag.start,
        end: drag.end,
      });
    }
    if (drag.type === 'wall') {
      onAddLightWall({
        id: uid('wall'),
        start: drag.start,
        end: drag.end,
        freeform: Boolean(drag.freeform),
      });
    }
    if (drag.type === 'marquee') {
      const click = Math.hypot(drag.start.px - drag.end.px, drag.start.py - drag.end.py) <= 4 / scale;
      if (!click || !selectEffectAt(drag.start)) {
        effectClickRef.current = null;
        if (click && drag.mode === 'replace') setSelected(null);
        else onSelectMultiple?.(selectablesInBounds(marqueeBounds(drag), board, activeCanvasTokens, activeCanvasDrawings, activeLayer === 'walls' ? lighting.walls : [], activeLayer === 'walls' ? visibleDoors : []), drag.mode);
      }
    }
    if (['square', 'circle', 'cone', 'shape'].includes(drag.type)) {
      onAddDrawing({
        id: uid('shape'),
        type: 'shape',
        shape: drag.type === 'shape' ? 'rect' : drag.type,
        layer: drawLayer,
        color: drawColor,
        fill: `${drawColor}22`,
        strokeWidth: 3,
        start: drag.start,
        end: drag.end,
        visible: true,
      });
    }
    if (drag.type === 'ruler') {
      // The committed drawing carries the pointerup position, including any
      // endpoint still queued for the next live update.
      drag.liveRuler?.clear();
      if (feetBetween(drag.start, drag.end, board) > 0) {
        onAddDrawing({
          id: uid('measure'),
          type: 'measurement',
          layer: 'player',
          color: '#f8fafc',
          strokeWidth: 4,
          start: drag.start,
          end: drag.end,
          visible: true,
        });
      }
    }
  };

  const liveShape = drag && ['square', 'circle', 'cone', 'shape', 'ruler', 'light', 'light-hide', 'wall'].includes(drag.type) ? drag : null;
  const entityDrag = ['drawing', 'wall-move', 'door'].includes(drag?.type) ? drag : null;
  const displayTokens = useMemo(() => !entityDrag ? visibleTokens : visibleTokens.map((token) => (
    entityDrag?.group?.some((item) => item.type === 'token' && item.id === token.id)
      ? { ...token, x: token.x + (entityDrag.dx || 0), y: token.y + (entityDrag.dy || 0) }
      : token
  )), [entityDrag, visibleTokens]);
  const displayDrawings = useMemo(() => !entityDrag ? visibleDrawings : visibleDrawings.map((drawing) => (
    entityDrag?.group?.some((item) => item.type === 'drawing' && item.id === drawing.id)
      ? { ...drawing, ...offsetDrawing(drawing, entityDrag.dx || 0, entityDrag.dy || 0) }
      : entityDrag?.type === 'drawing' && entityDrag.id === drawing.id ? { ...drawing, ...offsetDrawing(drawing, entityDrag.dx, entityDrag.dy) } : drawing
  )), [entityDrag, visibleDrawings]);
  const displayWalls = lighting.walls.map((wall) => (
    entityDrag?.group?.some((item) => item.type === 'wall' && item.id === wall.id)
      ? offsetEntity(wall, 'wall', entityDrag.dx || 0, entityDrag.dy || 0)
      : entityDrag?.type === 'wall-move' && entityDrag.id === wall.id ? entityDrag.preview : wall
  ));
  const displayDoors = useMemo(() => !entityDrag ? visibleDoors : visibleDoors.map((door) => (
    entityDrag?.group?.some((item) => item.type === 'door' && item.id === door.id)
      ? offsetEntity(door, 'door', entityDrag.dx || 0, entityDrag.dy || 0)
      : entityDrag?.type === 'door' && entityDrag.id === door.id ? entityDrag.preview : door
  )), [entityDrag, visibleDoors]);
  const renderDraggedGroupItem = (type, item, rendered) => view === 'dm'
    ? <g key={item.id} data-drag-item={`${type}:${item.id}`}>{rendered}</g>
    : rendered;
  const boardObjectMotion = useBoardObjectMotion(view === 'player', {
    tokens: displayTokens,
    drawings: displayDrawings,
    doors: displayDoors,
  }, tile, grid.mode);
  const maskDoor = (door, node) => darknessKey && door.state !== 'open'
    ? <g key={node.key} mask={darknessPaintMask('unrevealed')}>{node}</g> : node;
  const renderedDoors = <>
    {displayDoors.map((door) => maskDoor(door, renderDraggedGroupItem('door', door, renderDoor(door, tile, view, isSelected('door', door.id), strokeZoom, boardObjectMotion.doors[door.id]))))}
    {boardObjectMotion.exiting.doors.filter((door) => !darknessKey || !doorHiddenByDarkness(door, lightingScene, tile)).map((door) => maskDoor(door, renderDoor(door, tile, view, false, strokeZoom, { className: 'player-object-exit player-door-motion' }, `exiting-door-${door.id}`)))}
  </>;
  const liveMarquee = drag?.type === 'marquee' ? marqueeBounds(drag) : null;

  const selectionEffect = isGm && tool === 'select' && !spellPlacement ? selectedEffect : null;
  const effectPatch = drag?.type === 'effect' && drag.effect.id === selectionEffect?.id ? drag.patch : undefined;
  const selectionGeometry = selectionEffect && effectGeometry({ ...selectionEffect, ...effectPatch }, board, tile, { preview: Boolean(effectPatch) });
  const effectTarget = selectionEffect && { type: 'effect', id: selectionEffect.id };

  const navigation = showNavigation && (
    <div className="board-viewport-controls" role="group" aria-label="Board navigation">
      {!isGm && <span className="board-viewport-hint">Drag to pan · Alt + scroll to zoom</span>}
      <button className="btn btn-icon btn-sm" type="button" aria-label="Zoom out" title="Zoom out (−)" disabled={zoom <= minimumZoom} onClick={() => zoomAt((current) => current / 1.2)}><Minus size={16} aria-hidden="true" /></button>
      <button className="btn btn-sm" type="button" aria-label={`Zoom ${Math.round(zoom * 100)} percent. Reset to 100 percent`} title="Reset zoom to 100%" onClick={() => zoomAt(1)}>{Math.round(zoom * 100)}%</button>
      <button className="btn btn-icon btn-sm" type="button" aria-label="Zoom in" title="Zoom in (+)" disabled={zoom >= maximumZoom} onClick={() => zoomAt((current) => current * 1.2)}><Plus size={16} aria-hidden="true" /></button>
      <button className="btn btn-icon btn-sm" type="button" aria-label="Fit board to viewport" title="Fit board (0)" onClick={fitBoard}><Scan size={16} aria-hidden="true" /></button>
    </div>
  );

  return (
    <>
    {isGm ? (
      <div className="gm-map-chrome">
        {spellNotices}
        {toolOptions}
        <div className="gm-map-hud">
          <ul className="map-legend" aria-label="Map legend">
            {lighting.enabled && (lightingScene.brightLights.length > 0 || lightingScene.dimLights.length > 0) && <li className="legend-light">Light radius</li>}
            {lighting.enabled && <li className="legend-fog">Unexplored</li>}
            {board.tokens.some((token) => token.layer === 'dm') && <li className="legend-dm">DM layer</li>}
            {board.tokens.some((token) => token.layer === 'player') && <li className="legend-player">Player layer</li>}
            <SpellBoardStatus board={board} />
          </ul>
          {navigation}
        </div>
        {spellTray}
        {toolbar}
      </div>
    ) : navigation}
    {tvCombat && <TurnStrip strip={tvCombat.strip} round={board.round} />}
    <div
      className={`board-shell ${isGm ? 'board-shell-gm' : ''} ${fitToViewport ? 'board-shell-fit' : ''} ${view === 'player' || tool === 'pan' || spaceHeld ? 'is-pan-ready' : ''} ${isPanning ? 'is-panning' : ''}`}
      ref={shellRef}
      tabIndex={0}
      role="region"
      aria-label={view === 'dm' ? 'Interactive game board. Space and drag to pan; plus and minus to zoom; 0 to fit.' : 'Player game board. Drag to pan; plus and minus to zoom; 0 to fit.'}
      onKeyDown={onViewportKeyDown}
      onPointerDownCapture={onViewportPointerDown}
      onPointerMoveCapture={onViewportPointerMove}
      onPointerUpCapture={onViewportPointerUp}
      onPointerCancel={onPointerCancel}
      onLostPointerCapture={onPointerCancel}
      onContextMenu={onContextMenu}
    >
      <div className="board-stage" style={{ width: stageWidth, height: stageHeight }}>
        <div
          ref={boardRef}
          data-tool={isGm ? tool : undefined}
          className={`board ${isGm ? 'board-gm' : 'board-player'} active-layer-${activeLayer} ${hexBoard ? 'board-hex-grid' : ''} ${gridVisible ? '' : 'board-grid-hidden'} ${fitToViewport ? 'board-fit' : ''} ${background.src ? 'board-has-art' : ''}`}
          style={{
            width,
            height,
            '--tile': `${tile}px`,
            // Overlays divide by --zoom (the settled stroke zoom) to keep strokes
            // constant on screen on the GM board and the TV.
            '--zoom': strokeZoom,
            '--authored-grid-color': grid.color || undefined,
            '--lighting-darkness': isGm ? undefined : lighting.darkness,
            '--authored-grid-width': !isGm || grid.thickness !== defaultGridAppearance.thickness ? `${grid.thickness}px` : undefined,
            transform: `translate(${rotationOffset.x}px, ${rotationOffset.y}px) rotate(${normalizedRotation}deg) scale(${scale})`,
          }}
          onPointerDown={onBoardPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onDragStart={isGm ? (event) => event.preventDefault() : undefined}
        >
          {background.src && (
            background.type === 'video' ? (
              <video
                ref={backgroundVideoRef}
                key={background.src}
                className="board-background"
                src={background.src}
                autoPlay
                loop
                muted={background.muted !== false}
                playsInline
                preload="auto"
                draggable="false"
                onTimeUpdate={(event) => loopBackgroundVideo(event.currentTarget)}
                style={mapMediaStyle}
              />
            ) : (
              <img
                decoding="async"
                className="board-background"
                src={background.src}
                alt=""
                draggable="false"
                style={mapMediaStyle}
              />
            )
          )}
          {tool === 'background' && view === 'dm' && background.src && !background.fitToBoard && (
            <div
              className="background-resize-handle"
              style={{
                left: background.x + width * background.scale - 12,
                top: background.y + height * background.scale - 12,
              }}
            />
          )}
          <svg className="drawing-layer" width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
            <defs>
              <marker id="arrow" markerWidth="12" markerHeight="12" refX="8" refY="4" orient="auto" markerUnits="strokeWidth">
                <path d="M0,0 L8,4 L0,8 Z" fill="#f8fafc" />
              </marker>
              {lighting.enabled && <React.Fragment key={lightingKey}>{lightingDefs}</React.Fragment>}
              {darknessKey && renderDarknessDefs(tvVisibility, darknessKey, width, height)}
              {occluderMask && (tvVisibility.occluderIds.size > 0 || tvVisibility.pointZones.length > 0) && (
                <mask id={occluderMaskId} maskUnits="userSpaceOnUse" x={0} y={0} width={width} height={height}>
                  {tvVisibility.baseScene.viewers.map(({ id, los }) => los &&
                    <polygon key={id} points={los.points} fill="white" />)}
                </mask>
              )}
            </defs>
            {gridGeometry}
            {displayDrawings.map((drawing) => renderDraggedGroupItem('drawing', drawing,
              <CommittedDrawing key={drawing.id} drawing={drawing} tile={tile} gridMode={grid.mode}
                selected={isSelected('drawing', drawing.id)} motion={boardObjectMotion.drawings[drawing.id]} />
            ))}
            {boardObjectMotion.exiting.drawings.map((drawing) => renderDrawing(drawing, tile, board, false, { className: 'player-object-exit player-svg-motion' }, `exiting-drawing-${drawing.id}`))}
            {drag?.type === 'draw' && <LiveStroke ref={liveStrokeRef} tile={tile} color={drawColor} layer={drawLayer} />}
            {liveMarquee && (
              <rect
                className="marquee-selection"
                x={liveMarquee.x * tile}
                y={liveMarquee.y * tile}
                width={liveMarquee.w * tile}
                height={liveMarquee.h * tile}
              />
            )}
            {liveShape && renderLiveShape(liveShape, tile, board)}
            {isGm && <React.Fragment key={lightingKey}>{lightingOverlay}</React.Fragment>}
            {lightMarkers}
            {(isGm || !lighting.enabled) && spellEffects}
            {isGm && spellPlacement && (
              <SpellPlacementPreview key={spellPlacement.placement.armId} {...spellPlacement} boardRef={boardRef}
                board={board} tile={tile} scale={scale} width={width} height={height} backgroundSrc={spellBackgroundSrc} />
            )}
            {view === 'dm' && displayWalls.filter((wall) => !importedWallSources.includes(wall.source) || activeLayer === 'walls' || isSelected('wall', wall.id)).map((wall) => renderDraggedGroupItem('wall', wall, renderLightingWall(wall, tile, selected, false, isSelected('wall', wall.id), Boolean(background.src))))}
            {isGm && renderedDoors}
          </svg>
          {lighting.enabled && view === 'player' && lightingScene.ambient === 'dark' && (
            // Darkvision sees darkness only in shades of grey. A separate layer so
            // the saturation blend reaches the map beneath the drawing layer.
            <svg className="lighting-grayscale-layer" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
              <rect x="0" y="0" width={width} height={height} fill="#808080" key={lightingKey} mask={`url(#shade-gray-${lightingKey})`} />
            </svg>
          )}

          {!isGm && lighting.enabled && (
            <svg className="lighting-player-layer" width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
              {lightingOverlay}
            </svg>
          )}

          {[...displayTokens, ...boardObjectMotion.exiting.tokens].map((token) => {
            if (token.exiting && tvVisibility && (tvVisibility.hidesToken(token)
              || tvVisibility.hidesToken(board.tokens.find(({ id }) => id === token.id) ?? token))) return null;
            const motion = token.exiting
              ? { className: 'player-object-exit player-token-motion' }
              : boardObjectMotion.tokens[token.id] || {};
            const footprint = tokenFootprint(token);
            const tokenBox = tokenPixelBox(token, board);
            const vehiclePreview = drag?.id === token.id ? drag.vehicleImagePatch : null;
            const vehicleImage = token.vehicle?.backgroundImage || token.image;
            const isVehicle = token.tokenKind === 'vehicle';
            const fullImage = token.image;
            const renderedEdge = Math.max(tokenBox.width, tokenBox.height) * scale * devicePixelRatio;
            const thumbnail = !isVehicle && renderedEdge <= 192 ? token.thumbnail : '';
            const fallBackToFullImage = thumbnail ? (event) => {
              const image = event.currentTarget;
              if (image.getAttribute('src') !== fullImage) image.src = fullImage;
            } : undefined;
            const isHexToken = token.tokenKind === 'hex50';
            const vehicleRotation = token.vehicle?.rotation || 0;
            const vehicleRotatesSideways = vehicleRotation === 90 || vehicleRotation === 270;
            const vehicleSurfaceWidth = (vehicleRotatesSideways ? footprint.height : footprint.width) * tile;
            const vehicleSurfaceHeight = (vehicleRotatesSideways ? footprint.width : footprint.height) * tile;
            const vehicleImageOffsetX = vehiclePreview?.imageOffsetX ?? (Number(token.vehicle?.imageOffsetX) || 0);
            const vehicleImageOffsetY = vehiclePreview?.imageOffsetY ?? (Number(token.vehicle?.imageOffsetY) || 0);
            const vehicleImageScale = Math.max(0.25, Math.min(4, Number(token.vehicle?.imageScale) || 1));
            const sight = tvVisibility?.sight.get(token.id);
            const lightClass = !sight || sight.level === 'bright' ? '' : sight.level === 'dark' ? 'token-light-dark' : sight.grayscale ? 'token-light-dim token-light-gray' : 'token-light-dim';
            // Sensed but not seen: only a location marker, with nothing that
            // identifies the creature in the page: a fixed one-cell marker
            // centred on the token (so its size doesn't leak either). A token
            // animating out of the player's lit view gets the same anonymous
            // marker, so its name never appears in the page while it fades.
            const anonymousExit = view === 'player' && lighting.enabled && token.exiting && !isPartyViewer(token);
            if (anonymousExit || (sight?.sensed && !isPartyViewer(token))) {
              const markerLeft = tokenBox.left + tokenBox.width / 2 - tile / 2;
              const markerTop = tokenBox.top + tokenBox.height / 2 - tile / 2;
              return (
                <span
                  key={token.exiting ? `exiting-token-${token.id}` : `sensed-${token.id}`}
                  className={`map-token token-sensed ${sight?.lifted ? 'tv-sensed-token' : ''} ${motion.className || ''}`}
                  data-light="sensed"
                  role="img"
                  aria-label="Unseen creature sensed nearby"
                  style={{ left: markerLeft, top: markerTop, width: tile, height: tile, '--tile-size': `${tile}px`, '--token-size': `${tile}px`, ...motion.style }}
                />
              );
            }
            const mark = !token.exiting && tvCombat?.marks.get(token.id);
            const invisibleClass = token.invisible ? 'token-invisible' : '';
            const hasTurn = isGm && board.combat.active && board.combat.order[board.combat.turn]?.tokenId === token.id;
            const hasHexFrame = isGm && isHexToken;
            const tokenSelected = isSelected('token', token.id);
            const initialsTone = view === 'player' && !fullImage && !isVehicle ? tokenInitialsTone(token.color) : null;
            const tokenButton = (
            <button
              key={token.exiting ? `exiting-token-${token.id}` : token.id}
              className={`map-token token-${token.layer}${hasTurn ? ' combat-turn' : ''} ${sight?.lifted ? 'tv-sensed-token' : ''} ${tvVisibility?.partyIds.has(token.id) ? 'tv-party-token' : ''} ${token.image && !isVehicle ? 'token-image' : ''} ${isVehicle ? 'vehicle-token' : ''} ${isHexToken ? 'hex50-token' : ''} ${isVehicle && view === 'player' ? 'vehicle-token-player' : ''} ${vehicleImage && isVehicle ? 'has-vehicle-image' : ''} ${!token.visible ? 'token-hidden' : ''} ${tokenSelected ? 'selected' : ''} ${lightClass} ${invisibleClass} ${motion.className || ''}`}
              data-drag-item={isGm && !hasHexFrame ? `token:${token.id}` : undefined}
              aria-label={mark?.name}
              data-token-id={isGm ? undefined : token.id}
              data-light={sight?.level}
              style={{
                left: hasHexFrame ? 0 : tokenBox.left,
                top: hasHexFrame ? 0 : tokenBox.top,
                width: tokenBox.width,
                height: tokenBox.height,
                backgroundColor: token.image || isVehicle || (isHexToken && !isGm) ? 'transparent' : token.color,
                '--ov-hex-fill': isHexToken && !isGm && !token.image ? token.color : undefined,
                '--tile-size': `${tile}px`,
                '--token-size': `${Math.min(tokenBox.width, tokenBox.height)}px`,
                '--vehicle-surface-width': `${vehicleSurfaceWidth}px`,
                '--vehicle-surface-height': `${vehicleSurfaceHeight}px`,
                ...motion.style,
              }}
              title={`${token.label} (${token.layer})`}
              disabled={token.exiting}
            >
              {isVehicle ? (
                <>
                  <span
                    className="vehicle-token-rotator"
                    style={{
                      transform: `translate(-50%, -50%) rotate(${vehicleRotation}deg)`,
                    }}
                  >
                    <span className="vehicle-token-surface">
                      {vehicleImage && (
                        <img
                          decoding="async"
                          className="vehicle-token-image"
                          src={vehicleImage}
                          alt=""
                          draggable="false"
                          style={{ transform: `translate(${vehicleImageOffsetX}px, ${vehicleImageOffsetY}px) scale(${vehicleImageScale})` }}
                        />
                      )}
                    </span>
                    {view === 'dm' && <span className="vehicle-token-grid" />}
                  </span>
                </>
              ) : fullImage ? <img decoding="async" src={thumbnail || fullImage} onError={fallBackToFullImage} alt="" draggable="false" /> : (
                <>
                  {view === 'player' && <span className={`token-initials token-initials-${initialsTone}`} aria-hidden="true">{tokenInitials(token.label)}</span>}
                  <span className="token-label">{token.label}</span>
                </>
              )}
              {mark && <TokenMarks mark={mark} />}
            </button>
            );
            if (!hasHexFrame) return tokenButton;
            return (
              <div key={token.id} className={`hex-token-frame ${token.visible ? '' : 'token-hidden'}`}
                style={tokenBox} data-drag-item={`token:${token.id}`}>
                <svg className="hex-token-rings" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                  {hasTurn && <polygon className="hex-turn" points={hexTokenRingPoints} />}
                  {tokenSelected && <polygon className="hex-token-gap" points={hexTokenRingPoints} />}
                  <polygon className="hex-token-outer" points={hexTokenRingPoints} />
                  <polygon className="hex-token-inner" points={hexTokenRingPoints} />
                </svg>
                {tokenSelected && (
                  <svg className="hex-token-selection" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                    <polygon points={hexTokenRingPoints} />
                  </svg>
                )}
                {tokenButton}
              </div>
            );
          })}
          {!isGm && lighting.enabled && (
            <svg className="tv-los-layer" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
              <rect className="lighting-darkness" width={width} height={height} mask={`url(#shade-dark-${lightingKey})`} />
            </svg>
          )}
          {!isGm && (tvVisibility.occluderIds.size > 0 || tvVisibility.pointZones.length > 0) && (
            <svg className="spell-occluder-layer" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
              <g mask={occluderMask}>
                <g mask={darknessPaintMask('opaque')}>
                  {tvVisibility.pointZones.map(({ id, points }) => <polygon key={id} points={points} className="tv-point-void" />)}
                </g>
              </g>
              <SpellEffectsLayer board={board} tile={tile} isGm={false} opaque timeline={occluderTimeline} mask={occluderMask}
                darknessMask={darknessPaintMask('opaque')} seenTokenIds={tvVisibility.admittedCasters}
                occluderIds={tvVisibility.occluderIds} openHuts={tvVisibility.openHuts} mode={mode} motionOk={motionOk} />
              {hasDarknessReveal && (
                <g className="tv-darkness-reveal" mask={darknessPaintMask('revealed')}>
                  <rect className="tv-point-void" width={width} height={height} />
                  <g className="tv-darkness-map">
                    {background.src && (
                      <foreignObject width={width} height={height}>
                        {background.type === 'video' ? (
                          <video className="tv-darkness-art" src={background.src} style={mapMediaStyle} muted loop autoPlay playsInline
                            onLoadedMetadata={(event) => {
                              event.currentTarget.currentTime = backgroundVideoRef.current?.currentTime || 0;
                            }} />
                        ) : (
                          <img className="tv-darkness-art" src={background.src} alt="" style={mapMediaStyle} />
                        )}
                      </foreignObject>
                    )}
                    {darknessGrid}
                  </g>
                  <rect width={width} height={height} fill="#000" opacity={0.28} />
                </g>
              )}
            </svg>
          )}
          {!isGm && (displayDoors.length > 0 || boardObjectMotion.exiting.doors.length > 0 || board.liveMeasurement) && (
            <svg className="tv-door-layer" width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
              {renderedDoors}
              {board.liveMeasurement && renderLiveShape({ type: 'ruler', ...board.liveMeasurement }, tile, board)}
            </svg>
          )}
          {selectionGeometry && <SpellSelectionOutline geometry={selectionGeometry} board={board} effect={{ ...selectionEffect, ...effectPatch }}
            preview={Boolean(effectPatch)} width={width} height={height} scale={scale} onDrag={beginEffectDrag} />}
          {isGm && <SpellEffectLabels board={board} tile={tile} scale={scale} strokeZoom={strokeZoom} />}
          <PointerOverlay key={board.id} controller={pointer} boardId={board.id} isGm={isGm}
            active={isGm && tool === 'pointer'} stage={stage} playerBoardId={playerBoardId} tile={tile} scale={scale} />
          {tokenPrompt && (
            <div className="context-menu token-prompt" style={{ left: tokenPrompt.x, top: tokenPrompt.y }} onPointerDown={(event) => event.stopPropagation()}>
              <span className="token-prompt-title">Add a token here</span>
              <button onClick={() => { onRequestNewToken?.(tokenPrompt.cell); setTokenPrompt(null); }}>New token…</button>
              <button onClick={() => { onRequestLibraryToken?.(tokenPrompt.cell); setTokenPrompt(null); }}>From library…</button>
            </div>
          )}
          {lockedDoorAlert && (
            <div className="door-alert" style={{ left: lockedDoorAlert.x, top: lockedDoorAlert.y }}>
              Locked
            </div>
          )}
        </div>
      </div>
    </div>
    {selectionGeometry && <SpellEffectFloatBar board={board} effect={selectionEffect} geometry={selectionGeometry}
      scale={scale} shellRef={shellRef} boardRef={boardRef} onDrag={beginEffectDrag} onRotate={onRotateEffect} onPin={onPinEffect}
      onDuplicate={() => onDuplicateSelection(effectTarget)} onDelete={() => onDeleteSelection(effectTarget)} />}
    {contextMenu && createPortal((() => {
      const target = contextMenu.target;
      const menuToken = target?.type === 'token' && board.tokens.find(({ id }) => id === target.id);
      const menuTokenDead = menuToken && healthState(menuToken) === 'dead';
      const menuItems = target?.type === 'multi' ? target.items : target ? [target] : [];
      const entityLayers = new Set(menuItems.flatMap((item) => {
        const entity = item.type === 'token' ? board.tokens.find((candidate) => candidate.id === item.id) : item.type === 'drawing' ? board.drawings.find((candidate) => candidate.id === item.id) : null;
        return entity ? [entity.layer === 'dm' ? 'dm' : 'player'] : [];
      }));
      const layerLabel = target?.type === 'multi' ? 'Move all to' : 'Move to';
      const run = (action) => {
        action();
        setContextMenu(null);
        shellRef.current?.focus({ preventScroll: true });
      };
      return (
        <div ref={menuRef} className="context-menu board-context-menu" role="menu" aria-label={target ? 'Selection actions' : 'Board actions'} style={{ position: 'fixed', left: contextMenu.x, top: contextMenu.y, zIndex: 1000, maxHeight: 'calc(100dvh - 16px)', overflowY: 'auto' }} onContextMenu={(event) => event.preventDefault()} onKeyDown={(event) => {
          if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
            event.preventDefault();
            const buttons = [...event.currentTarget.querySelectorAll('button')];
            const index = buttons.indexOf(document.activeElement);
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
            buttons[next]?.focus();
          } else if (event.key === 'Tab') {
            event.preventDefault();
            setContextMenu(null);
            shellRef.current?.focus({ preventScroll: true });
          }
        }}>
          <span className="context-menu-heading">{target?.type === 'multi' ? `${menuItems.length} selected objects` : target ? `${target.type === 'wall' ? 'Wall' : target.type === 'door' ? 'Door' : target.type === 'drawing' ? 'Drawing' : 'Token'} actions` : 'Board navigation'}</span>
          {target && <button type="button" role="menuitem" onClick={() => run(() => onDuplicateSelection(target))}>Duplicate <kbd>Ctrl/⌘ D</kbd></button>}
          {menuToken && onSetDead && <button type="button" role="menuitem" onClick={() => run(() => onSetDead(menuToken, !menuTokenDead))}>
            {menuTokenDead ? 'Mark alive' : 'Mark dead'}
          </button>}
          {target?.type === 'door' && <button type="button" role="menuitem" onClick={() => run(() => onToggleDoor(target.id))}>Toggle open / closed</button>}
          {entityLayers.size > 0 && <div className="context-menu-divider" role="separator" />}
          {entityLayers.has('player') && <button type="button" role="menuitem" onClick={() => run(() => onChangeSelectionLayer?.(target, 'dm'))}>{layerLabel} GM layer</button>}
          {entityLayers.has('dm') && <button type="button" role="menuitem" onClick={() => run(() => onChangeSelectionLayer?.(target, 'player'))}>{layerLabel} Token layer</button>}
          {target && <><div className="context-menu-divider" role="separator" /><button type="button" role="menuitem" className="context-menu-danger" onClick={() => run(() => onDeleteSelection(target))}>Delete selection</button></>}
          {!target && <>
            {view === 'dm' && onToolChange && <><button type="button" role="menuitem" onClick={() => run(() => onToolChange('select'))}>Select tool <kbd>V</kbd></button><button type="button" role="menuitem" onClick={() => run(() => onToolChange('pan'))}>Hand tool <kbd>H</kbd></button><div className="context-menu-divider" role="separator" /></>}
            <button type="button" role="menuitem" onClick={() => run(fitBoard)}>Fit board <kbd>0</kbd></button>
            <button type="button" role="menuitem" onClick={() => run(() => zoomAt(1))}>Reset zoom to 100%</button>
          </>}
        </div>
      );
    })(), document.body)}
    </>
  );
}

function isEditableTarget(target) {
  return target instanceof Element && Boolean(target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]'));
}

function doorFromPoint(point) {
  const cell = {
    x: Math.max(0, Math.floor(point.x)),
    y: Math.max(0, Math.floor(point.y)),
  };
  const localX = point.x - cell.x;
  const localY = point.y - cell.y;
  const edge = nearestDoorEdge(localX, localY, cell);
  const segment = edge.orientation === 'h'
    ? [[edge.x, edge.y], [edge.x + 1, edge.y]]
    : [[edge.x, edge.y], [edge.x, edge.y + 1]];
  return {
    id: uid('door'),
    type: 'door',
    position: {
      x: (segment[0][0] + segment[1][0]) / 2,
      y: (segment[0][1] + segment[1][1]) / 2,
    },
    edge,
    state: 'closed',
    isLocked: false,
    lightingSegment: segment,
  };
}

function nearestDoorEdge(localX, localY, cell) {
  return [
    { orientation: 'h', x: cell.x, y: cell.y, distance: localY },
    { orientation: 'h', x: cell.x, y: cell.y + 1, distance: 1 - localY },
    { orientation: 'v', x: cell.x, y: cell.y, distance: localX },
    { orientation: 'v', x: cell.x + 1, y: cell.y, distance: 1 - localX },
  ].sort((a, b) => a.distance - b.distance)[0];
}

function renderBoardGrid(board, isGm) {
  if (isHexBoard(board)) {
    const cells = [];
    for (let y = -1; y <= board.rows; y += 1) {
      for (let x = -1; x <= board.columns; x += 1) {
        cells.push(<polygon key={`hex-${x}-${y}`} className="hex-grid-cell" points={hexPolygonPoints({ x, y }, board)} />);
      }
    }
    return <g className="hex-grid-layer">{cells}</g>;
  }
  if (!isGm) return null;
  const { rows, columns, tileSize: tile } = board;
  const lines = [];
  for (let x = 0; x < columns; x += 1) lines.push(`M${x * tile},0v${rows * tile}`);
  for (let y = 0; y < rows; y += 1) lines.push(`M0,${y * tile}h${columns * tile}`);
  return <path className="square-grid-lines" d={lines.join(' ')} />;
}

// Leave room for the 250 ms project save debounce to fire during a drag.
const LIVE_RULER_INTERVAL_MS = 275;

function createLiveRuler(start, publish) {
  let latest = start;
  let publishedEnd = start;
  let lastPublishedAt = -Infinity;
  let timer = null;
  let cleared = false;

  const flush = () => {
    timer = null;
    if (latest.x === publishedEnd.x && latest.y === publishedEnd.y) return;
    publishedEnd = latest;
    publish({ start, end: latest });
    lastPublishedAt = performance.now();
  };

  return {
    update(end) {
      if (cleared) return;
      latest = end;
      if (timer !== null) return;
      const remaining = LIVE_RULER_INTERVAL_MS - (performance.now() - lastPublishedAt);
      if (remaining > 0) timer = window.setTimeout(flush, Math.ceil(remaining));
      else flush();
    },
    clear() {
      if (cleared) return;
      cleared = true;
      window.clearTimeout(timer);
      publish(null);
    },
  };
}

function clearPointerFrame(frame) {
  if (frame.id !== null) cancelAnimationFrame(frame.id);
  frame.id = null;
  frame.latest = null;
  frame.strokeSamples = [];
}

function clearTokenPreview(drag) {
  for (const element of drag?.previewElements || []) {
    element.style.translate = '';
    element.classList.remove('token-dragging');
  }
}

function strokePath(points, tile) {
  return points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x * tile} ${point.y * tile}`).join(' ');
}

function LiveStroke({ ref, tile, color, layer }) {
  const [path, setPath] = useState('');
  useImperativeHandle(ref, () => ({
    show: (points) => setPath(strokePath(points, tile)),
  }), [tile]);
  return <path className={layer === 'dm' ? 'drawing-gm' : 'drawing-player'} d={path} fill="none"
    stroke={color} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />;
}

const committedPaths = new WeakMap();

const CommittedDrawing = React.memo(function CommittedDrawing({ drawing, tile, gridMode, selected, motion }) {
  return renderDrawing(drawing, tile, { tileSize: tile, gridMode }, selected, motion);
});

function renderDrawing(drawing, tile, board, isSelected, motion = {}, keyOverride = null) {
  const className = `${drawing.layer === 'dm' ? 'drawing-gm' : 'drawing-player'} ${isSelected ? 'selected-drawing' : ''} ${motion.className || ''}`.trim();
  if (drawing.type === 'path') {
    let path = committedPaths.get(drawing);
    if (path?.tile !== tile) {
      path = { tile, d: strokePath(drawing.points, tile) };
      committedPaths.set(drawing, path);
    }
    return (
      <path
        key={keyOverride || drawing.id}
        className={className}
        style={motion.style}
        d={path.d}
        fill="none"
        stroke={drawing.color}
        strokeWidth={isSelected ? drawing.strokeWidth + 2 : drawing.strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    );
  }
  if (drawing.type === 'measurement') {
    return renderMeasurement(drawing, tile, board, isSelected, motion, keyOverride);
  }
  return renderStoredShape(drawing, tile, board, isSelected, motion, keyOverride);
}

function renderMeasurement(drawing, tile, board, isSelected = false, motion = {}, keyOverride = null) {
  const start = drawing.start;
  const end = drawing.end;
  const startCenter = cellCenterPixels(start, board);
  const endCenter = cellCenterPixels(end, board);
  const x1 = startCenter.x;
  const y1 = startCenter.y;
  const x2 = endCenter.x;
  const y2 = endCenter.y;
  return (
    <g key={keyOverride || drawing.id} className={`${isSelected ? 'selected-drawing' : ''} ${motion.className || ''}`.trim()} style={motion.style}>
      <line
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke={drawing.color || '#f8fafc'}
        strokeWidth={isSelected ? (drawing.strokeWidth || 4) + 2 : drawing.strokeWidth || 4}
        strokeLinecap="round"
        markerEnd="url(#arrow)"
      />
      <MeasureLabel x={(x1 + x2) / 2 + 8} y={(y1 + y2) / 2 - 8} text={`${feetBetween(start, end, board)} ft`} />
    </g>
  );
}

function renderStoredShape(drawing, tile, board, isSelected = false, motion = {}, keyOverride = null) {
  const box = shapeBox(drawing);
  const x = box.x * tile;
  const y = box.y * tile;
  const w = box.w * tile;
  const h = box.h * tile;
  const common = {
    key: `${drawing.id}-shape`,
    className: `${drawing.layer === 'dm' ? 'drawing-gm' : 'drawing-player'} ${isSelected ? 'selected-drawing' : ''}`.trim(),
    fill: drawing.fill,
    stroke: drawing.color,
    strokeWidth: isSelected ? drawing.strokeWidth + 2 : drawing.strokeWidth,
  };
  const label = shapeMeasurement(drawing, board);

  if (drawing.shape === 'circle') {
    return (
      <g key={keyOverride || drawing.id} className={motion.className} style={motion.style}>
        <ellipse {...common} cx={x + w / 2} cy={y + h / 2} rx={w / 2} ry={h / 2} />
        <MeasureLabel x={x + w / 2} y={y + h / 2} text={label} />
      </g>
    );
  }
  if (drawing.shape === 'cone') {
    const cone = coneTemplate(drawing);
    const points = [
      `${cone.start.x * tile},${cone.start.y * tile}`,
      ...cone.arc.map((point) => `${point.x * tile},${point.y * tile}`),
    ].join(' ');
    return (
      <g key={keyOverride || drawing.id} className={motion.className} style={motion.style}>
        <polygon {...common} points={points} />
        <MeasureLabel x={cone.label.x * tile} y={cone.label.y * tile} text={label} />
      </g>
    );
  }
  return (
    <g key={keyOverride || drawing.id} className={motion.className} style={motion.style}>
      <rect {...common} x={x} y={y} width={w} height={h} rx="4" />
      <MeasureLabel x={x + w / 2} y={y + h / 2} text={label} />
    </g>
  );
}

function renderLiveShape(shape, tile, board) {
  const start = shape.start;
  const end = shape.end;
  if (shape.type === 'wall') {
    return renderLightingWall({ id: 'live-wall', start, end }, tile, null, true, false, Boolean(board.background?.src));
  }
  if (shape.type === 'light' || shape.type === 'light-hide') {
    const box = revealBox(shape);
    return <rect key="live-light" className={shape.type === 'light-hide' ? 'live-light-hide' : 'live-light-reveal'} x={box.x * tile} y={box.y * tile} width={box.w * tile} height={box.h * tile} rx="4" />;
  }
  if (shape.type === 'ruler') {
    return renderMeasurement({ id: 'live-ruler', type: 'measurement', start, end, color: '#f8fafc', strokeWidth: 4 }, tile, board);
  }
  return renderStoredShape({
    id: 'live-shape',
    type: 'shape',
    shape: shape.type === 'shape' ? 'rect' : shape.type,
    color: '#f8fafc',
    fill: 'rgba(248, 250, 252, 0.14)',
    strokeWidth: 3,
    start,
    end,
  }, tile, board);
}

const importedWallSources = ['dungeon-scrawl', 'inkarnate'];

// GM boards draw only what shows: the halo only over map art, and the endpoint
// handles only on the selected or live wall. Fewer nodes keep zoom restyles cheap.
function renderLightingWall(wall, tile, selected = null, isLive = false, selectedOverride = false, halo = false) {
  const points = wallEndpoints(wall, tile);
  const isSelected = selectedOverride || (selected?.type === 'wall' && selected.id === wall.id);
  return (
    <g key={`wall-${wall.id}`} className={`${isLive ? 'live-light-wall' : 'lighting-wall'} ${isSelected ? 'selected-lighting-wall' : ''}`}>
      {halo && <line className="wall-halo" x1={points.x1} y1={points.y1} x2={points.x2} y2={points.y2} />}
      <line x1={points.x1} y1={points.y1} x2={points.x2} y2={points.y2} />
      {(isSelected || isLive) && (
        <>
          <circle cx={points.x1} cy={points.y1} r="5" />
          <circle cx={points.x2} cy={points.y2} r="5" />
        </>
      )}
    </g>
  );
}

function renderDoor(door, tile, view, isSelected, strokeZoom, motion = {}, keyOverride = null) {
  const x = door.position.x * tile;
  const y = door.position.y * tile;
  const isOpen = door.state === 'open';
  const isLocked = door.state === 'locked' || door.isLocked;
  const [start, end] = door.lightingSegment || [[0, 0], [0, 0]];
  const dx = end[0] - start[0], dy = end[1] - start[1];
  const rotation = dx || dy ? Math.atan2(dy, dx) * 180 / Math.PI : door.edge?.orientation === 'v' ? 90 : 0;
  const hasSegment = dx !== 0 || dy !== 0;
  const doorWidth = (view === 'dm' && hasSegment) || door.source === 'dungeon-scrawl'
    ? Math.max(10, Math.hypot(dx, dy) * tile)
    : 26;
  const hinge = -doorWidth / 2;
  // Keep the GM jambs at least as long on screen as they are at 100%.
  const jambHalfLength = 5 / Math.min(1, strokeZoom);
  const openAngle = 28;
  const openRadians = openAngle * Math.PI / 180;
  return (
    <g key={keyOverride || `door-${door.id}`} className={`door-icon door-${isLocked ? 'locked' : door.state} ${isSelected ? 'selected-door' : ''} ${motion.className || ''}`} style={motion.style} transform={`translate(${x} ${y}) rotate(${isOpen && view === 'player' ? rotation + 28 : rotation})`}>
      <title>{isLocked && view === 'player' ? 'Locked' : `Door: ${door.state}`}</title>
      {view === 'dm' ? (
        <>
          <line className="door-leaf" x1={hinge} x2={doorWidth / 2} y1="0" y2="0"
            transform={isOpen ? `rotate(${openAngle} ${hinge} 0)` : undefined} />
          {isOpen && (
            <path className="door-swing"
              d={`M${doorWidth / 2},0 A${doorWidth},${doorWidth} 0 0 1 ${hinge + doorWidth * Math.cos(openRadians)},${doorWidth * Math.sin(openRadians)}`} />
          )}
          <path className="door-jamb" d={`M${hinge},${-jambHalfLength}V${jambHalfLength} M${doorWidth / 2},${-jambHalfLength}V${jambHalfLength}`} />
        </>
      ) : (
        <>
          <rect x={-doorWidth / 2} width={doorWidth} />
          <circle cx={doorWidth / 2 - 5} cy="0" />
        </>
      )}
    </g>
  );
}

function marqueeBounds(drag) {
  const x = Math.min(drag.start.x, drag.end.x);
  const y = Math.min(drag.start.y, drag.end.y);
  return { x, y, w: Math.abs(drag.end.x - drag.start.x), h: Math.abs(drag.end.y - drag.start.y) };
}

function selectablesInBounds(bounds, board, tokens, drawings, walls, doors) {
  return [
    ...tokens.map((token) => ({ type: 'token', id: token.id, bounds: selectableBounds(token, 'token') })),
    ...drawings.map((drawing) => ({ type: 'drawing', id: drawing.id, bounds: selectableBounds(drawing, 'drawing') })),
    ...walls.map((wall) => ({ type: 'wall', id: wall.id, bounds: selectableBounds(wall, 'wall') })),
    ...doors.map((door) => ({ type: 'door', id: door.id, bounds: selectableBounds(door, 'door') })),
  ]
    .filter((item) => item.bounds && boundsOverlap(bounds, item.bounds))
    .map(({ type, id }) => ({ type, id }));
}

function boundsOverlap(a, b) {
  return a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y;
}


function visibleTokensForLayer(tokens, activeLayer) {
  if (activeLayer === 'gm') return tokens.filter((token) => token.layer === 'dm');
  if (activeLayer === 'token') return tokens.filter((token) => token.layer === 'player');
  return [];
}

function useBoardObjectMotion(enabled, { tokens, drawings, doors }, tile, gridMode) {
  const previousRef = useRef(null);
  const clearTimerRef = useRef(null);
  const [motion, setMotion] = useState(emptyMotionState);

  useEffect(() => () => {
    if (clearTimerRef.current) window.clearTimeout(clearTimerRef.current);
  }, []);

  useLayoutEffect(() => {
    if (!enabled) {
      previousRef.current = null;
      if (clearTimerRef.current) window.clearTimeout(clearTimerRef.current);
      setMotion((currentMotion) => hasMotionState(currentMotion) ? emptyMotionState() : currentMotion);
      return undefined;
    }

    const current = snapshotBoardObjects({ tokens, drawings, doors }, tile, { tileSize: tile, gridMode });
    const previous = previousRef.current;
    previousRef.current = current;

    if (!previous) return undefined;

    const nextMotion = buildBoardObjectMotion(previous, current);
    if (!nextMotion.hasChanges) return undefined;

    setMotion(nextMotion.state);
    if (clearTimerRef.current) window.clearTimeout(clearTimerRef.current);
    clearTimerRef.current = window.setTimeout(() => {
      clearTimerRef.current = null;
      setMotion(emptyMotionState());
    }, 360);
    return undefined;
  }, [enabled, tokens, drawings, doors, tile, gridMode]);

  return motion;
}

function emptyMotionState() {
  return {
    tokens: {},
    drawings: {},
    doors: {},
    exiting: {
      tokens: [],
      drawings: [],
      doors: [],
    },
  };
}

function hasMotionState(state) {
  return Boolean(
    Object.keys(state.tokens).length
      || Object.keys(state.drawings).length
      || Object.keys(state.doors).length
      || state.exiting.tokens.length
      || state.exiting.drawings.length
      || state.exiting.doors.length,
  );
}

// Board edits replace items, so exiting animations can retain their old references.
function snapshotBoardObjects(collections, tile, board) {
  return {
    tokens: snapshotById(collections.tokens, (token) => ({
      center: tokenCenterPixels(token, board),
      item: token,
    })),
    drawings: snapshotById(collections.drawings, (drawing) => ({
      center: boundsCenter(selectableBounds(drawing, 'drawing'), tile),
      item: drawing,
    })),
    doors: snapshotById(collections.doors, (door) => ({
      center: {
        x: door.position.x * tile,
        y: door.position.y * tile,
      },
      item: door,
    })),
  };
}

function snapshotById(items, makeSnapshot) {
  return Object.fromEntries(items.map((item) => [item.id, makeSnapshot(item)]));
}

function buildBoardObjectMotion(previous, current) {
  const state = emptyMotionState();
  let hasChanges = false;

  buildMotionForType('tokens', 'token', previous, current, state);
  buildMotionForType('drawings', 'svg', previous, current, state);
  buildMotionForType('doors', 'door', previous, current, state);

  hasChanges = hasMotionState(state);

  return { hasChanges, state };
}

function buildMotionForType(type, classType, previous, current, state) {
  Object.entries(current[type]).forEach(([id, item]) => {
    const oldItem = previous[type][id];
    if (!oldItem) {
      state[type][id] = { className: `player-object-enter player-${classType}-motion` };
      return;
    }

    const dx = oldItem.center.x - item.center.x;
    const dy = oldItem.center.y - item.center.y;
    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
      state[type][id] = {
        className: `player-object-move player-${classType}-motion`,
        style: {
          '--motion-x': `${dx}px`,
          '--motion-y': `${dy}px`,
        },
      };
    }
  });

  Object.entries(previous[type]).forEach(([id, item]) => {
    if (current[type][id]) return;
    state.exiting[type].push({ ...item.item, exiting: true });
  });
}

function boundsCenter(bounds, tile) {
  if (!bounds) return { x: 0, y: 0 };
  return {
    x: (bounds.x + bounds.w / 2) * tile,
    y: (bounds.y + bounds.h / 2) * tile,
  };
}

function renderDarknessDefs({ darknessZones, darknessSight, fogZones }, key, width, height) {
  const bounds = { maskUnits: 'userSpaceOnUse', x: 0, y: 0, width, height };
  const full = (fill) => <rect width={width} height={height} fill={fill} />;
  const paint = (zones, fill) => zones.map(({ id, points }, index) =>
    <polygon key={`${id}-${index}`} points={points} fill={fill} />);
  return <>
    <mask id={`${key}-light`} {...bounds}>
      {full('white')}
      {paint(darknessZones, 'black')}
    </mask>
    <mask id={`${key}-opaque`} {...bounds}>
      {full('white')}
      {paint(darknessSight, 'black')}
    </mask>
    <mask id={`${key}-sight`} {...bounds}>
      {paint(darknessSight, 'white')}
    </mask>
    <mask id={`${key}-revealed`} {...bounds}>
      <g mask={`url(#${key}-sight)`}>{paint(darknessZones, 'white')}</g>
      {paint(fogZones, 'black')}
    </mask>
    <mask id={`${key}-unrevealed`} {...bounds}>
      {full('white')}
      {paint(darknessZones, 'black')}
      {paint(darknessSight, 'white')}
    </mask>
  </>;
}

// Mask colours: white = seen. The paint operations come from the rules
// engine (lightingMaskRecipe), so the SVG can't drift from the visibility
// checks. Chromium doesn't always repaint nested masks whose contents change,
// so mask ids (and nodes) are keyed by the scene's geometry hash.
function renderLightingDefs(scene, key, width, height, tile, playerView) {
  const recipe = lightingMaskRecipe(scene);
  const full = (fill, extra = {}) => <rect x="0" y="0" width={width} height={height} fill={fill} {...extra} />;
  const maskProps = { maskUnits: 'userSpaceOnUse', maskContentUnits: 'userSpaceOnUse', x: 0, y: 0, width, height };
  const clipId = (polygon) => `clip-${key}-${polygon.id}`;
  const clips = new Map();
  recipe.viewers.forEach((viewer) => clips.set(viewer.los.id, viewer.los));
  [...recipe.viewers.flatMap((viewer) => [...viewer.dim, ...viewer.bright]), ...recipe.gray].forEach((op) => op.clip && clips.set(op.clip.id, op.clip));
  const paint = (ops, prefix) => ops.map((op, index) => {
    const shape = op.shape === 'full' ? full(op.fill, { key: `${prefix}-${index}` }) : <polygon key={`${prefix}-${index}`} points={op.shape.points} fill={op.fill} />;
    return op.clip ? <g key={`${prefix}-${index}`} clipPath={`url(#${clipId(op.clip)})`}>{shape}</g> : shape;
  });
  const viewerMask = (kind, viewer) => `seen-${kind}-${key}-${viewer.id}`;
  return (
    <>
      {[...clips.values()].map((polygon) => <clipPath key={polygon.id} id={clipId(polygon)}><polygon points={polygon.points} /></clipPath>)}
      {recipe.viewers.map((viewer) => (
        <React.Fragment key={`viewer-${viewer.id}`}>
          {['dim', 'bright'].map((kind) => (
            <mask key={kind} id={viewerMask(kind, viewer)} {...maskProps}>
              {full('black')}
              <g clipPath={`url(#${clipId(viewer.los)})`}>{paint(viewer[kind], `${kind}-${viewer.id}`)}</g>
            </mask>
          ))}
        </React.Fragment>
      ))}
      <mask id={`shade-dark-${key}`} {...maskProps}>
        {full('white')}
        {scene.reveals.map((reveal) => renderRevealHole(reveal, tile))}
        {scene.hiddenReveals.map((reveal) => renderRevealHole(reveal, tile, 'white'))}
        {recipe.viewers.map((viewer) => full('black', { key: `sd-${viewer.id}`, mask: `url(#${viewerMask('dim', viewer)})` }))}
      </mask>
      {playerView && <mask id={`seen-${key}`} {...maskProps}>
        {full('white')}
        {full('black', { mask: `url(#shade-dark-${key})` })}
      </mask>}
      <mask id={`shade-dim-${key}`} {...maskProps}>
        {full('black')}
        {recipe.viewers.map((viewer) => full('white', { key: `dd-${viewer.id}`, mask: `url(#${viewerMask('dim', viewer)})` }))}
        {recipe.viewers.map((viewer) => full('black', { key: `db-${viewer.id}`, mask: `url(#${viewerMask('bright', viewer)})` }))}
        {scene.reveals.map((reveal) => renderRevealHole(reveal, tile))}
      </mask>
      <mask id={`shade-gray-${key}`} {...maskProps}>
        {full('black')}
        {paint(recipe.gray, 'gray')}
        {scene.reveals.map((reveal) => renderRevealHole(reveal, tile))}
      </mask>
    </>
  );
}

// Unseen areas get the full darkness shade, areas the party only sees in dim
// light (lightly obscured) get a lighter shade, brightly seen areas none.
// Darkvision in darkness is dim *and* colourless.
function renderLightingOverlay(scene, boardId, width, height, darkness, view, spellEffects, darknessKey) {
  const dimShade = Math.min(0.6, darkness * 0.52);
  const isGm = view === 'dm';
  const fog = <rect className="lighting-darkness" x="0" y="0" width={width} height={height} mask={`url(#shade-dark-${boardId})`} />;
  return (
    <>
      <g className={isGm ? 'lighting-preview' : 'lighting-player'} data-ambient={scene.ambient}>
        <g mask={darknessKey ? `url(#${darknessKey}-light)` : undefined}>
          {scene.tints.map((light) => <polygon key={`tint-${light.id}`} className="lighting-tint" points={light.points} fill={light.color} opacity={light.intensity * 0.18} />)}
          <rect className="lighting-dim" x="0" y="0" width={width} height={height} fill={`rgba(0, 0, 0, ${dimShade})`} mask={`url(#shade-dim-${boardId})`} />
        </g>
        {!isGm && spellEffects}
      </g>
      {isGm && <>
        {fog}
        {scene.dimLights.map((light) => <polygon key={light.id} className="light-radius-ring dim-ring" points={light.points} />)}
        {scene.brightLights.map((light) => <polygon key={light.id} className="light-radius-ring bright-ring" points={light.points} />)}
      </>}
    </>
  );
}

function renderRevealHole(reveal, tile, fill = 'black') {
  const box = revealBox(reveal);
  return (
    <rect
      key={`reveal-${reveal.id}`}
      x={box.x * tile}
      y={box.y * tile}
      width={box.w * tile}
      height={box.h * tile}
      rx="8"
      fill={fill}
    />
  );
}

function tokenCenterPixels(token, board) {
  const center = tokenCenter(token, board);
  const tile = Number(board.tileSize) || 42;
  return { x: center.x * tile, y: center.y * tile };
}

function clampPoint(point, board) {
  return {
    x: Math.max(0, Math.min(board.columns, point.x)),
    y: Math.max(0, Math.min(board.rows, point.y)),
  };
}

function rotateDelta(dx, dy, degrees) {
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return {
    x: dx * cos - dy * sin,
    y: dx * sin + dy * cos,
  };
}

function getRotationOffset(rotation, width, height, scale) {
  if (rotation === 90) return { x: height * scale, y: 0 };
  if (rotation === 180) return { x: width * scale, y: height * scale };
  if (rotation === 270) return { x: 0, y: width * scale };
  return { x: 0, y: 0 };
}

function MeasureLabel({ x, y, text }) {
  return (
    <g className="measure-label">
      <rect x={x - 44} y={y - 13} width="88" height="26" rx="6" />
      <text x={x} y={y + 5} textAnchor="middle">{text}</text>
    </g>
  );
}
