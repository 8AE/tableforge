import { normalizeCombat, normalizeHp, normalizeTokenCombat } from './combatState.js';
import { normalizeSpellInspectorFields, normalizeSpellRound } from './spellState.js';

export const STORAGE_KEY = 'tableforge-board-state';
export const CHANNEL_KEY = 'tableforge-board-sync';
export const tileFeet = 5;
export const GRID_SQUARE_5FT = 'square-5ft';
export const GRID_HEX_50FT = 'hex-50ft';
export const gridModes = {
  [GRID_SQUARE_5FT]: { label: '5 ft square grid', feetPerCell: 5, shape: 'square' },
  [GRID_HEX_50FT]: { label: '50 ft hex grid', feetPerCell: 50, shape: 'hex', orientation: 'pointy-top' },
};
// color '' means the board has no grid colour of its own and follows the theme.
export const defaultGridAppearance = {
  visibleToDm: true,
  visibleToPlayers: true,
  color: '',
  thickness: 1,
};
// Boards saved before the theme grid stored this default as though it were chosen.
export const legacyDefaultGridColor = '#f5f3ed';
export const defaultLighting = {
  enabled: false,
  darkness: 1,
  // 5e ambient light for the whole board: 'bright', 'dim' or 'dark'.
  ambient: 'dark',
  snapWallsToGrid: false,
  reveals: [],
  hiddenReveals: [],
  walls: [],
  lights: [],
};
export const entityCapabilities = {
  token: { selectable: true, movable: true, deletable: true, editable: true, contextMenu: true },
  drawing: { selectable: true, movable: true, deletable: true, editable: true, contextMenu: true },
  wall: { selectable: true, movable: true, deletable: true, editable: true, contextMenu: true },
  door: { selectable: true, movable: true, deletable: true, editable: true, contextMenu: true },
};

