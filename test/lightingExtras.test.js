import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeBoard, normalizeBoardToken, normalizeLibraryToken, visionPolygonPoints } from '../src/lib/board.js';
import {
  boardPlayers, buildLightingScene, CONE_5E_DEGREES, getLightingScene, illuminationAt, LIGHT_PRESETS, lightingMaskRecipe, lightPresetFor,
  partyPerceptionAt, recipePerceptionAt, resolveSpellDispels, spellLevelOf, tokenAwareness, tokenPerception, viewerTokensFor,
} from '../src/lib/lighting5e.js';
import { monsterResultToLibraryToken } from '../src/lib/fiveEToolsMonsters.js';

const tile = 10;
const at = (cellX, cellY) => ({ x: cellX * tile, y: cellY * tile });
const pc = (id, x, y, extra = {}) => normalizeBoardToken({ id, x, y, size: 1, layer: 'player', visible: true, visionEnabled: true, lightingRules: '5e', ...extra });
const npc = (id, x, y, extra = {}) => pc(id, x, y, { visionEnabled: false, ...extra });
const board = (tokens, lighting = {}) => ({
  id: 'b', columns: 60, rows: 60, grid: { mode: 'square-5ft' }, tokens,
  lighting: { enabled: true, ambient: 'dark', walls: [], lights: [], reveals: [], hiddenReveals: [], ...lighting },
});
const scene = (b, player = '') => buildLightingScene({ board: b, tile, player });
// Token at (10,10): centre (10.5, 10.5); 1 cell = 5 ft.
const from = (feetEast, feetSouth = 0) => at(10.5 + feetEast / 5, 10.5 + feetSouth / 5);

test('bullseye lantern: 60 ft cone of bright light and 60 ft more dim, pointing where the token faces', () => {
  const preset = LIGHT_PRESETS.find((item) => item.id === 'bullseye-lantern');
  assert.deepEqual([preset.brightFeet, preset.dimFeet], [60, 60]);
  assert.equal(CONE_5E_DEGREES, 53.13); // as wide as it is long: 2·atan(1/2)
  const holder = pc('scout', 10, 10, { lightBrightFeet: 60, lightDimFeet: 60, lightConeDegrees: CONE_5E_DEGREES, facingDegrees: 90 });
  const s = scene(board([holder]));
  assert.equal(illuminationAt(from(55), s), 'bright');
  assert.equal(illuminationAt(from(115), s), 'dim');
  assert.equal(illuminationAt(from(125), s), 'dark');
  assert.equal(illuminationAt(from(-20), s), 'dark', 'nothing behind the lantern');
  assert.equal(illuminationAt(from(0, 20), s), 'dark', 'nothing to the side');
  // The cone is as wide as it is long: 20 ft off-axis at 50 ft is inside
  // (21.8° from the axis), 35 ft off at 59 ft is outside (30.7° > 26.6°).
  assert.equal(illuminationAt(from(50, 20), s), 'bright');
  assert.equal(illuminationAt(from(59, 35), s), 'dark');
  // Turning the token turns the light (0 = up the board).
  const north = scene(board([{ ...holder, facingDegrees: 0 }]));
  assert.equal(illuminationAt(from(0, -50), north), 'bright');
  assert.equal(illuminationAt(from(50), north), 'dark');
  assert.equal(lightPresetFor(60, 60, { coneDegrees: CONE_5E_DEGREES }), 'bullseye-lantern');
  assert.equal(lightPresetFor(60, 60, { spellLevel: 3 }), 'daylight');
});

test('placed lights can be cones too, and walls still clip them', () => {
  const wall = { start: { x: 20, y: 0 }, end: { x: 20, y: 60 }, freeform: true };
  const light = { id: 'beam', x: 10.5, y: 10.5, radiusFeet: 120, brightFeet: 60, coneDegrees: 90, facingDegrees: 90 };
  const s = scene(board([pc('viewer', 10, 12, { darkvisionFeet: 0 })], { lights: [light], walls: [wall] }));
  assert.equal(illuminationAt(from(30), s), 'bright');
  assert.equal(illuminationAt(from(60), s), 'dark', 'the wall at x=20 stops it');
  assert.equal(illuminationAt(from(-30), s), 'dark');
  const points = visionPolygonPoints({ x: 10, y: 10, size: 1 }, [], 10, 30, {}, { facing: 0, width: Math.PI / 2 }).split(' ');
  assert.equal(points[0], '105,105', 'cones start at their origin');
});

