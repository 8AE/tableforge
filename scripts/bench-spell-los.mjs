import { performance } from 'node:perf_hooks';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export function benchmarkBoard() {
  const spellIds = ['darkness', 'darkness', 'fog-cloud', 'wall-of-stone',
    'tiny-hut', 'spirit-guardians', 'daylight', 'cloudkill'];
  return {
    id: 'spell-los-benchmark', columns: 68, rows: 42, tileSize: 42,
    grid: { mode: 'square-5ft' },
    lighting: {
      enabled: true, ambient: 'bright', lights: [],
      walls: Array.from({ length: 40 }, (_, i) => {
        const x = 5 + (i % 10) * 6;
        const y = 13 + Math.floor(i / 10) * 7;
        return { id: `wall-${i}`, start: { x, y }, end: { x: x + 3, y: y + i % 2 }, freeform: true };
      }),
    },
    doors: Array.from({ length: 4 }, (_, i) => ({
      id: `door-${i}`, x: 10 + i * 6, y: 11, state: i % 2 ? 'open' : 'closed',
      lightingSegment: [[10 + i * 6, 11], [11 + i * 6, 11]],
    })),
    tokens: Array.from({ length: 14 }, (_, i) => ({
      id: `token-${i}`, label: `Viewer benchmark ${i}`, layer: 'player', visible: true, size: 1,
      visionEnabled: i < 4, x: 3 + i * 3, y: i < 4 ? 6 : 9 + i % 4,
      ...(i === 0 ? { devilsSight: true } : i === 1 ? { blindsightFeet: 30 } : { darkvisionFeet: 60 }),
    })),
    effects: spellIds.map((spellId, i) => ({
      id: `effect-${i}`, spellId, x: 15 + i * 5, y: i % 2 ? 22.5 : 9.5,
      visibleToPlayers: true, pinned: true, ...(spellId === 'spirit-guardians' && { casterId: 'token-4' }),
    })),
  };
}

// Each door-toggle sample flips one door along a 4-bit Gray code, so every
// sample is a door layout the 8-entry scene and viewer-layout caches no longer
// hold (16 layouts cycle). Flipping one door back and forth would only time
// cache hits for the two layouts.
function doorLayout(board, step) {
  const gray = (step % 16) ^ ((step % 16) >> 1);
  return {
    ...board,
    doors: board.doors.map((door, i) => {
      const flipped = Boolean(gray & (1 << i));
      const open = door.state === 'open';
      return { ...door, state: open !== flipped ? 'open' : 'closed' };
    }),
  };
}

function edit(board, collection, index, patch) {
  return { ...board, [collection]: board[collection].map((item, i) => i === index ? { ...item, ...patch } : item) };
}

async function main() {
  const root = process.env.ROOT || resolve(import.meta.dirname ?? new URL('.', import.meta.url).pathname, '..');
  const { getTvSpellVisibility } = await import(pathToFileURL(resolve(root, 'src/lib/spellOccluders.js')));
  const board = benchmarkBoard();
  const call = (state) => getTvSpellVisibility(state, state.tileSize);
  const measure = (name, prepare) => {
    const samples = Array.from({ length: 50 }, (_, i) => {
      const state = prepare(i);
      const start = performance.now();
      call(state);
      return performance.now() - start;
    }).sort((a, b) => a - b);
    return { operation: name, 'median ms': ((samples[24] + samples[25]) / 2).toFixed(3), 'p95 ms': samples[47].toFixed(3) };
  };
  call(board);
  let moving = board;
  const rows = [
    measure('Cold board scene', (i) => ({ ...board, id: `cold-${i}` })),
    measure('Warm call', () => { call(board); return board; }),
    measure('Viewer moves one cell', (i) => (moving = edit(moving, 'tokens', 0, { x: 4 + i }))),
    measure('Non-party token moves', (i) => edit(board, 'tokens', 5, { x: 4 + i })),
    measure('Door toggles', (i) => doorLayout(board, i + 1)),
    measure('Occluder moves', (i) => edit(board, 'effects', 0, { x: 16 + i })),
  ];
  console.table(rows);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
