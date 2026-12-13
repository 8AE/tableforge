import assert from 'node:assert/strict';
import test from 'node:test';
import { makeBoard, migrateState, normalizeBoard, normalizeBoardToken } from '../src/lib/board.js';
import {
  activeConcentration, adjustHp, canRollFoe, manualDeath, parseHpAdjust, toggleCondition, withBestiaryHp,
  addCombatants, applyDamage, applyHealing, concentratingSpells, concentrationDc, endCombat,
  healthState, isConcentrating, nextTurn, normalizeCombat, normalizeTokenCombat, parseHpValue,
  previousTurn, removeCombatant, rollInitiative, setInitiative, setTempHp, showStatusOnTv,
  moveCombatant, parseInitiativeEntry, sortCombatOrder, sortOrder, startCombat, tokenSide, turnAvailability,
} from '../src/lib/combat.js';
import { fiveEToolsMonsterResult, monsterResultToLibraryToken } from '../src/lib/fiveEToolsMonsters.js';
import { advanceSpellRound, editSpellEffect, previousSpellRound } from '../src/lib/spellInspector.js';

const hero = { id: 'hero', hp: { cur: 6, max: 10, temp: 3 }, conditions: ['prone'] };
const down = { id: 'down', hp: { cur: 0, max: 10, temp: 0 } };
const foe = { ...down, id: 'foe', layer: 'dm' };
const spell = { id: 'cloud', spellId: 'fog-cloud', casterId: 'hero', concentration: true, roundsLeft: 1, x: 2, y: 3 };

function encounter(tokens = [hero, foe, down]) {
  return addCombatants({ tokens, round: 4, effects: [spell] }, tokens.map(({ id }) => id));
}

test('legacy and multi-board projects default combat without writing token defaults', () => {
  const tokens = makeBoard().tokens.map(normalizeBoardToken);
  for (const state of [{ board: { id: 'old' }, tokens }, { boards: [{ id: 'old', tokens }] }]) {
    const [board] = migrateState(state).boards;
    assert.deepEqual(board.combat, { active: false, turn: 0, order: [], showOnTv: true });
    assert.deepEqual(board.tokens, tokens);
    for (const token of board.tokens) {
      for (const key of ['hp', 'side', 'conditions', 'dead', 'exhaustion', 'showStatusOnTv']) {
        assert.equal(Object.hasOwn(token, key), false);
      }
      assert.equal(showStatusOnTv(token), true);
    }
  }
});

test('legacy migration cleans combat fields and leaves invisibility independent', () => {
  const token = { id: 'a', invisible: false, conditions: ['prone', 'invisible', 'prone', 'unknown', 'blinded'],
    hp: { cur: 20, max: 8.9, temp: -4 }, exhaustion: 9, side: 'npc', dead: 'yes', showStatusOnTv: false };
  const [board] = migrateState({ board: { combat: { order: [{ tokenId: 'a' }] } }, tokens: [token] }).boards;
  assert.equal(board.combat.order[0].tokenId, 'a');
  const [saved] = board.tokens;
  assert.deepEqual(saved.conditions, ['blinded', 'prone']);
  assert.equal(saved.invisible, false);
  assert.deepEqual(saved.hp, { cur: 8, max: 8, temp: 0 });
  assert.equal(saved.exhaustion, 6);
  assert.equal(showStatusOnTv(saved), false);
  assert.equal(saved.side, undefined);
  assert.equal(saved.dead, undefined);
  assert.deepEqual(normalizeTokenCombat({ hp: { max: 0 }, conditions: 'prone', exhaustion: -5 }), { exhaustion: 0 });
  assert.deepEqual(normalizeTokenCombat({ hp: { max: 12, cur: -5 } }).hp, { max: 12, cur: 0, temp: 0 });
});