test('cone recipe still matches the engine', () => {
  const b = board([
    pc('scout', 10, 10, { lightBrightFeet: 60, lightDimFeet: 60, lightConeDegrees: CONE_5E_DEGREES, facingDegrees: 135 }),
    pc('elf', 30, 30, { darkvisionFeet: 60 }),
  ], { lights: [{ id: 'beam', x: 40.5, y: 10.5, radiusFeet: 60, brightFeet: 30, coneDegrees: 60, facingDegrees: 225 }] });
  const s = scene(b);
  const recipe = lightingMaskRecipe(s);
  for (let x = 0.3; x < 60; x += 1.1) for (let y = 0.3; y < 60; y += 1.1) assert.deepEqual(recipePerceptionAt(at(x, y), recipe), partyPerceptionAt(at(x, y), s));
});

test('tremorsense senses creatures within range without seeing them; walls block it; it does not light the map', () => {
  const wall = { start: { x: 14, y: 0 }, end: { x: 14, y: 9 }, freeform: true };
  const b = board([
    pc('dwarf', 10, 10, { tremorsenseFeet: 30 }),
    npc('near', 15, 10),
    npc('far', 18, 10),
    npc('behindWall', 15, 7),
  ], { walls: [wall] });
  const s = scene(b);
  const awareness = (id) => tokenAwareness(b.tokens.find((t) => t.id === id), b, tile, s);
  assert.deepEqual(awareness('near'), { level: 'dark', grayscale: false, sensed: true });
  assert.equal(awareness('far').sensed, false, '40 ft is out of range');
  assert.equal(awareness('behindWall').sensed, false, 'walls are total cover');
  assert.equal(partyPerceptionAt(from(15), s).level, 'dark', 'the floor stays dark');
  // In light the creature is simply seen.
  const lit = board(b.tokens, { ambient: 'bright', walls: [wall] });
  assert.deepEqual(tokenAwareness(lit.tokens[1], lit, tile, scene(lit)), { level: 'bright', grayscale: false, sensed: false });
});

test('invisible: only truesight sees it; blindsight and tremorsense sense where it is; light and reveals do not help', () => {
  const ghost = npc('ghost', 14, 10, { invisible: true });
  const make = (viewer, lighting = {}) => {
    const b = board([viewer, ghost], { ambient: 'bright', ...lighting });
    return tokenAwareness(ghost, b, tile, scene(b));
  };
  assert.deepEqual(make(pc('human', 10, 10)), { level: 'dark', grayscale: false, sensed: false });
  assert.deepEqual(make(pc('human', 10, 10), { reveals: [{ id: 'r', start: { x: 12, y: 8 }, end: { x: 16, y: 12 } }] }).level, 'dark');
  assert.equal(make(pc('seer', 10, 10, { truesightFeet: 30 })).level, 'bright');
  assert.equal(make(pc('seer', 10, 10, { truesightFeet: 10 })).level, 'dark', 'truesight out of range');
  assert.deepEqual(make(pc('bat', 10, 10, { blindsightFeet: 30 })), { level: 'dark', grayscale: false, sensed: true });
  assert.deepEqual(make(pc('dwarf', 10, 10, { tremorsenseFeet: 30 })), { level: 'dark', grayscale: false, sensed: true });
  // A visible creature in darkness within blindsight is just seen.
  const b = board([pc('bat', 10, 10, { blindsightFeet: 30 }), npc('orc', 14, 10)]);
  assert.equal(tokenPerception(b.tokens[1], b, tile, scene(b)).level, 'bright');
});

