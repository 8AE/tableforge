import { initiativeTemplates } from '../src/lib/fiveEToolsMonsters.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBoard, normalizeBoard } from '../src/lib/board.js';
import {
  canRollFoe, healthState, moveCombatant, nextTurn, previousTurn, removeCombatant, setInitiative, startCombat,
} from '../src/lib/combat.js';
import { playerCombat } from '../src/lib/playerCombat.js';
import {
  applyInitiative, importedHp, matchInitiative, MAX_SAVE_BYTES, parseInitiative, placeCombatant,
} from '../src/lib/fiveEToolsInitiative.js';

const fixture = (file) => parseInitiative(readFileSync(new URL('./fixtures/initiative/' + file, import.meta.url), 'utf8'));
const bare = (r, fields = {}) => parseInitiative(JSON.stringify({ r, ...fields }))[0];
const token = (label, id = label) => ({ id, label, layer: 'player', visible: true });

test('DM Screen and legacy tabs, exiled panels, custom names and inverted wounds', () => {
  const [tracker] = fixture('encounter.dm-screen');
  assert.equal(tracker.round, 4);
  assert.deepEqual(tracker.rows.map((row) => row.name), ['PrivateMage', 'Kara', 'SecretOgre', 'SecretScout']);
  assert.equal(tracker.rows[2].baseName, 'Ogre');
  assert.deepEqual(tracker.skipped, ['Drunk']);
  const [legacy, exiled] = fixture('legacy.json');
  assert.deepEqual(legacy.rows.map((row) => row.name), ['Aria', 'Brom']);
  assert.equal(legacy.round, 2);
  assert.equal(legacy.rows[1].ordinal, 1);
  assert.equal(legacy.rows[1].exhausted, true);
  assert.deepEqual(importedHp(legacy.rows[1]), { cur: 12, max: 15, temp: 0 });
  assert.equal(exiled.rows[0].name, 'Kara');
});

test('active slot first, inactive slots and tabs included, prototype slots and player views ignored', () => {
  const panel = (n) => ({ t: 5, s: { r: [{ n }] } });
  const sls = { old: { ps: [panel('Old')] }, current: { ex: [{ t: 5, a: [panel('Tab'), panel('Other')], b: 1 }] },
    ['__proto__']: { ps: [panel('Bad')] }, constructor: { ps: [panel('Bad')] } };
  const trackers = parseInitiative(JSON.stringify({ mv: 1, sla: 'current', sls }));
  assert.deepEqual(trackers.map((tracker) => tracker.rows[0].name), ['Tab', 'Other', 'Old']);
  assert.throws(() => parseInitiative('{'), /Invalid JSON/);
  for (const input of ['null', '{}', '{"ps":[{"t":15,"s":{"r":[]}}]}', '{"__proto__":{"r":[]}}']) {
    assert.throws(() => parseInitiative(input), /No Initiative Tracker found in this file\./);
  }
  assert.throws(() => parseInitiative(' '.repeat(MAX_SAVE_BYTES + 1)), /5 MB/);
});

test('numeric ties sort by name then ordinal, stable for equal keys, blanks last', () => {
  const rows = [{ n: 'Z', i: 8 }, { n: 'A', i: 8, o: '2' }, { n: 'A', i: '8', o: 1 },
    { n: 'B', i: 10 }, { n: 'C', i: '' }, { n: 'A', i: 8, o: 1, s: 'MM' }];
  const sorted = (s, d) => bare(rows, { s, d }).rows.map((row) => row.name + row.ordinal + row.source);
  assert.deepEqual(sorted('NUMBER', 'DESC'), ['B1', 'A1', 'A1MM', 'A2', 'Z1', 'C1']);
  assert.deepEqual(sorted('NUMBER', 'ASC'), ['A1', 'A1MM', 'A2', 'Z1', 'B1', 'C1']);
  assert.deepEqual(sorted('ALPHA', 'DESC'), ['Z1', 'C1', 'B1', 'A1', 'A1MM', 'A2']);
});

test('match once, in board order, including hidden and DM tokens, with ordinal and exact precedence', () => {
  const { rows } = bare([{ n: 'Goblin', o: 2, i: 18 }, { n: 'Goblin', i: 9 }]);
  const one = { ...token(' goblin 1 ', 'a'), layer: 'dm' };
  const two = { ...token('GOBLIN (2)', 'b'), visible: false };
  const plain = token('Goblin');
  assert.deepEqual(matchInitiative(rows, [plain, one, two]), ['b', 'a']);
  assert.deepEqual(matchInitiative(rows, [plain]), [null, 'Goblin']);
  assert.deepEqual(matchInitiative(rows, [plain, two]), ['b', null]);
  assert.deepEqual(matchInitiative(rows, [one, token('Goblin 1', 'c'), two]), ['b', 'a']);
  assert.deepEqual(matchInitiative([rows[1], rows[1]], [one]), ['a', null]);
  assert.deepEqual(matchInitiative(bare([{ n: 'Goblin (1)' }]).rows, [one]), ['a']);
  assert.deepEqual(matchInitiative(bare([{ n: 'Goblin 1' }]).rows, [plain]), ['Goblin']);
});

