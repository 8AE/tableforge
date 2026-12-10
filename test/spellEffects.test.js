import assert from 'node:assert/strict';
import test from 'node:test';
import { GRID_HEX_50FT, makeBoard, migrateState, normalizeBoard } from '../src/lib/board.js';
import { medianMapArtTone } from '../src/lib/mapArtTone.js';
import { effectGeometry, formatSpellEffectLabel } from '../src/lib/spellEffects.js';
import { spells } from '../src/lib/spellLibrary.js';

const tile = 42;
const normalizeEffect = (effect) => normalizeBoard({ effects: [effect] }).effects[0];
const fireball = normalizeEffect({ id: 'effect-a', spellId: 'fireball', x: 4.5, y: 5.5 });
const wall = (x1, y1, x2, y2) => ({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, freeform: true });
const covers = ({ cells }, x, y) => cells.some(([col, row]) => col === x && row === y);

test('the spell library defaults detect and ward spells to hidden except Magic Circle', () => {
  // Antimagic Field and Zone of Truth flip to hidden from the design data. Magic Circle is the explicit exception.
  const privateSpells = spells.filter((spell) => ['detect', 'ward'].includes(spell.effect_kind));
  assert.ok(privateSpells.some((spell) => spell.effect_kind === 'detect'));
  assert.ok(privateSpells.some((spell) => spell.effect_kind === 'ward'));
  for (const spell of privateSpells) {
    assert.equal(spell.effect.visible_to_players_default, spell.id === 'magic-circle', spell.id);
  }
  assert.equal(spells.find((spell) => spell.id === fireball.spellId).effect.visible_to_players_default, true);
});

test('placed effects keep structural fields and leave visibility defaults to the renderer', () => {
  assert.deepEqual(fireball, {
    id: 'effect-a', spellId: 'fireball', variant: 'main', x: 4.5, y: 5.5, angle: 0,
    wallsBlock: true,
  });
  const alt = normalizeEffect({
    ...fireball, spellId: 'wall-of-force', variant: 'alt', angle: 45, sizeFt: 15,
    wallsBlock: false, visibleToPlayers: false, unused: true,
  });
  assert.deepEqual(alt, {
    ...fireball, spellId: 'wall-of-force', variant: 'alt', angle: 45, sizeFt: 15,
    wallsBlock: false, visibleToPlayers: false,
  });
  assert.equal(normalizeEffect({ ...fireball, sizeFt: -1 }).sizeFt, undefined);
  assert.equal(normalizeEffect({ ...fireball, variant: 'alt' }).variant, 'alt');
  assert.equal(normalizeEffect({ ...fireball, variant: 'unknown' }).variant, 'main');
  assert.equal(normalizeEffect({ ...fireball, angle: Infinity }).angle, 0);
  assert.equal(normalizeEffect({ ...fireball, visibleToPlayers: 1 }).visibleToPlayers, true);
});

test('new, legacy and imported boards normalize misplaced or invalid effect data', () => {
  assert.deepEqual(makeBoard().effects, []);
  assert.deepEqual(migrateState({ boards: [{ id: 'old' }] }).boards[0].effects, []);
  assert.deepEqual(migrateState({ board: { id: 'legacy', effects: [fireball] } }).boards[0].effects, [fireball]);
  const unknown = { ...fireball, spellId: 'unknown' };
  const effects = [fireball, null, unknown, { ...fireball, spellId: ' ' }, { ...fireball, x: '4' },
    { ...fireball, y: Infinity }, { ...fireball, id: '' }];
  assert.deepEqual(normalizeBoard({ effects }).effects, [fireball, unknown]);
  assert.deepEqual(migrateState({ boards: [{ id: 'saved', effects }] }).boards[0].effects, [fireball, unknown]);
  assert.deepEqual(normalizeBoard({ effects: {} }).effects, []);
  assert.equal(effectGeometry(unknown, makeBoard(), tile), null);
});

