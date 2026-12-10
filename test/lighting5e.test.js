import test from 'node:test';
import assert from 'node:assert/strict';
import { migrateState, migrateTokenLighting, normalizeBoard, shouldExplainLegacyVision, normalizeBoardToken, normalizeLibraryToken } from '../src/lib/board.js';
import { buildLightingScene, describeSenses, doorPerception, getLightingScene, illuminationAt, lightingMaskRecipe, lightPresetFor, partyPerceptionAt, recipePerceptionAt, tokenPerception, viewerPerceptionAt } from '../src/lib/lighting5e.js';
import { monsterResultToLibraryToken, parseSenseFeet } from '../src/lib/fiveEToolsMonsters.js';

const tile = 10; // 10 px per 5 ft cell keeps the arithmetic readable.
const at = (cellX, cellY) => ({ x: cellX * tile, y: cellY * tile });
const pc = (id, x, y, extra = {}) => normalizeBoardToken({ id, x, y, size: 1, layer: 'player', visible: true, visionEnabled: true, lightingRules: '5e', ...extra });
const board = (tokens, lighting = {}) => ({
  id: 'b', columns: 40, rows: 40, grid: { mode: 'square-5ft' }, tokens,
  lighting: { enabled: true, ambient: 'dark', walls: [], lights: [], reveals: [], hiddenReveals: [], ...lighting },
});
const scene = (b, walls = b.lighting.walls) => buildLightingScene({ board: b, tile, walls, viewerTokens: b.tokens.filter((t) => t.layer === 'player') });
// A token at (10,10) has its centre at cell (10.5, 10.5); 1 cell = 5 ft.
const ftEast = (feet) => at(10.5 + feet / 5, 10.5);

test('a torch sheds 20 ft bright light and 20 ft more dim light; beyond is darkness', () => {
  const s = scene(board([pc('human', 10, 10, { lightBrightFeet: 20, lightDimFeet: 20 })]));
  assert.equal(illuminationAt(ftEast(15), s), 'bright');
  assert.equal(illuminationAt(ftEast(30), s), 'dim');
  assert.equal(illuminationAt(ftEast(45), s), 'dark');
  assert.equal(partyPerceptionAt(ftEast(15), s).level, 'bright');
  assert.equal(partyPerceptionAt(ftEast(30), s).level, 'dim');
  assert.equal(partyPerceptionAt(ftEast(45), s).level, 'dark');
});

test('world light: daylight is bright everywhere, twilight dim, night dark', () => {
  const human = pc('human', 10, 10);
  assert.equal(partyPerceptionAt(ftEast(100), scene(board([human], { ambient: 'bright' }))).level, 'bright');
  assert.equal(partyPerceptionAt(ftEast(100), scene(board([human], { ambient: 'dim' }))).level, 'dim');
  assert.equal(partyPerceptionAt(ftEast(100), scene(board([human], { ambient: 'dark' }))).level, 'dark');
  // A torch in twilight still makes its bright radius clear.
  const twilight = scene(board([pc('human', 10, 10, { lightBrightFeet: 20, lightDimFeet: 20 })], { ambient: 'dim' }));
  assert.equal(partyPerceptionAt(ftEast(15), twilight).level, 'bright');
  assert.equal(partyPerceptionAt(ftEast(80), twilight).level, 'dim');
});

test('darkvision: dim counts as bright, darkness as dim in grey, only within range', () => {
  const elf = pc('elf', 10, 10, { darkvisionFeet: 60 });
  const lamp = { id: 'lamp', x: 10.5 + 8, y: 10.5, radiusFeet: 45, brightFeet: 15 };
  const s = scene(board([elf], { lights: [lamp] }));
  assert.equal(illuminationAt(ftEast(15), s), 'dim');
  assert.deepEqual(partyPerceptionAt(ftEast(15), s), { level: 'bright', grayscale: false });
  const darkScene = scene(board([elf]));
  assert.deepEqual(partyPerceptionAt(ftEast(55), darkScene), { level: 'dim', grayscale: true });
  assert.equal(partyPerceptionAt(ftEast(65), darkScene).level, 'dark');
});

