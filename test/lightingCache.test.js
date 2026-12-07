import assert from 'node:assert/strict';
import test from 'node:test';
import { GRID_HEX_50FT, GRID_SQUARE_5FT, gridModes } from '../src/lib/board.js';
import { getLightingScene, tokenAwareness } from '../src/lib/lighting5e.js';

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
  assert.notStrictEqual(getLightingScene(move('viewer'), 42, 'Alice'), scene);
  assert.notStrictEqual(getLightingScene(move('carrier'), 42, 'Alice'), scene);
});
