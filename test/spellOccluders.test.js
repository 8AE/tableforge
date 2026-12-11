import assert from 'node:assert/strict';
import test from 'node:test';
import { makeProject, tokenCenter } from '../src/lib/board.js';
import { evaluateMaskOps, lightingMaskRecipe, pointInPolygon } from '../src/lib/lighting5e.js';
import { effectGeometry } from '../src/lib/spellEffects.js';
import { spells, spellById } from '../src/lib/spellLibrary.js';
import { getTvSpellVisibility, spellBlocker } from '../src/lib/spellOccluders.js';
import { spellOccluderKind, spellVisibleToTvAudience } from '../src/lib/spellState.js';

const tile = 42;
const at = (x, y) => ({ x: x * tile, y: y * tile });
const wall = (x, y, endX, endY) => ({ start: { x, y }, end: { x: endX, y: endY }, freeform: true });
const token = (id, x, y, visionEnabled = false, extra) => ({
  id, x: x - 0.5, y: y - 0.5, size: 1, layer: 'player', visible: true, visionEnabled, ...extra,
});
const effect = (spellId, extra) => ({ id: spellId, spellId, x: 8.5, y: 6.5, ...extra });
const boardWith = (effects) => {
  const board = makeProject('TV spell LOS unit fixture').state.boards[0];
  return {
    ...board, columns: 20, rows: 14, tileSize: tile, effects,
    tokens: [token('Kara', 2.5, 6.5, true), token('Orc', 15.5, 6.5)],
    lighting: { ...board.lighting, enabled: true, ambient: 'bright', walls: [] },
  };
};

test('vision blockers use the catalog kind, including alternate wall shapes', () => {
  const blocking = ['magical_darkness', 'heavily_obscured', 'opaque', 'opaque_one_way'];
  for (const spell of spells) {
    assert.equal(spellOccluderKind(spell), blocking.includes(spell.blocks_vision) ? spell.blocks_vision : null, spell.name);
  }
  assert.equal(spellOccluderKind(spellById('web')), null);
  assert.equal(spellOccluderKind(spellById('tiny-hut')), 'opaque_one_way');
  assert.equal(spellOccluderKind(spellById('prismatic-wall')), 'opaque');
});

test('blocker outlines use clipped geometry and cache segments across equivalent updates', () => {
  const fog = effect('fog-cloud');
  const board = boardWith([fog]);
  board.lighting.walls = [wall(10, 0, 10, 14)];
  let geometryCalls = 0;
  const geometryFor = (...args) => {
    geometryCalls++;
    return effectGeometry(...args);
  };
  const blocker = spellBlocker(fog, board, tile, geometryFor);
  assert.ok(blocker.segments.length > 4);
  assert.ok(blocker.segments.every(({ start, end }) => Math.max(start.x, end.x) < 10.0001));
  assert.ok(blocker.contains({ x: 9.95, y: 6.5 }));
  assert.ok(!blocker.contains({ x: 10.05, y: 6.5 }));
  assert.equal(spellBlocker({ ...fog }, { ...board, tokens: [...board.tokens] }, tile, geometryFor), blocker);
  assert.equal(geometryCalls, 1);
  assert.notEqual(spellBlocker({ ...fog, x: 8 }, board, tile, geometryFor), blocker);
  assert.notEqual(spellBlocker(fog, { ...board, lighting: { ...board.lighting, walls: [] } }, tile, geometryFor), blocker);
  assert.equal(geometryCalls, 3);
  const stone = spellBlocker(effect('wall-of-stone', { angle: 90 }), board, tile);
  assert.equal(stone.segments.length, 4);
  assert.ok(stone.segments.some(({ start, end }) => Math.abs(start.y - end.y) >= 19.99));
  assert.ok(!stone.contains({ x: 8.5, y: 7 }));
});

for (const [spellId, patch] of [
  ['fog-cloud', {}], ['wall-of-stone', { x: 8.5, y: 1, angle: 90 }], ['darkness', {}],
]) {
  test(`${spellId} blocks a token and the seen mask until ended or hidden`, () => {
    const spellEffect = effect(spellId, patch);
    const board = boardWith([spellEffect]);
    const initial = getTvSpellVisibility(board, tile);
    const target = at(15.5, 6.5);
    assert.ok(!initial.seenTokenIds.has('Orc'));
    assert.ok(!pointInPolygon(target, initial.scene.viewers[0].los));
    const [viewer] = lightingMaskRecipe(initial.scene).viewers;
    assert.ok(!evaluateMaskOps(viewer.dim, target, viewer.los));
    for (const change of [{ roundsLeft: 0 }, { visibleToPlayers: false }, { y: 12.5 }]) {
      const next = getTvSpellVisibility({ ...board, effects: [{ ...spellEffect, ...change }] }, tile);
      assert.notEqual(next.scene.key, initial.scene.key);
      assert.ok(next.seenTokenIds.has('Orc'));
      assert.ok(pointInPolygon(target, next.scene.viewers[0].los));
    }
  });
}

test('spell blockers change sight without changing light propagation', () => {
  const board = boardWith([effect('darkness')]);
  board.lighting.ambient = 'dark';
  board.lighting.lights = [{ id: 'torch', x: 7.5, y: 6.5, brightFeet: 20, radiusFeet: 40 }];
  const { baseScene, scene } = getTvSpellVisibility(board, tile);
  assert.ok(baseScene.tints.length > 0);
  assert.equal(scene.tints, baseScene.tints);
  assert.equal(scene.brightLights, baseScene.brightLights);
  assert.notEqual(scene.viewers[0].los, baseScene.viewers[0].los);
});