test('walls block sight even of lit areas, and block light', () => {
  const wall = { start: { x: 13, y: 0 }, end: { x: 13, y: 40 }, freeform: true };
  const torchBearer = pc('human', 10, 10, { lightBrightFeet: 20, lightDimFeet: 20 });
  const b = board([torchBearer], { walls: [wall], ambient: 'bright' });
  const s = scene(b);
  assert.equal(partyPerceptionAt(ftEast(10), s).level, 'bright');
  assert.equal(partyPerceptionAt(ftEast(25), s).level, 'dark');
  const night = scene(board([torchBearer], { walls: [wall] }));
  assert.equal(illuminationAt(ftEast(15), night), 'dark');
});

test('magical darkness: no light, no darkvision; truesight, blindsight and Devil\'s Sight see in', () => {
  const sphere = { id: 'darkness', kind: 'darkness', x: 10.5 + 6, y: 10.5, radiusFeet: 15 };
  const withViewer = (extra) => scene(board([pc('v', 10, 10, { lightBrightFeet: 60, lightDimFeet: 60, ...extra })], { lights: [sphere], ambient: 'bright' }));
  const inside = ftEast(30);
  assert.equal(illuminationAt(inside, withViewer({})), 'magical-darkness');
  assert.equal(partyPerceptionAt(inside, withViewer({ darkvisionFeet: 120 })).level, 'dark');
  assert.equal(partyPerceptionAt(inside, withViewer({ devilsSight: true })).level, 'bright');
  assert.equal(partyPerceptionAt(inside, withViewer({ truesightFeet: 60 })).level, 'bright');
  assert.equal(partyPerceptionAt(inside, withViewer({ truesightFeet: 20 })).level, 'dark');
  assert.equal(partyPerceptionAt(inside, withViewer({ blindsightFeet: 35 })).level, 'bright');
  assert.equal(partyPerceptionAt(ftEast(55), withViewer({})).level, 'bright');
});

test('blindsight perceives within range in total darkness', () => {
  const s = scene(board([pc('bat', 10, 10, { blindsightFeet: 30 })]));
  assert.equal(partyPerceptionAt(ftEast(25), s).level, 'bright');
  assert.equal(partyPerceptionAt(ftEast(35), s).level, 'dark');
});

test('the party sees the best of its members; monsters are hidden in darkness and seen in their own light', () => {
  const human = pc('human', 10, 10, { lightBrightFeet: 20, lightDimFeet: 20 });
  const elf = pc('elf', 14, 14, { darkvisionFeet: 60 });
  const goblin = normalizeBoardToken({ id: 'goblin', x: 20, y: 10, layer: 'player', visible: true, visionEnabled: false, lightingRules: '5e' });
  const orc = normalizeBoardToken({ id: 'orc', x: 30, y: 10, layer: 'player', visible: true, visionEnabled: false, lightingRules: '5e', lightBrightFeet: 20, lightDimFeet: 20 });
  const b = board([human, goblin, orc]);
  const s = scene(b);
  assert.equal(s.viewers.length, 1, 'monster tokens without party vision are not the party\'s eyes');
  assert.equal(tokenPerception(goblin, b, tile, s).level, 'dark');
  assert.equal(tokenPerception(orc, b, tile, s).level, 'bright');
  const withElf = board([human, elf, goblin]);
  const s2 = scene(withElf);
  assert.deepEqual(tokenPerception(goblin, withElf, tile, s2), { level: 'dim', grayscale: true });
  assert.equal(viewerPerceptionAt(ftEast(15), s2.viewers[0], s2).level, 'bright');
});

test('DM reveal areas show a spot to players regardless of light', () => {
  const goblin = normalizeBoardToken({ id: 'goblin', x: 30, y: 30, layer: 'player', visible: true, visionEnabled: false });
  const b = board([pc('human', 1, 1), goblin], { reveals: [{ id: 'r', start: { x: 29, y: 29 }, end: { x: 31, y: 31 } }] });
  assert.equal(tokenPerception(goblin, b, tile, scene(b)).level, 'bright');
});

