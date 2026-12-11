import assert from 'node:assert/strict';
import test from 'node:test';
import { makeBoard, migrateTokenLighting } from '../src/lib/board.js';
import { doorHiddenByDarkness, doorPerception, evaluateMaskOps, illuminationAt, lightingMaskRecipe, partyPerceptionAt, pointInPolygon, recipePerceptionAt } from '../src/lib/lighting5e.js';
import { applyBoardSpellDispels, isSpellDispelNoticeActive, resolveBoardSpellDispels } from '../src/lib/spellDispels.js';
import { spellById } from '../src/lib/spellLibrary.js';
import { getTvSpellVisibility } from '../src/lib/spellOccluders.js';
import { spellVisibleToTvAudience } from '../src/lib/spellState.js';

const tile = 42;
const at = (x, y) => ({ x: x * tile, y: y * tile });
const wall = (x, y, endX, endY) => ({ start: { x, y }, end: { x: endX, y: endY }, freeform: true });
const door = (x = 6, y = 6.5) => ({
  id: 'closed-door', state: 'closed', position: { x, y }, lightingSegment: [[x, y - 0.5], [x, y + 0.5]],
});
const token = (id, centerX, patch) => ({
  id, x: centerX - 0.5, y: 6, size: 1, layer: 'player', visible: true, visionEnabled: false, ...patch,
});
const effect = (spellId, patch) => ({ id: spellId, spellId, x: 8.5, y: 6.5, ...patch });
const sight = (board, player) => getTvSpellVisibility(board, tile, player);
const fixture = (spellId = 'darkness', sense = {}) => ({
  ...makeBoard('Darkness sight rules'),
  columns: 40, rows: 14, tileSize: tile,
  effects: [effect(spellId)],
  tokens: [token('Brom', 2.5, { visionEnabled: true, controlledBy: 'Sam', ...sense }), token('Gob', 8.5)],
  lighting: { enabled: true, ambient: 'bright', walls: [], lights: [] },
});

test("Devil's Sight measures 120 ft from the edge and admits grey tokens only in range", () => {
  const board = fixture('darkness', { devilsSight: true });
  board.effects[0].x = 27;
  board.tokens[1] = token('Gob', 27);
  board.tokens.push(token('Distant', 27.5));
  const view = sight(board);
  assert.deepEqual(view.sight.get('Gob'), { level: 'dim', grayscale: true, lifted: true, sensed: false });
  assert.ok(view.seenTokenIds.has('Gob'));
  assert.ok(!view.seenTokenIds.has('Distant'));
  assert.ok(view.hidesToken(board.tokens[2]));
  assert.ok(view.darknessSight.some((zone) => pointInPolygon(at(27, 6.5), zone)));
  assert.ok(!view.darknessSight.some((zone) => pointInPolygon(at(27.5, 6.5), zone)));
  assert.equal(recipePerceptionAt(at(27, 6.5), lightingMaskRecipe(view.scene)).level, 'bright');
  assert.equal(recipePerceptionAt(at(27.5, 6.5), lightingMaskRecipe(view.scene)).level, 'dark');
  assert.equal(sight({ ...board, tokens: [...board.tokens] }).scene, view.scene);
});

test('clear sight clears the darkvision grayscale mask past magical darkness', () => {
  const board = fixture('darkness', { devilsSight: true });
  board.lighting.ambient = 'dark';
  board.tokens.push(token('Kara', 14.5, { visionEnabled: true, darkvisionFeet: 60 }));
  const { scene } = sight(board);
  const point = at(16, 6.5);
  assert.equal(partyPerceptionAt(point, scene).level, 'bright');
  assert.equal(evaluateMaskOps(lightingMaskRecipe(scene).gray, point), false);
});

test('Truesight range, shared TV and explicit player TV', () => {
  const board = fixture('darkness', { darkvisionFeet: 60 });
  board.tokens.push(token('Kara', 5.5, { visionEnabled: true, controlledBy: 'Jo', truesightFeet: 15 }));
  assert.ok(sight(board).sight.get('Gob').grayscale);
  assert.ok(sight(board, 'Sam').seenTokenIds.has('Gob'), 'shared vision ignores the player');
  board.lighting.partyVision = 'per-player';
  assert.ok(sight(board).seenTokenIds.has('Gob'), 'the unnamed TV combines the party');
  assert.ok(!sight(board, 'Sam').seenTokenIds.has('Gob'));
  assert.ok(sight(board, 'Jo').seenTokenIds.has('Gob'));
  board.tokens[2].truesightFeet = 10;
  assert.ok(!sight(board).seenTokenIds.has('Gob'));
});