test('a party viewer inside Fog Cloud stays lifted and contributes no vision', () => {
  const board = boardWith([effect('fog-cloud')]);
  board.tokens[0].x = 8;
  const visibility = getTvSpellVisibility(board, tile);
  assert.ok(visibility.partyIds.has('Kara'));
  assert.ok(visibility.seenTokenIds.has('Kara'));
  assert.equal(visibility.scene.viewers[0].los, null);
  assert.ok(!visibility.seenTokenIds.has('Orc'));
});

test('Tiny Hut blocks rays from outside and lets viewers inside see out', () => {
  const board = boardWith([effect('tiny-hut')]);
  const guest = token('Guest', 8.5, 6.5);
  board.tokens.push(guest);
  let visibility = getTvSpellVisibility(board, tile);
  assert.ok(!visibility.seenTokenIds.has('Orc'));
  assert.ok(visibility.hidesToken(guest));
  board.tokens[0] = token('Kara', 8.5, 6.5, true);
  visibility = getTvSpellVisibility(board, tile);
  assert.ok(visibility.seenTokenIds.has('Orc'));
  assert.ok(visibility.seenTokenIds.has('Guest'));
  assert.ok(visibility.openHuts.has('tiny-hut'));
});

test('token centres 0.05 cells inside the drawn Darkness and Fog edges are rejected', () => {
  for (const [spellId, radius] of [['darkness', 3], ['fog-cloud', 4]]) {
    const board = boardWith([effect(spellId)]);
    const nearEdge = 8.5 - radius;
    board.tokens.push(token('Inside', nearEdge + 0.05, 6.5), token('Outside', nearEdge - 0.05, 6.5));
    const visibility = getTvSpellVisibility(board, tile);
    assert.ok(visibility.hidesToken(board.tokens[2]));
    assert.ok(!visibility.seenTokenIds.has('Inside'));
    assert.ok(!visibility.hidesToken(board.tokens[3]));
    assert.ok(visibility.seenTokenIds.has('Outside'));
  }
});

test('the pure caster rule accepts precomputed visibility and preserves party and GM-layer rules', () => {
  const caster = token('Cleric', 8.5, 6.5);
  const guardians = effect('spirit-guardians', { casterId: caster.id, visibleToPlayers: true });
  const spell = spellById(guardians.spellId);
  const board = boardWith([guardians]);
  board.tokens.push(caster);
  const seen = new Set([caster.id]);
  const unseen = new Set();
  assert.equal(spellVisibleToTvAudience(guardians, spell, board, seen), true);
  assert.equal(spellVisibleToTvAudience(guardians, spell, board, unseen), false);
  caster.visionEnabled = true;
  assert.equal(spellVisibleToTvAudience(guardians, spell, board, unseen), true);
  caster.visible = false;
  assert.equal(spellVisibleToTvAudience(guardians, spell, board, seen), false);
  caster.visible = true;
  caster.layer = 'dm';
  assert.equal(spellVisibleToTvAudience(guardians, spell, board, seen), false);
  caster.layer = 'player';
  caster.visionEnabled = false;
  board.effects.push(effect('fog-cloud'));
  const visibility = getTvSpellVisibility(board, tile);
  assert.ok(!spellVisibleToTvAudience(guardians, spell, board, visibility.seenTokenIds));
});

test('eight occluders reuse their geometry within the TV scene budget', (t) => {
  const board = boardWith([]);
  board.lighting.walls = Array.from({ length: 40 }, (_, index) => wall(index % 20, index < 20 ? 1 : 13, index % 20 + 0.8, index < 20 ? 1 : 13));
  board.tokens = Array.from({ length: 6 }, (_, index) => token(`party-${index}`, 1.5, 2.5 + index * 1.6, true));
  const effects = Array.from({ length: 8 }, (_, index) => effect(index % 2 ? 'fog-cloud' : 'darkness', {
    id: `cloud-${index}`, x: 6.5 + (index % 4) * 3, y: index < 4 ? 4.5 : 9.5,
  }));
  const crowded = { ...board, effects };
  // A fresh board ID misses both the lighting scene and spell geometry caches.
  const measureCold = (fixture, id) => {
    const fresh = { ...fixture, id };
    const start = performance.now();
    getTvSpellVisibility(fresh, tile);
    return performance.now() - start;
  };
  const coldBase = measureCold(board, 'occluder-perf-cold-base');
  const coldBlocked = measureCold(crowded, 'occluder-perf-cold-blocked');
  t.diagnostic(`Cold TV scene with 0 vs 8 blockers: ${coldBase.toFixed(3)} vs ${coldBlocked.toFixed(3)} ms`);
  assert.ok(coldBlocked < coldBase + 150, 'Cold blockers add less than 150 ms');

  let geometryCalls = 0;
  const geometryFor = (...args) => {
    geometryCalls++;
    return effectGeometry(...args);
  };
  const prime = effects.map((entry) => spellBlocker(entry, crowded, tile, geometryFor));
  const measure = (fixture) => {
    for (let index = 0; index < 15; index++) getTvSpellVisibility(fixture, tile);
    const start = performance.now();
    for (let index = 0; index < 250; index++) getTvSpellVisibility({ ...fixture }, tile);
    return (performance.now() - start) / 250;
  };
  const base = measure(board);
  const blocked = measure(crowded);
  t.diagnostic(`TV visibility with 0 vs 8 blockers: ${base.toFixed(3)} vs ${blocked.toFixed(3)} ms/call`);
  assert.ok(blocked < 8 && blocked < base * 3 + 0.5);
  assert.equal(geometryCalls, 8);
  effects.forEach((entry, index) => assert.equal(spellBlocker(entry, crowded, tile, geometryFor), prime[index]));
  assert.equal(geometryCalls, 8);
  assert.ok(prime.every((blocker) => !blocker.contains(tokenCenter(board.tokens[0], board))));
});