test('old saves migrate: legacy vision radius becomes darkvision, legacy total light radius becomes bright + dim beyond', () => {
  const legacy = { id: 't', x: 1, y: 1, layer: 'player', visionMode: 'darkvision', visionFeet: 60, visionBrightFeet: 60, visionDimFeet: 60, lightBrightFeet: 20, lightDimFeet: 40 };
  const migrated = normalizeBoardToken(legacy);
  assert.equal(migrated.lightingRules, '5e');
  assert.equal(migrated.darkvisionFeet, 60);
  assert.equal(migrated.lightBrightFeet, 20);
  assert.equal(migrated.lightDimFeet, 20);
  assert.deepEqual(normalizeBoardToken(migrated), migrated, 'migration is idempotent');
  assert.equal(normalizeBoardToken({ ...legacy, visionMode: 'normal' }).darkvisionFeet, 0);
  assert.equal(migrateTokenLighting({ lightBrightFeet: 30, lightDimFeet: 10 }).lightDimFeet, 0);
  assert.equal(normalizeLibraryToken({ label: 'Goblin', visionFeet: 60, visionMode: 'darkvision' }).darkvisionFeet, 60);
  const state = migrateState({ boards: [{ id: 'b', tokens: [legacy], lighting: { enabled: true, darkness: 0.9 } }] });
  assert.equal(state.boards[0].lighting.ambient, 'dark');
  assert.equal(state.boards[0].tokens[0].lightDimFeet, 20);
});

test('monster imports keep their senses but do not share sight with the party', () => {
  const senses = ['blindsight 30 ft.', 'darkvision 120 ft.', 'truesight 10 ft.'];
  assert.deepEqual(['blindsight', 'darkvision', 'truesight'].map((sense) => parseSenseFeet(senses, sense)), [30, 120, 10]);
  const token = monsterResultToLibraryToken({ name: 'Dragon', sizeName: 'Huge', visionFeet: 120, blindsightFeet: 30, truesightFeet: 0 });
  assert.equal(token.darkvisionFeet, 120);
  assert.equal(token.blindsightFeet, 30);
  assert.equal(token.visionEnabled, false);
  assert.equal(describeSenses({ ...token, visionEnabled: true }), 'Darkvision 120 ft · Blindsight 30 ft');
});

test('light presets follow the 5e equipment and spell radii', () => {
  assert.equal(lightPresetFor(20, 20), 'torch');
  assert.equal(lightPresetFor(5, 5), 'candle');
  assert.equal(lightPresetFor(15, 30), 'lamp');
  assert.equal(lightPresetFor(30, 30), 'hooded-lantern');
  assert.equal(lightPresetFor(60, 60), 'daylight');
});

test("Devil's Sight sees normally in ordinary darkness and dim light to 120 ft", () => {
  const warlock = pc('warlock', 10, 10, { devilsSight: true });
  const night = scene(board([warlock]));
  assert.deepEqual(partyPerceptionAt(ftEast(30), night), { level: 'bright', grayscale: false });
  assert.equal(partyPerceptionAt(ftEast(115), night).level, 'bright');
  assert.equal(partyPerceptionAt(ftEast(125), night).level, 'dark');
  const twilight = scene(board([warlock], { ambient: 'dim' }));
  assert.equal(partyPerceptionAt(ftEast(30), twilight).level, 'bright');
  assert.equal(partyPerceptionAt(ftEast(125), twilight).level, 'dim');
});

test('darkvision under dim world light: clear within range, dim beyond', () => {
  const s = scene(board([pc('elf', 10, 10, { darkvisionFeet: 60 })], { ambient: 'dim' }));
  assert.deepEqual(partyPerceptionAt(ftEast(55), s), { level: 'bright', grayscale: false });
  assert.deepEqual(partyPerceptionAt(ftEast(65), s), { level: 'dim', grayscale: false });
});

test('ranges include their exact boundary and diagonals are Euclidean from the centre', () => {
  const s = scene(board([pc('elf', 10, 10, { darkvisionFeet: 60 })]));
  assert.equal(partyPerceptionAt(ftEast(60), s).level, 'dim', 'exactly 60 ft is within darkvision 60');
  const diagonal8 = at(10.5 + 8, 10.5 + 8); // 56.6 ft
  assert.equal(partyPerceptionAt(diagonal8, s).level, 'dim');
  assert.equal(partyPerceptionAt(at(10.5 + 9, 10.5 + 9), s).level, 'dark'); // 63.6 ft
  const torch = scene(board([pc('human', 10, 10, { lightBrightFeet: 20, lightDimFeet: 20 })]));
  assert.equal(illuminationAt(ftEast(20), torch), 'bright');
  assert.equal(illuminationAt(ftEast(40), torch), 'dim');
  // A Large (2x2) creature's range is extended by half its extra size (2.5 ft).
  const ogre = normalizeBoardToken({ id: 'ogre', x: 10, y: 10, size: 2, layer: 'player', visible: true, lightingRules: '5e', darkvisionFeet: 60 });
  const large = scene(board([ogre]));
  assert.equal(partyPerceptionAt(at(11 + 62 / 5, 11), large).level, 'dim');
  assert.equal(partyPerceptionAt(at(11 + 63 / 5, 11), large).level, 'dark');
});

