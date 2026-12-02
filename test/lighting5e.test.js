import test from 'node:test';
import assert from 'node:assert/strict';
import { migrateState, migrateTokenLighting, normalizeBoardToken, normalizeLibraryToken } from '../src/lib/board.js';
import { buildLightingScene, describeSenses, illuminationAt, lightPresetFor, partyPerceptionAt, tokenPerception, viewerPerceptionAt } from '../src/lib/lighting5e.js';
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
