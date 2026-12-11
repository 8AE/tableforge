import assert from 'node:assert/strict';
import test from 'node:test';
import { createViewerGeometryCache } from '../src/lib/lighting5e.js';
import { getTvSpellVisibility } from '../src/lib/spellOccluders.js';

const tile = 30;
const patch = (board, collection, index, change) => ({
  ...board,
  [collection]: board[collection].map((item, i) => i === index ? { ...item, ...change } : item),
});
const viewer = (i, position) => ({
  id: `viewer-${i}`, layer: 'player', size: 1, ...position,
  ...[{ darkvisionFeet: 60 }, { devilsSight: true }, { truesightFeet: 25 }, { blindsightFeet: 30, tremorsenseFeet: 20 }][i],
});

test('only changed viewers recast and shared blockers invalidate their layout', () => {
  const cache = createViewerGeometryCache();
  let board = {
    id: 'viewer-recasts', columns: 20, rows: 20,
    tokens: [...Array.from({ length: 4 }, (_, i) => viewer(i, { x: 1 + i, y: 2 })),
      { id: 'monster', layer: 'player', visionEnabled: false, x: 7, y: 4 }],
    lighting: { enabled: true, ambient: 'bright', lights: [{ id: 'void', kind: 'darkness', x: 15, y: 2, radiusFeet: 15 }] },
    effects: [{ id: 'void', spellId: 'darkness', x: 8.5, y: 8.5 }],
    doors: [{ id: 'gate', lightingSegment: [[4, 4], [4, 9]], state: 'open' }],
  };
  const check = (baseRecasts, blockedRecasts) => {
    cache.stats.baseRecasts = 0;
    cache.stats.blockedRecasts = 0;
    const result = getTvSpellVisibility(board, tile, '', cache);
    assert.deepEqual(cache.stats, { baseRecasts, blockedRecasts });
    return result;
  };
  const first = check(4, 4);
  board = patch(board, 'tokens', 0, { x: 2 });
  const moved = check(1, 1);
  for (let i = 1; i < 4; i++) assert.equal(moved.scene.viewers[i], first.scene.viewers[i]);
  assert.equal(moved.pointZones[0], first.pointZones[0]);
  board = patch(board, 'tokens', 4, { y: 5 });
  check(0, 0);
  board = patch(board, 'doors', 0, { state: 'closed' });
  check(4, 4);
  board = patch(board, 'effects', 0, { x: 9.5 });
  check(0, 4);
});

function comparable({ baseScene, scene, seenTokenIds, sight, occluderIds, admittedCasters, openHuts, fogZones }) {
  return {
    baseScene, scene, seenTokenIds, sight, occluderIds, admittedCasters, openHuts, fogZones,
    sensed: [...sight].filter(([, value]) => value.sensed).map(([id]) => id),
    grey: [...sight].filter(([, value]) => value.grayscale).map(([id]) => id),
  };
}

test('300 seeded boards match fresh viewer geometry and visibility after edits', () => {
  let seed = 0x29c4ed8;
  const int = (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed / 2 ** 32 * n);
  };
  const position = () => ({ x: int(16), y: int(12) });
  const spells = ['darkness', 'hunger-of-hadar', 'fog-cloud', 'wall-of-stone', 'tiny-hut', 'daylight'];
  const cache = createViewerGeometryCache();
  for (let i = 0; i < 300; i++) {
    let board = {
      id: `random-los-${i}`, columns: 18, rows: 14,
      lighting: {
        enabled: true, ambient: ['bright', 'dim', 'dark'][int(3)],
        walls: Array.from({ length: int(5) }, () => ({ start: position(), end: position(), freeform: Boolean(int(2)) })),
      },
      tokens: [...Array.from({ length: 1 + int(3) }, (_, j) => viewer((i + j) % 4, position())),
        ...Array.from({ length: 3 }, (_, j) => ({
          id: `target-${j}`, layer: 'player', visionEnabled: false, invisible: Boolean(int(2)), ...position(),
        }))],
      doors: [{ id: 'gate', lightingSegment: [[3, 2], [3, 8]], state: int(2) ? 'open' : 'closed' }],
      effects: Array.from({ length: i % 11 }, (_, j) => {
        const spellId = spells[int(spells.length)];
        const attached = spellId === 'darkness' && j % 2;
        return {
          id: `effect-${j}`, spellId, ...position(), angle: int(24) * 15, sizeFt: 5 + int(5) * 5,
          ...(attached && { variant: 'alt', casterId: 'target-0' }),
        };
      }),
    };
    const compare = (step) => assert.deepEqual(
      comparable(getTvSpellVisibility(board, tile, '', cache)),
      comparable(getTvSpellVisibility(board, tile, '', null)),
      `board ${i}, ${step}`,
    );
    compare('initial');
    const edits = [
      ['tokens', int(board.tokens.length - 3), position()],
      ['doors', 0, { state: board.doors[0].state === 'open' ? 'closed' : 'open' }],
      ...(board.effects.length ? [['effects', int(board.effects.length), position()]] : []),
    ];
    while (edits.length) {
      const [collection, index, change] = edits.splice(int(edits.length), 1)[0];
      board = patch(board, collection, index, change);
      compare(collection);
    }
  }
});