// The SVG masks are painted from lightingMaskRecipe(); evaluating its ops must
// give exactly the engine's answer everywhere.
test('mask recipe matches the engine across varied scenes', () => {
  const wall = { start: { x: 20, y: 0 }, end: { x: 20, y: 15 }, freeform: true };
  const sphere = { id: 'md', kind: 'darkness', x: 16.5, y: 12.5, radiusFeet: 15 };
  const lamp = { id: 'lamp', x: 25.5, y: 20.5, radiusFeet: 45, brightFeet: 15 };
  const party = [
    pc('human', 8, 10, { lightBrightFeet: 20, lightDimFeet: 20 }),
    pc('elf', 14, 22, { darkvisionFeet: 60 }),
    pc('warlock', 24, 6, { devilsSight: true, darkvisionFeet: 60 }),
    pc('bat', 30, 30, { blindsightFeet: 30 }),
    pc('seer', 4, 30, { truesightFeet: 30 }),
  ];
  const variants = [];
  for (const ambient of ['dark', 'dim', 'bright']) {
    variants.push(board(party, { ambient, walls: [wall], lights: [sphere, lamp] }));
    variants.push(board(party.slice(1, 3), { ambient, walls: [wall], lights: [lamp] }));
    variants.push(board([party[2]], { ambient, lights: [sphere] }));
  }
  let checked = 0;
  for (const b of variants) {
    const s = scene(b);
    const recipe = lightingMaskRecipe(s);
    for (let x = 0.25; x < 40; x += 0.75) {
      for (let y = 0.25; y < 40; y += 0.75) {
        const point = at(x, y);
        assert.deepEqual(recipePerceptionAt(point, recipe), partyPerceptionAt(point, s), `ambient ${s.ambient} at cell ${x},${y}`);
        checked += 1;
      }
    }
  }
  assert.ok(checked > 10000);
});

test("Devil's Sight polygon is painted into both the dim and bright masks", () => {
  const s = scene(board([pc('warlock', 10, 10, { devilsSight: true })]));
  const [viewer] = lightingMaskRecipe(s).viewers;
  const ds = s.viewers[0].devilsSight;
  assert.ok(ds);
  assert.ok(viewer.dim.some((op) => op.shape === ds && op.fill === 'white'));
  assert.ok(viewer.bright.some((op) => op.shape === ds && op.fill === 'white'));
});

test('doors: seen from the near side of their wall, hidden behind other walls, closed and locked doors block sight', () => {
  const human = pc('human', 4, 10, { lightBrightFeet: 120, lightDimFeet: 0 });
  const roomWall = (x) => [{ start: { x, y: 0 }, end: { x, y: 9 }, freeform: true }, { start: { x, y: 12 }, end: { x, y: 40 }, freeform: true }];
  const door = (id, x, state) => ({ id, state, position: { x, y: 10.5 }, lightingSegment: [[x, 9], [x, 12]] });
  const near = door('near', 12, 'closed');
  const far = door('far', 20, 'open');
  const b = { ...board([human], { walls: [...roomWall(12), ...roomWall(20)] }), doors: [near, far] };
  const s = getLightingScene(b, tile);
  assert.notEqual(doorPerception(near, s, tile).level, 'dark', 'closed door on the near wall is visible');
  assert.equal(doorPerception(far, s, tile).level, 'dark', 'a door beyond a closed door is hidden');
  const opened = { ...b, doors: [{ ...near, state: 'open' }, far] };
  assert.notEqual(doorPerception(far, getLightingScene(opened, tile), tile).level, 'dark', 'opening the near door shows the far one');
  const locked = { ...b, doors: [{ ...near, state: 'locked' }, far] };
  assert.equal(doorPerception(far, getLightingScene(locked, tile), tile).level, 'dark');
  assert.equal(illuminationAt(at(15, 10.5), getLightingScene(locked, tile)), 'dark', 'closed doors block light');
});

