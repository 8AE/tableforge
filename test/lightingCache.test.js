import assert from 'node:assert/strict';
import test from 'node:test';
import { GRID_HEX_50FT, GRID_SQUARE_5FT, boardFeetPerCell, gridModes, tokenCenter, wallEndpoints } from '../src/lib/board.js';
import { buildLightingScene, getLightingScene, tokenAwareness } from '../src/lib/lighting5e.js';

test('lighting cache distinguishes grid modes with the same feet per cell', () => {
  const board = { columns: 30, rows: 30, gridMode: GRID_SQUARE_5FT };
  const hexGrid = gridModes[GRID_HEX_50FT];
  const originalFeetPerCell = hexGrid.feetPerCell;
  hexGrid.feetPerCell = gridModes[GRID_SQUARE_5FT].feetPerCell;
  try {
    const square = getLightingScene(board);
    assert.strictEqual(getLightingScene({ ...board, grid: { mode: GRID_SQUARE_5FT } }), square);
    assert.notStrictEqual(getLightingScene({ ...board, grid: { mode: GRID_HEX_50FT } }), square);
  } finally {
    hexGrid.feetPerCell = originalFeetPerCell;
  }
});

test('lighting cache tracks viewers and carriers, while awareness uses current token positions', () => {
  const board = {
    columns: 30,
    rows: 30,
    tokens: [
      { id: 'viewer', layer: 'player', controlledBy: 'Alice', x: 2, y: 2, truesightFeet: 10 },
      { id: 'other-viewer', layer: 'player', controlledBy: 'Bob', x: 2, y: 4 },
      { id: 'carrier', layer: 'player', visionEnabled: false, x: 3, y: 2, lightBrightFeet: 5 },
      { id: 'creature', layer: 'dm', invisible: true, x: 3, y: 2 },
    ],
    lighting: { partyVision: 'per-player' },
  };
  const move = (id) => ({
    ...board,
    tokens: board.tokens.map((token) => token.id === id ? { ...token, x: 15 } : token),
  });
  const scene = getLightingScene(board, 42, 'Alice');
  const movedCreature = move('creature');
  assert.strictEqual(getLightingScene(movedCreature, 42, 'Alice'), scene);
  assert.strictEqual(getLightingScene(move('other-viewer'), 42, 'Alice'), scene);
  assert.equal(tokenAwareness(board.tokens[3], board, 42, scene).level, 'bright');
  assert.equal(tokenAwareness(movedCreature.tokens[3], movedCreature, 42, scene).level, 'dark');
  const movedViewer = getLightingScene(move('viewer'), 42, 'Alice');
  assert.notStrictEqual(movedViewer, scene);
  assert.strictEqual(movedViewer.brightLights[0].parsed, scene.brightLights[0].parsed);
  assert.notStrictEqual(getLightingScene(move('carrier'), 42, 'Alice'), scene);
});

// The uncached feature/1.13 caster, including its radius filter and ray order.
function naiveVisionPolygon(token, walls, tile, radiusFeet = token.visionFeet, board = {}, cone = null) {
  const radius = (Number(radiusFeet) / boardFeetPerCell(board)) * tile;
  if (!radius) return '';

  const center = tokenCenter(token, board);
  const origin = { x: center.x * tile, y: center.y * tile };
  const wallSegments = (walls || []).map((wall) => wallEndpoints(wall, tile)).filter((wall) => (
    Math.max(wall.x1, wall.x2) >= origin.x - radius && Math.min(wall.x1, wall.x2) <= origin.x + radius
    && Math.max(wall.y1, wall.y2) >= origin.y - radius && Math.min(wall.y1, wall.y2) <= origin.y + radius
  ));
  const angles = [];
  const baseRayCount = 112;

  for (let index = 0; index < baseRayCount; index += 1) {
    angles.push((Math.PI * 2 * index) / baseRayCount);
  }
  const isCone = cone && cone.width > 0 && cone.width < Math.PI * 2;
  const coneStart = isCone ? normalizeAngle(cone.facing - cone.width / 2) : 0;
  const coneOffset = (angle) => normalizeAngle(angle - coneStart);

  wallSegments.forEach((wall) => {
    [
      { x: wall.x1, y: wall.y1 },
      { x: wall.x2, y: wall.y2 },
    ].forEach((point) => {
      const angle = normalizeAngle(Math.atan2(point.y - origin.y, point.x - origin.x));
      angles.push(angle - 0.0008, angle, angle + 0.0008);
    });
  });

  const ray = (angle) => {
    const distance = nearestWallDistance(origin, angle, radius, wallSegments);
    return `${origin.x + Math.cos(angle) * distance},${origin.y + Math.sin(angle) * distance}`;
  };
  if (isCone) {
    const offsets = [0, cone.width, ...angles.map(coneOffset).filter((offset) => offset < cone.width)];
    const inside = [...new Set(offsets)].sort((a, b) => a - b);
    return [`${origin.x},${origin.y}`, ...inside.map((offset) => ray(coneStart + offset))].join(' ');
  }
  return angles
    .map(normalizeAngle)
    .sort((a, b) => a - b)
    .map(ray)
    .join(' ');
}

