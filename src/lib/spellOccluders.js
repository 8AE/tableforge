import { tokenCenter } from './board.js';
import { getLightingScene, isPartyViewer, tokenAwareness, viewerTokensFor, withVisionBlockers } from './lighting5e.js';
import { clipToOutline, effectGeometry, spellGeometryCacheKey } from './spellEffects.js';
import { pointInPolygon } from './spellGeometry.js';
import { spellById } from './spellLibrary.js';
import { followsCaster, spellOccluderKind, spellVisibleOnTv } from './spellState.js';

const blockerCache = new Map();
const cacheLimit = 256;

export function spellBlocker(effect, board, tile, geometryFor = effectGeometry) {
  const spell = spellById(effect.spellId);
  const kind = spell && spellOccluderKind(spell);
  if (!kind || !spellVisibleOnTv(effect, spell, board)) return null;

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
    spec,
  };
  blockerCache.set(key, blocker);
  if (blockerCache.size > cacheLimit) blockerCache.delete(blockerCache.keys().next().value);
  return blocker;
}

export function getTvSpellVisibility(board, tile, player = '') {
  const baseScene = getLightingScene(board, tile, player);
  const viewers = viewerTokensFor(board, player);
  const partyIds = new Set(viewers.map(({ id }) => id));
  const enabled = board.lighting?.enabled;
  const tokens = (board.tokens || []).filter((token) => token.layer === 'player' && token.visible !== false);
  const active = [];
  const attached = [];
  for (const effect of board.effects || []) {
    const blocker = spellBlocker(effect, board, tile);
    if (!blocker) continue;
    const caster = followsCaster(effect, board, blocker.spec);
    if (enabled && caster && !isPartyViewer(caster)) attached.push({ blocker, caster });
    else active.push(blocker);
  }

  const evaluate = (blockers) => {
    const scene = enabled ? withVisionBlockers(baseScene, board, tile, player, blockers) : baseScene;
    const openHuts = new Set(blockers.filter((blocker) => blocker.oneWay
      && viewers.some((token) => blocker.contains(tokenCenter(token, board)))).map(({ id }) => id));
    const opaqueAreas = blockers.filter((blocker) => blocker.blinds || (blocker.oneWay && !openHuts.has(blocker.id)));
    const hidesToken = (token) => !isPartyViewer(token) && opaqueAreas.length > 0
      && opaqueAreas.some((blocker) => blocker.contains(tokenCenter(token, board)));
    const sight = new Map();
    const seenTokenIds = new Set();
    for (const token of tokens) {
      if (hidesToken(token)) continue;
      // Lifted tokens keep their walls-and-light appearance even if the
      // spell has cut off every viewer's sight polygon.
      if (enabled) sight.set(token.id, tokenAwareness(token, board, tile, partyIds.has(token.id) ? baseScene : scene));
      const awareness = sight.get(token.id);
      if (isPartyViewer(token) || (enabled ? awareness.level !== 'dark' || awareness.sensed : !token.invisible)) {
        seenTokenIds.add(token.id);
      }
    }
    return { scene, sight, seenTokenIds, hidesToken, openHuts };
  };

  let visibility = evaluate(active);
  const admitted = [];
  // An attached blocker must leave its own caster and other admitted casters
  // visible. This gives self-hiding emanations a stable result on each sync.
  for (const { blocker, caster } of attached) {
    if (!visibility.seenTokenIds.has(caster.id)) continue;
    const next = evaluate([...active, blocker]);
    if (!next.seenTokenIds.has(caster.id) || admitted.some((id) => !next.seenTokenIds.has(id))) continue;
    active.push(blocker);
    admitted.push(caster.id);
    visibility = next;
  }
  return { ...visibility, baseScene, partyIds, occluderIds: new Set(active.map(({ id }) => id)) };
}