test('a board with no party viewers shows nothing except DM reveal areas', () => {
  const goblin = normalizeBoardToken({ id: 'goblin', x: 5, y: 5, layer: 'player', visible: true, visionEnabled: false, lightBrightFeet: 20, lightDimFeet: 20 });
  const b = board([goblin], { ambient: 'bright', reveals: [{ id: 'r', start: { x: 30, y: 30 }, end: { x: 31, y: 31 } }] });
  const s = scene(b);
  assert.equal(s.viewers.length, 0);
  assert.equal(partyPerceptionAt(at(5.5, 5.5), s).level, 'dark');
  assert.equal(tokenPerception(goblin, b, tile, s).level, 'dark');
  assert.deepEqual(lightingMaskRecipe(s).viewers, []);
  assert.equal(tokenPerception({ ...goblin, x: 30, y: 30 }, b, tile, s).level, 'bright');
});

test('GM-layer token light only counts once the party can see the token', () => {
  const human = pc('human', 4, 10, { lightBrightFeet: 20, lightDimFeet: 20 });
  const lantern = (x) => normalizeBoardToken({ id: 'gm-lantern', x, y: 10, layer: 'dm', visible: true, lightingRules: '5e', lightBrightFeet: 30, lightDimFeet: 30 });
  const hidden = scene(board([human, lantern(30)]));
  assert.ok(!hidden.brightLights.some((light) => light.id.includes('gm-lantern')));
  assert.equal(illuminationAt(at(30.5, 10.5), hidden), 'dark');
  const seen = scene(board([human, lantern(8)])); // within the torch's bright light
  assert.ok(seen.brightLights.some((light) => light.id.includes('gm-lantern')));
  assert.equal(illuminationAt(at(8.5 + 25 / 5, 10.5), seen), 'bright');
  const revealed = scene(board([human, lantern(30)], { reveals: [{ id: 'r', start: { x: 29, y: 9 }, end: { x: 31, y: 11 } }] }));
  assert.ok(revealed.brightLights.some((light) => light.id.includes('gm-lantern')));
  // A player-layer light is always part of the world.
  const npc = normalizeBoardToken({ id: 'orc', x: 30, y: 10, layer: 'player', visible: true, visionEnabled: false, lightingRules: '5e', lightBrightFeet: 20, lightDimFeet: 20 });
  assert.equal(illuminationAt(at(30.5, 10.5), scene(board([human, npc]))), 'bright');
});

test('the shared scene is cached on lighting-relevant fields only', () => {
  const b = board([pc('human', 4, 10, { lightBrightFeet: 20, lightDimFeet: 20, label: 'Brom' })]);
  const first = getLightingScene(b, tile);
  const renamed = { ...b, tokens: b.tokens.map((token) => ({ ...token, label: 'Bromwell', meta: { hp: '12' } })) };
  assert.equal(getLightingScene(renamed, tile), first);
  const moved = { ...b, tokens: b.tokens.map((token) => ({ ...token, x: 5 })) };
  const next = getLightingScene(moved, tile);
  assert.notEqual(next, first);
  assert.notEqual(next.key, first.key);
});

test('migration: split bright/dim vision becomes a carried light, low light and normal get no darkvision, legacy values are kept', () => {
  const split = normalizeBoardToken({ id: 't', x: 1, y: 1, layer: 'player', visionMode: 'darkvision', visionBrightFeet: 30, visionDimFeet: 60 });
  assert.deepEqual([split.darkvisionFeet, split.lightBrightFeet, split.lightDimFeet], [0, 30, 30]);
  assert.deepEqual(split.legacyVision, { mode: 'darkvision', brightFeet: 30, dimFeet: 60, convertedTo: 'light' });
  assert.equal('visionBrightFeet' in split || 'visionDimFeet' in split || 'visionMode' in split, false);
  const withTorch = normalizeBoardToken({ id: 't', layer: 'player', visionBrightFeet: 10, visionDimFeet: 30, lightBrightFeet: 20, lightDimFeet: 40 });
  assert.deepEqual([withTorch.lightBrightFeet, withTorch.lightDimFeet], [20, 20]);
  const gmSplit = normalizeBoardToken({ id: 'g', layer: 'dm', visionBrightFeet: 30, visionDimFeet: 60 });
  assert.deepEqual([gmSplit.darkvisionFeet, gmSplit.lightBrightFeet], [60, 0], 'GM tokens never gain light from old vision');
  assert.equal(normalizeBoardToken({ id: 'l', layer: 'player', visionMode: 'lowlight', visionFeet: 60, visionBrightFeet: 60, visionDimFeet: 60 }).darkvisionFeet, 0);
  assert.equal(normalizeBoardToken({ id: 'l', layer: 'player', visionMode: 'lowlight', visionBrightFeet: 30, visionDimFeet: 60 }).lightBrightFeet, 0);
  const library = normalizeLibraryToken({ label: 'Scout', visionMode: 'darkvision', visionBrightFeet: 30, visionDimFeet: 60 });
  const placed = normalizeBoardToken({ id: 's', layer: 'player', visionMode: 'darkvision', visionBrightFeet: 30, visionDimFeet: 60 });
  for (const key of ['darkvisionFeet', 'lightBrightFeet', 'lightDimFeet', 'legacyVision']) assert.deepEqual(library[key], placed[key], key);
  assert.equal('visionBrightFeet' in library, false);
});