function normalizeAngle(angle) {
  const turn = Math.PI * 2;
  return ((angle % turn) + turn) % turn;
}

function nearestWallDistance(origin, angle, radius, wallSegments) {
  const ray = { x: Math.cos(angle), y: Math.sin(angle) };
  return wallSegments.reduce((nearest, wall) => {
    const hit = raySegmentDistance(origin, ray, wall);
    return hit === null ? nearest : Math.min(nearest, hit);
  }, radius);
}

function raySegmentDistance(origin, ray, wall) {
  const segment = { x: wall.x2 - wall.x1, y: wall.y2 - wall.y1 };
  const denominator = cross(ray, segment);
  if (Math.abs(denominator) < 0.000001) return null;

  const offset = { x: wall.x1 - origin.x, y: wall.y1 - origin.y };
  const rayDistance = cross(offset, segment) / denominator;
  const segmentRatio = cross(offset, ray) / denominator;

  if (rayDistance < 0 || segmentRatio < 0 || segmentRatio > 1) return null;
  return rayDistance;
}

function cross(a, b) {
  return a.x * b.y - a.y * b.x;
}

function seededRandom(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

test('seeded lighting edits match the uncached feature/1.13 caster', () => {
  for (const seed of [12345, 97531]) {
    const random = seededRandom(seed);
    const integer = (limit) => Math.floor(random() * limit);
    const position = () => ({ x: integer(30) / 2, y: integer(24) / 2 });
    let wallId = 0;
    const wall = (freeform = random() < 0.5) => ({
      id: `wall-${wallId++}`, start: position(), end: position(), freeform,
    });
    const board = {
      id: `seed-${seed}`, columns: 18, rows: 15, gridMode: GRID_SQUARE_5FT,
      doors: Array.from({ length: 3 }, (_, i) => ({
        id: `door-${i}`, state: i % 2 ? 'open' : 'closed',
        lightingSegment: [[3 + i, 2], [4 + i, 6]],
      })),
      tokens: [
        { id: 'viewer', layer: 'player', tokenKind: 'hex50', darkvisionFeet: 60, lightBrightFeet: 15, lightDimFeet: 30, ...position() },
        { id: 'viewer-2', layer: 'player', darkvisionFeet: 30, ...position() },
        { id: 'carrier', layer: 'player', visionEnabled: false, lightBrightFeet: 15, lightDimFeet: 40, lightConeDegrees: 60, facingDegrees: 25, ...position() },
        { id: 'non-participant', layer: 'dm', ...position() },
      ],
      lighting: {
        ambient: 'dark',
        walls: [wall(true), wall(false), ...Array.from({ length: 8 }, () => wall())],
        lights: [
          { id: 'lamp', radiusFeet: 30, brightFeet: 15, ...position() },
          { id: 'cone', radiusFeet: 60, brightFeet: 25, coneDegrees: 45 + integer(90), facingDegrees: integer(360), ...position() },
          { id: 'darkness', kind: 'darkness', radiusFeet: 20, ...position() },
        ],
      },
    };
    const walls = board.lighting.walls;
    const move = (item) => Object.assign(item, position());
    const edits = [
      () => {
        const door = board.doors[integer(board.doors.length)];
        door.state = door.state === 'open' ? 'closed' : 'open';
      },
      () => walls.push(wall()),
      () => move(walls[integer(walls.length)].start),
      () => walls.splice(integer(walls.length), 1),
      () => move(board.lighting.lights[integer(board.lighting.lights.length)]),
      () => move(board.tokens[integer(2)]),
      () => move(board.tokens[2]),
      () => move(board.tokens[3]),
      () => { board.gridMode = board.gridMode === GRID_SQUARE_5FT ? GRID_HEX_50FT : GRID_SQUARE_5FT; },
    ];
    const tile = 37;
    const compare = (step) => {
      const { key, ...cached } = getLightingScene(board, tile);
      assert.ok(key);
      const uncached = buildLightingScene({
        board, tile,
        createCaster: (walls, tile, board) => (token, radius, cone) => naiveVisionPolygon(token, walls, tile, radius, board, cone),
      });
      assert.deepEqual(cached, uncached, `seed ${seed}, step ${step}`);
    };

    compare(0);
    for (let round = 0; round < 3; round++) {
      const remaining = edits.slice();
      while (remaining.length) {
        remaining.splice(integer(remaining.length), 1)[0]();
        compare(round * edits.length + edits.length - remaining.length);
      }
    }
  }
});

function cacheBoard() {
  return {
    id: 'cache-reuse', columns: 25, rows: 25,
    tokens: Array.from({ length: 24 }, (_, i) => ({
      id: `token-${i}`, layer: 'player', x: i, y: 1,
      ...(i < 12 ? { darkvisionFeet: 30 } : { visionEnabled: false, lightBrightFeet: 15, lightDimFeet: 30 }),
    })),
    doors: [
      { id: 'a', lightingSegment: [[3, 5], [3, 8]] },
      { id: 'b', lightingSegment: [[6, 5], [6, 8]] },
    ],
    lighting: {
      walls: [{ start: { x: 4, y: 3 }, end: { x: 7, y: 4 } }],
      lights: [
        ...Array.from({ length: 22 }, (_, i) => ({ id: `lamp-${i}`, x: i, y: 5, radiusFeet: 20, brightFeet: 10 })),
        { id: 'darkness', kind: 'darkness', x: 4, y: 3, radiusFeet: 20 },
      ],
    },
  };
}

test('a repeat build with 46 blocked origins reuses every polygon', (t) => {
  const board = cacheBoard();
  // Square-grid scene assembly calls cos only when casting polygon rays.
  const cos = t.mock.method(Math, 'cos');
  const first = buildLightingScene({ board, tile: 42 });
  assert.ok(cos.mock.callCount() > 0);
  cos.mock.resetCalls();
  assert.deepEqual(buildLightingScene({ board, tile: 42 }), first);
  assert.equal(cos.mock.callCount(), 0);
});

test('four door combinations stay cached, and wall edits and board switches release layouts', (t) => {
  const board = { ...cacheBoard(), id: 'door-layouts' };
  board.tokens = board.tokens.slice(0, 2);
  board.lighting.lights = board.lighting.lights.filter((light) => light.kind === 'darkness');
  const cos = t.mock.method(Math, 'cos');
  const build = (mask, current = board) => buildLightingScene({
    board: {
      ...current,
      doors: current.doors.map((door, i) => ({ ...door, state: mask & (1 << i) ? 'closed' : 'open' })),
    },
    tile: 42,
  });
  const first = Array.from({ length: 4 }, (_, mask) => {
    cos.mock.resetCalls();
    const scene = build(mask);
    assert.ok(cos.mock.callCount() > 0);
    return scene;
  });
  for (let cycle = 0; cycle < 2; cycle++) {
    for (let mask = 0; mask < 4; mask++) {
      cos.mock.resetCalls();
      assert.deepEqual(build(mask), first[mask]);
      assert.equal(cos.mock.callCount(), 0, `door combination ${mask}`);
    }
  }

  const oldWall = board.lighting.walls[0];
  board.lighting.walls = [];
  build(0);
  board.lighting.walls = [oldWall];
  cos.mock.resetCalls();
  assert.deepEqual(build(0), first[0]);
  assert.ok(cos.mock.callCount() > 0, 'restoring removed walls requires recasting');

  build(0, { ...board, id: 'another-board' });
  cos.mock.resetCalls();
  assert.deepEqual(build(0), first[0]);
  assert.ok(cos.mock.callCount() > 0, 'returning to a board requires recasting');
});