test('darkvision cannot reveal Darkness or Hunger of Hadar, and Devil’s Sight reveals both', () => {
  for (const id of ['darkness', 'hunger-of-hadar']) {
    const board = fixture(id, { darkvisionFeet: 60 });
    assert.ok(!sight(board).seenTokenIds.has('Gob'));
    board.tokens[0].devilsSight = true;
    assert.ok(sight(board).sight.get('Gob').grayscale);
    board.tokens[0].x = 7;
    assert.equal(recipePerceptionAt(at(12.5, 6.5), lightingMaskRecipe(sight(board).scene)).level, 'bright');
  }
});

test('Fog Cloud keeps its surface, with creature-only Blindsight and anonymous Tremorsense', () => {
  const board = fixture('fog-cloud', { devilsSight: true, truesightFeet: 120 });
  assert.ok(!sight(board).seenTokenIds.has('Gob'));
  board.tokens[0].blindsightFeet = 30;
  const withBlind = sight(board);
  assert.ok(withBlind.sight.get('Gob').grayscale);
  assert.equal(withBlind.darknessZones.length, 0);
  assert.equal(recipePerceptionAt(at(8.5, 6.5), lightingMaskRecipe(withBlind.scene)).level, 'dark');
  board.tokens[0].blindsightFeet = 0;
  board.tokens[0].tremorsenseFeet = 30;
  assert.ok(sight(board).sight.get('Gob').sensed);
  board.tokens[0].tremorsenseFeet = 25;
  assert.ok(!sight(board).seenTokenIds.has('Gob'));
});

test('native walls, doors and opaque spell walls block the special senses', () => {
  for (const spellId of ['darkness', 'fog-cloud']) {
    const board = fixture(spellId, { blindsightFeet: 60, truesightFeet: 60, devilsSight: true });
    board.lighting.walls = [wall(5, 0, 5, 14)];
    assert.ok(!sight(board).seenTokenIds.has('Gob'));
    board.lighting.walls = [wall(5, 0, 5, 6), wall(5, 7, 5, 14)];
    board.doors = [door(5)];
    assert.ok(!sight(board).seenTokenIds.has('Gob'));
    board.doors = board.doors.map((entry) => ({ ...entry, state: 'open' }));
    assert.ok(sight(board).seenTokenIds.has('Gob'));
    board.lighting.walls = [];
    board.effects.push(effect('wall-of-stone', { x: 5, y: 0, sizeFt: 75, angle: 90 }));
    assert.ok(!sight(board).seenTokenIds.has('Gob'));
  }
});

test('Tiny Hut gives total cover from outside and lets the caster sense out from inside', () => {
  const board = fixture('tiny-hut', { blindsightFeet: 60 });
  assert.ok(!sight(board).seenTokenIds.has('Gob'));
  board.tokens[0].x = 7;
  assert.ok(sight(board).seenTokenIds.has('Gob'));
});

test('spell Darkness and point Darkness clip at the closed door and extend through it when open', () => {
  for (const pointSource of [false, true]) {
    const board = fixture();
    board.effects[0].x = 4.5;
    if (pointSource) {
      board.effects = [];
      board.lighting.lights.push({ id: 'point-darkness', kind: 'darkness', x: 4.5, y: 6.5, radiusFeet: 15 });
    }
    board.lighting.walls = [wall(6, 0, 6, 6), wall(6, 7, 6, 14), wall(6, 7, 10, 7)];
    board.doors = [door()];
    assert.equal(illuminationAt(at(6.5, 6.5), sight(board).scene), 'bright');
    board.doors = board.doors.map((entry) => ({ ...entry, state: 'open' }));
    assert.equal(illuminationAt(at(6.5, 6.5), sight(board).scene), 'magical-darkness');
    assert.equal(illuminationAt(at(6.5, 7.5), sight(board).scene), 'bright');
  }
});