test('migration tolerates malformed input', () => {
  for (const junk of [null, undefined, 'goblin', 42, []]) {
    const token = normalizeBoardToken(junk);
    assert.equal(token.lightingRules, '5e');
    assert.equal(token.darkvisionFeet, 0);
    assert.equal(normalizeLibraryToken(junk).darkvisionFeet, 0);
    assert.equal(migrateTokenLighting(junk).lightDimFeet, 0);
  }
  const strings = normalizeBoardToken({ id: 's', layer: 'player', visionFeet: '60', lightBrightFeet: '20', lightDimFeet: '40', blindsightFeet: 'far', truesightFeet: -10, devilsSight: 'yes' });
  assert.deepEqual([strings.darkvisionFeet, strings.lightBrightFeet, strings.lightDimFeet, strings.blindsightFeet, strings.truesightFeet, strings.devilsSight], [60, 20, 20, 0, 0, false]);
  const negative = normalizeBoardToken({ id: 'n', lightingRules: '5e', darkvisionFeet: -60, lightBrightFeet: -5, lightDimFeet: Infinity });
  assert.deepEqual([negative.darkvisionFeet, negative.lightBrightFeet, negative.lightDimFeet], [0, 0, 0]);
  const state = migrateState({ boards: [{ id: 'b', tokens: [null, { id: 'x' }], lighting: { enabled: true, ambient: 'noon', walls: 'nope', lights: [null, { id: 'l' }] } }] });
  assert.equal(state.boards[0].lighting.ambient, 'dark');
  assert.deepEqual(state.boards[0].lighting.walls, []);
  assert.equal(state.boards[0].lighting.lights.length, 1);
});

test('normalizeBoard is idempotent', () => {
  const raw = {
    id: 'b', columns: 20, rows: 12, grid: { mode: 'square-5ft' }, doors: [{ id: 'd', state: 'closed', position: { x: 3, y: 3 }, lightingSegment: [[3, 2], [3, 4]] }],
    lighting: { enabled: true, darkness: 0.9, walls: [{ id: 'w', start: { x: 1, y: 1 }, end: { x: 1, y: 5 } }], lights: [{ id: 'l', x: 4, y: 4, radiusFeet: 40, brightFeet: 20 }, { id: 'm', kind: 'darkness', x: 8, y: 8, radiusFeet: 15 }] },
    tokens: [
      { id: 'a', x: 1, y: 1, layer: 'player', visionMode: 'darkvision', visionBrightFeet: 30, visionDimFeet: 60, lightBrightFeet: 20, lightDimFeet: 40 },
      { id: 'b', x: 2, y: 2, layer: 'dm', visionFeet: 60 },
      { id: 'c', x: 3, y: 3, layer: 'player', lightingRules: '5e', devilsSight: true, darkvisionFeet: 120 },
    ],
    drawings: [],
  };
  const once = normalizeBoard(raw);
  assert.deepEqual(normalizeBoard(once), once);
  assert.deepEqual(normalizeBoard(JSON.parse(JSON.stringify(once))), JSON.parse(JSON.stringify(once)));
});

test('migration: a split-vision token with no layer is treated as a player token on the board and in the library', () => {
  const raw = { id: 'nl', visionMode: 'darkvision', visionBrightFeet: 30, visionDimFeet: 60 };
  const placed = normalizeBoardToken(raw);
  const library = normalizeLibraryToken(raw);
  assert.deepEqual([placed.darkvisionFeet, placed.lightBrightFeet, placed.lightDimFeet], [0, 30, 30]);
  for (const key of ['darkvisionFeet', 'lightBrightFeet', 'lightDimFeet', 'legacyVision']) assert.deepEqual(library[key], placed[key], key);
  assert.equal(placed.legacyVision.convertedTo, 'light');
  assert.equal(placed.layer, undefined, 'migration does not invent a layer on the board token');
  assert.deepEqual(migrateTokenLighting(raw), migrateTokenLighting({ ...raw, layer: 'player' }));
});

