// D&D 5e light and vision (PHB/Basic Rules, "Vision and Light").
//
// Illumination: bright light, dim light (lightly obscured: disadvantage on
// sight-based Wisdom (Perception) checks) and darkness (heavily obscured: a
// creature is effectively blinded when trying to see into it).
// Senses: darkvision treats dim light as bright and darkness as dim (in shades
// of grey) within its range; blindsight and truesight perceive normally within
// range; Devil's Sight sees normally (as if in bright light) in normal and
// magical darkness, and in dim light, to 120 ft.
// Magical darkness (e.g. the Darkness spell) can't be lit by light and stops
// darkvision; only truesight, blindsight and Devil's Sight see into it.
// Tremorsense detects creatures touching the ground within range (it doesn't
// show the map). Invisible creatures can only be seen with truesight;
// blindsight and tremorsense still detect where they are.
// Light and darkness spells that overlap: the higher level one dispels the
// other (Daylight, 3rd, dispels Darkness, 2nd; Darkness dispels Light).
import { boardFeetPerCell, hexPolygonPoints, isHexBoard, normalizeGrid, normalizePointLight, tokenCenter, tokenFootprint, createParsedVisionCaster, createVisionPolygonCaster, wallEndpoints } from './board.js';
import { castFromWallOrigin, clipPolygonHalfPlane, originHitEpsilon, polygonArea } from './originNudge.js';
import { wallHash, wallSignature } from './wallSignature.js';

export const LIGHT_LEVELS = ['dark', 'dim', 'bright'];
export const AMBIENT_OPTIONS = [
  { value: 'bright', label: 'Bright light', hint: 'Daylight, even a gloomy day' },
  { value: 'dim', label: 'Dim light', hint: 'Twilight, dawn, a brilliant full moon' },
  { value: 'dark', label: 'Darkness', hint: 'Night, unlit dungeon, underground' },
];
export const DEVILS_SIGHT_FEET = 120;
// A 5e cone is as wide at any distance as it is long from its point.
export const CONE_5E_DEGREES = Math.round((2 * Math.atan(0.5) * 180) / Math.PI * 100) / 100;
export const DARKNESS_SPELL_LEVEL = 2;
export const PARTY_VISION_OPTIONS = [
  { value: 'shared', label: 'Shared party vision', hint: 'Every player screen shows what any party token sees' },
  { value: 'per-player', label: 'Each player sees from their own tokens', hint: 'A player screen opened for a player shows only what that player\'s tokens see' },
];

// Bright radius, then dim light for an *additional* distance (5e wording).
// `coneDegrees` makes it a cone; `spellLevel` marks light made by a spell.
export const LIGHT_PRESETS = [
  { id: 'candle', label: 'Candle', brightFeet: 5, dimFeet: 5 },
  { id: 'torch', label: 'Torch', brightFeet: 20, dimFeet: 20 },
  { id: 'lamp', label: 'Lamp', brightFeet: 15, dimFeet: 30 },
  { id: 'bullseye-lantern', label: 'Bullseye lantern (cone)', brightFeet: 60, dimFeet: 60, coneDegrees: CONE_5E_DEGREES },
  { id: 'hooded-lantern', label: 'Hooded lantern', brightFeet: 30, dimFeet: 30 },
  { id: 'hooded-lantern-low', label: 'Hooded lantern (hood down)', brightFeet: 0, dimFeet: 5 },
  { id: 'light-cantrip', label: 'Light (cantrip)', brightFeet: 20, dimFeet: 20, spellLevel: 0 },
  { id: 'continual-flame', label: 'Continual Flame', brightFeet: 20, dimFeet: 20, spellLevel: 2 },
  { id: 'dancing-lights', label: 'Dancing Lights (one light)', brightFeet: 0, dimFeet: 10, spellLevel: 0 },
  { id: 'daylight', label: 'Daylight (spell)', brightFeet: 60, dimFeet: 60, spellLevel: 3 },
];

export function normalizeConeDegrees(value) {
  const degrees = Number(value);
  return Number.isFinite(degrees) && degrees > 0 && degrees < 360 ? Math.max(1, degrees) : 360;
}

/** Compass degrees: 0 points up the board (north), 90 right (east). */
export function normalizeFacing(value) {
  const degrees = Number(value);
  return Number.isFinite(degrees) ? ((degrees % 360) + 360) % 360 : 0;
}

/** null when the source isn't a spell; magical darkness defaults to 2nd level. */
export function spellLevelOf(source = {}, levelField = 'spellLevel') {
  const raw = source[levelField];
  const level = raw === null || raw === undefined || raw === '' ? NaN : Number(raw);
  if (Number.isFinite(level)) return Math.max(0, Math.min(9, Math.round(level)));
  return source.kind === 'darkness' ? DARKNESS_SPELL_LEVEL : null;
}

/**
 * The preset matching a light. Torch, Light and Continual Flame share 20/20,
 * so a stored preset id (or the spell level and cone) picks between them.
 */
export function lightPresetFor(brightFeet, dimFeet, { presetId, coneDegrees, spellLevel } = {}) {
  const matches = LIGHT_PRESETS.filter((preset) => preset.brightFeet === Number(brightFeet)
    && preset.dimFeet === Number(dimFeet)
    && normalizeConeDegrees(preset.coneDegrees) === normalizeConeDegrees(coneDegrees));
  const level = spellLevel === undefined || spellLevel === null || spellLevel === '' ? null : Number(spellLevel);
  return (matches.find((preset) => preset.id === presetId)
    || matches.find((preset) => (preset.spellLevel ?? null) === level)
    || matches[0])?.id || '';
}

export function levelRank(level) {
  return Math.max(0, LIGHT_LEVELS.indexOf(level));
}

export function maxLevel(a, b) {
  return levelRank(a) >= levelRank(b) ? a : b;
}

export function normalizeAmbient(ambient) {
  return ambient === 'bright' || ambient === 'dim' ? ambient : 'dark';
}

function feet(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.min(1000, number) : 0;
}

/** Tokens on the player layer with "party vision" on are the players' eyes. */
export function isPartyViewer(token = {}) {
  return token.layer === 'player' && token.visible !== false && token.visionEnabled !== false;
}

/** Name of the player who controls a token ('' when nobody does). */
export function tokenController(token = {}) {
  return typeof token.controlledBy === 'string' ? token.controlledBy.trim().slice(0, 60) : '';
}

/** Names match ignoring case and Unicode composition (precomposed vs combining accents). */
export const nameKey = (name) => String(name ?? '').trim().normalize('NFC').toLowerCase();
const sameName = (a, b) => nameKey(a) === nameKey(b);

/** The players named on party-vision tokens, for the player screen's picker. */
export function boardPlayers(board = {}) {
  const names = [];
  (board.tokens || []).filter(isPartyViewer).map(tokenController).filter(Boolean).forEach((name) => {
    if (!names.some((known) => sameName(known, name))) names.push(name);
  });
  return names.sort((a, b) => a.localeCompare(b));
}