test('an invisible GM-layer creature carrying a torch does not give itself away', () => {
  const lurker = pc('lurker', 14, 10, { layer: 'dm', invisible: true, lightBrightFeet: 20, lightDimFeet: 20 });
  const b = board([pc('human', 10, 10), lurker]);
  assert.equal(illuminationAt(from(20), scene(b)), 'dark');
  const seer = board([pc('seer', 10, 10, { truesightFeet: 30 }), lurker]);
  assert.equal(illuminationAt(from(20), scene(seer)), 'bright');
});

test('Daylight (3rd) dispels an overlapping Darkness (2nd) and Darkness dispels the Light cantrip', () => {
  const darkness = { id: 'dk', kind: 'darkness', name: 'Darkness', x: 20.5, y: 10.5, radiusFeet: 15 };
  const daylight = { id: 'day', name: 'Daylight', x: 10.5, y: 10.5, radiusFeet: 120, brightFeet: 60, spellLevel: 3 };
  assert.equal(spellLevelOf(darkness), 2, 'magical darkness defaults to 2nd level');
  const s = scene(board([pc('human', 30, 10)], { lights: [darkness, daylight] }));
  assert.equal(s.darknessZones.length, 0);
  assert.deepEqual(s.dispelled.map((item) => [item.key, item.by.key]), [['light:dk', 'light:day']]);
  assert.equal(illuminationAt(at(20.5, 10.5), s), 'bright');
  // Not overlapping: both stay.
  const apart = scene(board([], { lights: [{ ...darkness, x: 100.5 }, daylight] }));
  assert.equal(apart.darknessZones.length, 1);
  assert.equal(apart.dispelled.length, 0);
  // Darkness (2nd) over a Light cantrip carried by a token: the Light ends.
  const lightBearer = pc('cleric', 18, 10, { lightBrightFeet: 20, lightDimFeet: 20, lightSpellLevel: 0 });
  const s2 = scene(board([lightBearer], { lights: [darkness] }));
  assert.deepEqual(s2.dispelled.map((item) => item.key), ['token:cleric']);
  assert.equal(s2.brightLights.length, 0);
  // A torch is not a spell: never dispelled, just can't light the darkness.
  const torch = pc('fighter', 18, 10, { lightBrightFeet: 20, lightDimFeet: 20 });
  const s3 = scene(board([torch], { lights: [darkness] }));
  assert.equal(s3.dispelled.length, 0);
  assert.equal(illuminationAt(at(20.5, 10.5), s3), 'magical-darkness');
  assert.equal(illuminationAt(at(16, 10.5), s3), 'bright');
});

test('RAW tie-breaks: Darkness beats Light and Continual Flame, Daylight beats Darkness, whatever the list order', () => {
  const darkness = { id: 'dark', kind: 'darkness', x: 20.5, y: 10.5, radiusFeet: 15 }; // 2nd level by default
  const lightSpell = (id, level) => ({ id, x: 20.5, y: 10.5, radiusFeet: 40, brightFeet: 20, spellLevel: level });
  const dispelledKeys = (lights) => [...resolveSpellDispels(board([], { lights })).keys()].sort();
  for (const [name, level] of [['cantrip', 0], ['continual flame', 2]]) {
    const light = lightSpell('light', level);
    assert.deepEqual(dispelledKeys([darkness, light]), ['light:light'], `${name} is dispelled (darkness listed first)`);
    assert.deepEqual(dispelledKeys([light, darkness]), ['light:light'], `${name} is dispelled (darkness listed last)`);
  }
  const daylight = lightSpell('day', 3);
  assert.deepEqual(dispelledKeys([darkness, daylight]), ['light:dark']);
  assert.deepEqual(dispelledKeys([daylight, darkness]), ['light:dark']);
  assert.deepEqual(dispelledKeys([daylight, { ...darkness, spellLevel: 3 }]), ['light:dark'], 'Daylight dispels darkness of 3rd level or lower');
  // Beyond what the two spells say, the higher level wins; equal levels there go to the later one.
  const deeper = { ...darkness, spellLevel: 4 };
  assert.deepEqual(dispelledKeys([daylight, deeper]), ['light:day']);
  assert.deepEqual(dispelledKeys([deeper, lightSpell('day4', 4)]), ['light:dark'], 'equal levels: the light listed later');
  assert.deepEqual(dispelledKeys([lightSpell('day4', 4), deeper]), ['light:day4'], 'equal levels: the darkness listed later');
  // A dispelled spell doesn't go on to dispel anything else.
  const cantrip = { id: 'cantrip', x: 30.5, y: 10.5, radiusFeet: 40, brightFeet: 20, spellLevel: 0 };
  const weak = { id: 'weak', kind: 'darkness', x: 22.5, y: 10.5, radiusFeet: 15 };
  const result = resolveSpellDispels(board([], { lights: [weak, cantrip, { id: 'day', x: 10.5, y: 10.5, radiusFeet: 120, brightFeet: 60, spellLevel: 3 }] }));
  assert.equal(result.get('light:weak').key, 'light:day');
  assert.equal(result.has('light:cantrip'), false);
});