test('migration: an empty or non-record legacyVision is dropped, and normalizing twice changes nothing', () => {
  for (const legacyVision of [{}, [], 'x', 5, null, { unrelated: 1 }]) {
    const token = normalizeBoardToken({ id: 'e', layer: 'player', lightingRules: '5e', legacyVision });
    assert.equal('legacyVision' in token, false, JSON.stringify(legacyVision));
    assert.deepEqual(normalizeBoardToken(token), token);
  }
  const migrated = normalizeBoardToken({ id: 'm', layer: 'player', visionMode: 'darkvision', visionBrightFeet: 30, visionDimFeet: 60 });
  assert.deepEqual(normalizeBoardToken(migrated), migrated);
  assert.deepEqual(normalizeBoardToken(normalizeBoardToken(migrated)), migrated);
  const dismissed = normalizeBoardToken({ ...migrated, legacyVision: null });
  assert.equal('legacyVision' in dismissed, false, 'dismissing (null) removes the note');
  const zeros = normalizeBoardToken({ id: 'z', layer: 'player', lightingRules: '5e', legacyVision: { mode: null, brightFeet: 0, dimFeet: 0, convertedTo: 'none' } });
  assert.deepEqual(zeros.legacyVision, { mode: null, brightFeet: 0, dimFeet: 0, convertedTo: 'none' }, 'a real record survives a second pass');
});

test('the old-vision note appears only for conversions that changed something', () => {
  const note = (raw) => shouldExplainLegacyVision(normalizeBoardToken({ id: 'n', layer: 'player', ...raw }).legacyVision);
  assert.equal(note({ visionFeet: 60 }), false, 'plain range became darkvision of the same size');
  assert.equal(note({ visionMode: 'normal' }), false, 'nothing to explain for empty normal vision');
  assert.equal(note({ visionMode: 'darkvision', visionBrightFeet: 30, visionDimFeet: 60 }), true, 'split vision became a light');
  assert.equal(note({ visionMode: 'lowlight', visionBrightFeet: 60, visionDimFeet: 60 }), true, 'a range was dropped');
  assert.equal(note({}), false);
  assert.equal(shouldExplainLegacyVision(null), false);
});

test('magical darkness stops at a wall corner and a closed door, then reaches through the open doorway', () => {
  const wall = (x1, y1, x2, y2) => ({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, freeform: true });
  const door = { id: 'corner-door', state: 'closed', lightingSegment: [[6, 5], [6, 6]] };
  const b = {
    ...board([], {
      ambient: 'bright',
      walls: [wall(6, 0, 6, 5), wall(6, 5, 9, 5), wall(6, 6, 6, 10)],
      lights: [{ id: 'void', kind: 'darkness', x: 4.5, y: 5.5, radiusFeet: 15 }],
    }),
    doors: [door],
  };
  const closed = getLightingScene(b, tile);
  assert.equal(illuminationAt(at(5.3, 5.5), closed), 'magical-darkness');
  assert.equal(illuminationAt(at(6.8, 4.4), closed), 'bright');
  assert.equal(illuminationAt(at(6.8, 5.5), closed), 'bright');

  const open = getLightingScene({ ...b, doors: [{ ...door, state: 'open' }] }, tile);
  assert.notEqual(open.key, closed.key);
  assert.equal(illuminationAt(at(6.8, 5.5), open), 'magical-darkness');
  assert.equal(illuminationAt(at(6.8, 4.4), open), 'bright');
  assert.equal(illuminationAt(at(7.8, 5.5), open), 'bright');
});

const wallSegment = (x1, y1, x2, y2) => ({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, freeform: true });
const spellDarkness = { id: 'spell-darkness', x: 6, y: 5.5, kind: 'darkness', radiusFeet: 15, spellLevel: 2, visible: true };