export function normalizePartyVision(mode) {
  return mode === 'per-player' ? 'per-player' : 'shared';
}

/**
 * Whose eyes a player screen uses. Shared party vision (the default), or no
 * player chosen on that screen, combines every party-vision token; per-player
 * vision uses only the chosen player's tokens.
 */
export function viewerTokensFor(board = {}, player = '') {
  const party = (board.tokens || []).filter(isPartyViewer);
  const name = typeof player === 'string' ? player.trim() : '';
  if (normalizePartyVision(board.lighting?.partyVision) !== 'per-player' || !name) return party;
  return party.filter((token) => sameName(tokenController(token), name));
}

export function tokenSenses(token = {}) {
  return {
    darkvisionFeet: feet(token.darkvisionFeet),
    blindsightFeet: feet(token.blindsightFeet),
    tremorsenseFeet: feet(token.tremorsenseFeet),
    truesightFeet: feet(token.truesightFeet),
    devilsSight: Boolean(token.devilsSight),
  };
}

export function describeSenses(token = {}) {
  if (token.visionEnabled === false) return 'No party vision';
  const senses = tokenSenses(token);
  const parts = [];
  if (senses.darkvisionFeet) parts.push(`Darkvision ${senses.darkvisionFeet} ft`);
  if (senses.blindsightFeet) parts.push(`Blindsight ${senses.blindsightFeet} ft`);
  if (senses.tremorsenseFeet) parts.push(`Tremorsense ${senses.tremorsenseFeet} ft`);
  if (senses.truesightFeet) parts.push(`Truesight ${senses.truesightFeet} ft`);
  if (senses.devilsSight) parts.push("Devil's Sight");
  return parts.length ? parts.join(' · ') : 'Normal vision';
}

export function doorWall(door) {
  const [start, end] = door.lightingSegment || [[0, 0], [0, 0]];
  return {
    id: `door-wall-${door.id}`,
    start: { x: start[0], y: start[1] },
    end: { x: end[0], y: end[1] },
    freeform: true,
    sourceType: 'door',
  };
}

export function isDoorClosed(door = {}) {
  return door.state === 'closed' || door.state === 'locked' || Boolean(door.isLocked);
}

/** Walls plus closed or locked doors: everything that blocks light and sight. */
export function lightBlockingWalls(board = {}) {
  return [
    ...(board.lighting?.walls || []),
    ...(board.doors || []).filter(isDoorClosed).map(doorWall),
  ];
}

export function parsePolygon(points) {
  if (Array.isArray(points)) return points;
  return String(points || '').split(' ').filter(Boolean).map((pair) => {
    const [x, y] = pair.split(',').map(Number);
    return { x, y };
  });
}