test('spell areas clip at walls and closed doors while barriers and overrides bypass the cast', () => {
  const door = { id: 'door', state: 'closed', lightingSegment: [[6, 5], [6, 6]] };
  const board = { ...makeBoard(), doors: [door] };
  board.lighting.walls = [wall(6, 0, 6, 5), wall(6, 6, 6, 10)];
  const closed = effectGeometry(fireball, board, tile);
  assert.ok(closed.clip.length > 3);
  assert.ok(covers(closed, 5, 5));
  assert.ok(!covers(closed, 6, 5));
  assert.ok(!covers(closed, 6, 4));

  const openBoard = { ...board, doors: [{ ...door, state: 'open' }] };
  const open = effectGeometry(fireball, openBoard, tile);
  assert.ok(covers(open, 6, 5));
  assert.ok(!covers(open, 6, 4));
  const unblocked = effectGeometry({ ...fireball, wallsBlock: false }, board, tile);
  assert.equal(unblocked.clip, null);
  assert.ok(covers(unblocked, 6, 4));
  const barrier = effectGeometry({ ...fireball, spellId: 'wall-of-force', variant: 'alt' }, board, tile);
  assert.equal(barrier.clip, null);
  assert.equal(barrier.spec.enclosesInterior, true);
  assert.ok(!covers(barrier, 4, 5));

  const cone = { ...fireball, spellId: 'cone-of-cold' };
  assert.ok(!covers(effectGeometry(cone, board, tile), 6, 5));
  assert.ok(covers(effectGeometry(cone, openBoard, tile), 6, 5));
  assert.ok(!covers(effectGeometry({ ...cone, angle: 180 }, openBoard, tile), 6, 5));

  const emanation = effectGeometry({ ...fireball, spellId: 'spirit-guardians' }, board, tile);
  assert.ok(covers(emanation, 5, 5));
  assert.ok(!covers(emanation, 6, 5));
});

test('coverage includes cell centres on clip edges and only scans cells on the board', () => {
  const board = makeBoard();
  board.lighting.walls = [wall(6.5, 0, 6.5, 10)];
  const clipped = effectGeometry(fireball, board, tile);
  assert.ok(covers(clipped, 6, 5));
  assert.ok(!covers(clipped, 7, 5));

  const huge = effectGeometry({ ...fireball, sizeFt: 1e9, wallsBlock: false }, board, tile);
  assert.equal(huge.cells.length, board.columns * board.rows);
});

test('board bounds drop off-board cells and preserve geometry for an interior shape', () => {
  const board = { ...makeBoard(), columns: 20, rows: 14 };
  const wider = { ...board, columns: 40 };
  const bolt = normalizeEffect({ id: 'bolt', spellId: 'lightning-bolt', x: 18.5, y: 5.5, wallsBlock: false });
  assert.deepEqual(effectGeometry(bolt, board, tile).cells, [[18, 5], [19, 5]]);
  assert.ok(covers(effectGeometry(bolt, wider, tile), 20, 5));
  assert.deepEqual(effectGeometry(fireball, board, tile), effectGeometry(fireball, wider, tile));
});

test('walls outside the effect bounds skip the cast even when segment bounds overlap', () => {
  const board = makeBoard();
  board.lighting.walls = [wall(12, 0, 12, 14), wall(7, 0, 12, 3)];
  const result = effectGeometry(fireball, board, tile);
  assert.equal(result.clip, null);
  assert.deepEqual(result.cells, effectGeometry(fireball, makeBoard(), tile).cells);
});

test('geometry cache ignores token and presentation edits and tracks wall, door, effect, tile and grid changes', () => {
  const board = makeBoard();
  const geometry = effectGeometry(fireball, board, tile);
  assert.strictEqual(effectGeometry({ ...fireball }, structuredClone(board), tile), geometry);
  const movedTokens = { ...board, tokens: [{ ...board.tokens[0], x: 8 }] };
  assert.strictEqual(effectGeometry({ ...fireball, visibleToPlayers: false }, movedTokens, tile), geometry);
  const changedWall = { ...board, lighting: { ...board.lighting, walls: [wall(6, 0, 6, 10)] } };
  assert.notStrictEqual(effectGeometry(fireball, changedWall, tile), geometry);
  const door = { id: 'door', state: 'closed', lightingSegment: [[6, 0], [6, 10]] };
  const closed = effectGeometry(fireball, { ...board, doors: [door] }, tile);
  const open = effectGeometry(fireball, { ...board, doors: [{ ...door, state: 'open' }] }, tile);
  assert.notStrictEqual(closed, open);
  assert.notStrictEqual(effectGeometry({ ...fireball, x: 5 }, board, tile), geometry);
  assert.notStrictEqual(effectGeometry(fireball, board, tile * 2), geometry);
  const hex = effectGeometry(fireball, { ...changedWall, grid: { mode: GRID_HEX_50FT } }, tile);
  assert.ok(hex.outline.length > 3);
  assert.equal(hex.clip, null);
  assert.deepEqual(hex.cells, []);
});