test('magical darkness from a wall interior darkens one side and a wall end darkens both', () => {
  const lighting = { ambient: 'bright', lights: [spellDarkness] };
  const left = at(5.5, 5.5);
  const right = at(6.5, 5.5);
  const mid = buildLightingScene({ board: board([], { ...lighting, walls: [wallSegment(6, 5, 6, 6)] }), tile });
  assert.equal(illuminationAt(left, mid), 'magical-darkness');
  assert.equal(illuminationAt(right, mid), 'bright');
  const end = buildLightingScene({ board: board([], { ...lighting, walls: [wallSegment(6, 5.5, 6, 14)] }), tile });
  assert.equal(illuminationAt(left, end), 'magical-darkness');
  assert.equal(illuminationAt(right, end), 'magical-darkness');
});

test('an ordinary light on a wall keeps its existing zero-distance behavior', () => {
  const s = buildLightingScene({ board: board([], {
    walls: [wallSegment(6, 0, 6, 14)],
    lights: [{ id: 'wall-light', x: 6, y: 5.5, radiusFeet: 15, brightFeet: 15, visible: true }],
  }), tile });
  assert.equal(illuminationAt(at(5.5, 5.5), s), 'dark');
  assert.equal(illuminationAt(at(6.5, 5.5), s), 'dark');
});

test('spell dispels respect a solid wall and closed door but work through an open door and in the same room', () => {
  const light = { id: 'spell-light', x: 7.5, y: 5.5, radiusFeet: 20, brightFeet: 20, spellLevel: 1, visible: true };
  const darkness = { ...spellDarkness, x: 4.5 };
  const lights = [light, darkness];
  const door = { state: 'closed', lightingSegment: [[6, 5], [6, 6]] };
  const doorWalls = [wallSegment(6, 0, 6, 5), wallSegment(6, 6, 6, 14)];
  const dispelled = (walls, doors = [], sources = lights) =>
    buildLightingScene({ board: { ...board([], { walls, lights: sources }), doors }, tile }).dispelled.map(({ key }) => key);
  assert.deepEqual(dispelled([wallSegment(6, 0, 6, 14)]), []);
  assert.deepEqual(dispelled(doorWalls, [door]), []);
  assert.deepEqual(dispelled(doorWalls, [{ ...door, state: 'open' }]), ['light:spell-light']);
  assert.deepEqual(dispelled([]), ['light:spell-light']);
  assert.deepEqual(dispelled([wallSegment(6, 0, 6, 14)], [], [{ ...light, x: 3.5 }, darkness]), ['light:spell-light']);
});

test('diagnostic: lighting scene with six light spells, three darkness zones and 400 walls', (t) => {
  const lights = [
    ...Array.from({ length: 6 }, (_, i) => ({
      id: `light-${i}`, x: 5 + i * 4, y: 10, radiusFeet: 25, brightFeet: 20, spellLevel: 0,
    })),
    ...Array.from({ length: 3 }, (_, i) => ({
      id: `darkness-${i}`, kind: 'darkness', x: 7 + i * 8, y: 10, radiusFeet: 20, spellLevel: 2,
    })),
  ];
  const cold = [];
  const warm = [];
  const samples = 40;
  const warmup = 5;
  for (let i = 0; i < samples + warmup; i += 1) {
    const walls = Array.from({ length: 400 }, (_, j) => {
      if (j === 0) return wallSegment(8, 4, 8, 16);
      const x = (j % 40) + i / 100;
      const y = 16 + Math.floor(j / 40) * 2;
      return wallSegment(x, y, x + 0.75, y);
    });
    const initial = { ...board([pc('viewer', 5, 13)], { walls, lights }), id: `dispel-perf-${i}` };
    const moved = { ...initial, tokens: [{ ...initial.tokens[0], x: 6 }] };
    let start = performance.now();
    const first = getLightingScene(initial, tile);
    const coldTime = performance.now() - start;
    start = performance.now();
    const second = getLightingScene(moved, tile);
    const warmTime = performance.now() - start;
    assert.notEqual(first.key, second.key);
    assert.equal(first.dispelled.length, 6);
    assert.deepEqual(first.dispelled, second.dispelled);
    if (i >= warmup) {
      cold.push(coldTime);
      warm.push(warmTime);
    }
  }
  const median = (samples) => {
    const sorted = samples.sort((a, b) => a - b);
    const mid = sorted.length / 2;
    return ((sorted[mid - 1] + sorted[mid]) / 2).toFixed(2);
  };
  t.diagnostic(`Median of ${samples} builds: cold ${median(cold)} ms, warm (viewer moved) ${median(warm)} ms`);
});