export function pointInPolygon(point, polygon) {
  if (!polygon) return false;
  const points = polygon.parsed || parsePolygon(polygon.points ?? polygon);
  if (points.length < 3) return false;
  let inside = false;
  for (let current = 0, previous = points.length - 1; current < points.length; previous = current, current += 1) {
    const a = points[current];
    const b = points[previous];
    if (((a.y > point.y) !== (b.y > point.y)) && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  if (inside || !polygon.edgeEpsilon) return inside;
  return points.some((start, index) => {
    const end = points[(index + 1) % points.length];
    const dx = end.x - start.x, dy = end.y - start.y;
    const length = Math.hypot(dx, dy);
    if (!length) return false;
    const px = point.x - start.x, py = point.y - start.y;
    const along = (px * dx + py * dy) / length;
    const across = Math.abs(px * dy - py * dx) / length;
    return along >= -polygon.edgeEpsilon && along <= length + polygon.edgeEpsilon && across <= polygon.edgeEpsilon;
  });
}

// visionPolygonPoints casts 112 evenly spaced rays and joins their ends, which
// is a polygon *inscribed* in the circle: a spot exactly at the range would
// fall just outside it. Scaling by 1/cos(pi/112) (plus a hair) circumscribes
// the circle, so everything within range is inside; walls still clip exactly.
const BASE_RAYS = 112;
const CIRCUMSCRIBE = 1 / Math.cos(Math.PI / BASE_RAYS);
const RANGE_EPSILON_FEET = 0.01;

function rangePolygon(id, origin, cast, rangeFeet, extra = {}, cone = null) {
  if (!(rangeFeet > 0)) return null;
  const polygon = cast(origin, rangeFeet * CIRCUMSCRIBE + RANGE_EPSILON_FEET, cone);
  return polygon ? { id, ...polygon, ...extra } : null;
}

/**
 * Ranges are measured as a circle from the token's centre. For a token bigger
 * than one cell the range is extended by half of its extra size, so a Large
 * creature's darkvision or torch reaches as far past the edge of its space as
 * a Medium creature's does.
 */
export function tokenReachFeet(token, rangeFeet, board = {}) {
  if (!(rangeFeet > 0)) return 0;
  if (token.tokenKind === 'hex50') return rangeFeet;
  const { width, height } = tokenFootprint(token);
  return rangeFeet + Math.max(0, (Math.min(width, height) - 1) / 2) * boardFeetPerCell(board);
}

// A placed light is stored at its centre; visionPolygonPoints takes a cell.
function sourceOrigin(light) {
  return { x: light.x - 0.5, y: light.y - 0.5, size: 1 };
}

/** The wedge for a cone light, or null for light in every direction. */
export function lightCone(coneDegrees, facingDegrees) {
  const width = normalizeConeDegrees(coneDegrees);
  if (width >= 360) return null;
  return { width: (width * Math.PI) / 180, facing: ((normalizeFacing(facingDegrees) - 90) * Math.PI) / 180 };
}

function tokenLightPolygons(token, cast, board) {
  const bright = feet(token.lightBrightFeet);
  const dim = feet(token.lightDimFeet);
  const cone = lightCone(token.lightConeDegrees, token.facingDegrees);
  const center = tokenCenter(token, board);
  return {
    bright: rangePolygon(`token-bright-${token.id}`, token, cast, tokenReachFeet(token, bright, board), { center }, cone),
    dim: rangePolygon(`token-dim-${token.id}`, token, cast, tokenReachFeet(token, bright + dim, board), { center }, cone),
  };
}

const hasTokenLight = (token) => token.visible !== false && (feet(token.lightBrightFeet) > 0 || feet(token.lightDimFeet) > 0);

/**
 * Legacy lighting-source rules for overlapping light and darkness:
 *  - Darkness (2nd level): "if any of this spell's area overlaps with an area
 *    of light created by a spell of 2nd level or lower, the spell that
 *    created the light is dispelled". So it always beats Light, Dancing
 *    Lights and Continual Flame, whatever the list order.
 *  - Daylight (3rd level): dispels darkness created by a spell of 3rd level
 *    or lower. So a light spell of level 3 or more beats Darkness.
 *  Cases those clauses don't decide (for example a darkness spell of 4th
 *  level against Daylight) go to the higher spell level; equal levels there
 *  go to the one later in the Light Sources list (carried lights count as
 *  older than placed ones, and two lights never dispel each other).
 * Areas are spheres: magical darkness's radius, and a light spell's bright
 * radius (its whole radius if it has no bright light). The scene supplies
 * an overlap check for wall-clipped zones. Light from other sources cannot
 * light magical darkness and cannot be dispelled. `includeToken(token)` chooses which carried
 * lights take part (the scene leaves out GM-layer or invisible carriers the
 * party can't see). Catalog effects supply their own rules and count dim
 * light past the bright radius. Returns Map(source key -> dispelling source).
 */
export function resolveSpellDispels(board = {}, includeToken = () => true, zonesOverlap = () => true, effectSources = [], effectBeats) {
  const feetPerCell = boardFeetPerCell(board);
  const entries = [...effectSources];
  (board.lighting?.lights || []).map(normalizePointLight).forEach((light, index) => {
    const level = spellLevelOf(light);
    if (level === null || !light.visible || !(light.radiusFeet > 0)) return;
    if (light.kind !== 'darkness' && light.intensity <= 0) return;
    const isDarkness = light.kind === 'darkness';
    entries.push({
      key: `light:${light.id}`, id: light.id, name: light.name, spellId: light.spellId || light.preset, kind: isDarkness ? 'darkness' : 'light', level, order: index + 1,
      x: light.x, y: light.y, origin: sourceOrigin(light), cone: lightCone(light.coneDegrees, light.facingDegrees), radiusFeet: isDarkness ? light.radiusFeet : (light.brightFeet > 0 ? light.brightFeet : light.radiusFeet), fullRadiusFeet: light.radiusFeet,
    });
  });
  (board.tokens || []).filter((token) => hasTokenLight(token) && includeToken(token)).forEach((token) => {
    const level = spellLevelOf(token, 'lightSpellLevel');
    if (level === null) return;
    const center = tokenCenter(token, board);
    const bright = feet(token.lightBrightFeet);
    entries.push({
      key: `token:${token.id}`, id: token.id, name: token.label, spellId: token.lightPreset, kind: 'light', level, order: 0,
      x: center.x, y: center.y, origin: token, cone: lightCone(token.lightConeDegrees, token.facingDegrees), radiusFeet: tokenReachFeet(token, bright || feet(token.lightDimFeet), board), fullRadiusFeet: tokenReachFeet(token, bright + feet(token.lightDimFeet), board),
    });
  });
  const beats = (a, b) => {
    if (effectBeats) return (a.effect || b.effect) && effectBeats(a, b);
    const light = a.kind === 'light' ? a : b;
    const dark = a.kind === 'light' ? b : a;
    const lightWins = light.level >= 3 && dark.level <= 3 ? true : light.level <= 2 && dark.level >= 2 ? false : null;
    const winner = lightWins === null
      ? (light.level !== dark.level ? (light.level > dark.level ? light : dark) : (light.order > dark.order ? light : dark))
      : (lightWins ? light : dark);
    return winner === a;
  };
  const overlaps = (a, b) => {
    const useFull = a.effect || b.effect;
    const reach = (entry) => useFull ? entry.fullRadiusFeet ?? entry.radiusFeet : entry.radiusFeet;
    return Math.hypot(a.x - b.x, a.y - b.y) * feetPerCell < reach(a) + reach(b);
  };
  const dispelled = new Map();
  [...entries].sort((a, b) => b.level - a.level || (a.kind === b.kind ? 0 : a.kind === 'light' ? 1 : -1) || b.order - a.order).forEach((spell) => {
    if (dispelled.has(spell.key)) return;
    entries.forEach((other) => {
      if (other.kind === spell.kind || dispelled.has(other.key) || !overlaps(spell, other)
        || !beats(spell, other) || !zonesOverlap(spell, other)) return;
      const { key, id, name, spellId, level } = spell;
      dispelled.set(other.key, { key, id, name, spellId, level });
    });
  });
  return dispelled;
}

function zoneBounds(points) {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const { x, y } of points) {
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  return { left, top, right, bottom };
}

function crossDistance(a, b, p, length) {
  return ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / length;
}

function zoneEdges(points) {
  return points.map((a, i) => {
    const b = points[(i + 1) % points.length];
    return { a, b, length: Math.hypot(b.x - a.x, b.y - a.y) };
  }).filter(({ length }) => length > 0);
}

const withZoneEdges = (zone) => ({ ...zone, bounds: zoneBounds(zone.parsed), edges: zoneEdges(zone.parsed) });

function zonesIntersect(a, b, eps) {
  if (!a || !b) return false;
  const u = a.bounds;
  const v = b.bounds;
  if (Math.min(u.right, v.right) - Math.max(u.left, v.left) <= eps
    || Math.min(u.bottom, v.bottom) - Math.max(u.top, v.top) <= eps) return false;

  // Shared wall edges have no area. Check interior vertices, proper crossings,
  // and points just inside edges to handle coincident polygons.
  const inside = (p, zone) => pointInPolygon(p, zone) && !zone.edges.some(({ a, b, length }) =>
    Math.abs(crossDistance(a, b, p, length)) <= eps
    && p.x >= Math.min(a.x, b.x) - eps && p.x <= Math.max(a.x, b.x) + eps
    && p.y >= Math.min(a.y, b.y) - eps && p.y <= Math.max(a.y, b.y) + eps);
  if (a.parsed.some((p) => inside(p, b)) || b.parsed.some((p) => inside(p, a))) return true;
  const straddles = ({ a, b, length }, edge) => {
    const first = crossDistance(a, b, edge.a, length);
    const second = crossDistance(a, b, edge.b, length);
    return (first > eps && second < -eps) || (second > eps && first < -eps);
  };
  for (const edge of a.edges) {
    if (b.edges.some((other) => straddles(edge, other) && straddles(other, edge))) return true;
    const { a: start, b: end, length } = edge;
    if (length <= eps * 4) continue;
    // The caster walks clockwise in board (y-down) coordinates.
    const p = {
      x: (start.x + end.x) / 2 - (end.y - start.y) / length * eps * 4,
      y: (start.y + end.y) / 2 + (end.x - start.x) / length * eps * 4,
    };
    if (inside(p, a) && inside(p, b)) return true;
  }
  return false;
}

const dispelOverlapCache = new Map();
const DISPEL_OVERLAP_CACHE_SIZE = 256;

function dispelSourceKey({ key, kind, level, x, y, radiusFeet, cone }) {
  return [key, kind, level, x, y, radiusFeet, cone?.facing, cone?.width];
}

function clearlyOverlapInOpenSpace(a, b, segments, tile, pixelsPerFoot, eps) {
  if (a.cone || b.cone) return false;
  const ar = a.radiusFeet * pixelsPerFoot;
  const br = b.radiusFeet * pixelsPerFoot;
  const ax = a.x * tile;
  const ay = a.y * tile;
  const bx = b.x * tile;
  const by = b.y * tile;
  // The unobstructed polygons contain the nominal circles. Leave thin overlaps
  // to the polygon test, which applies its own edge tolerance.
  if (Math.min(ar, br, (ar + br - Math.hypot(ax - bx, ay - by)) / 2) <= eps * 8) return false;
  // Cover both casts' ray bounds, including their padding and wall-hit tolerance.
  const outer = (radius) => radius * CIRCUMSCRIBE + RANGE_EPSILON_FEET * pixelsPerFoot + eps;
  const ra = outer(ar);
  const rb = outer(br);
  const left = Math.min(ax - ra, bx - rb);
  const right = Math.max(ax + ra, bx + rb);
  const top = Math.min(ay - ra, by - rb);
  const bottom = Math.max(ay + ra, by + rb);
  return !segments.some(({ x1, y1, x2, y2 }) =>
    Math.max(x1, x2) >= left && Math.min(x1, x2) <= right
    && Math.max(y1, y2) >= top && Math.min(y1, y2) <= bottom);
}

/**
 * A carried light that mustn't show (or dispel anything) until the party can
 * see its carrier: GM-layer tokens, and invisible creatures the party isn't.
 */
const isHiddenCarrier = (token) => !isPartyViewer(token) && (token.layer === 'dm' || Boolean(token.invisible));

const boardSightFeet = (board, feetPerCell) => Math.hypot(Number(board.columns) || 0, Number(board.rows) || 0) * feetPerCell + feetPerCell * 2;

// Keep geometry separate from scene assembly, which also depends on lights
// and token awareness. Both the wall-only and spell-blocked layouts use this.
function rememberGeometry(cache, key, build, limit) {
  if (!cache) return build();
  if (cache.has(key)) {
    const value = cache.get(key);
    cache.delete(key);
    cache.set(key, value);
    return value;
  }
  const value = build();
  cache.set(key, value);
  if (cache.size > limit) cache.delete(cache.keys().next().value);
  return value;
}

export function createViewerGeometryCache() {
  return { layouts: new Map(), stats: { baseRecasts: 0, blockedRecasts: 0 } };
}

function viewerLayout(cache, board, tile, walls, blockerKey = '') {
  if (!cache) return {};
  const grid = normalizeGrid(board.grid || { mode: board.gridMode });
  const key = JSON.stringify([board.id, board.columns, board.rows, tile, grid.mode, grid.feetPerCell,
    wallSignature(walls), blockerKey]);
  return rememberGeometry(cache.layouts, key, () => ({
    viewers: new Map(), casters: new Map(), pointDarkness: new Map(),
  }), 8);
}

function cachedViewer(layout, token, build) {
  if (!layout.viewers) return build();
  const key = JSON.stringify([token.id, token.x, token.y, token.tokenKind, tokenFootprint(token), tokenSenses(token)]);
  return rememberGeometry(layout.viewers, key, build, 64);
}

function buildViewer(board, tile, token, sightFeet, cast) {
  const senses = tokenSenses(token);
  const ranged = (kind, range) => cast && rangePolygon(`${kind}-${token.id}`, token, cast, tokenReachFeet(token, range, board));
  const center = tokenCenter(token, board);
  return {
    id: token.id,
    origin: { x: center.x * tile, y: center.y * tile },
    los: cast && rangePolygon(`los-${token.id}`, token, cast, sightFeet),
    darkvision: ranged('darkvision', senses.darkvisionFeet),
    blindsight: ranged('blindsight', senses.blindsightFeet),
    // Walls and closed doors are total cover for tremorsense too.
    tremorsense: ranged('tremorsense', senses.tremorsenseFeet),
    truesight: ranged('truesight', senses.truesightFeet),
    devilsSight: senses.devilsSight ? ranged('devils-sight', DEVILS_SIGHT_FEET) : null,
  };
}

function lightingCasts(board, tile, walls, createCaster, parsePoints, darkZones = new Map()) {
  const withParsedPoints = (cast) => (token, radius, cone, hitEpsilon) => {
    const points = cast(token, radius, cone, hitEpsilon);
    return points ? { points, parsed: parsePoints(points) } : null;
  };
  const cast = withParsedPoints(createCaster(walls, tile, board));
  const segments = walls.map((wall) => wallEndpoints(wall, tile));
  const eps = originHitEpsilon(tile);
  const darknessCast = (token, radius) => {
    const key = `${token.x},${token.y},${radius}`;
    return rememberGeometry(darkZones, key, () => {
      const origin = tokenCenter(token, board);
      const zone = castFromWallOrigin(segments, { x: origin.x * tile, y: origin.y * tile }, tile, [],
        (point, trim) => {
          const polygon = cast(trim ? sourceOrigin({ x: point.x / tile, y: point.y / tile }) : token, radius, null, eps);
          if (!trim || !polygon) return polygon;
          const pairs = polygon.parsed.map(({ x, y }) => [x, y]);
          const clipped = trim(pairs);
          return clipped === pairs ? polygon : {
            points: clipped.map(([x, y]) => `${x},${y}`).join(' '),
            parsed: clipped.map(([x, y]) => ({ x, y })),
          };
        },
        (polygon) => polygon ? polygonArea(polygon.parsed.map(({ x, y }) => [x, y])) : 0);
      return zone;
    }, 64);
  };
  const zoneCache = new Map();
  const getZone = (spell) => {
    if (!zoneCache.has(spell.key)) {
      const dark = spell.kind === 'darkness';
      const zone = spell.polygon || rangePolygon(spell.key, spell.origin, dark ? darknessCast : cast,
        spell.radiusFeet, {}, dark ? null : spell.cone);
      zoneCache.set(spell.key, zone && withZoneEdges(zone));
    }
    return zoneCache.get(spell.key);
  };
  const feetPerCell = boardFeetPerCell(board);
  let overlapContext;
  const overlap = (a, b) => {
    if (a.effect || b.effect) {
      const full = (source) => ({ ...source, radiusFeet: source.fullRadiusFeet ?? source.radiusFeet, key: `full:${source.key}` });
      return zonesIntersect(getZone(full(a)), getZone(full(b)), eps);
    }
    if (!walls.length && !a.cone && !b.cone) return true;
    const intersect = () => zonesIntersect(getZone(a), getZone(b), eps);
    if (createCaster !== createVisionPolygonCaster) return intersect();
    overlapContext ??= [board.id, tile, feetPerCell, wallHash(wallSignature(walls))];
    const key = JSON.stringify([overlapContext, dispelSourceKey(a), dispelSourceKey(b)]);
    const cached = dispelOverlapCache.get(key);
    if (cached !== undefined) {
      dispelOverlapCache.delete(key);
      dispelOverlapCache.set(key, cached);
      return cached;
    }
    const result = clearlyOverlapInOpenSpace(a, b, segments, tile, tile / feetPerCell, eps) || intersect();
    dispelOverlapCache.set(key, result);
    if (dispelOverlapCache.size > DISPEL_OVERLAP_CACHE_SIZE) {
      dispelOverlapCache.delete(dispelOverlapCache.keys().next().value);
    }
    return result;
  };
  return { cast, darknessCast, overlap };
}

export function resolveCatalogSpellDispels(board, tile, effectSources, effectBeats) {
  const { overlap } = lightingCasts(board, tile, lightBlockingWalls(board), createVisionPolygonCaster, parsePolygon);
  return resolveSpellDispels(board, () => true, overlap, effectSources, effectBeats);
}

/**
 * Builds everything the renderer and visibility checks need, in board pixels.
 * `viewerTokens` are the party's eyes (defaults to every Party-vision token).
 * A hidden carrier's light (GM-layer or invisible token) only counts, and
 * only takes part in spell dispelling, once the party can see the token (or
 * it is in a DM reveal area), so hidden tokens don't give themselves away.
 * Two stages: the scene is first built without hidden carriers; those it
 * shows are then let in, and the dispels are worked out again if that
 * changes anything.
 */
export function buildLightingScene({
  board, tile, walls = lightBlockingWalls(board), viewerTokens, player = '',
  createCaster = createVisionPolygonCaster, parsePoints = parsePolygon, viewerCache,
}) {
  const layout = viewerLayout(viewerCache, board, tile, walls);
  const { cast, darknessCast, overlap } = lightingCasts(board, tile, walls, createCaster, parsePoints, layout.pointDarkness);
  const sightFeet = boardSightFeet(board, boardFeetPerCell(board));
  const viewers = (viewerTokens || viewerTokensFor(board, player)).filter(isPartyViewer).map((token) =>
    cachedViewer(layout, token, () => {
      if (viewerCache) viewerCache.stats.baseRecasts++;
      return buildViewer(board, tile, token, sightFeet, cast);
    }));
  const base = (dispelled) => assembleScene({ board, tile, cast, darknessCast, viewers, dispelled });
  let dispelled = resolveSpellDispels(board, (token) => !isHiddenCarrier(token), overlap);
  let stage = base(dispelled);
  const shownIds = new Set(stage.shownHidden.map((token) => token.id));
  if (stage.shownHidden.some((token) => spellLevelOf(token, 'lightSpellLevel') !== null)) {
    const next = resolveSpellDispels(board, (token) => !isHiddenCarrier(token) || shownIds.has(token.id), overlap);
    if (next.size !== dispelled.size || [...next.keys()].some((key) => !dispelled.has(key))) {
      dispelled = next;
      stage = base(next);
    }
  }
  const { shownHidden, hiddenLights, ...scene } = stage;
  return {
    ...scene,
    brightLights: [...scene.brightLights, ...hiddenLights.map((item) => item.bright).filter(Boolean)],
    dimLights: [...scene.dimLights, ...hiddenLights.map((item) => item.dim).filter(Boolean)],
  };
}

function assembleScene({ board, tile, cast, darknessCast, viewers, dispelled }) {
  const lighting = board.lighting || {};
  const ambient = normalizeAmbient(lighting.ambient);
  const brightLights = [];
  const dimLights = [];
  const tints = [];
  const darknessZones = [];
  const lightTokens = (board.tokens || []).filter((token) => hasTokenLight(token) && !dispelled.has(`token:${token.id}`));

  lightTokens.filter((token) => !isHiddenCarrier(token)).forEach((token) => {
    const { bright, dim } = tokenLightPolygons(token, cast, board);
    if (bright) brightLights.push(bright);
    if (dim) dimLights.push(dim);
  });

  (lighting.lights || []).map(normalizePointLight).filter((light) => light.visible && light.radiusFeet > 0 && !dispelled.has(`light:${light.id}`)).forEach((light) => {
    if (light.kind === 'darkness') {
      // Walls and closed doors block magical darkness from its origin.
      const zone = rangePolygon(`darkness-${light.id}`, sourceOrigin(light), darknessCast, light.radiusFeet, { edgeEpsilon: originHitEpsilon(tile) });
      if (zone) darknessZones.push(zone);
      return;
    }
    if (light.intensity <= 0) return;
    const cone = lightCone(light.coneDegrees, light.facingDegrees);
    const outer = rangePolygon(`source-dim-${light.id}`, sourceOrigin(light), cast, light.radiusFeet, { color: light.color, intensity: light.intensity, center: light }, cone);
    if (outer) {
      dimLights.push(outer);
      tints.push(outer);
    }
    const bright = rangePolygon(`source-bright-${light.id}`, sourceOrigin(light), cast, light.brightFeet, { center: light }, cone);
    if (bright) brightLights.push(bright);
  });

  const scene = {
    ambient,
    brightLights,
    dimLights,
    tints,
    darknessZones,
    viewers,
    reveals: lighting.reveals || [],
    hiddenReveals: lighting.hiddenReveals || [],
    dispelled: [...dispelled.entries()].map(([key, by]) => ({ key, by: { key: by.key, id: by.id, level: by.level } })),
  };

  // Hidden carriers are judged against the scene without any of them, so one
  // hidden light can't reveal another.
  const shownHidden = lightTokens.filter((token) => isHiddenCarrier(token) && tokenPerception(token, board, tile, scene).level !== 'dark');
  return { ...scene, shownHidden, hiddenLights: shownHidden.map((token) => tokenLightPolygons(token, cast, board)) };
}

const inAny = (point, polygons) => polygons.some((item) => pointInPolygon(point, item));

/** How lit a spot is, ignoring who looks at it. */
export function illuminationAt(point, scene) {
  if (inAny(point, scene.darknessZones)) return 'magical-darkness';
  if (scene.ambient === 'bright' || inAny(point, scene.brightLights)) return 'bright';
  if (scene.ambient === 'dim' || inAny(point, scene.dimLights)) return 'dim';
  return 'dark';
}

const CLEAR = Object.freeze({ level: 'bright', grayscale: false });
const UNSEEN = Object.freeze({ level: 'dark', grayscale: false });

/**
 * What one viewer perceives at a spot: 'bright' (sees clearly), 'dim'
 * (lightly obscured) or 'dark' (heavily obscured / can't see). `grayscale`
 * is set when the spot is only seen through darkvision in darkness.
 * The SVG masks are generated from the same rules by lightingMaskRecipe();
 * a test checks the two agree.
 */
export function viewerPerceptionAt(point, viewer, scene) {
  if (viewer.darknessSight?.some((sense) => pointInPolygon(point, sense))) return CLEAR;
  if (!pointInPolygon(point, viewer.los)) return UNSEEN;
  // Blindsight and truesight perceive normally; Devil's Sight sees normally
  // in darkness (magical or not) and dim light.
  if (pointInPolygon(point, viewer.blindsight) || pointInPolygon(point, viewer.truesight) || pointInPolygon(point, viewer.devilsSight)) return CLEAR;
  const light = illuminationAt(point, scene);
  if (light === 'magical-darkness') return UNSEEN;
  if (pointInPolygon(point, viewer.darkvision)) return light === 'dark' ? { level: 'dim', grayscale: true } : CLEAR;
  return { level: light, grayscale: false };
}

function better(a, b) {
  if (levelRank(b.level) > levelRank(a.level)) return b;
  if (b.level === a.level && a.grayscale && !b.grayscale) return b;
  return a;
}

/** The best view any of the viewers has of a spot (a shared player screen). */
export function partyPerceptionAt(point, scene) {
  return scene.viewers.reduce((best, viewer) => better(best, viewerPerceptionAt(point, viewer, scene)), UNSEEN);
}

/**
 * The SVG shading as ordered paint operations, derived from the rules above.
 * Each op paints `fill` (white = seen) over `shape` ('full' or a polygon),
 * optionally clipped to `clip`. Per viewer, `dim` paints "seen at least dim"
 * and `bright` paints "seen clearly", both inside the viewer's line of sight.
 * `gray` paints where the party's best view is darkvision-only (in grey).
 */
export function lightingMaskRecipe(scene) {
  const op = (fill, shape, clip) => (clip ? { fill, shape, clip } : { fill, shape });
  const allLights = [...scene.brightLights, ...scene.dimLights];
  const senses = (viewer) => [viewer.blindsight, viewer.truesight, viewer.devilsSight].filter(Boolean);
  const magical = scene.darknessZones.map((zone) => op('black', zone));
  const viewers = scene.viewers.filter((viewer) => viewer.los).map((viewer) => ({
    id: viewer.id,
    los: viewer.los,
    dim: [
      ...(scene.ambient !== 'dark' ? [op('white', 'full')] : []),
      ...allLights.map((light) => op('white', light)),
      ...(viewer.darkvision ? [op('white', viewer.darkvision)] : []),
      ...magical,
      ...senses(viewer).map((sense) => op('white', sense)),
    ],
    bright: [
      ...(scene.ambient === 'bright' ? [op('white', 'full')] : []),
      ...scene.brightLights.map((light) => op('white', light)),
      ...(viewer.darkvision ? [
        ...(scene.ambient === 'dim' ? [op('white', 'full', viewer.darkvision)] : []),
        ...scene.dimLights.map((light) => op('white', light, viewer.darkvision)),
      ] : []),
      ...magical,
      ...senses(viewer).map((sense) => op('white', sense)),
    ],
  }));
  const enhanced = scene.viewers.flatMap((viewer) => (viewer.darknessSight || []).map((sense) => ({
    id: sense.id, los: sense, dim: [op('white', 'full')], bright: [op('white', 'full')],
  })));
  const gray = scene.ambient !== 'dark' ? [] : [
    ...scene.viewers.filter((viewer) => viewer.los && viewer.darkvision).map((viewer) => op('white', viewer.darkvision, viewer.los)),
    ...allLights.map((light) => op('black', light)),
    ...magical,
    ...scene.viewers.filter((viewer) => viewer.los).flatMap((viewer) => senses(viewer).map((sense) => op('black', sense, viewer.los))),
    ...enhanced.map(({ los }) => op('black', los)),
  ];
  return { viewers: [...viewers, ...enhanced], gray };
}

/** Evaluates recipe ops at a point (what the SVG mask would paint there). */
export function evaluateMaskOps(ops, point, clip) {
  if (clip && !pointInPolygon(point, clip)) return false;
  return ops.reduce((painted, item) => {
    if (item.clip && !pointInPolygon(point, item.clip)) return painted;
    if (item.shape !== 'full' && !pointInPolygon(point, item.shape)) return painted;
    return item.fill === 'white';
  }, false);
}

export function recipePerceptionAt(point, recipe) {
  const seenDim = recipe.viewers.some((viewer) => evaluateMaskOps(viewer.dim, point, viewer.los));
  const seenBright = recipe.viewers.some((viewer) => evaluateMaskOps(viewer.bright, point, viewer.los));
  const level = seenBright ? 'bright' : seenDim ? 'dim' : 'dark';
  return { level, grayscale: level === 'dim' && evaluateMaskOps(recipe.gray, point) };
}

function revealBoxPx(reveal, tile) {
  const x = Math.min(reveal.start.x, reveal.end.x);
  const y = Math.min(reveal.start.y, reveal.end.y);
  return { x: x * tile, y: y * tile, w: (Math.abs(reveal.end.x - reveal.start.x) + 1) * tile, h: (Math.abs(reveal.end.y - reveal.start.y) + 1) * tile };
}

function inBox(point, box) {
  return point.x >= box.x && point.x <= box.x + box.w && point.y >= box.y && point.y <= box.y + box.h;
}

/** DM reveal areas show a spot to players as if it were brightly lit. */
export function isManuallyRevealed(point, scene, tile) {
  return scene.reveals.some((reveal) => inBox(point, revealBoxPx(reveal, tile)))
    && !scene.hiddenReveals.some((reveal) => inBox(point, revealBoxPx(reveal, tile)));
}

/** Sample points over a token's footprint, so a big creature half in light shows. */
export function tokenSamplePoints(token, board, tile) {
  const center = tokenCenter(token, board);
  const { width, height } = tokenFootprint(token);
  const inset = 0.15;
  const x0 = Number(token.x) || 0;
  const y0 = Number(token.y) || 0;
  const points = [center];
  if (token.tokenKind !== 'hex50') {
    points.push({ x: x0 + inset, y: y0 + inset }, { x: x0 + width - inset, y: y0 + inset }, { x: x0 + inset, y: y0 + height - inset }, { x: x0 + width - inset, y: y0 + height - inset });
  }
  return points.map((point) => ({ x: point.x * tile, y: point.y * tile }));
}

/**
 * Best party view of any part of a token. An invisible creature is only seen
 * by truesight (reveal areas and light don't help).
 */
export function tokenPerception(token, board, tile, scene) {
  const points = tokenSamplePoints(token, board, tile);
  if (token.invisible) {
    return points.some((point) => scene.viewers.some((viewer) => pointInPolygon(point, viewer.darknessTruesight ?? viewer.truesight))) ? CLEAR : UNSEEN;
  }
  return points.reduce((best, point) => (
    better(best, isManuallyRevealed(point, scene, tile) ? CLEAR : partyPerceptionAt(point, scene))
  ), UNSEEN);
}

/**
 * Whether the party knows where a token is without seeing it: tremorsense
 * (anything touching the ground; flying and other off-ground creatures are
 * not modelled) or, for an invisible creature, blindsight.
 */
export function tokenSensed(token, board, tile, scene) {
  return tokenSamplePoints(token, board, tile).some((point) => scene.viewers.some((viewer) => (
    pointInPolygon(point, viewer.tremorsense) || (token.invisible && pointInPolygon(point, viewer.creatureBlindsight ?? viewer.blindsight))
  )));
}

/** { level, grayscale, sensed }: sensed is set only when the token isn't seen. */
export function tokenAwareness(token, board, tile, scene) {
  const seen = tokenPerception(token, board, tile, scene);
  if (seen.level !== 'dark') return { ...seen, sensed: false };
  return { ...seen, sensed: tokenSensed(token, board, tile, scene) };
}

/**
 * Doors sit on their wall line, which is exactly where line of sight ends, so
 * each viewer looks at a spot nudged a little toward itself (the door's near
 * face).
 */
export function doorPerception(door, scene, tile) {
  const point = { x: (Number(door.position?.x) || 0) * tile, y: (Number(door.position?.y) || 0) * tile };
  if (isManuallyRevealed(point, scene, tile)) return CLEAR;
  return scene.viewers.reduce((best, viewer) => {
    const dx = viewer.origin.x - point.x;
    const dy = viewer.origin.y - point.y;
    const distance = Math.hypot(dx, dy);
    const step = distance ? Math.min(distance, tile * 0.08) / distance : 0;
    return better(best, viewerPerceptionAt({ x: point.x + dx * step, y: point.y + dy * step }, viewer, scene));
  }, UNSEEN);
}

/** Hide a closed leaf whose entire centerline borders unrevealed darkness.
 * Probe both faces because the closed door itself clips the darkness cast.
 * Partially covered leaves are clipped by the TV's darkness mask.
 */
export function doorHiddenByDarkness(door, scene, tile) {
  if (!isDoorClosed(door) || !scene.darknessZones.length || !door.lightingSegment) return false;
  const [[x, y], [endX, endY]] = door.lightingSegment;
  const dx = endX - x, dy = endY - y;
  const length = Math.hypot(dx, dy);
  if (!length) return false;
  const nudge = 1e-4 * tile / length;
  return [0.001, 0.25, 0.5, 0.75, 0.999].every((t) => {
    const center = { x: (x + dx * t) * tile, y: (y + dy * t) * tile };
    const darkFaces = [-1, 1].map((side) => ({
      x: center.x - side * dy * nudge, y: center.y + side * dx * nudge,
    })).filter((point) => inAny(point, scene.darknessZones));
    return darkFaces.length > 0 && darkFaces.every((point) => !inAny(point, scene.darknessSight || []));
  });
}

export function playerCanSeeDoor(door, scene, tile) {
  return !doorHiddenByDarkness(door, scene, tile) && doorPerception(door, scene, tile).level !== 'dark';
}

export function tokenIllumination(token, board, tile, scene) {
  const center = tokenCenter(token, board);
  return illuminationAt({ x: center.x * tile, y: center.y * tile }, scene);
}

/**
 * Only what affects light and sight, so renaming a token or editing its HP
 * doesn't rebuild the scene.
 */
export function lightingSignature(board = {}, tile = Number(board.tileSize) || 42, player = '') {
  const lighting = board.lighting || {};
  const { mode, feetPerCell } = normalizeGrid(board.grid || { mode: board.gridMode });
  const viewers = new Set(viewerTokensFor(board, player));
  const tokens = board.tokens || [];
  const participants = tokens.filter((token) => viewers.has(token) || hasTokenLight(token));
  return JSON.stringify([
    tile, board.columns, board.rows, mode, feetPerCell, normalizeAmbient(lighting.ambient),
    lightBlockingWalls(board).map((wall) => [wall.start?.x, wall.start?.y, wall.end?.x, wall.end?.y, Boolean(wall.freeform)]),
    normalizePartyVision(lighting.partyVision),
    (lighting.lights || []).map((light) => [light.id, light.kind, light.x, light.y, light.radiusFeet, light.brightFeet, light.visible, light.intensity, light.color, light.coneDegrees, light.facingDegrees, light.spellLevel]),
    lighting.reveals || [], lighting.hiddenReveals || [],
    // Track which tokens are invisible. Awareness samples non-participant
    // positions from the current board, so those positions stay out of the signature.
    tokens.filter((token) => token.invisible).map((token) => token.id),
    participants.map((token) => [
      token.id, token.x, token.y, token.size, token.tokenKind, token.tokenKind === 'vehicle' ? tokenFootprint(token) : null,
      token.layer, token.visible, token.visionEnabled, token.darkvisionFeet, token.blindsightFeet, token.truesightFeet, Boolean(token.devilsSight), token.lightBrightFeet, token.lightDimFeet,
      token.tremorsenseFeet, Boolean(token.invisible), token.lightConeDegrees, token.facingDegrees, token.lightSpellLevel, tokenController(token),
    ]),
  ]);
}

function hashString(text) {
  let hash = 5381;
  for (let index = 0; index < text.length; index += 1) hash = ((hash * 33) ^ text.charCodeAt(index)) >>> 0;
  return hash.toString(36);
}

const sceneCache = new Map();
const SCENE_CACHE_SIZE = 8;
let sceneBoardId;
let previousParsed = new Map();

const lightingViewerCache = createViewerGeometryCache();
const lightingSceneKey = (board, tile, player) => {
  const viewer = normalizePartyVision(board.lighting?.partyVision) === 'per-player' && typeof player === 'string' ? nameKey(player) : '';
  return `${lightingSignature(board, tile, player)}|${viewer}`;
};

/**
 * The one lighting scene for a board, shared by the canvas and the sidebar.
 * Cached by the lighting signature and applicable player. The canvas uses
 * a hash of that cache key for its SVG mask ids.
 */
export function getLightingScene(board = {}, tile = Number(board.tileSize) || 42, player = '', viewerCache = lightingViewerCache) {
  const signature = lightingSceneKey(board, tile, player);
  if (viewerCache !== lightingViewerCache) {
    return { ...buildLightingScene({ board, tile, player, viewerCache }), key: hashString(signature) };
  }
  if (sceneBoardId !== board.id) {
    sceneCache.clear();
    previousParsed.clear();
    lightingViewerCache.layouts.clear();
    sceneBoardId = board.id;
  }
  const cached = sceneCache.get(signature);
  if (cached) return cached;
  // During a drag most polygons are unchanged. Share their parsed coordinates
  // across scene builds and keep the lookup for only the most recent build.
  const parsed = new Map();
  const parsePoints = (points) => {
    const coordinates = parsed.get(points) ?? previousParsed.get(points) ?? parsePolygon(points);
    parsed.set(points, coordinates);
    return coordinates;
  };
  const scene = { ...buildLightingScene({ board, tile, player, parsePoints, viewerCache }), key: hashString(signature) };
  previousParsed = parsed;
  sceneCache.set(signature, scene);
  if (sceneCache.size > SCENE_CACHE_SIZE) sceneCache.delete(sceneCache.keys().next().value);
  return scene;
}

const viewerSceneCache = new WeakMap();

// Offset the perimeter of the viewer's space by the sense range. Each
// support line is tangent to that rounded outline, including edge ties.
function edgeSensePolygon(id, token, board, tile, origin, cast, range) {
  if (!cast || !(range > 0)) return null;
  const { width, height } = tokenFootprint(token);
  const left = origin.x - width * tile / 2;
  const top = origin.y - height * tile / 2;
  const right = left + width * tile;
  const bottom = top + height * tile;
  const footprint = isHexBoard(board) && token.tokenKind === 'hex50'
    ? parsePolygon(hexPolygonPoints(token, board))
    : [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }];
  const feetPerCell = boardFeetPerCell(board);
  const paddingPixels = Math.max(...footprint.map(({ x, y }) => Math.hypot(x - origin.x, y - origin.y)));
  const zone = rangePolygon(id, token, cast, range + paddingPixels * feetPerCell / tile);
  if (!zone) return null;
  let points = zone.parsed.map(({ x, y }) => [x, y]);
  const padding = (range + 1e-6) * tile / feetPerCell;
  for (let i = 0; i < BASE_RAYS && points.length; i++) {
    const angle = i * 2 * Math.PI / BASE_RAYS;
    const x = Math.cos(angle);
    const y = Math.sin(angle);
    const support = Math.max(...footprint.map((point) => point.x * x + point.y * y)) + padding;
    points = clipPolygonHalfPlane(points, ([px, py]) => support - px * x - py * y);
  }
  return { id, points: points.map((point) => point.join(',')).join(' '), parsed: points.map(([x, y]) => ({ x, y })) };
}

// Spell outlines limit ordinary vision. Darkness-piercing senses cast past
// darkness, and creature-only senses also cast past fog. Tiny Hut blocks
// all of these casts from outside and is transparent from inside.
export function withVisionBlockers(scene, board, tile, player, blockers, viewerCache = lightingViewerCache) {
  if (!blockers.length) return scene;
  const key = JSON.stringify(blockers.map(({ key }) => key));
  let cache = viewerSceneCache.get(scene);
  if (!cache) viewerSceneCache.set(scene, cache = new Map());
  if (cache.has(key)) return cache.get(key);
  const walls = lightBlockingWalls(board);
  const layout = viewerLayout(viewerCache, board, tile, walls, key);
  const casters = layout.casters || new Map();
  const casterFor = (token, applicable) => {
    const center = tokenCenter(token, board);
    const subset = applicable.filter((blocker) => !blocker.oneWay || !blocker.contains(center));
    if (subset.some((blocker) => blocker.blinds && blocker.contains(center))) return null;
    const signature = JSON.stringify(subset.map(({ key }) => key));
    return rememberGeometry(casters, signature, () =>
      createParsedVisionCaster([...walls, ...subset.flatMap(({ segments }) => segments)], tile, board), 32);
  };
  const sightBlockers = blockers.filter((blocker) => !blocker.magical);
  const cover = sightBlockers.filter((blocker) => !blocker.blinds);
  const darknessZones = blockers.filter((blocker) => blocker.magical).map(({ zone }) => zone);
  const sightFeet = boardSightFeet(board, boardFeetPerCell(board));
  const viewers = viewerTokensFor(board, player).map((token) => cachedViewer(layout, token, () => {
    if (viewerCache) viewerCache.stats.blockedRecasts++;
    const viewer = buildViewer(board, tile, token, sightFeet, casterFor(token, blockers));
    const senses = tokenSenses(token);
    const ranged = (kind, range, cast) => edgeSensePolygon(`${kind}-${token.id}`, token, board, tile, viewer.origin, cast, range);
    const see = senses.truesightFeet || senses.blindsightFeet || senses.devilsSight ? casterFor(token, sightBlockers) : null;
    const sense = senses.blindsightFeet || senses.tremorsenseFeet ? casterFor(token, cover) : null;
    viewer.darknessTruesight = ranged('darkness-truesight', senses.truesightFeet, see);
    const blindsight = ranged('darkness-blindsight', senses.blindsightFeet, see);
    viewer.darknessSight = [
      viewer.darknessTruesight, blindsight,
      ranged('darkness-devils-sight', senses.devilsSight ? DEVILS_SIGHT_FEET : 0, see),
    ].filter(Boolean);
    viewer.creatureBlindsight = see === sense ? blindsight : ranged('creature-blindsight', senses.blindsightFeet, sense);
    viewer.tremorsense = sense && rangePolygon(`tremorsense-${token.id}`, token, sense, tokenReachFeet(token, senses.tremorsenseFeet, board));
    if (viewer.darknessSight.length && darknessZones.length) {
      const zones = layout.zoneEdges ??= darknessZones.map(withZoneEdges);
      viewer.hasDarknessReveal = viewer.darknessSight.some((polygon) => {
        const extent = withZoneEdges(polygon);
        return zones.some((zone) => zonesIntersect(zone, extent, originHitEpsilon(tile)));
      });
    }
    return viewer;
  }));
  const allowed = ({ center }) => !center || !inAny({ x: center.x * tile, y: center.y * tile }, darknessZones);
  const darknessSight = viewers.flatMap((viewer) => viewer.darknessSight);
  const hasDarknessReveal = viewers.some((viewer) => viewer.hasDarknessReveal);
  const result = {
    ...scene, viewers, darknessZones, darknessSight, hasDarknessReveal, key: `${scene.key}-${hashString(key)}`,
    brightLights: darknessZones.length ? scene.brightLights.filter(allowed) : scene.brightLights,
    dimLights: darknessZones.length ? scene.dimLights.filter(allowed) : scene.dimLights,
    tints: darknessZones.length ? scene.tints.filter(allowed) : scene.tints,
  };
  cache.set(key, result);
  if (cache.size > 8) cache.delete(cache.keys().next().value);
  return result;
}

export const ILLUMINATION_TEXT = {
  bright: 'Bright light: seen normally',
  dim: 'Dim light: lightly obscured (disadvantage on sight-based Perception)',
  dark: 'Darkness: heavily obscured (effectively blinded without darkvision)',
  'magical-darkness': "Magical darkness: only truesight, blindsight or Devil's Sight see in",
};
