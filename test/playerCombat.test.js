import assert from 'node:assert/strict';
import test from 'node:test';
import { playerCombat } from '../src/lib/playerCombat.js';

const tokens = Array.from({ length: 17 }, (_, i) => ({ id: String(i), label: 'Goblin ' + i }));
const combat = { active: true, showOnTv: true, turn: 8, order: tokens.map(({ id }) => ({ tokenId: id })) };

test('window counts eligible portraits on each side and stays full near either end', () => {
  for (const [turn, before, after] of [[0, 0, 7], [8, 3, 4], [16, 7, 0]]) {
    const { strip } = playerCombat({ ...combat, turn }, tokens, new Map());
    assert.equal(strip.before, before);
    assert.equal(strip.after, after);
    assert.deepEqual(strip.items.map(({ id }) => id), tokens.slice(before, before + 10).map(({ id }) => id));
    assert.equal(strip.items.find(({ active }) => active).id, String(turn));
  }
});

test('unseen, sensed, invisible and tracker-only turns have no gap, count or highlight', () => {
  const sight = new Map([['2', { sensed: true }]]);
  const visible = [{ ...tokens[1], invisible: true }, tokens[2], { ...tokens[3], dead: true }, tokens[4]];
  const order = [{ tokenId: '0' }, {}, { tokenId: '1' }, { tokenId: '2' }, { tokenId: '4', skip: true }, { tokenId: '3' }];
  for (const turn of [0, 1, 2, 3]) {
    const { marks, strip } = playerCombat({ ...combat, order, turn }, visible, sight);
    assert.deepEqual([...marks.keys()], ['3', '4']);
    assert.deepEqual(strip.items.map(({ id }) => id), ['4', '3']);
    assert.equal(strip.items[1].health, 'dead');
    assert.equal(strip.before + strip.after, 0);
    assert.ok(strip.items.every(({ active }) => !active));
  }
});

test('marks expose coarse health and optional badges independently of the strip', () => {
  const caster = { ...tokens[8], hp: { cur: 37, max: 95 }, exhaustion: 4, conditions: ['prone', 'stunned', 'poisoned'] };
  const effects = [{ spellId: 'fog-cloud', casterId: caster.id, concentration: true }];
  for (const options of [{ active: false }, { showOnTv: false }]) {
    const { strip, marks } = playerCombat({ ...combat, ...options }, [caster], new Map(), effects);
    assert.equal(strip, null);
    const mark = marks.get(caster.id);
    assert.equal(mark.active, options.active !== false);
    assert.equal(mark.name, 'Goblin 8, Bloodied');
    assert.doesNotMatch(JSON.stringify(mark), /37|95/);
    assert.equal(mark.concentrating, true);
    assert.deepEqual(mark.conditions, ['exhaustion', 'prone', 'stunned']);
    assert.equal(mark.exhaustion, 4);
    assert.equal(mark.more, 1);
  }
  const { marks } = playerCombat(combat, [{ ...caster, showStatusOnTv: false }], new Map(), effects);
  const mark = marks.get(caster.id);
  assert.equal(mark.health, 'bloodied');
  assert.equal(mark.concentrating, false);
  assert.deepEqual(mark.conditions, []);
  assert.equal(mark.more, 0);
  assert.ok(!mark.exhaustion);
});

test('TV concentration badges respect spell visibility and its default', () => {
  const caster = tokens[8];
  for (const [spellId, visibleToPlayers, expected] of [
    ['fog-cloud', false, false],
    ['fog-cloud', true, true],
    ['fog-cloud', undefined, true],
    ['detect-magic', undefined, false],
    ['detect-magic', true, true],
  ]) {
    const effect = { spellId, casterId: caster.id, concentration: true, visibleToPlayers };
    const { marks } = playerCombat(combat, [caster], new Map(), [effect]);
    assert.equal(marks.get(caster.id).concentrating, expected, `${spellId} visibility ${visibleToPlayers}`);
  }
});
