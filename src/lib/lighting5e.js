// D&D 5e light and vision (PHB/Basic Rules, "Vision and Light").
//
// Illumination: bright light, dim light (lightly obscured: disadvantage on
// sight-based Wisdom (Perception) checks) and darkness (heavily obscured: a
// creature is effectively blinded when trying to see into it).
// Senses: darkvision treats dim light as bright and darkness as dim (in shades
// of grey) within its range; blindsight and truesight perceive normally within
// range; Devil's Sight sees normally in normal and magical darkness to 120 ft.
// Magical darkness (e.g. the Darkness spell) can't be lit by light and stops
// darkvision; only truesight, blindsight and Devil's Sight see into it.
import { boardFeetPerCell, normalizePointLight, tokenCenter, tokenFootprint, visionPolygonPoints } from './board.js';

export const LIGHT_LEVELS = ['dark', 'dim', 'bright'];
export const AMBIENT_OPTIONS = [
  { value: 'bright', label: 'Bright light', hint: 'Daylight, even a gloomy day' },
  { value: 'dim', label: 'Dim light', hint: 'Twilight, dawn, a brilliant full moon' },
  { value: 'dark', label: 'Darkness', hint: 'Night, unlit dungeon, underground' },
];
export const DEVILS_SIGHT_FEET = 120;

// Bright radius, then dim light for an *additional* distance (5e wording).
export const LIGHT_PRESETS = [
  { id: 'candle', label: 'Candle', brightFeet: 5, dimFeet: 5 },
  { id: 'torch', label: 'Torch', brightFeet: 20, dimFeet: 20 },
  { id: 'lamp', label: 'Lamp', brightFeet: 15, dimFeet: 30 },
  { id: 'hooded-lantern', label: 'Hooded lantern', brightFeet: 30, dimFeet: 30 },
  { id: 'hooded-lantern-low', label: 'Hooded lantern (hood down)', brightFeet: 0, dimFeet: 5 },
  { id: 'light-cantrip', label: 'Light (cantrip)', brightFeet: 20, dimFeet: 20 },
  { id: 'continual-flame', label: 'Continual Flame', brightFeet: 20, dimFeet: 20 },
  { id: 'dancing-lights', label: 'Dancing Lights (one light)', brightFeet: 0, dimFeet: 10 },
  { id: 'daylight', label: 'Daylight (spell)', brightFeet: 60, dimFeet: 60 },
];