test('a hidden GM-layer or invisible light spell neither lights nor dispels until the party can see its carrier', () => {
  const darkness = { id: 'dk', kind: 'darkness', x: 20.5, y: 10.5, radiusFeet: 15 };
  const gm = pc('gm', 25, 10, { layer: 'dm', lightBrightFeet: 60, lightDimFeet: 60, lightSpellLevel: 3 });
  const viewer = pc('human', 4, 10);
  // Hidden (far outside anything the party sees): Darkness stays, no light.
  let s = scene(board([viewer, gm], { lights: [darkness] }));
  assert.equal(s.darknessZones.length, 1);
  assert.equal(s.dispelled.length, 0);
  assert.equal(s.brightLights.length, 0);
  // The same token, once the party can see it (daylight on the board), dispels the Darkness.
  s = scene(board([viewer, gm], { lights: [darkness], ambient: 'bright' }));
  assert.equal(s.darknessZones.length, 0);
  assert.deepEqual(s.dispelled.map((item) => [item.key, item.by.key]), [['light:dk', 'token:gm']]);
  // Same for an invisible player-layer creature: only truesight lets it in.
  const ghost = npc('ghost', 25, 10, { invisible: true, lightBrightFeet: 60, lightDimFeet: 60, lightSpellLevel: 3 });
  assert.equal(scene(board([viewer, ghost], { lights: [darkness], ambient: 'bright' })).darknessZones.length, 1);
  const seer = pc('seer', 4, 10, { truesightFeet: 120 });
  assert.equal(scene(board([seer, ghost], { lights: [darkness], ambient: 'bright' })).darknessZones.length, 0);
  // A party member's own carried Daylight always counts.
  const cleric = pc('cleric', 22, 10, { invisible: true, lightBrightFeet: 60, lightDimFeet: 60, lightSpellLevel: 3 });
  assert.equal(scene(board([cleric], { lights: [darkness] })).darknessZones.length, 0);
});

test('per-player vision: a player screen sees only through that player\'s tokens; shared is the default', () => {
  const tokens = [
    pc('kara', 10, 10, { darkvisionFeet: 60, controlledBy: 'Sam' }),
    pc('brom', 40, 40, { lightBrightFeet: 20, lightDimFeet: 20, controlledBy: 'Alex' }),
    pc('pet', 12, 10, { controlledBy: ' sam ' }),
  ];
  const shared = board(tokens);
  assert.deepEqual(boardPlayers(shared), ['Alex', 'Sam']);
  assert.deepEqual(viewerTokensFor(board([pc('a', 1, 1, { controlledBy: 'Zo\u00e9' }), pc('b', 2, 2, { controlledBy: 'x' })], { partyVision: 'per-player' }), 'ZOE\u0301').map((t) => t.id), ['a'], 'accents compare by composition, case ignored');
  assert.deepEqual(viewerTokensFor(shared, 'Sam').map((t) => t.id), ['kara', 'brom', 'pet'], 'shared vision ignores the player');
  const perPlayer = board(tokens, { partyVision: 'per-player' });
  assert.deepEqual(viewerTokensFor(perPlayer, 'sam').map((t) => t.id), ['kara', 'pet'], 'names match ignoring case and spaces');
  assert.deepEqual(viewerTokensFor(perPlayer, '').map((t) => t.id), ['kara', 'brom', 'pet'], 'no player picked: whole party');
  assert.deepEqual(viewerTokensFor(perPlayer, 'Nobody'), []);
  const sam = getLightingScene(perPlayer, tile, 'Sam');
  const alex = getLightingScene(perPlayer, tile, 'Alex');
  assert.equal(partyPerceptionAt(at(15, 10.5), sam).level, 'dim');
  assert.equal(partyPerceptionAt(at(15, 10.5), alex).level, 'dark');
  // Light is seen from afar: Sam still sees Brom's torchlit area.
  assert.equal(partyPerceptionAt(at(42, 40.5), sam).level, 'bright');
  assert.equal(partyPerceptionAt(at(10.5, 20), sam).level, 'dim', 'Sam\'s darkvision');
  assert.equal(partyPerceptionAt(at(10.5, 20), alex).level, 'dark', 'Alex has no darkvision');
  assert.notEqual(sam.key, alex.key);
  assert.equal(getLightingScene(perPlayer, tile, 'sam'), sam, 'cached per player');
  assert.equal(getLightingScene(shared, tile, 'Sam'), getLightingScene(shared, tile, 'Alex'), 'shared: one scene');
});