export function uid(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function makeBoard(name = 'Blackstone Crossing', gridMode = GRID_SQUARE_5FT) {
  const grid = normalizeGrid({ mode: gridMode });
  return {
    id: uid('board'),
    name,
    grid,
    columns: 24,
    rows: 16,
    tileSize: 42,
    background: {
      src: '',
      type: 'image',
      muted: true,
      x: 0,
      y: 0,
      scale: 1,
      opacity: 0.72,
      fitToBoard: false,
    },
    lighting: { ...defaultLighting },
    doors: [],
    effects: [],
    round: 1,
    combat: normalizeCombat(),
    spellTemplates: normalizeSpellTemplates(),
    tokens: [
      { id: 'hero-1', x: 5, y: 7, label: 'Kara', color: '#3ea7ff', layer: 'player', size: 1, visible: true, visionEnabled: true },
      { id: 'hero-2', x: 7, y: 8, label: 'Brom', color: '#f2c94c', layer: 'player', size: 1, visible: true, visionEnabled: true },
      { id: 'gm-1', x: 15, y: 5, label: 'Owlbear', color: '#df5d52', layer: 'dm', size: 2, visible: true, visionEnabled: true },
    ],
    drawings: [
      {
        id: 'draw-1',
        type: 'shape',
        shape: 'rect',
        layer: 'player',
        color: '#36d399',
        fill: 'rgba(54, 211, 153, 0.13)',
        strokeWidth: 3,
        start: { x: 3, y: 3 },
        end: { x: 9, y: 6 },
        visible: true,
      },
    ],
  };
}

const firstBoard = makeBoard();

export const defaultState = {
  tvStage: normalizeTvStage(),
  boards: [firstBoard],
  activeBoardId: firstBoard.id,
  playerBoardId: firstBoard.id,
  tokenLibrary: [],
  fiveEToolsBaseUrl: 'https://5e.tools/',
};

export function makeProject(name = 'New Campaign') {
  const board = makeBoard();
  return {
    id: uid('project'),
    name,
    state: {
      tvStage: normalizeTvStage(),
      boards: [board],
      activeBoardId: board.id,
      playerBoardId: board.id,
      tokenLibrary: [],
      fiveEToolsBaseUrl: 'https://5e.tools/',
    },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

// Assets live beside state. Local edits can precede the next asset poll, so
// validate references when loading a project with its authoritative list.
export function normalizeTvStage(input, assets) {
  const own = (object, key) => object && Object.hasOwn(object, key) ? object[key] : undefined;
  const field = (object, key, length) => {
    const value = own(object, key);
    return typeof value === 'string' ? value.slice(0, length) : '';
  };
  const assetId = (object, isHandout = false) => {
    const id = own(object, 'assetId');
    if (typeof id !== 'string' || !id.trim()) return null;
    if (assets === undefined) return id;
    const asset = Array.isArray(assets) && assets.find((entry) => entry?.id === id);
    if (!asset?.path || typeof asset.path !== 'string' || !asset.path.trim()) return null;
    if (isHandout && (asset.category !== 'handout' || asset.type !== 'image')) return null;
    return id;
  };
  const splash = own(input, 'splash');
  const handout = own(input, 'handout');
  const handoutId = assetId(handout, true);
  const splashId = assetId(splash);
  const validSplash = !own(splash, 'assetId') || splashId;
  const mode = own(input, 'mode');
  return {
    mode: mode === 'blackout' || (mode === 'splash' && validSplash) || (mode === 'handout' && handoutId) ? mode : 'board',
    splash: { title: field(splash, 'title', 80), subtitle: field(splash, 'subtitle', 160), assetId: splashId },
    handout: { assetId: handoutId, caption: field(handout, 'caption', 200) },
  };
}

export function migrateState(raw, assets = raw?.assets) {
  const tvStage = normalizeTvStage(raw && Object.hasOwn(raw, 'tvStage') ? raw.tvStage : null, assets);
  if (raw?.boards?.length) {
    return {
      ...raw,
      tvStage,
      fiveEToolsBaseUrl: raw.fiveEToolsBaseUrl || 'https://5e.tools/',
      tokenLibrary: (raw.tokenLibrary || []).map((token) => normalizeLibraryToken(token)),
      boards: raw.boards.map(normalizeBoard),
      playerBoardId: raw.playerBoardId || raw.activeBoardId || raw.boards[0].id,
    };
  }

  if (raw?.board) {
    const tokens = (raw.tokens || raw.board.tokens || []).map(normalizeBoardToken);
    const migrated = {
      id: uid('board'),
      ...raw.board,
      grid: normalizeGrid(raw.board.grid || { mode: raw.board.gridMode }),
      background: {
        src: raw.board.background || '',
        type: 'image',
        muted: true,
        x: 0,
        y: 0,
        scale: raw.board.backgroundScale || 1,
        opacity: raw.board.backgroundOpacity ?? 0.72,
        fitToBoard: false,
      },
      lighting: { ...defaultLighting },
      doors: [],
      effects: normalizeEffects(raw.board.effects),
      round: normalizeSpellRound(raw.board.round),
      spellTemplates: normalizeSpellTemplates(raw.board.spellTemplates),
      tokens,
      combat: normalizeCombat(raw.board.combat, tokens),
      drawings: (raw.drawings || []).map((drawing) => normalizeDrawing(drawing)),
    };
    return { tvStage, boards: [migrated], activeBoardId: migrated.id, playerBoardId: migrated.id, tokenLibrary: [], fiveEToolsBaseUrl: 'https://5e.tools/' };
  }

  return defaultState;
}

export function normalizeLibraryToken(input) {
  const token = input && typeof input === 'object' ? input : {};
  const tokenKind = normalizeTokenKind(token.tokenKind);
  const vehicle = normalizeVehicleToken(token.vehicle, token);
  return {
    id: token.id || uid('library-token'),
    tokenKind,
    label: token.label || 'Token',
    color: token.color || '#df5d52',
    image: token.image || '',
    thumbnail: token.thumbnail || '',
    layer: token.layer || 'player',
    size: Number(token.size) || 1,
    visible: token.visible ?? true,
    ...migrateTokenLighting(token),
    visionEnabled: token.visionEnabled ?? true,
    vehicle,
    meta: normalizeTokenMeta(token.meta),
    ...(token.hp && { hp: normalizeHp(token.hp) }),
  };
}

function normalizeTokenMeta(meta) {
  if (!meta || typeof meta !== 'object') return null;
  const normalized = {};
  ['cr', 'type', 'sizeName', 'ac', 'hp', 'source', 'origin', 'importKey'].forEach((key) => {
    if (meta[key] != null && meta[key] !== '') normalized[key] = String(meta[key]);
  });
  return Object.keys(normalized).length ? normalized : null;
}

export const LIGHTING_RULES_5E = '5e';
const senseFeet = (value) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.min(1000, number) : 0;
};

const LEGACY_VISION_KEYS = ['visionMode', 'visionBrightFeet', 'visionDimFeet'];
const LEGACY_RECORD_KEYS = ['mode', 'brightFeet', 'dimFeet', 'convertedTo'];

function legacyVisionRecord(token) {
  const legacy = token.legacyVision;
  const isRecord = legacy && typeof legacy === 'object' && !Array.isArray(legacy)
    && LEGACY_RECORD_KEYS.some((key) => legacy[key] != null);
  if (isRecord) {
    const { mode, brightFeet, dimFeet, convertedTo } = legacy;
    return { mode: typeof mode === 'string' ? mode : null, brightFeet: senseFeet(brightFeet), dimFeet: senseFeet(dimFeet), convertedTo: typeof convertedTo === 'string' ? convertedTo : 'none' };
  }
  return null;
}

/**
 * Converts a token to 5e senses and light (idempotent; tolerant of junk).
 *
 * Old saves had a "bright vision" and "dim vision" reveal radius (the vision
 * type was only a label; rendering ignored it) and a light whose dim value was
 * the *total* radius. 5e tokens store darkvision/blindsight/truesight ranges
 * and a light's dim value as the distance *beyond* its bright radius:
 *   - light: bright stays, dim becomes (old dim - bright), so it draws the same;
 *   - vision type "normal" or "low light" (not a 5e sense): no darkvision;
 *   - a party token with a *split* vision (0 < bright < dim) was set up to see
 *     clearly to one range and dimly to another, which 5e expresses as light,
 *     not darkvision (darkvision would turn it all grey). It becomes a carried
 *     light with the same bright and dim reach, so it looks as before;
 *   - otherwise (one range, the darkvision value from the library or monster
 *     import): darkvision of that range.
 * The old values are kept in `legacyVision` so the DM can see what changed.
 */
// Newer 5e fields, kept only when set so older saves normalize unchanged.
function optionalLightingFields(token) {
  const fields = {};
  const tremorsense = senseFeet(token.tremorsenseFeet);
  if (tremorsense) fields.tremorsenseFeet = tremorsense;
  const cone = Number(token.lightConeDegrees);
  if (Number.isFinite(cone) && cone > 0 && cone < 360) fields.lightConeDegrees = Math.max(1, cone);
  const facing = Number(token.facingDegrees);
  if (Number.isFinite(facing) && facing) fields.facingDegrees = ((facing % 360) + 360) % 360;
  const spellLevel = token.lightSpellLevel === null || token.lightSpellLevel === undefined || token.lightSpellLevel === '' ? NaN : Number(token.lightSpellLevel);
  if (Number.isFinite(spellLevel)) fields.lightSpellLevel = Math.max(0, Math.min(9, Math.round(spellLevel)));
  if (typeof token.lightPreset === 'string' && token.lightPreset) fields.lightPreset = token.lightPreset.slice(0, 40);
  return fields;
}

export function migrateTokenLighting(input) {
  const token = input && typeof input === 'object' ? input : {};
  const shared = {
    lightingRules: LIGHTING_RULES_5E,
    blindsightFeet: senseFeet(token.blindsightFeet),
    truesightFeet: senseFeet(token.truesightFeet),
    devilsSight: token.devilsSight === true,
    ...optionalLightingFields(token),
  };
  if (token.lightingRules === LIGHTING_RULES_5E) {
    const darkvisionFeet = senseFeet(token.darkvisionFeet);
    const legacyVision = legacyVisionRecord(token);
    return {
      ...shared,
      darkvisionFeet,
      visionFeet: darkvisionFeet,
      lightBrightFeet: senseFeet(token.lightBrightFeet),
      lightDimFeet: senseFeet(token.lightDimFeet),
      ...(legacyVision ? { legacyVision } : {}),
    };
  }
  // A token with no layer is a player token everywhere else (see normalizeLibraryToken).
  const layer = token.layer || 'player';
  const mode = typeof token.visionMode === 'string' ? token.visionMode : null;
  const visionFeet = senseFeet(token.visionFeet);
  const brightVision = token.visionBrightFeet != null ? senseFeet(token.visionBrightFeet) : visionFeet;
  const dimVision = token.visionDimFeet != null ? senseFeet(token.visionDimFeet) : visionFeet;
  const range = Math.max(visionFeet, brightVision, dimVision);
  const lightBright = senseFeet(token.lightBrightFeet);
  let lightOuter = Math.max(lightBright, senseFeet(token.lightDimFeet));
  let lightBrightFeet = lightBright;
  let darkvisionFeet = 0;
  let convertedTo = 'none';
  if (token.darkvisionFeet != null) {
    darkvisionFeet = senseFeet(token.darkvisionFeet);
    convertedTo = darkvisionFeet ? 'darkvision' : 'none';
  } else if (mode === 'normal' || mode === 'lowlight') {
    convertedTo = 'none';
  } else if (brightVision > 0 && brightVision < dimVision && layer === 'player' && token.visionEnabled !== false) {
    lightBrightFeet = Math.max(lightBright, brightVision);
    lightOuter = Math.max(lightOuter, dimVision);
    convertedTo = 'light';
  } else if (range) {
    darkvisionFeet = range;
    convertedTo = 'darkvision';
  }
  const hadLegacyVision = LEGACY_VISION_KEYS.some((key) => token[key] != null) || visionFeet > 0;
  return {
    ...shared,
    darkvisionFeet,
    visionFeet: darkvisionFeet,
    lightBrightFeet,
    lightDimFeet: Math.max(0, lightOuter - lightBrightFeet),
    ...(hadLegacyVision ? { legacyVision: { mode, brightFeet: brightVision, dimFeet: dimVision, convertedTo } } : {}),
  };
}

/**
 * True when the migration changed something the DM should know about: the old
 * vision became a light, or a non-zero range was dropped, or it was split into
 * bright and dim. A plain range that became darkvision of the same size, or an
 * empty "normal" vision, needs no note.
 */
export function shouldExplainLegacyVision(legacy) {
  if (!legacy || typeof legacy !== 'object') return false;
  const bright = Number(legacy.brightFeet) || 0;
  const dim = Number(legacy.dimFeet) || 0;
  if (legacy.convertedTo === 'light') return true;
  if (bright > 0 && bright < dim) return true;
  return legacy.convertedTo === 'none' && (bright > 0 || dim > 0);
}

function withoutLegacyVision(token) {
  const copy = { ...token };
  LEGACY_VISION_KEYS.forEach((key) => delete copy[key]);
  delete copy.legacyVision; // migrateTokenLighting re-adds it when it is a valid record
  return copy;
}

function normalizeLighting(input) {
  const { partyVision, ...lighting } = input && typeof input === 'object' ? input : {};
  return {
    ...defaultLighting,
    ...lighting,
    reveals: Array.isArray(lighting.reveals) ? lighting.reveals : [],
    ambient: ['bright', 'dim'].includes(lighting?.ambient) ? lighting.ambient : 'dark',
    // 'per-player': each player screen sees from that player's tokens.
    ...(partyVision === 'per-player' ? { partyVision } : {}),
    hiddenReveals: Array.isArray(lighting.hiddenReveals) ? lighting.hiddenReveals : [],
    walls: (Array.isArray(lighting.walls) ? lighting.walls : []).map((wall) => normalizeWall(wall)),
    lights: (Array.isArray(lighting.lights) ? lighting.lights : []).filter((light) => light && typeof light === 'object').map(normalizePointLight),
  };
}

export function normalizeBoardToken(input) {
  const token = input && typeof input === 'object' ? input : {};
  const tokenKind = normalizeTokenKind(token.tokenKind);
  return {
    ...entityBase('token', token),
    visionEnabled: true,
    ...normalizeTokenCombat(withoutLegacyVision(token)),
    ...migrateTokenLighting(token),
    tokenKind,
    vehicle: normalizeVehicleToken(token.vehicle, token),
    ...entityCapabilities.token,
    entityType: 'token',
  };
}

export function normalizeVehicleToken(vehicle = {}, token = {}) {
  return {
    width: clampVehicleDimension(vehicle.width ?? token.vehicleWidth ?? token.width ?? token.size ?? 4),
    height: clampVehicleDimension(vehicle.height ?? token.vehicleHeight ?? token.height ?? token.size ?? 3),
    backgroundImage: vehicle.backgroundImage || token.vehicleBackgroundImage || token.image || '',
    rotation: normalizeVehicleRotation(vehicle.rotation ?? token.vehicleRotation),
    imageOffsetX: Number(vehicle.imageOffsetX) || 0,
    imageOffsetY: Number(vehicle.imageOffsetY) || 0,
    imageScale: clampVehicleImageScale(vehicle.imageScale),
  };
}

export function tokenFootprint(token = {}) {
  if (token.tokenKind === 'hex50') return { width: 1, height: 1, cells: [{ x: 0, y: 0 }] };
  if (token.tokenKind === 'vehicle') {
    const vehicle = normalizeVehicleToken(token.vehicle, token);
    if (vehicle.rotation === 90 || vehicle.rotation === 270) {
      return { width: vehicle.height, height: vehicle.width };
    }
    return { width: vehicle.width, height: vehicle.height };
  }
  const size = Number(token.size) || 1;
  return { width: size, height: size };
}

function normalizeGridColor(color) {
  const hex = (color.length === 4 ? `#${[...color.slice(1)].map((digit) => digit.repeat(2)).join('')}` : color).toLowerCase();
  return hex === legacyDefaultGridColor ? '' : hex;
}

export function normalizeGrid(grid = {}) {
  const input = grid && typeof grid === 'object' ? grid : {};
  const mode = Object.hasOwn(gridModes, input.mode) ? input.mode : GRID_SQUARE_5FT;
  const color = typeof input.color === 'string' ? input.color.trim() : '';
  const validColor = /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(color);
  const numericThickness = (typeof input.thickness === 'number' || (typeof input.thickness === 'string' && input.thickness.trim() !== ''))
    ? Number(input.thickness)
    : NaN;
  return {
    mode,
    shape: gridModes[mode].shape,
    feetPerCell: gridModes[mode].feetPerCell,
    orientation: gridModes[mode].orientation || 'orthogonal',
    visibleToDm: typeof input.visibleToDm === 'boolean' ? input.visibleToDm : defaultGridAppearance.visibleToDm,
    visibleToPlayers: typeof input.visibleToPlayers === 'boolean' ? input.visibleToPlayers : defaultGridAppearance.visibleToPlayers,
    color: validColor ? normalizeGridColor(color) : defaultGridAppearance.color,
    thickness: Number.isFinite(numericThickness) ? Math.min(4, Math.max(0.5, numericThickness)) : defaultGridAppearance.thickness,
  };
}

export function normalizeSpellTemplates(input) {
  return {
    metric: ['555', '5105'].includes(input?.metric) ? input.metric : 'euclid',
    rule: input?.rule === 'touch' ? 'touch' : 'center',
  };
}

export function normalizeSpellEffect(input) {
  if (!input || typeof input !== 'object') return null;
  const { id, spellId, x, y, angle, sizeFt, visibleToPlayers, casterId, pinned, widthFt, sideHint } = input;
  if (typeof id !== 'string' || !id.trim() || typeof spellId !== 'string' || !spellId.trim()
    || !Number.isFinite(x) || !Number.isFinite(y)) return null;

  return {
    ...normalizeSpellInspectorFields(input),
    id, spellId, x, y,
    variant: input.variant === 'alt' ? 'alt' : 'main',
    ...(Object.hasOwn(input, 'angle') ? { angle: Number.isFinite(angle) ? angle : 0 } : {}),
    ...(Number.isFinite(sizeFt) && sizeFt > 0 ? { sizeFt } : {}),
    ...(Number.isFinite(widthFt) && widthFt > 0 ? { widthFt } : {}),
    ...(Number.isFinite(sideHint?.x) && Number.isFinite(sideHint?.y) ? { sideHint: { x: sideHint.x, y: sideHint.y } } : {}),
    ...(typeof pinned === 'boolean' ? { pinned } : {}),
    ...(visibleToPlayers === undefined ? {} : { visibleToPlayers: Boolean(visibleToPlayers) }),
    ...(typeof casterId === 'string' && casterId.trim() ? { casterId } : {}),
    wallsBlock: input.wallsBlock !== false,
  };
}

function normalizeEffects(effects) {
  return Array.isArray(effects) ? effects.map(normalizeSpellEffect).filter(Boolean) : [];
}

export function normalizeBoard(board = {}) {
  const tokens = (board.tokens || []).map(normalizeBoardToken);
  return {
    ...board,
    grid: normalizeGrid(board.grid || { mode: board.gridMode }),
    background: normalizeBackground(board.background),
    lighting: normalizeLighting(board.lighting),
    effects: normalizeEffects(board.effects),
    round: normalizeSpellRound(board.round),
    spellTemplates: normalizeSpellTemplates(board.spellTemplates),
    tokens,
    combat: normalizeCombat(board.combat, tokens),
    drawings: (board.drawings || []).map((drawing) => normalizeDrawing(drawing)),
    doors: normalizeDoors(board.doors || board.dungeonMetadata?.doors || []),
  };
}

export function normalizeTokenKind(tokenKind) {
  if (tokenKind === 'vehicle') return 'vehicle';
  if (tokenKind === 'hex50') return 'hex50';
  return 'creature';
}

export function isHexBoard(board = {}) {
  return normalizeGrid(board.grid || { mode: board.gridMode }).mode === GRID_HEX_50FT;
}

export function boardFeetPerCell(board = {}) {
  return normalizeGrid(board.grid || { mode: board.gridMode }).feetPerCell;
}

export function boardGridLabel(board = {}) {
  return gridModes[normalizeGrid(board.grid || { mode: board.gridMode }).mode].label;
}

export function areTokenAndBoardCompatible(token = {}, board = {}) {
  const tokenKind = normalizeTokenKind(token.tokenKind);
  return isHexBoard(board) ? tokenKind === 'hex50' : tokenKind !== 'hex50';
}

export function incompatibleTokenGridMessage(token = {}, board = {}) {
  const tokenLabel = normalizeTokenKind(token.tokenKind) === 'hex50' ? '50 ft hex token' : normalizeTokenKind(token.tokenKind) === 'vehicle' ? 'vehicle token' : 'standard token';
  return `${tokenLabel} cannot be added to a ${boardGridLabel(board)}.`;
}

export function boardPixelSize(board = {}) {
  if (isHexBoard(board)) {
    const { width, height } = hexCellMetrics(board);
    return {
      width: (Number(board.columns || 0) + 0.5) * width,
      height: ((Number(board.rows || 0) * 0.75) + 0.25) * height,
    };
  }
  const tile = Number(board.tileSize) || 42;
  return {
    width: (Number(board.columns || 0) * tile),
    height: (Number(board.rows || 0) * tile),
  };
}

export function cellCenter(cell = {}, board = {}) {
  if (isHexBoard(board)) {
    const row = Number(cell.y) || 0;
    const col = Number(cell.x) || 0;
    return {
      x: col + 0.5 + ((row % 2) * 0.5),
      y: row * 0.75 + 0.5,
    };
  }
  return {
    x: (Number(cell.x) || 0) + 0.5,
    y: (Number(cell.y) || 0) + 0.5,
  };
}

export function cellCenterPixels(cell = {}, board = {}) {
  const center = cellCenter(cell, board);
  if (isHexBoard(board)) {
    const { width, height } = hexCellMetrics(board);
    return { x: center.x * width, y: center.y * height };
  }
  const tile = Number(board.tileSize) || 42;
  return { x: center.x * tile, y: center.y * tile };
}

export function tokenPixelBox(token = {}, board = {}) {
  const tile = Number(board.tileSize) || 42;
  const footprint = tokenFootprint(token);
  if (isHexBoard(board) && token.tokenKind === 'hex50') {
    const { width } = hexCellMetrics(board);
    const center = cellCenterPixels(token, board);
    return {
      left: center.x - width / 2,
      top: center.y - tile / 2,
      width,
      height: tile,
    };
  }
  return {
    left: (Number(token.x) || 0) * tile,
    top: (Number(token.y) || 0) * tile,
    width: footprint.width * tile,
    height: footprint.height * tile,
  };
}

export function hexPolygonPoints(cell = {}, board = {}) {
  const tile = Number(board.tileSize) || 42;
  const center = cellCenterPixels(cell, board);
  const radius = tile / 2;
  return Array.from({ length: 6 }, (_, index) => {
    const angle = (-90 + index * 60) * (Math.PI / 180);
    return `${center.x + Math.cos(angle) * radius},${center.y + Math.sin(angle) * radius}`;
  }).join(' ');
}

export function hexCellMetrics(board = {}) {
  const height = Number(board.tileSize) || 42;
  return {
    width: height * Math.sqrt(3 / 4),
    height,
  };
}

function clampVehicleDimension(value) {
  return Math.max(1, Math.min(30, Math.round(Number(value) || 1)));
}

function normalizeVehicleRotation(value) {
  const rotation = ((Math.round((Number(value) || 0) / 90) * 90) % 360 + 360) % 360;
  return rotation;
}

function clampVehicleImageScale(value) {
  return Math.max(0.25, Math.min(4, Number(value) || 1));
}

export function normalizeDrawing(drawing = {}) {
  return {
    ...entityBase('drawing', drawing),
    ...drawing,
    ...entityCapabilities.drawing,
    entityType: 'drawing',
    visible: drawing.visible ?? true,
  };
}

export function normalizeWall(wall = {}) {
  return {
    ...entityBase('wall', wall),
    ...wall,
    ...entityCapabilities.wall,
    entityType: 'wall',
  };
}

export function normalizeDoors(doors = []) {
  if (!Array.isArray(doors)) return [];
  return doors
    .filter((door) => door && typeof door === 'object')
    .map((door) => ({
      ...entityBase('door', door),
      id: door.id || uid('door'),
      type: 'door',
      ...(door.source === 'dungeon-scrawl' ? { source: door.source } : {}),
      position: {
        x: Number(door.position?.x ?? door.x ?? 0),
        y: Number(door.position?.y ?? door.y ?? 0),
      },
      edge: door.edge || 'north',
      state: ['open', 'closed', 'locked'].includes(door.state) ? door.state : 'closed',
      isLocked: Boolean(door.isLocked || door.state === 'locked'),
      lightingSegment: normalizeDoorSegment(door.lightingSegment),
      ...entityCapabilities.door,
      entityType: 'door',
    }));
}

export function entityBase(entityType, item = {}) {
  return {
    id: item.id || uid(entityType),
    entityType,
    ...(entityCapabilities[entityType] || {}),
  };
}

function normalizeDoorSegment(segment) {
  if (!Array.isArray(segment) || segment.length < 2) return [[0, 0], [0, 0]];
  return [
    [Number(segment[0]?.[0]) || 0, Number(segment[0]?.[1]) || 0],
    [Number(segment[1]?.[0]) || 0, Number(segment[1]?.[1]) || 0],
  ];
}

export function readInitialState() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored ? migrateState(JSON.parse(stored)) : defaultState;
  } catch {
    return defaultState;
  }
}