test('map conditions and HP, preserve temp, higher exhaustion and GM visibility, report skipped conditions', () => {
  const board = makeBoard();
  board.tokens[0].hp = { cur: 2, max: 20, temp: 4 };
  board.tokens[1].visible = false;
  board.tokens[1].exhaustion = 3;
  board.tokens[2].meta = { hp: '45' };
  const c = ['PRONE', 'Invisible', 'Exhausted', 'Drunk', '!!On Fire!!', 'Concentration'].map((n) => ({ n }));
  const tracker = bare([{ n: 'A', h: 7, v: false, c }, { n: 'B', v: true, c }, { n: 'C', v: false, h: 5 }], { wId: true });
  const result = applyInitiative(board, tracker, board.tokens.map(({ id }) => ({ tokenId: id })));
  const [a, b, dm] = result.board.tokens;
  assert.deepEqual(a.hp, { cur: 13, max: 20, temp: 4 });
  assert.deepEqual(a.conditions, ['prone']);
  assert.equal(a.invisible, true);
  assert.equal(a.exhaustion, 1);
  assert.equal(b.exhaustion, 3);
  assert.equal(b.hp, undefined);
  assert.deepEqual([a.visible, b.visible, dm.visible], [false, false, true]);
  assert.equal(dm.hp.cur, 40);
  assert.match(result.summary, /Skipped conditions: Drunk, !!On Fire!!, Concentration\. Exhausted imported as level 1\. Hidden from players: Kara\./);
  assert.equal(board.tokens[0].visible, true);
});

test('replace and merge preserve spells, existing tokens and active flag without a current row', () => {
  const board = makeBoard();
  board.round = 7;
  board.effects = [{ roundsLeft: 5 }];
  board.combat = { active: true, turn: 0, showOnTv: false, order: [{ tokenId: 'hero-2' }, { tokenId: 'hero-1', initiative: 1 }] };
  const tracker = bare([{ n: 'Kara', i: 15 }, { n: 'New', i: 10 }], { n: 2 });
  const plan = [{ tokenId: 'hero-1' }, { id: 'new' }];
  const replace = applyInitiative(board, tracker, plan).board;
  assert.equal(replace.round, 2);
  assert.equal(replace.tokens.length, 4);
  assert.equal(replace.combat.active, true);
  assert.equal(replace.combat.order.length, 2);
  const merge = applyInitiative(board, tracker, plan, 'merge').board;
  assert.equal(merge.round, 7);
  assert.equal(merge.combat.showOnTv, false);
  assert.equal(merge.combat.order.length, 3);
  assert.equal(merge.combat.order[merge.combat.turn].tokenId, 'hero-2');
  assert.equal(merge.combat.order[0].initiative, 15);
  const later = applyInitiative(board, { ...tracker, round: 9 }, plan, 'merge').board;
  assert.equal(later.round, 9);
  for (const result of [replace, merge, later]) assert.equal(result.effects, board.effects);
});

test('tracker-only active row stays private, survives normalization and converts in place', () => {
  const [tracker] = fixture('encounter.dm-screen');
  const plan = [{ id: 'secret', trackerOnly: true }, { tokenId: 'hero-1' }, { id: 'ogre', template: { size: 2, meta: { hp: '59' } } }, { id: 'scout' }];
  const result = applyInitiative(makeBoard(), tracker, plan, 'replace', { x: 2.1, y: 3.1, right: 5 });
  const board = normalizeBoard(result.board);
  assert.equal(board.combat.active, true);
  assert.equal(board.combat.turn, 0);
  assert.deepEqual(board.tokens.slice(-2).map(({ x, y, layer }) => [x, y, layer]), [[3, 4, 'dm'], [3, 6, 'dm']]);
  assert.equal(board.tokens.at(-2).hp.cur, 59);
  const tv = playerCombat(board.combat, [board.tokens[0]], new Map());
  assert.deepEqual(tv.strip.items.map(({ id, active }) => [id, active]), [['hero-1', false]]);
  assert.doesNotMatch(JSON.stringify([tv.strip, ...tv.marks]), /PrivateMage|secret|3721|9353|stunned/);
  const placed = placeCombatant(board, 'secret', { id: 'mage' });
  assert.deepEqual(placed.combat.order[0], { tokenId: 'mage', initiative: 18 });
  assert.equal(placed.combat.combatants, undefined);
  assert.deepEqual(placed.tokens.at(-1).conditions, ['stunned']);
  assert.equal(placed.tokens.at(-1).hp.cur, 3721);
});