test('HP changes are immutable, consume temp first and cap healing', () => {
  assert.deepEqual(applyDamage(hero, 2).hp, { cur: 6, max: 10, temp: 1 });
  assert.deepEqual(applyDamage(hero, 5).hp, { cur: 4, max: 10, temp: 0 });
  assert.equal(applyDamage(hero, 50).hp.cur, 0);
  assert.deepEqual(applyHealing(hero, 10).hp, { cur: 10, max: 10, temp: 3 });
  assert.equal(setTempHp(hero, 1).hp.temp, 1);
  assert.deepEqual(hero.hp, { cur: 6, max: 10, temp: 3 });
  const untracked = { id: 'x' };
  for (const edit of [applyDamage, applyHealing, setTempHp]) assert.equal(edit(untracked, 5), untracked);
});

test('health thresholds, manual death and side overrides', () => {
  assert.equal(healthState({ dead: true }), 'dead');
  assert.equal(healthState(hero), 'healthy');
  assert.equal(healthState(applyDamage(hero, 4)), 'bloodied');
  assert.equal(healthState({ ...hero, dead: true }), 'dead');
  assert.equal(healthState(down), 'downed');
  assert.equal(healthState(foe), 'dead');
  assert.equal(healthState({ ...foe, side: 'party' }), 'downed');
  assert.equal(tokenSide({ meta: { importKey: '5etools-MM-Guard' } }), 'foe');
});

test('positive bestiary HP values include averages and dice annotations', () => {
  for (const value of [45, '45', '45 (6d8+18)', '45 (6d8 + 18)']) assert.equal(parseHpValue(value), 45);
  for (const value of [0, -4, '—', '', '6d8', '2 per level', null]) assert.equal(parseHpValue(value), null);
  for (const [hp, expected] of [[{ average: 11 }, 11], [{ special: '—' }, null]]) {
    const result = fiveEToolsMonsterResult({ name: 'Guard', source: 'MM', hp });
    assert.equal(parseHpValue(monsterResultToLibraryToken(result).meta.hp), expected);
  }
});

test('only linked, ongoing non-instant effects concentrate', () => {
  const board = { effects: [spell, ...[
    { spellId: 'fireball', pinned: true }, { casterId: undefined }, { casterId: 'other' },
    { concentration: false }, { roundsLeft: 0 }, { roundsLeft: 0, endedRound: 2 },
  ].map((fields) => ({ ...spell, ...fields }))] };
  assert.deepEqual(board.effects.filter(activeConcentration), [spell, { ...spell, casterId: 'other' }]);
  assert.deepEqual(concentratingSpells(board, 'hero'), [spell]);
  assert.equal(isConcentrating(board, undefined), false);
  assert.equal(isConcentrating(board, 'hero'), true);
  assert.equal(concentrationDc(5), 10);
  assert.equal(concentrationDc(25), 12);
});

test('initiative is stable for ties, with unrolled entries last', () => {
  assert.equal(rollInitiative(-1, () => 0), 0);
  assert.equal(rollInitiative(2, () => 0.999), 22);
  let board = addCombatants(encounter([...encounter().tokens, { id: 'extra' }]), ['hero', 'missing']);
  for (const [id, value] of [['hero', -1], ['foe', 15], ['down', 15]]) board = setInitiative(board, id, value);
  assert.deepEqual(sortOrder(board.combat.order).map(({ tokenId }) => tokenId), ['foe', 'down', 'hero', 'extra']);
  assert.equal(board.combat.order[0].tokenId, 'hero');
});

test('turns skip dead foes, retain downed party and wrap through the shared round controls', () => {
  const first = startCombat(encounter());
  assert.equal(first.round, 4);
  const last = nextTurn(first);
  assert.equal(last.combat.turn, 2);
  assert.equal(last.round, 4);
  assert.deepEqual(previousTurn(last), first);
  const wrapped = nextTurn(last);
  assert.equal(wrapped.round, 5);
  assert.equal(wrapped.combat.turn, 0);
  assert.deepEqual(wrapped.effects, [{ ...spell, roundsLeft: 0, endedRound: 5 }]);
  assert.deepEqual(wrapped.effects, advanceSpellRound(last).effects);
  assert.equal(isConcentrating(wrapped, 'hero'), false);
  assert.deepEqual(previousTurn(wrapped).effects, previousSpellRound(wrapped).effects);
  assert.deepEqual(previousTurn(wrapped), last);
  assert.deepEqual(endCombat(first), encounter());
});