export function getBoard(state, id) {
  return state.boards.find((board) => board.id === id) || state.boards[0];
}

export function updateActiveBoard(state, updater) {
  return {
    ...state,
    boards: state.boards.map((board) => board.id === state.activeBoardId ? updater(board) : board),
  };
}

export function normalizeBackground(background) {
  if (typeof background === 'string') {
    return { src: background, type: 'image', muted: true, x: 0, y: 0, scale: 1, opacity: 0.72, fitToBoard: false };
  }
  return { src: '', type: 'image', muted: true, x: 0, y: 0, scale: 1, opacity: 0.72, fitToBoard: false, ...background };
}

export function snapToTile(point, board) {
  if (isHexBoard(board)) {
    const approximateRow = Math.round((point.y - 0.5) / 0.75);
    const candidates = [];
    for (let row = approximateRow - 2; row <= approximateRow + 2; row += 1) {
      for (let col = Math.round(point.x - 0.5 - ((row % 2) * 0.5)) - 2; col <= Math.round(point.x - 0.5 - ((row % 2) * 0.5)) + 2; col += 1) {
        if (row >= 0 && row < board.rows && col >= 0 && col < board.columns) candidates.push({ x: col, y: row });
      }
    }
    return candidates.sort((a, b) => {
      const ac = cellCenter(a, board);
      const bc = cellCenter(b, board);
      return ((point.x - ac.x) ** 2 + (point.y - ac.y) ** 2) - ((point.x - bc.x) ** 2 + (point.y - bc.y) ** 2);
    })[0] || { x: 0, y: 0 };
  }
  return {
    x: Math.max(0, Math.min(board.columns - 1, Math.floor(point.x))),
    y: Math.max(0, Math.min(board.rows - 1, Math.floor(point.y))),
  };
}