test('turns, rolls, skip, reorder and prune across both kinds of entry', () => {
  const tracker = bare([{ n: 'A', s: 'MM', g: 7, h: 0 }, { n: 'B', s: 'MM' }, { n: 'C' }, { n: 'D' }]);
  const board = applyInitiative(makeBoard(), tracker, [
    { id: 'a', trackerOnly: true }, { id: 'b', trackerOnly: true }, { tokenId: 'hero-1' }, { id: 'd', trackerOnly: true },
  ]).board;
  assert.equal(board.combat.active, false);
  board.combat.order[3].skip = true;
  const started = startCombat(board);
  assert.equal(started.combat.turn, 1);
  assert.equal(healthState(started.combat.combatants[0]), 'dead');
  assert.ok(canRollFoe(started.combat.order[1], started.combat.combatants[1]));
  assert.equal(nextTurn(started).combat.turn, 2);
  assert.equal(previousTurn(nextTurn(started)).combat.turn, 1);
  assert.equal(nextTurn(nextTurn(started)).round, 2);
  const moved = moveCombatant(setInitiative(started, 'b', 17), 1, 3);
  assert.equal(moved.combat.turn, 3);
  assert.equal(moved.combat.combatants.find(({ id }) => id === 'b').initiative, 17);
  const removed = removeCombatant(started, 'b');
  assert.equal(removed.combat.order[removed.combat.turn].tokenId, 'hero-1');
  assert.deepEqual(removed.combat.combatants.map(({ id }) => id), ['a', 'd']);
  assert.equal(applyInitiative(started, bare([{ n: 'C' }]), [{ tokenId: 'hero-1' }]).board.combat.combatants, undefined);
});

test('placing a hidden tracker-only monster uses the original name, pending wounds and bestiary art', async (t) => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (proxy) => {
    const url = new URL(proxy, 'https://fixture.test').searchParams.get('url');
    calls.push(url);
    if (url.endsWith('index.json')) return Response.json({ MM: 'mm.json', Other: 'unused.json' });
    return Response.json({ monster: [{ name: 'Ogre', source: 'MM', size: ['L'], hp: { average: 59 }, hasToken: true }] });
  });
  const tracker = bare([{ n: 'Ogre', n_m: 'Chief', h: 10, s: 'MM', v: false, c: [{ n: 'Invisible' }] }], { wId: true });
  const board = applyInitiative(makeBoard(), tracker, [{ id: 'chief', trackerOnly: true }]).board;
  const [chief] = normalizeBoard(board).combat.combatants;
  const [template, duplicate, missing] = await initiativeTemplates([chief, chief, { baseName: 'Ogre', source: 'Unknown' }]);
  assert.equal(calls.length, 2);
  assert.equal(duplicate, template);
  assert.equal(missing, undefined);
  const placed = placeCombatant(board, 'chief', { id: 'placed', template });
  const ogre = placed.tokens.at(-1);
  assert.deepEqual([ogre.label, ogre.size, ogre.layer, ogre.hp.cur, ogre.invisible], ['Chief', 2, 'dm', 49, true]);
  assert.match(ogre.image, /MM\/Ogre.webp$/);
});

test('the bestiary timeout also releases an import if a request ignores abort', async (t) => {
  let timeout;
  t.mock.method(globalThis, 'setTimeout', (callback, ms) => { timeout = { callback, ms }; });
  t.mock.method(globalThis, 'fetch', () => new Promise(() => {}));
  const pending = initiativeTemplates([{ source: 'MM', baseName: 'Ogre' }]);
  assert.equal(timeout.ms, 5000);
  timeout.callback();
  assert.deepEqual(await pending, [undefined]);
});

test('skip nameless rows and count them in the import summary', () => {
  for (const missing of [[{ n: '  ' }], [null, {}, { n: { n: '' } }]]) {
    const tracker = bare([...missing, { n: 'Kara', i: 12 }]);
    assert.deepEqual(tracker.rows.map(({ name }) => name), ['Kara']);
    const { summary } = applyInitiative(makeBoard(), tracker, [{ tokenId: 'hero-1' }]);
    assert.ok(summary.includes(missing.length === 1 ? 'Skipped 1 row with no name.' : 'Skipped 3 rows with no name.'));
  }
});