test('round one, inactive, empty and all-dead orders stay put', () => {
  const first = startCombat({ ...encounter([foe, hero]), round: 1 });
  assert.equal(first.combat.turn, 1);
  assert.equal(previousTurn(first), first);
  assert.equal(nextTurn(first).round, 2);
  for (const board of [encounter(), startCombat(encounter([])), startCombat(encounter([foe, { id: 'x', dead: true }]))]) {
    assert.equal(nextTurn(board), board);
    assert.equal(previousTurn(board), board);
  }
});

test('pruning uses original positions, accepts turnIndex, clamps and wraps without ticking spells', () => {
  const tokens = [hero, down];
  const order = ['missing', 'hero', 'hero', null, 'down'].map((tokenId) => ({ tokenId, initiative: Infinity }));
  const combat = normalizeCombat({ order, active: true, turnIndex: 2, showOnTv: false }, tokens);
  assert.deepEqual(combat, { active: true, turn: 1, showOnTv: false,
    order: [{ tokenId: 'hero', initiative: null }, { tokenId: 'down', initiative: null }] });
  assert.equal(normalizeCombat({ order, turn: 99 }, tokens).turn, 1);
  assert.equal(normalizeCombat({ order, turn: 1 }, tokens).turn, 0);
  const board = startCombat(encounter([hero, down, { id: 'last' }]));
  const middle = nextTurn(board);
  const deleted = normalizeBoard({ ...middle, tokens: [hero, { id: 'last' }] });
  assert.equal(deleted.combat.order[deleted.combat.turn].tokenId, 'last');
  assert.equal(deleted.round, 4);
  assert.equal(removeCombatant(middle, 'hero').combat.turn, 0);
  const wrapped = removeCombatant(nextTurn(middle), 'last');
  assert.equal(wrapped.combat.turn, 0);
  assert.equal(wrapped.round, 4);
  assert.deepEqual(wrapped.effects, [spell]);
  assert.equal(wrapped.tokens.length, 3);
});

test('initiative fields distinguish a score from a signed modifier and reject invalid input', () => {
  const rng = () => 0.5;
  for (const [input, expected] of [['14', 14], ['+3', 14], ['-1', 10], ['', 11], ['abc', null], ['1.5', null]]) {
    assert.equal(parseInitiativeEntry(input, rng), expected);
  }
  assert.equal(rollInitiative('2', rng), 13);
  for (const invalid of [NaN, Infinity, -Infinity, 'bad']) assert.equal(rollInitiative(invalid, rng), 11);
});

test('non-finite damage uses the minimum DC and spell duration determines concentration', () => {
  for (const invalid of [NaN, Infinity, -Infinity, undefined]) assert.equal(concentrationDc(invalid), 10);
  const ongoing = { ...spell, endedRound: 3 };
  assert.deepEqual(concentratingSpells({ effects: [ongoing, { ...spell, roundsLeft: 0 }] }, 'hero'), [ongoing]);
});

test('sorting and manual moves keep the active token and the relative order of ties', () => {
  const first = startCombat(encounter([hero, down, foe, { id: 'last' }]));
  const scored = setInitiative(setInitiative(first, 'down', 14), 'foe', 14);
  const sorted = sortCombatOrder(scored);
  assert.deepEqual(sorted.combat.order.map(({ tokenId }) => tokenId), ['down', 'foe', 'hero', 'last']);
  assert.equal(sorted.combat.turn, 2);
  assert.equal(scored.combat.turn, 0);
  const moved = moveCombatant(sorted, 0, 3);
  assert.equal(moved.combat.turn, 1);
  assert.equal(moved.combat.order[1].tokenId, 'hero');
  assert.equal(moved.round, first.round);
});