export function feetBetween(a, b, board = {}) {
  if (isHexBoard(board)) {
    return hexDistance(a, b) * boardFeetPerCell(board);
  }
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return Math.round(Math.sqrt(dx * dx + dy * dy) * boardFeetPerCell(board));
}

export function hexDistance(a = {}, b = {}) {
  const ac = offsetToCube(Number(a.x) || 0, Number(a.y) || 0);
  const bc = offsetToCube(Number(b.x) || 0, Number(b.y) || 0);
  return Math.max(Math.abs(ac.x - bc.x), Math.abs(ac.y - bc.y), Math.abs(ac.z - bc.z));
}

function offsetToCube(col, row) {
  const x = col - ((row - (row & 1)) / 2);
  const z = row;
  const y = -x - z;
  return { x, y, z };
}

export function shapeBox(drawing) {
  if (drawing.shape === 'square') {
    const size = Math.max(Math.abs(drawing.end.x - drawing.start.x), Math.abs(drawing.end.y - drawing.start.y)) + 1;
    const x = drawing.end.x >= drawing.start.x ? drawing.start.x : drawing.start.x - size + 1;
    const y = drawing.end.y >= drawing.start.y ? drawing.start.y : drawing.start.y - size + 1;
    return { x, y, w: size, h: size };
  }
  const x = Math.min(drawing.start.x, drawing.end.x);
  const y = Math.min(drawing.start.y, drawing.end.y);
  const w = Math.abs(drawing.end.x - drawing.start.x) + 1;
  const h = Math.abs(drawing.end.y - drawing.start.y) + 1;
  return { x, y, w, h };
}

