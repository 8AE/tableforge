import { tokenCenter } from './board.js';
import { getLightingScene, isPartyViewer, pointInPolygon as inPolygon, tokenAwareness, viewerTokensFor, withVisionBlockers } from './lighting5e.js';
import { originHitEpsilon } from './originNudge.js';
import { clipToOutline, effectGeometry, spellGeometryCacheKey } from './spellEffects.js';
import { pointInPolygon } from './spellGeometry.js';
import { spellById } from './spellLibrary.js';
import { wallHash } from './wallSignature.js';
import { followsCaster, spellOccluderKind, spellVisibleOnTv } from './spellState.js';

const blockerCache = new Map();
const cacheLimit = 256;

export function spellBlocker(effect, board, tile, geometryFor = effectGeometry, seenTokenIds) {
  const spell = spellById(effect.spellId);
  const kind = spell && spellOccluderKind(spell);
  if (!kind || !spellVisibleOnTv(effect, spell, board, 'spent', seenTokenIds)) return null;

  const key = spellGeometryCacheKey(effect, board, tile);
  if (blockerCache.has(key)) {
    const cached = blockerCache.get(key);
    blockerCache.delete(key);
    blockerCache.set(key, cached);
    return cached;
  }

  const geometry = geometryFor(effect, board, tile);
  const { outline, clip, spec } = geometry;
  const points = clipToOutline(clip, outline).map(([x, y]) => [x / tile, y / tile]);
  // Ring walls draw a band about their centreline. The centreline blocks
  // rays in either direction, and the enclosed area is still occupiable.
  const segments = points.flatMap(([x, y], index) => {
    const [endX, endY] = points[(index + 1) % points.length];
    if (Math.hypot(endX - x, endY - y) <= 1e-6) return [];
    return [{ start: { x, y }, end: { x: endX, y: endY }, freeform: true }];
  });
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const left = Math.min(...xs) - 1e-6;
  const right = Math.max(...xs) + 1e-6;
  const top = Math.min(...ys) - 1e-6;
  const bottom = Math.max(...ys) + 1e-6;
  const blocker = {
    id: effect.id,
    key,
    segments,
    blinds: kind === 'magical_darkness' || kind === 'heavily_obscured',
    oneWay: kind === 'opaque_one_way',
    contains: ({ x, y }) => spec.shape !== 'wall' && x >= left && x <= right && y >= top && y <= bottom
      && pointInPolygon(x, y, points),
    magical: Boolean(spell.magicalDarkness),
    zone: {
      id: effect.id,
      edgeEpsilon: originHitEpsilon(tile),
      points: points.map(([x, y]) => `${x * tile},${y * tile}`).join(' '),
      parsed: points.map(([x, y]) => ({ x: x * tile, y: y * tile })),
    },
    spec,
  };
  blockerCache.set(key, blocker);
  if (blockerCache.size > cacheLimit) blockerCache.delete(blockerCache.keys().next().value);
  return blocker;
}

const pointBlockerCache = new WeakMap();

function pointDarknessBlockers(scene, tile) {
  return scene.darknessZones.map((zone) => {
    let byId = pointBlockerCache.get(zone.parsed);
    if (!byId) pointBlockerCache.set(zone.parsed, byId = new Map());
    if (byId.has(zone.id)) return byId.get(zone.id);
    const blocker = {
      zone, key: `point:${tile}:${zone.id}:${wallHash(zone.points)}`, magical: true, blinds: true,
      contains: ({ x, y }) => inPolygon({ x: x * tile, y: y * tile }, zone),
      segments: zone.parsed.map(({ x, y }, index) => {
        const next = zone.parsed[(index + 1) % zone.parsed.length];
        return { start: { x: x / tile, y: y / tile }, end: { x: next.x / tile, y: next.y / tile }, freeform: true };
      }),
    };
    byId.set(zone.id, blocker);
    if (byId.size > cacheLimit) byId.delete(byId.keys().next().value);
    return blocker;
  });
}

