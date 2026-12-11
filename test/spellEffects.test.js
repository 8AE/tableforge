import assert from 'node:assert/strict';
import test from 'node:test';
import { GRID_HEX_50FT, makeBoard, migrateState, normalizeBoard } from '../src/lib/board.js';
import { medianMapArtTone } from '../src/lib/mapArtTone.js';
import { effectGeometry, formatSpellEffectLabel, spellGeometryCacheKey } from '../src/lib/spellEffects.js';
import library from '../src/data/spells.json' with { type: 'json' };
import { spells } from '../src/lib/spellLibrary.js';

const tile = 42;
const normalizeEffect = (effect) => normalizeBoard({ effects: [effect] }).effects[0];
const fireball = normalizeEffect({ id: 'effect-a', spellId: 'fireball', x: 4.5, y: 5.5 });
const wall = (x1, y1, x2, y2) => ({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, freeform: true });
const covers = ({ cells }, x, y) => cells.some(([col, row]) => col === x && row === y);

test('the ward visibility decision agrees with the detection and ward defaults', () => {
  const topic = 'Ward and detection spells shown to players';
  assert.deepEqual(library.meta.decisions.find((entry) => entry.topic === topic), {
    topic,
    decision: 'Detection and ward spells are hidden from players by default. Exceptions: Magic Circle is visible. Antimagic Field and Zone of Truth stay hidden. A per-effect toggle overrides both ways.',
    by: 'Ahmad / figma bro',
    date: '2026-12-10',
  });
  for (const [id, visible] of [['magic-circle', true], ['antimagic-field', false], ['zone-of-truth', false]]) {
    assert.equal(spells.find((spell) => spell.id === id).effect.visible_to_players_default, visible);
  }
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
  assert.equal(normalizeEffect({ ...fireball, pinned: true }).pinned, true);
  assert.equal(normalizeEffect({ ...fireball, pinned: false }).pinned, false);
  assert.equal(normalizeEffect({ ...fireball, pinned: 'yes' }).pinned, undefined);
  assert.equal(normalizeEffect({ ...fireball, sizeFt: -1 }).sizeFt, undefined);
  assert.equal(normalizeEffect({ ...fireball, casterId: 'mage' }).casterId, 'mage');
  assert.equal(normalizeEffect({ ...fireball, casterId: ' ' }).casterId, undefined);
  assert.equal(normalizeEffect({ ...fireball, casterId: 7 }).casterId, undefined);
  assert.equal(normalizeEffect({ ...fireball, pointerHint: { x: 1, y: 1 } }).pointerHint, undefined);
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

test('Fog Cloud drift clips at a wall two pixels beyond its outline', () => {
  const board = makeBoard();
  const fog = normalizeEffect({ id: 'fog', spellId: 'fog-cloud', x: 5, y: 5 });
  const { outline } = effectGeometry(fog, board, tile);
  const wallX = Math.max(...outline.map(([x]) => x)) + 2;
  board.lighting.walls = [wall(wallX / tile, 0, wallX / tile, 14)];
  const { clip } = effectGeometry(fog, board, tile);
  assert.ok(clip?.length >= 3);
  assert.ok(clip.every(([x]) => x <= wallX + 1e-6));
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

const onWall = { ...fireball, x: 6, y: 5.5 };
const vertical = wall(6, -30, 6, 30);

function wallBoard(walls) {
  const board = makeBoard();
  board.lighting.walls = walls;
  return board;
}

test('Fireball keeps its normal coverage at a wall end and a closed door frame', () => {
  const expected = effectGeometry(onWall, wallBoard([]), tile).cells;
  const end = wallBoard([wall(6, 5.5, 6, 14)]);
  const frame = { ...end, doors: [{ state: 'closed', lightingSegment: [[6, 5.5], [6, 6.5]] }] };
  for (const board of [end, frame]) {
    assert.deepEqual(effectGeometry(onWall, board, tile).cells, expected);
  }
});

test('a caster on either side chooses the clip side and moving the caster invalidates the cache', () => {
  const board = wallBoard([vertical]);
  const effect = { ...onWall, casterId: 'mage' };
  const left = { ...board, tokens: [{ id: 'mage', x: 4, y: 5 }] };
  const right = { ...board, tokens: [{ id: 'mage', x: 7, y: 5 }] };
  assert.notEqual(spellGeometryCacheKey(effect, left, tile), spellGeometryCacheKey(effect, right, tile));
  const leftClip = effectGeometry(effect, left, tile, { pointerHint: { x: 7, y: 5 } });
  const rightClip = effectGeometry(effect, right, tile, { pointerHint: { x: 4, y: 5 } });
  assert.ok(leftClip.cells.length && leftClip.cells.every(([col]) => col < 6));
  assert.ok(rightClip.cells.length && rightClip.cells.every(([col]) => col >= 6));
  assert.deepEqual(leftClip.outline, rightClip.outline);
});

test('pointer hints choose either wall side and participate in the geometry cache', () => {
  const board = wallBoard([vertical]);
  const left = { pointerHint: { x: 5, y: 5 } };
  const right = { pointerHint: { x: 7, y: 5 } };
  const l = effectGeometry(onWall, board, tile, left);
  const r = effectGeometry(onWall, board, tile, right);
  assert.ok(l.cells.length && l.cells.every(([col]) => col < 6));
  assert.ok(r.cells.length && r.cells.every(([col]) => col >= 6));
  assert.strictEqual(effectGeometry(onWall, board, tile, left), l);
  assert.strictEqual(effectGeometry({ ...onWall, casterId: 'missing' }, board, tile, right), r);
  const centred = { ...board, tokens: [{ id: 'mage', x: 5.5, y: 5 }] };
  assert.deepEqual(effectGeometry({ ...onWall, casterId: 'mage' }, centred, tile, right), r);
});

test('fallback chooses the larger open area and breaks ties toward the wall normal', () => {
  const geometry = (walls) => effectGeometry(onWall, wallBoard(walls), tile);
  const tie = geometry([vertical]);
  const reverseTie = geometry([wall(6, 30, 6, -30)]);
  const biggerRight = geometry([vertical, wall(5, -30, 5, 30)]);
  assert.ok(tie.cells.length && tie.cells.every(([col]) => col < 6));
  assert.ok(reverseTie.cells.length && reverseTie.cells.every(([col]) => col >= 6));
  assert.ok(biggerRight.cells.length && biggerRight.cells.every(([col]) => col >= 6));
});

test('a closed door interior nudges the cast and an open door leaves it centered', () => {
  const board = wallBoard([]);
  const door = { state: 'closed', lightingSegment: [[6, 4], [6, 7]] };
  const open = effectGeometry(onWall, { ...board, doors: [{ ...door, state: 'open' }] }, tile);
  const closed = effectGeometry(onWall, { ...board, doors: [door] }, tile);
  assert.ok(covers(open, 5, 5) && covers(open, 6, 5));
  assert.ok(closed.cells.length && closed.cells.every(([col]) => col < 6));
});

test('Fireball, Cone of Cold and Lightning Bolt cover cells from a wall origin', () => {
  const board = wallBoard([vertical]);
  for (const spellId of ['fireball', 'cone-of-cold', 'lightning-bolt']) {
    assert.ok(effectGeometry({ ...onWall, spellId }, board, tile).cells.length > 0, spellId);
  }
});

test('Thunderwave at a wall origin covers 12 cells in either aimed direction', () => {
  const board = wallBoard([wall(-30, 6, 30, 6)]);
  const effect = { ...onWall, spellId: 'thunderwave', x: 6, y: 6 };
  for (const angle of [270, 90]) {
    const { cells } = effectGeometry({ ...effect, angle }, board, tile);
    assert.equal(cells.length, 12);
    assert.ok(cells.every(([, row]) => angle === 270 ? row < 6 : row >= 6));
  }
  const centered = { ...effect, spellId: 'fireball' };
  const north = effectGeometry({ ...centered, angle: 270 }, board, tile).cells;
  const south = effectGeometry({ ...centered, angle: 90 }, board, tile).cells;
  assert.ok(north.length && north.every(([, row]) => row >= 6));
  assert.deepEqual(south, north);
});

test('a spell geometry key stays short with 400 wall segments', () => {
  const board = wallBoard(Array.from({ length: 400 }, (_, i) => wall(i / 7, 0, i / 7, 20)));
  const key = spellGeometryCacheKey(onWall, board, tile);
  assert.ok(key.length < 200, key.length);
  assert.notEqual(spellGeometryCacheKey(onWall, { ...board, id: 'other-board' }, tile), key);
});

test('a wall crossing uses the first interior wall and nudges clear of the second', () => {
  const board = wallBoard([vertical, wall(-30, 5.5, 30, 5.5)]);
  const geometry = effectGeometry(onWall, board, tile, { pointerHint: { x: 5, y: 5.5 } });
  assert.ok(geometry.cells.length > 0);
  assert.ok(geometry.cells.every(([col, row]) => col < 6 && row <= 5));
  assert.ok(geometry.cells.some(([, row]) => row < 5));
});