export function shapeMeasurement(drawing, board = {}) {
  const box = shapeBox(drawing);
  const feetPerCell = boardFeetPerCell(board);
  if (drawing.shape === 'circle') {
    return `${Math.max(box.w, box.h) * feetPerCell} ft dia`;
  }
  if (drawing.shape === 'cone') {
    return `${feetBetween(drawing.start, drawing.end, board)} ft cone`;
  }
  if (drawing.shape === 'square') {
    return `${Math.max(box.w, box.h) * feetPerCell} ft sq`;
  }
  return `${box.w * feetPerCell} x ${box.h * feetPerCell} ft`;
}

export function coneTemplate(drawing) {
  const start = { x: drawing.start.x + 0.5, y: drawing.start.y + 0.5 };
  const end = { x: drawing.end.x + 0.5, y: drawing.end.y + 0.5 };
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const distance = Math.max(1, Math.sqrt(dx * dx + dy * dy));
  const direction = Math.atan2(dy, dx);
  const spread = Math.PI / 2;
  const steps = 20;
  const arc = [];

  for (let index = 0; index <= steps; index += 1) {
    const angle = direction - spread / 2 + (spread * index) / steps;
    arc.push({
      x: start.x + Math.cos(angle) * distance,
      y: start.y + Math.sin(angle) * distance,
    });
  }

  return { start, arc, label: { x: start.x + Math.cos(direction) * distance * 0.62, y: start.y + Math.sin(direction) * distance * 0.62 } };
}

export function revealBox(reveal) {
  const x = Math.min(reveal.start.x, reveal.end.x);
  const y = Math.min(reveal.start.y, reveal.end.y);
  const w = Math.abs(reveal.end.x - reveal.start.x) + 1;
  const h = Math.abs(reveal.end.y - reveal.start.y) + 1;
  return { x, y, w, h };
}