export function lightPresetFor(brightFeet, dimFeet) {
  return LIGHT_PRESETS.find((preset) => preset.brightFeet === Number(brightFeet) && preset.dimFeet === Number(dimFeet))?.id || '';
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

export function tokenSenses(token = {}) {
  return {
    darkvisionFeet: feet(token.darkvisionFeet),
    blindsightFeet: feet(token.blindsightFeet),
    truesightFeet: feet(token.truesightFeet),
    devilsSight: Boolean(token.devilsSight),
  };
}

export function describeSenses(token = {}) {
  if (token.visionEnabled === false) return 'No vision';
  const senses = tokenSenses(token);
  const parts = [];
  if (senses.darkvisionFeet) parts.push(`Darkvision ${senses.darkvisionFeet} ft`);
  if (senses.blindsightFeet) parts.push(`Blindsight ${senses.blindsightFeet} ft`);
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

/** Walls plus closed or locked doors: everything that blocks light and sight. */
export function lightBlockingWalls(board = {}) {
  return [
    ...(board.lighting?.walls || []),
    ...(board.doors || []).filter((door) => door.state === 'closed' || door.state === 'locked' || door.isLocked).map(doorWall),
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
  const points = polygon?.parsed || parsePolygon(polygon?.points ?? polygon);
  if (points.length < 3) return false;
  let inside = false;
  for (let current = 0, previous = points.length - 1; current < points.length; previous = current, current += 1) {
    const a = points[current];
    const b = points[previous];
    if (((a.y > point.y) !== (b.y > point.y)) && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function polygon(id, points, extra = {}) {
  return points ? { id, points, parsed: parsePolygon(points), ...extra } : null;
}

// A light is emitted from a token's centre or a placed source's position.
function sourceOrigin(light) {
  return { x: light.x - 0.5, y: light.y - 0.5, size: 1 };
}

/**
 * Builds everything the renderer and visibility checks need, in board pixels.
 * `viewerTokens` are the tokens whose eyes the shading is drawn from (the
 * party on the player screen).
 */
export function buildLightingScene({ board, tile, walls = [], viewerTokens = [] }) {
  const lighting = board.lighting || {};
  const ambient = normalizeAmbient(lighting.ambient);
  const feetPerCell = boardFeetPerCell(board);
  const sightFeet = Math.hypot(Number(board.columns) || 0, Number(board.rows) || 0) * feetPerCell + feetPerCell * 2;
  const brightLights = [];
  const dimLights = [];
  const tints = [];
  const darknessZones = [];

  (board.tokens || []).filter((token) => token.visible !== false).forEach((token) => {
    const bright = feet(token.lightBrightFeet);
    const dim = feet(token.lightDimFeet);
    if (bright) brightLights.push(polygon(`token-bright-${token.id}`, visionPolygonPoints(token, walls, tile, bright, board)));
    if (bright + dim) dimLights.push(polygon(`token-dim-${token.id}`, visionPolygonPoints(token, walls, tile, bright + dim, board)));
  });

  (lighting.lights || []).map(normalizePointLight).filter((light) => light.visible && light.radiusFeet > 0).forEach((light) => {
    if (light.kind === 'darkness') {
      // Magical darkness spreads around corners, so walls don't clip it.
      darknessZones.push(polygon(`darkness-${light.id}`, visionPolygonPoints(sourceOrigin(light), [], tile, light.radiusFeet, board)));
      return;
    }
    if (light.intensity <= 0) return;
    const outer = polygon(`source-dim-${light.id}`, visionPolygonPoints(sourceOrigin(light), walls, tile, light.radiusFeet, board), { color: light.color, intensity: light.intensity });
    dimLights.push(outer);
    tints.push(outer);
    if (light.brightFeet > 0) brightLights.push(polygon(`source-bright-${light.id}`, visionPolygonPoints(sourceOrigin(light), walls, tile, light.brightFeet, board)));
  });

  const viewers = viewerTokens.filter(isPartyViewer).map((token) => {
    const senses = tokenSenses(token);
    const ranged = (kind, range) => (range ? polygon(`${kind}-${token.id}`, visionPolygonPoints(token, walls, tile, range, board)) : null);
    return {
      id: token.id,
      los: ranged('los', sightFeet),
      darkvision: ranged('darkvision', senses.darkvisionFeet),
      blindsight: ranged('blindsight', senses.blindsightFeet),
      truesight: ranged('truesight', senses.truesightFeet),
      devilsSight: senses.devilsSight ? ranged('devils-sight', DEVILS_SIGHT_FEET) : null,
    };
  });

  return {
    ambient,
    brightLights: brightLights.filter(Boolean),
    dimLights: dimLights.filter(Boolean),
    tints: tints.filter(Boolean),
    darknessZones: darknessZones.filter(Boolean),
    viewers,
    reveals: lighting.reveals || [],
    hiddenReveals: lighting.hiddenReveals || [],
  };
}

const inAny = (point, polygons) => polygons.some((item) => pointInPolygon(point, item));

/** How lit a spot is, ignoring who looks at it. */
export function illuminationAt(point, scene) {
  if (inAny(point, scene.darknessZones)) return 'magical-darkness';
  if (scene.ambient === 'bright' || inAny(point, scene.brightLights)) return 'bright';
  if (scene.ambient === 'dim' || inAny(point, scene.dimLights)) return 'dim';
  return 'dark';
}

/**
 * What one viewer perceives at a spot: 'bright' (sees clearly), 'dim'
 * (lightly obscured) or 'dark' (heavily obscured / can't see). `grayscale`
 * is set when the spot is only seen through darkvision in darkness.
 */
export function viewerPerceptionAt(point, viewer, scene) {
  if (!viewer.los || !pointInPolygon(point, viewer.los)) return { level: 'dark', grayscale: false };
  if (pointInPolygon(point, viewer.blindsight) || pointInPolygon(point, viewer.truesight)) return { level: 'bright', grayscale: false };
  const light = illuminationAt(point, scene);
  if (light === 'magical-darkness') {
    return { level: pointInPolygon(point, viewer.devilsSight) ? 'bright' : 'dark', grayscale: false };
  }
  if (pointInPolygon(point, viewer.darkvision)) {
    if (light === 'dark') return { level: 'dim', grayscale: true };
    return { level: 'bright', grayscale: false };
  }
  return { level: light, grayscale: false };
}

/** The best view any of the viewers has of a spot (a shared player screen). */
export function partyPerceptionAt(point, scene) {
  return scene.viewers.reduce((best, viewer) => {
    const seen = viewerPerceptionAt(point, viewer, scene);
    if (levelRank(seen.level) > levelRank(best.level)) return seen;
    if (seen.level === best.level && best.grayscale && !seen.grayscale) return seen;
    return best;
  }, { level: 'dark', grayscale: false });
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

/** Best party view of any part of a token. */
export function tokenPerception(token, board, tile, scene) {
  return tokenSamplePoints(token, board, tile).reduce((best, point) => {
    const seen = isManuallyRevealed(point, scene, tile) ? { level: 'bright', grayscale: false } : partyPerceptionAt(point, scene);
    return levelRank(seen.level) > levelRank(best.level) || (seen.level === best.level && best.grayscale && !seen.grayscale) ? seen : best;
  }, { level: 'dark', grayscale: false });
}

export function tokenIllumination(token, board, tile, scene) {
  const center = tokenCenter(token, board);
  return illuminationAt({ x: center.x * tile, y: center.y * tile }, scene);
}

export const ILLUMINATION_TEXT = {
  bright: 'Bright light: seen normally',
  dim: 'Dim light: lightly obscured (disadvantage on sight-based Perception)',
  dark: 'Darkness: heavily obscured (effectively blinded without darkvision)',
  'magical-darkness': "Magical darkness: only truesight, blindsight or Devil's Sight see in",
};