test('a closed door inside Darkness is dark unless the near face is revealed', () => {
  const board = fixture();
  board.effects[0].x = 6;
  board.doors = [door(7)];
  assert.equal(doorPerception(board.doors[0], sight(board).scene, tile).level, 'dark');
  assert.ok(doorHiddenByDarkness(board.doors[0], sight(board).scene, tile));
  board.tokens.push(token('Far side', 9.5, { visionEnabled: true }));
  assert.ok(doorHiddenByDarkness(board.doors[0], sight(board).scene, tile));
  board.tokens[0].devilsSight = true;
  assert.equal(doorPerception(board.doors[0], sight(board).scene, tile).level, 'bright');
  assert.ok(!doorHiddenByDarkness(board.doors[0], sight(board).scene, tile));
});

test('ordinary carried and point lights inside Darkness are suppressed on TV; outside light does not brighten the zone', () => {
  const board = fixture();
  board.tokens[1].lightBrightFeet = 20;
  board.lighting.lights = [
    { id: 'inside', x: 8.5, y: 6.5, brightFeet: 20, radiusFeet: 40 },
    { id: 'outside', x: 4.5, y: 6.5, brightFeet: 20, radiusFeet: 40 },
    { id: 'edge', x: 11.5, y: 6.5, brightFeet: 10, radiusFeet: 20 },
  ];
  const { scene, baseScene, seenTokenIds } = sight(board);
  assert.deepEqual(scene.tints.map(({ id }) => id), ['source-dim-outside']);
  assert.equal(baseScene.tints.length, 3);
  assert.equal(scene.brightLights.some(({ id }) => id === 'token-bright-Gob'), false);
  assert.equal(baseScene.brightLights.some(({ id }) => id === 'token-bright-Gob'), true);
  assert.equal(illuminationAt(at(6, 6.5), scene), 'magical-darkness');
  assert.ok(!seenTokenIds.has('Gob'));
  assert.equal(resolveBoardSpellDispels(board).size, 0);
});

test('lighting-off invisible non-party attachments stay private and lighting-on senses can admit them', () => {
  for (const [id, variant] of [['darkness', 'alt'], ['tiny-hut'], ['spirit-guardians']]) {
    const board = fixture();
    const caster = board.tokens[1];
    caster.invisible = true;
    board.effects = [effect(id, { casterId: caster.id, visibleToPlayers: true, variant })];
    const visible = (ids) => spellVisibleToTvAudience(board.effects[0], spellById(id), board, ids);
    board.lighting.enabled = false;
    assert.equal(visible(), false);
    assert.equal(sight(board).occluderIds.size, 0);
    board.lighting.enabled = true;
    assert.equal(visible(sight(board).seenTokenIds), false);
    board.tokens[0].tremorsenseFeet = 45;
    if (id === 'spirit-guardians') assert.equal(visible(sight(board).seenTokenIds), true);
    if (id !== 'spirit-guardians') assert.ok(sight(board).admittedCasters.has(caster.id));
    caster.visionEnabled = true;
    assert.equal(visible(), true);
  }
});

test('lighting-off TV still admits a visible non-party caster’s attached Darkness', () => {
  const board = fixture();
  board.lighting.enabled = false;
  board.effects = [effect('darkness', { casterId: 'Gob', variant: 'alt' })];
  const view = sight(board);
  assert.ok(view.occluderIds.has('darkness'));
  assert.ok(spellVisibleToTvAudience(board.effects[0], spellById('darkness'), board, view.admittedCasters));
});

test('Darkness dispels overlapping Light and Continual Flame, including dim-only spell overlap', () => {
  const board = fixture();
  board.lighting.lights = [{ id: 'light', name: 'Light', x: 2, y: 6.5, spellLevel: 0, brightFeet: 5, radiusFeet: 20 }];
  board.tokens[1] = token('Gob', 8.5, { lightBrightFeet: 20, lightSpellLevel: 2, lightPreset: 'continual-flame' });
  const result = applyBoardSpellDispels(board);
  assert.equal(result.board.effects[0], board.effects[0]);
  assert.equal(result.board.lighting.lights.length, 0);
  assert.equal(result.board.tokens[1].lightBrightFeet, 0);
  assert.equal(result.notices[0].title, 'Darkness dispelled Continual Flame');
  assert.equal(result.notices[1].title, 'Darkness dispelled Light');
  assert.equal(board.lighting.lights.length, 1);
});