test('skip is optional, survives normalization and score changes, and works in both directions', () => {
  const board = encounter([hero, down, { id: 'last' }]);
  board.combat.order[1].skip = true;
  board.combat.order[2].skip = 'false';
  const ready = normalizeBoard(setInitiative(board, 'down', 7));
  assert.deepEqual(ready.combat.order[1], { tokenId: 'down', initiative: 7, skip: true });
  assert.equal(Object.hasOwn(ready.combat.order[2], 'skip'), false);
  const first = startCombat(ready);
  const last = nextTurn(first);
  assert.equal(last.combat.turn, 2);
  assert.equal(previousTurn(last).combat.turn, 0);
  assert.equal(nextTurn(last).round, first.round + 1);
  first.combat.order[0].skip = true;
  assert.equal(startCombat(first).combat.turn, 2);
  first.combat.order[2].skip = true;
  assert.equal(nextTurn(first), first);
});

test('removing the active token hands off past dead and skipped rows without a round tick', () => {
  const board = startCombat(encounter([hero, foe, down, { id: 'last' }]));
  board.combat.order[2].skip = true;
  for (const result of [removeCombatant(board, 'hero'), normalizeBoard({ ...board, tokens: board.tokens.slice(1) })]) {
    assert.equal(result.combat.order[result.combat.turn].tokenId, 'last');
    assert.equal(result.round, board.round);
    assert.equal(result.effects[0].roundsLeft, 1);
  }
  const wrapped = startCombat(encounter([foe, down, hero, { id: 'last' }]));
  wrapped.combat.turn = 3;
  wrapped.combat.order[1].skip = true;
  const result = removeCombatant(wrapped, 'last');
  assert.equal(result.combat.turn, 2);
  assert.equal(result.round, board.round);
});

test('turn stepping handles absent combat and malformed turns without spurious wraps', () => {
  const empty = {};
  assert.equal(nextTurn(empty), empty);
  assert.equal(previousTurn(empty), empty);
  const first = startCombat(encounter());
  for (const turn of [undefined, -4, NaN, 999]) {
    const result = nextTurn({ ...first, combat: { ...first.combat, turn } });
    assert.equal(result.round, first.round);
    assert.equal(result.effects[0].roundsLeft, 1);
    assert.ok(result.combat.order[result.combat.turn]);
  }
});

test('turn controls reflect eligible rows before the current turn and across rounds', () => {
  const first = startCombat({ ...encounter([foe, hero, down]), round: 1 });
  assert.deepEqual(turnAvailability(first), { canAdvance: true, canGoBack: false });
  const second = nextTurn(first);
  assert.equal(turnAvailability(second).canGoBack, true);
  assert.equal(turnAvailability(nextTurn(second)).canGoBack, true);
  second.combat.order[1].skip = true;
  assert.equal(turnAvailability(second).canGoBack, false);
  second.combat.order[2].skip = true;
  assert.deepEqual(turnAvailability(second), { canAdvance: false, canGoBack: false });
});

test('HP adjustment syntax requires a nonnegative integer after the optional operator', () => {
  for (const [text, kind, amount] of [
    ['-7', 'damage', 7], ['+5', 'heal', 5], ['=20', 'set', 20], ['20', 'set', 20], [' -3 ', 'damage', 3],
  ]) assert.deepEqual(parseHpAdjust(text), { kind, amount });
  for (const text of ['', 'abc', '+', '=-1', '1.2', '2e3', '9007199254740992']) assert.equal(parseHpAdjust(text), null);
});

test('adjustments use total damage for checks and distinguish manual and automatic deaths', () => {
  const hit = (token, text) => adjustHp(token, parseHpAdjust(text));
  const shielded = setTempHp(hero, 27);
  const { patch, damage } = hit(shielded, '-29');
  assert.equal(concentrationDc(damage), 14);
  assert.deepEqual(patch.hp, { cur: 4, max: 10, temp: 0 });
  assert.equal(hit(hero, '=2').damage, 4);
  assert.equal(hit(hero, '=7').damage, 0);
  assert.deepEqual(hit(hero, '+50').patch.hp, { cur: 10, max: 10, temp: 3 });
  for (const text of ['-10', '=0']) {
    assert.equal(healthState({ ...hero, ...hit(hero, text).patch }), 'downed');
    const enemy = { ...hero, side: 'foe' };
    const fallen = normalizeTokenCombat({ ...enemy, ...hit(enemy, text).patch });
    assert.equal(fallen.dead, true);
    assert.equal(healthState(fallen), 'dead');
    assert.equal(healthState({ ...fallen, ...hit(fallen, '+1').patch }), 'bloodied');
    const manual = { ...enemy, dead: true };
    assert.equal(healthState({ ...manual, ...hit(manual, '+1').patch }), 'dead');
  }
});