test('new fields survive normalization and old saves are unchanged', () => {
  const token = normalizeBoardToken({ id: 't', layer: 'player', lightingRules: '5e', tremorsenseFeet: 30, lightConeDegrees: 53.13, facingDegrees: -90, lightSpellLevel: '3', lightPreset: 'daylight', invisible: true, controlledBy: 'Sam' });
  assert.equal(token.tremorsenseFeet, 30);
  assert.equal(token.lightConeDegrees, 53.13);
  assert.equal(token.facingDegrees, 270);
  assert.equal(token.lightSpellLevel, 3);
  assert.equal(token.invisible, true);
  assert.equal(token.controlledBy, 'Sam');
  const library = normalizeLibraryToken({ id: 'l', tremorsenseFeet: 60, lightConeDegrees: 400 });
  assert.equal(library.tremorsenseFeet, 60);
  assert.equal('lightConeDegrees' in library, false, 'invalid cone dropped');
  const old = normalizeBoardToken({ id: 'o', layer: 'player', lightingRules: '5e', darkvisionFeet: 60 });
  for (const key of ['tremorsenseFeet', 'lightConeDegrees', 'facingDegrees', 'lightSpellLevel', 'lightPreset']) assert.equal(key in old, false, key);
  const b = normalizeBoard({ id: 'b', lighting: { enabled: true, partyVision: 'bogus' } });
  assert.equal('partyVision' in b.lighting, false);
  assert.equal(normalizeBoard({ id: 'b', lighting: { partyVision: 'per-player' } }).lighting.partyVision, 'per-player');
  const monster = monsterResultToLibraryToken({ name: 'Ankheg', sizeName: 'Large', tremorsenseFeet: 60, visionFeet: 60 });
  assert.equal(monster.tremorsenseFeet, 60);
  assert.equal(monster.visionEnabled, false);
});

test('signature: new lighting fields rebuild the scene', () => {
  const base = board([pc('a', 10, 10, { lightBrightFeet: 20, lightDimFeet: 20 }), npc('m', 14, 10)]);
  const first = getLightingScene(base, tile);
  const patch = (fn) => getLightingScene({ ...base, tokens: base.tokens.map((t) => fn(t)) }, tile);
  assert.notEqual(patch((t) => (t.id === 'a' ? { ...t, lightConeDegrees: 60 } : t)).key, first.key);
  assert.notEqual(patch((t) => (t.id === 'a' ? { ...t, facingDegrees: 90 } : t)).key, first.key);
  assert.notEqual(patch((t) => (t.id === 'm' ? { ...t, invisible: true } : t)).key, first.key);
  assert.notEqual(patch((t) => (t.id === 'a' ? { ...t, tremorsenseFeet: 30 } : t)).key, first.key);
  assert.equal(patch((t) => ({ ...t, label: 'renamed' })).key, first.key);
});