test('a spell can shed light beyond its painted effect and be dispelled there', () => {
  const board = fixture();
  board.effects.push(effect('flaming-sphere', { x: 2.5 }));
  const result = applyBoardSpellDispels(board);
  assert.equal(result.board.effects[1].roundsLeft, 0);
  assert.equal(result.notices[0].title, 'Darkness dispelled Flaming Sphere');
});

test('Daylight and a new Sunburst end the weaker effect in the current round', () => {
  for (const id of ['daylight', 'sunburst']) {
    const board = fixture('hunger-of-hadar');
    board.round = 4;
    const cast = { ...board, effects: [...board.effects, effect(id)] };
    const result = applyBoardSpellDispels(cast, board);
    assert.equal(result.board.effects[0].roundsLeft, 0);
    assert.equal(result.board.effects[0].endedRound, 4);
    assert.equal(sight(result.board).occluderIds.size, 0);
    assert.deepEqual(result.notices.map(({ title }) => title), [`${spellById(id).name} dispelled Hunger of Hadar`]);
    if (id === 'sunburst') assert.equal(resolveBoardSpellDispels(cast, cast).size, 0);
  }
});

test('dispels require actual wall-clipped overlap, and Daylight needs a known spell identity', () => {
  const board = fixture();
  board.effects[0].x = 3;
  board.effects.push(effect('daylight', { x: 10 }));
  board.lighting.walls = [wall(6, 0, 6, 14)];
  assert.equal(resolveBoardSpellDispels(board).size, 0);
  board.lighting.walls = [];
  assert.equal(resolveBoardSpellDispels(board).get('effect:darkness').spellId, 'daylight');
  board.effects.pop();
  board.lighting.lights.push({ id: 'point', x: 10, y: 6.5, brightFeet: 60, radiusFeet: 120, spellLevel: 3 });
  assert.equal(resolveBoardSpellDispels(board).size, 0);
  board.lighting.lights[0].preset = 'daylight';
  assert.equal(resolveBoardSpellDispels(board).get('effect:darkness').spellId, 'daylight');
});

test('the existing persisted vision fields retain the inspector presets and numeric ranges', () => {
  const saved = migrateTokenLighting({ lightingRules: '5e', devilsSight: true, truesightFeet: 35, blindsightFeet: 20 });
  assert.equal(saved.devilsSight, true);
  assert.equal(saved.truesightFeet, 35);
  assert.equal(saved.blindsightFeet, 20);
});

test('a saved overlap does not dispel on an unrelated edit, but moving away and back does', () => {
  const saved = fixture();
  saved.effects.push(effect('daylight'));
  const unrelated = { ...saved, name: 'Renamed board' };
  assert.deepEqual(applyBoardSpellDispels(unrelated, saved), { board: unrelated, notices: [] });
  const separated = { ...saved, effects: [saved.effects[0], { ...saved.effects[1], x: 60 }] };
  const result = applyBoardSpellDispels(saved, separated);
  assert.equal(result.board.effects[0].roundsLeft, 0);
  assert.equal(result.notices[0].title, 'Daylight dispelled Darkness');
});

test('point and carried dispel notices follow the target across undo and redo', () => {
  const before = fixture();
  before.lighting.lights = [{ id: 'light:point', name: 'Light', x: 8, y: 6.5, spellLevel: 0, brightFeet: 5, radiusFeet: 20 }];
  before.tokens[1] = token('Gob', 8.5, { lightBrightFeet: 20, lightSpellLevel: 2, lightPreset: 'continual-flame' });
  const unrelated = { ...before, name: 'Unrelated edit' };
  assert.deepEqual(applyBoardSpellDispels(unrelated, before), { board: unrelated, notices: [] });

  const { board: after, notices } = applyBoardSpellDispels(before, { ...before, effects: [] });
  assert.deepEqual(notices.map(({ key }) => key).sort(), ['light:light:point', 'token:Gob']);
  for (const { key } of notices) {
    for (const [board, visible] of [[after, true], [before, false], [after, true]]) {
      assert.equal(isSpellDispelNoticeActive(board, key), visible, key);
    }
  }
});