test('cold and warm spell geometry on a 400-segment board fit the test budgets', (t) => {
  const board = { ...makeBoard(), columns: 30, rows: 20 };
  board.lighting.walls = Array.from({ length: 400 }, (_, i) => {
    const x = 2 + i % 20 / 2;
    const y = 2 + Math.floor(i / 20) / 2;
    return wall(x, y, x + 0.3, y + 0.2);
  });
  const effects = Array.from({ length: 8 }, (_, i) => ({ ...fireball, id: `bench-${i}`, x: 4 + i * 0.6, y: 6.25 }));
  const time = (compute) => {
    const start = performance.now();
    compute();
    return performance.now() - start;
  };
  const elapsed = time(() => {
    for (const effect of effects) effectGeometry(effect, board, tile);
  });
  t.diagnostic(`8 effects / 400 wall segments, cold cache: ${elapsed.toFixed(2)} ms`);
  assert.ok(elapsed < 1000, `Geometry took ${elapsed.toFixed(2)} ms`);
  const warm = { ...board, id: `${board.id}-warm` };
  for (const [i, effect] of effects.slice(0, 6).entries()) {
    effectGeometry({ ...effect, spellId: i % 2 ? 'cone-of-cold' : 'fireball' }, warm, tile);
  }

  for (const [name, spellId] of [['Fireball 20 ft', 'fireball'], ['Cone of Cold 60 ft', 'cone-of-cold']]) {
    const timings = Array.from({ length: 31 }, (_, i) => {
      const effect = { ...fireball, id: `${spellId}-${i}`, spellId, y: 6.5 + i / 1000 };
      let result;
      const duration = time(() => { result = effectGeometry(effect, warm, tile); });
      assert.ok(result.clip?.length > 3);
      return duration;
    });
    const first = timings[0];
    timings.sort((a, b) => a - b);
    const median = timings[15];
    const p90 = timings[27];
    t.diagnostic(`${name} / one new effect with six cached: first ${first.toFixed(3)} ms, median ${median.toFixed(3)} ms, p90 ${p90.toFixed(3)} ms`);
    assert.ok(median < 10 && first < 100, `Warm geometry took ${first.toFixed(3)} ms (median ${median.toFixed(3)} ms)`);
  }
});

test('map tone uses median luminance and ignores transparent pixels', () => {
  const dark = [128, 128, 128, 255];
  const light = [220, 220, 220, 255];
  const transparent = [0, 0, 0, 0];
  assert.equal(medianMapArtTone([...dark, ...dark, ...light]), 'dark');
  assert.equal(medianMapArtTone([...light, ...light, ...dark]), 'light');
  assert.equal(medianMapArtTone([...transparent, ...light]), 'light');
  assert.equal(medianMapArtTone(transparent), null);
});

test('spell labels share the geometry size and describe the family in the GM accessible name', () => {
  const { spell, spec } = effectGeometry(fireball, makeBoard(), tile);
  assert.deepEqual(formatSpellEffectLabel(spell, spec), {
    name: 'Fireball', size: '20 ft radius', ariaLabel: 'Fireball, 20-foot radius sphere, fire',
  });
  const bigger = effectGeometry({ ...fireball, sizeFt: 25 }, makeBoard(), tile);
  assert.equal(formatSpellEffectLabel(bigger.spell, bigger.spec).size, '25 ft radius');
});