export function getTvSpellVisibility(board, tile, player = '', viewerCache) {
  const baseScene = getLightingScene(board, tile, player, viewerCache);
  const viewers = viewerTokensFor(board, player);
  const partyIds = new Set(viewers.map(({ id }) => id));
  const enabled = board.lighting?.enabled;
  const tokens = (board.tokens || []).filter((token) => token.layer === 'player' && token.visible !== false);
  const pointDarkness = enabled ? pointDarknessBlockers(baseScene, tile) : [];
  const active = [...pointDarkness];
  const attached = [];
  const admittedCasters = new Set();
  for (const effect of board.effects || []) {
    // Consider invisible candidates with lighting on, then admit them only
    // if the party perceives or senses the caster before applying the blocker.
    const blocker = spellBlocker(effect, board, tile, effectGeometry, enabled ? new Set([effect.casterId]) : undefined);
    if (!blocker) continue;
    const caster = followsCaster(effect, board, blocker.spec);
    if (enabled && caster && !isPartyViewer(caster)) attached.push({ blocker, caster });
    else active.push(blocker);
  }

  const evaluate = (blockers) => {
    const scene = enabled ? withVisionBlockers(baseScene, board, tile, player, blockers, viewerCache) : baseScene;
    const openHuts = new Set(blockers.filter((blocker) => blocker.oneWay
      && viewers.some((token) => blocker.contains(tokenCenter(token, board)))).map(({ id }) => id));
    const opaqueAreas = blockers.filter((blocker) => blocker.blinds || (blocker.oneWay && !openHuts.has(blocker.id)));
    const occlusionSight = (token) => {
      if (isPartyViewer(token)) return undefined;
      const center = tokenCenter(token, board);
      const inside = opaqueAreas.filter((blocker) => blocker.contains(center));
      if (!inside.length) return undefined;
      if (!enabled || inside.some((blocker) => blocker.oneWay)) return null;
      const point = { x: center.x * tile, y: center.y * tile };
      const fog = inside.some((blocker) => !blocker.magical);
      const sees = scene.viewers.some((viewer) => {
        if (token.invisible) return !fog && inPolygon(point, viewer.darknessTruesight);
        return inPolygon(point, viewer.creatureBlindsight)
          || (!fog && viewer.darknessSight.some((sense) => inPolygon(point, sense)));
      });
      if (sees) return { level: 'dim', grayscale: true, lifted: true, sensed: false };
      const sensed = scene.viewers.some((viewer) => inPolygon(point, viewer.tremorsense)
        || inPolygon(point, viewer.creatureBlindsight));
      return sensed ? { level: 'dark', grayscale: false, lifted: true, sensed: true } : null;
    };
    const hidesToken = (token) => occlusionSight(token) === null;
    const sight = new Map();
    const seenTokenIds = new Set();
    for (const token of tokens) {
      const occluded = occlusionSight(token);
      if (occluded === null) continue;
      let awareness;
      if (enabled) {
        awareness = occluded ?? tokenAwareness(token, board, tile, partyIds.has(token.id) ? baseScene : scene);
        if (!occluded && awareness.level === 'dark' && !token.invisible && !isPartyViewer(token)) {
          const center = tokenCenter(token, board);
          const point = { x: center.x * tile, y: center.y * tile };
          if (scene.viewers.some((viewer) => inPolygon(point, viewer.creatureBlindsight))) {
            awareness = { level: 'dim', grayscale: true, lifted: true, sensed: false };
          }
        }
        sight.set(token.id, awareness);
      }
      if (isPartyViewer(token) || (enabled ? awareness.level !== 'dark' || awareness.sensed : !token.invisible)) {
        seenTokenIds.add(token.id);
      }
    }
    return { scene, sight, seenTokenIds, hidesToken, openHuts };
  };

  let visibility = evaluate(active);
  // In board effect order, admit each blocker if its caster is visible
  // before it takes effect. Earlier blockers can hide later casters.
  for (const { blocker, caster } of attached) {
    if (!visibility.seenTokenIds.has(caster.id)) continue;
    active.push(blocker);
    admittedCasters.add(caster.id);
    visibility = evaluate(active);
  }
  return {
    ...visibility, baseScene, partyIds, admittedCasters: enabled ? admittedCasters : undefined,
    occluderIds: new Set(active.filter(({ id }) => id !== undefined).map(({ id }) => id)),
    darknessZones: active.filter(({ magical }) => magical).map(({ zone }) => zone),
    pointZones: pointDarkness.map(({ zone }) => zone),
    fogZones: active.filter(({ id, blinds, magical, oneWay }) => (blinds && !magical) || (oneWay && !visibility.openHuts.has(id))).map(({ zone }) => zone),
    darknessSight: visibility.scene.darknessSight || [],
  };
}