export function boxesOverlap(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function selectableBounds(item, type) {
  if (!item) return null;
  if (type === 'token') {
    const footprint = tokenFootprint(item);
    return { x: item.x, y: item.y, w: footprint.width, h: footprint.height };
  }
  if (type === 'drawing') return drawingBounds(item);
  if (type === 'wall') return wallBounds(item);
  if (type === 'door') return doorBounds(item);
  return null;
}

export function offsetEntity(item, type, dx, dy) {
  if (type === 'token') return { ...item, x: Math.max(0, item.x + dx), y: Math.max(0, item.y + dy) };
  if (type === 'drawing') return { ...item, ...offsetDrawing(item, dx, dy) };
  if (type === 'wall') return offsetWall(item, dx, dy);
  if (type === 'door') return offsetDoor(item, dx, dy);
  return item;
}

export function getBoardEntity(board, target) {
  if (!board || !target) return null;
  if (target.type === 'effect') return board.effects?.find((effect) => effect.id === target.id) || null;
  if (target.type === 'token') return board.tokens.find((token) => token.id === target.id) || null;
  if (target.type === 'drawing') return board.drawings.find((drawing) => drawing.id === target.id) || null;
  if (target.type === 'wall') return board.lighting?.walls?.find((wall) => wall.id === target.id) || null;
  if (target.type === 'door') return board.doors?.find((door) => door.id === target.id) || null;
  return null;
}

export function drawingBounds(drawing) {
  if (!drawing) return null;
  if (drawing.type === 'path') {
    const xs = drawing.points.map((point) => point.x);
    const ys = drawing.points.map((point) => point.y);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }
  if (drawing.type === 'measurement') {
    const x = Math.min(drawing.start.x, drawing.end.x);
    const y = Math.min(drawing.start.y, drawing.end.y);
    return { x, y, w: Math.abs(drawing.end.x - drawing.start.x) + 1, h: Math.abs(drawing.end.y - drawing.start.y) + 1 };
  }
  return shapeBox(drawing);
}

export function wallBounds(wall) {
  if (!wall) return null;
  const offset = wall.freeform ? 0 : 0.5;
  const x1 = wall.start.x + offset;
  const y1 = wall.start.y + offset;
  const x2 = wall.end.x + offset;
  const y2 = wall.end.y + offset;
  const x = Math.min(x1, x2);
  const y = Math.min(y1, y2);
  return { x, y, w: Math.max(0.12, Math.abs(x2 - x1)), h: Math.max(0.12, Math.abs(y2 - y1)) };
}

export function doorBounds(door) {
  if (!door?.position) return null;
  if (door.source === 'dungeon-scrawl' && door.lightingSegment?.length === 2) {
    const [a, b] = door.lightingSegment;
    return { x: Math.min(a[0], b[0]) - 0.25, y: Math.min(a[1], b[1]) - 0.25, w: Math.abs(b[0] - a[0]) + 0.5, h: Math.abs(b[1] - a[1]) + 0.5 };
  }
  return { x: door.position.x - 0.45, y: door.position.y - 0.45, w: 0.9, h: 0.9 };
}

export function offsetWall(wall, dx, dy) {
  return {
    ...wall,
    start: { x: wall.start.x + dx, y: wall.start.y + dy },
    end: { x: wall.end.x + dx, y: wall.end.y + dy },
  };
}

export function offsetDoor(door, dx, dy) {
  const lightingSegment = (door.lightingSegment || [[0, 0], [0, 0]]).map(([x, y]) => [x + dx, y + dy]);
  return {
    ...door,
    position: { x: door.position.x + dx, y: door.position.y + dy },
    edge: door.edge && typeof door.edge === 'object'
      ? { ...door.edge, x: door.edge.x + dx, y: door.edge.y + dy }
      : door.edge,
    lightingSegment,
  };
}

export function wallEndpoints(wall, tile) {
  const offset = wall.freeform ? 0 : 0.5;
  return {
    x1: (wall.start.x + offset) * tile,
    y1: (wall.start.y + offset) * tile,
    x2: (wall.end.x + offset) * tile,
    y2: (wall.end.y + offset) * tile,
  };
}

export function tokenCenter(token = {}, board = {}) {
  if (isHexBoard(board) && token.tokenKind === 'hex50') return cellCenter(token, board);
  const footprint = tokenFootprint(token);
  return {
    x: (Number(token.x) || 0) + footprint.width / 2,
    y: (Number(token.y) || 0) + footprint.height / 2,
  };
}

export function isPointNearWall(point, wall) {
  const offset = wall.freeform ? 0 : 0.5;
  const start = { x: wall.start.x + offset, y: wall.start.y + offset };
  const end = { x: wall.end.x + offset, y: wall.end.y + offset };
  const lengthSquared = ((end.x - start.x) ** 2) + ((end.y - start.y) ** 2);
  if (!lengthSquared) return Math.hypot(point.x - start.x, point.y - start.y) <= 0.25;
  const ratio = Math.max(0, Math.min(1, (((point.x - start.x) * (end.x - start.x)) + ((point.y - start.y) * (end.y - start.y))) / lengthSquared));
  const closest = {
    x: start.x + (end.x - start.x) * ratio,
    y: start.y + (end.y - start.y) * ratio,
  };
  return Math.hypot(point.x - closest.x, point.y - closest.y) <= 0.28;
}

// Keep a few closed-door combinations for the current board and base walls.
const visionWallCache = new Map();
const layoutLimit = 6;
const minimumOriginLimit = 32;
const maximumOriginLimit = 96;
const originMargin = 8;
const polygonCharacterBudget = 16 * 1024 * 1024;
let visionBoardId;
let visionBaseWallKey;

function remember(cache, key, value) {
  cache.delete(key);
  cache.set(key, value);
}

const geometryKey = (numbers) => numbers.map((value) => Object.is(value, -0) ? '-0' : String(value)).join(',');

const makeVisionLayout = (segments) => ({
  segments,
  origins: new Map(),
  originLimit: minimumOriginLimit,
  characters: 0,
});

const emptyVisionLayout = makeVisionLayout(new Float64Array());
// x1, y1, x2, y2, dx, dy, minX, maxX, minY, maxY
const segmentStride = 10;
const fullTurn = Math.PI * 2;
const baseVisionAngles = Array.from({ length: 112 }, (_, index) => fullTurn * index / 112);

function getVisionLayout(walls, tile, board) {
  const endpoints = walls.map((wall) => wallEndpoints(wall, tile));
  const keys = endpoints.map(({ x1, y1, x2, y2 }) => geometryKey([x1, y1, x2, y2]));
  // Lighting scenes append closed doors to the base walls. Keep their layouts
  // across door toggles, but release them on a board switch or a wall edit.
  const baseWalls = board.lighting?.walls;
  const hasBasePrefix = baseWalls?.every((wall, index) => wall === walls[index])
    ?? walls.every((wall) => wall.sourceType === 'door');
  const baseCount = hasBasePrefix ? (baseWalls?.length ?? 0) : walls.length;
  const key = keys.join(',');
  const baseKey = baseCount === keys.length ? key : keys.slice(0, baseCount).join(',');
  if (visionBoardId !== board.id || visionBaseWallKey !== baseKey) {
    visionWallCache.clear();
    emptyVisionLayout.origins.clear();
    emptyVisionLayout.originLimit = minimumOriginLimit;
    emptyVisionLayout.characters = 0;
    visionBoardId = board.id;
    visionBaseWallKey = baseKey;
  }
  if (!walls.length) return emptyVisionLayout;

  let layout = visionWallCache.get(key);
  if (!layout) {
    const segments = new Float64Array(endpoints.length * segmentStride);
    endpoints.forEach(({ x1, y1, x2, y2 }, index) => {
      segments.set([
        x1, y1, x2, y2, x2 - x1, y2 - y1,
        Math.min(x1, x2), Math.max(x1, x2), Math.min(y1, y2), Math.max(y1, y2),
      ], index * segmentStride);
    });
    layout = makeVisionLayout(segments);
  }
  remember(visionWallCache, key, layout);
  if (visionWallCache.size > layoutLimit) visionWallCache.delete(visionWallCache.keys().next().value);
  return layout;
}

function trimVisionCache(layout) {
  let characters = emptyVisionLayout.characters;
  let current = layout === emptyVisionLayout;
  for (const item of visionWallCache.values()) {
    characters += item.characters;
    if (item === layout) current = true;
  }
  if (current) {
    for (const [key, oldest] of visionWallCache) {
      if (characters <= polygonCharacterBudget || visionWallCache.size <= 1) break;
      if (oldest === layout) continue;
      characters -= oldest.characters;
      visionWallCache.delete(key);
    }
  } else {
    // A held caster may outlive its layout's membership in the cache.
    characters = layout.characters;
  }
  const { origins, originLimit } = layout;
  while (origins.size > originLimit || (origins.size && characters > polygonCharacterBudget)) {
    const [key, oldest] = origins.entries().next().value;
    origins.delete(key);
    for (const points of oldest.values()) {
      layout.characters -= points.length;
      characters -= points.length;
    }
  }
}

export function createVisionPolygonCaster(walls, tile, board = {}) {
  const layout = getVisionLayout(walls || [], tile, board);
  const requestedOrigins = new Set();
  const feetPerCell = boardFeetPerCell(board);
  return (token, radiusFeet, cone = null, hitEpsilon = 0) => {
    const radius = (Number(radiusFeet) / feetPerCell) * tile;
    if (!radius) return '';
    const center = tokenCenter(token, board);
    const origin = { x: center.x * tile, y: center.y * tile };
    const originKey = geometryKey([origin.x, origin.y]);
    // Grow before the current scene can evict the first origins in its own
    // traversal. Keep the higher limit for the next traversal of this layout.
    if (requestedOrigins.size < maximumOriginLimit) requestedOrigins.add(originKey);
    layout.originLimit = Math.max(layout.originLimit, Math.min(maximumOriginLimit, requestedOrigins.size + originMargin));

    const polygons = layout.origins.get(originKey) || new Map();
    remember(layout.origins, originKey, polygons);
    const polygonKey = geometryKey(hitEpsilon > 0
      ? [radius, cone?.facing, cone?.width, hitEpsilon] : [radius, cone?.facing, cone?.width]);
    let points = polygons.get(polygonKey);
    if (points !== undefined) {
      remember(polygons, polygonKey, points);
      return points;
    }
    points = castVisionPolygon(origin, radius, cone, layout.segments, undefined, hitEpsilon);
    polygons.set(polygonKey, points);
    layout.characters += points.length;
    // A viewer can have six sight polygons plus two carried-light radii.
    if (polygons.size > 8) {
      const [key, oldest] = polygons.entries().next().value;
      polygons.delete(key);
      layout.characters -= oldest.length;
    }
    trimVisionCache(layout);
    return points;
  };
}

/**
 * Ray-cast polygon around a token (or a light placed like one), clipped by
 * walls. `cone` ({ facing, width } in radians, facing measured like
 * Math.atan2 on screen) limits it to a wedge with its tip at the origin.
 */
export function visionPolygonPoints(token, walls, tile, radiusFeet = token.visionFeet, board = {}, cone = null) {
  return createVisionPolygonCaster(walls, tile, board)(token, radiusFeet, cone);
}

/** Cast viewer polygons as coordinates for both visibility tests and SVG. */
export function createParsedVisionCaster(walls, tile, board) {
  const { segments } = getVisionLayout(walls, tile, board);
  const feetPerCell = boardFeetPerCell(board);
  return (token, radiusFeet) => {
    const center = tokenCenter(token, board);
    const origin = { x: center.x * tile, y: center.y * tile };
    const parsed = castVisionPolygon(origin, (radiusFeet / feetPerCell) * tile, null, segments, undefined, 0, true);
    return { parsed, points: parsed.map(({ x, y }) => `${x},${y}`).join(' ') };
  };
}

/** Cast in board pixels and return coordinate pairs, or null when no wall can clip the area. */
export function createBoundedVisionCaster(walls, tile, board) {
  const { segments } = getVisionLayout(walls, tile, board);
  return (origin, radius, bounds, cone) => castVisionPolygon(origin, radius, cone, segments, bounds, 1e-6 * tile);
}

// Clip the segment's parameter range to the rectangle on each axis.
function segmentIntersectsBounds(x, y, dx, dy, [left, top, right, bottom]) {
  if ((x >= left && x <= right && y >= top && y <= bottom)
    || (x + dx >= left && x + dx <= right && y + dy >= top && y + dy <= bottom)) return true;
  const tx1 = dx ? (left - x) / dx : -Infinity;
  const tx2 = dx ? (right - x) / dx : Infinity;
  const ty1 = dy ? (top - y) / dy : -Infinity;
  const ty2 = dy ? (bottom - y) / dy : Infinity;
  return Math.max(0, Math.min(tx1, tx2), Math.min(ty1, ty2))
    <= Math.min(1, Math.max(tx1, tx2), Math.max(ty1, ty2));
}

function castVisionPolygon(origin, radius, cone, segments, bounds, hitEpsilon, parsed = false) {
  // Scratch data for this radius only. Retain the finished polygon and
  // discard the origin-dependent intersection terms when the cast ends.
  const wallTerms = new Float64Array(segments.length / segmentStride * 5);
  let termCount = 0;
  const isCone = cone && cone.width > 0 && cone.width < Math.PI * 2;
  const coneStart = isCone ? normalizeAngle(cone.facing - cone.width / 2) : 0;
  const coneOffset = (angle) => normalizeAngle(angle - coneStart);
  const angles = bounds && isCone ? [0, cone.width] : baseVisionAngles.slice();
  const endpointAngles = parsed ? new Set() : null;
  const addBoundedRay = (angle) => {
    const positive = angle < 0 ? angle + fullTurn : angle;
    const offset = isCone ? positive - coneStart : positive;
    const wrapped = offset < 0 ? offset + fullTurn : offset >= fullTurn ? offset - fullTurn : offset;
    if (!isCone || wrapped < cone.width) angles.push(wrapped);
  };
  if (bounds && isCone) for (const angle of baseVisionAngles) addBoundedRay(angle);
  const [left, top, right, bottom] = bounds ?? [
    origin.x - radius, origin.y - radius, origin.x + radius, origin.y + radius,
  ];
  // Each ray only tests segments that subtend its angular bucket.
  const bucketCount = parsed ? 128 : 64;
  const buckets = Array.from({ length: bucketCount }, () => []);
  const bucketOf = (angle) => Math.min(bucketCount - 1, Math.floor(angle * bucketCount / fullTurn));
  for (let index = 0; index < segments.length; index += segmentStride) {
    if (!(segments[index + 7] >= left && segments[index + 6] <= right
      && segments[index + 9] >= top && segments[index + 8] <= bottom)) continue;
    const ox = segments[index] - origin.x;
    const oy = segments[index + 1] - origin.y;
    const dx = segments[index + 4];
    const dy = segments[index + 5];
    if (bounds && !segmentIntersectsBounds(segments[index], segments[index + 1], dx, dy, bounds)) continue;
    if (bounds) {
      const lengthSquared = dx * dx + dy * dy;
      const closest = lengthSquared ? Math.max(0, Math.min(1, -(ox * dx + oy * dy) / lengthSquared)) : 0;
      if ((ox + dx * closest) ** 2 + (oy + dy * closest) ** 2 > radius * radius) continue;
    }
    const ax = segments[index + 2] - origin.x;
    const ay = segments[index + 3] - origin.y;
    const startAngle = Math.atan2(oy, ox);
    const endAngle = Math.atan2(ay, ax);
    const cross = ox * dy - oy * dx;
    if (cross === 0) {
      for (const bucket of buckets) bucket.push(termCount);
    } else {
      // The sign chooses the shorter sweep around the origin. Include both
      // endpoint buckets, even when the sweep wraps across angle zero.
      const start = normalizeAngle((cross > 0 ? startAngle : endAngle) - 1e-12);
      const end = normalizeAngle((cross > 0 ? endAngle : startAngle) + 1e-12);
      const first = bucketOf(start);
      const last = bucketOf(end) + (end < start ? bucketCount : 0);
      for (let bin = first; bin <= Math.min(last, first + bucketCount - 1); bin++) {
        buckets[bin % bucketCount].push(termCount);
      }
    }
    wallTerms[termCount++] = dx;
    wallTerms[termCount++] = dy;
    wallTerms[termCount++] = ox;
    wallTerms[termCount++] = oy;
    wallTerms[termCount++] = cross;
    if (bounds) {
      addBoundedRay(startAngle - 0.0008);
      addBoundedRay(startAngle);
      addBoundedRay(startAngle + 0.0008);
      addBoundedRay(endAngle - 0.0008);
      addBoundedRay(endAngle);
      addBoundedRay(endAngle + 0.0008);
    } else if (endpointAngles) {
      endpointAngles.add(normalizeAngle(startAngle));
      endpointAngles.add(normalizeAngle(endAngle));
    } else {
      const start = normalizeAngle(startAngle);
      const end = normalizeAngle(endAngle);
      angles.push(start - 0.0008, start, start + 0.0008, end - 0.0008, end, end + 0.0008);
    }
  }

  if (bounds && !termCount) return null;

  let previousAngle;
  let previousPoint;
  let hitSegment;
  const ray = (angle) => {
    // Sorted angles can repeat where walls share ends. Preserve every output
    // point while doing the intersection work just once for consecutive rays.
    if (Object.is(angle, previousAngle)) return previousPoint;
    const x = Math.cos(angle);
    const y = Math.sin(angle);
    let distance = radius;
    hitSegment = -1;
    const bucket = buckets[bucketOf(angle >= fullTurn ? angle - fullTurn : angle)];
    for (let i = 0; i < bucket.length; i++) {
      const index = bucket[i];
      const denominator = x * wallTerms[index + 1] - y * wallTerms[index];
      if (Math.abs(denominator) < 0.000001) continue;
      const hit = wallTerms[index + 4] / denominator;
      if (hit < 0 || hit > distance || (hitEpsilon > 0 && hit <= hitEpsilon)) continue;
      const ratio = (wallTerms[index + 2] * y - wallTerms[index + 3] * x) / denominator;
      if (ratio < 0 || ratio > 1) continue;
      distance = hit;
      hitSegment = index;
    }
    previousAngle = angle;
    const px = origin.x + x * distance;
    const py = origin.y + y * distance;
    previousPoint = bounds ? [px, py] : parsed ? { x: px, y: py } : `${px},${py}`;
    return previousPoint;
  };
  if (bounds) {
    angles.sort((a, b) => a - b);
    if (!isCone) return angles.map(ray);
    return [[origin.x, origin.y], ...angles.map((offset) => ray(coneStart + offset))];
  }
  if (isCone) {
    const offsets = [0, cone.width, ...angles.map(coneOffset).filter((offset) => offset < cone.width)];
    const inside = [...new Set(offsets)].sort((a, b) => a - b);
    const points = inside.map((offset) => ray(coneStart + offset));
    return [`${origin.x},${origin.y}`, ...points].join(' ');
  }
  if (endpointAngles) {
    for (const angle of endpointAngles) angles.push(normalizeAngle(angle - 0.0008), angle, normalizeAngle(angle + 0.0008));
  }
  const sorted = (parsed ? angles : angles.map(normalizeAngle)).sort((a, b) => a - b);
  if (parsed) {
    const points = [];
    let previousSegment = -1;
    let runLength = 0;
    for (const angle of sorted) {
      if (angle === previousAngle) continue;
      const point = ray(angle);
      // Hits along the same segment are collinear. Keep only the two ends
      // of each run so the SVG and token tests use the same smaller polygon.
      if (hitSegment >= 0 && previousSegment === hitSegment) runLength++;
      else runLength = 1;
      if (runLength > 2) points[points.length - 1] = point;
      else points.push(point);
      previousSegment = hitSegment;
    }
    return points;
  }
  const points = sorted.map(ray);
  return points.join(' ');
}

export function normalizePointLight(light = {}) {
  const radiusFeet = Number.isFinite(light.radiusFeet) ? Math.max(0, Math.min(1000, light.radiusFeet)) : 20;
  return {
    ...light,
    id: light.id || uid('light'),
    x: Number.isFinite(light.x) ? light.x : 0,
    y: Number.isFinite(light.y) ? light.y : 0,
    name: String(light.name || 'Imported light').slice(0, 120),
    radiusFeet,
    brightFeet: Number.isFinite(light.brightFeet) ? Math.max(0, Math.min(radiusFeet, light.brightFeet)) : 0,
    color: /^#[0-9a-f]{6}$/i.test(light.color || '') ? light.color : '#ffcc80',
    intensity: Number.isFinite(light.intensity) ? Math.max(0, Math.min(1, light.intensity)) : 1,
    visible: light.visible !== false,
    // light.kind === 'darkness' marks a magical darkness area (e.g. the
    // Darkness spell); it is kept by the spread above.
  };
}

export function pointLightPolygons(lights, walls, tile, board = {}) {
  const sources = (lights || []).map(normalizePointLight).filter((light) => light.kind !== 'darkness' && light.visible && light.intensity > 0 && light.radiusFeet > 0);
  if (!sources.length) return [];
  const cast = createVisionPolygonCaster(walls, tile, board);
  return sources.flatMap((light) => {
    // The caster accepts a token's top-left cell; source lights are
    // stored at their actual centre, including fractional-cell coordinates.
    const origin = { x: light.x - 0.5, y: light.y - 0.5, size: 1 };
    return [
      { id: `source-dim-${light.id}`, tone: 'dim', color: light.color, intensity: light.intensity, points: cast(origin, light.radiusFeet) },
      ...(light.brightFeet > 0 ? [{ id: `source-bright-${light.id}`, tone: 'bright', color: light.color, intensity: light.intensity, points: cast(origin, light.brightFeet) }] : []),
    ];
  });
}

function normalizeAngle(angle) {
  const turn = Math.PI * 2;
  return ((angle % turn) + turn) % turn;
}

export function isPointInDrawing(point, drawing) {
  if (drawing.type === 'path') {
    return drawing.points.some((pathPoint) => Math.abs(pathPoint.x - point.x) < 0.35 && Math.abs(pathPoint.y - point.y) < 0.35);
  }
  if (drawing.type === 'measurement') {
    const start = { x: drawing.start.x + 0.5, y: drawing.start.y + 0.5 };
    const end = { x: drawing.end.x + 0.5, y: drawing.end.y + 0.5 };
    return distanceToSegment(point, start, end) <= 0.35;
  }
  const box = shapeBox(drawing);
  return point.x >= box.x && point.x <= box.x + box.w && point.y >= box.y && point.y <= box.y + box.h;
}

function distanceToSegment(point, start, end) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (!lengthSquared) return Math.hypot(point.x - start.x, point.y - start.y);
  const ratio = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared));
  const projection = { x: start.x + ratio * dx, y: start.y + ratio * dy };
  return Math.hypot(point.x - projection.x, point.y - projection.y);
}

export function offsetDrawing(drawing, dx, dy) {
  if (!drawing) return {};
  if (drawing.type === 'path') {
    return { points: drawing.points.map((point) => ({ x: point.x + dx, y: point.y + dy })) };
  }
  return {
    start: { x: drawing.start.x + dx, y: drawing.start.y + dy },
    end: { x: drawing.end.x + dx, y: drawing.end.y + dy },
  };
}