test('bestiary prefill respects existing HP and skips non-numeric metadata', () => {
  for (const hp of ['45', '45 (6d10+12)']) {
    assert.deepEqual(withBestiaryHp({ meta: { hp } }).hp, { cur: 45, max: 45, temp: 0 });
    assert.equal(withBestiaryHp({ ...hero, meta: { hp } }).hp, hero.hp);
  }
  for (const hp of ['—', '']) assert.equal(withBestiaryHp({ meta: { hp } }).hp, undefined);
  assert.equal(withBestiaryHp({}).hp, undefined);
});

test('Invisible and condition toggles have separate storage', () => {
  const invisible = { ...hero, ...toggleCondition(hero, 'invisible') };
  assert.equal(invisible.invisible, true);
  assert.deepEqual(invisible.conditions, ['prone']);
  assert.deepEqual(toggleCondition(invisible, 'prone'), { conditions: [] });
  assert.deepEqual(toggleCondition(invisible, 'stunned'), { conditions: ['prone', 'stunned'] });
  assert.deepEqual(toggleCondition(invisible, 'invisible'), { invisible: false });
});

test('roll all foes excludes party, scored, skipped and dead entries', () => {
  const enemy = { ...hero, side: 'foe' };
  assert.equal(canRollFoe({ initiative: null }, enemy), true);
  assert.equal(canRollFoe({ initiative: 0 }, enemy), false);
  assert.equal(canRollFoe({ skip: true }, enemy), false);
  for (const token of [hero, foe, { ...enemy, dead: true }]) assert.equal(canRollFoe({}, token), false);
});

test('missing board tokens leave no available turns', () => {
  const board = { combat: { active: true, order: [{ tokenId: 'unknown' }], turn: 0 } };
  assert.deepEqual(turnAvailability(board), { canAdvance: false, canGoBack: false });
  assert.deepEqual(startCombat(board).combat.order, []);
});

test('ending concentration uses manual spell edits for timed and untimed effects', () => {
  const board = encounter();
  for (const spellId of ['fog-cloud', 'hallow']) {
    const effect = { ...spell, spellId };
    assert.equal(isConcentrating({ effects: [effect] }, hero.id), true);
    const ended = { ...effect, ...editSpellEffect(effect, board, 'roundsLeft', 0) };
    assert.equal(ended.roundsLeft, 0);
    assert.equal(ended.endedRound, undefined);
    assert.equal(isConcentrating({ effects: [ended] }, hero.id), false);
  }
});

test('Mark alive restores a zero-HP foe to one and Mark dead makes death stick through healing', () => {
  const fallen = { ...foe, dead: true, autoDead: true };
  const alive = { ...fallen, ...manualDeath(fallen, false) };
  assert.equal(alive.hp.cur, 1);
  assert.equal(healthState(alive), 'bloodied');
  assert.equal(turnAvailability({ combat: { active: true, turn: 0, order: [{ tokenId: alive.id }] }, tokens: [alive] }).canAdvance, true);
  const manual = { ...fallen, ...manualDeath(fallen, true) };
  assert.equal(manual.autoDead, false);
  assert.equal(healthState({ ...manual, ...adjustHp(manual, { kind: 'heal', amount: 3 }).patch }), 'dead');
  assert.equal(healthState({ ...down, ...manualDeath(down, false) }), 'downed');
  assert.equal(healthState(manualDeath({}, true)), 'dead');
  assert.equal(healthState(manualDeath({}, false)), 'none');
});
