import assert from 'node:assert/strict';
import test from 'node:test';
import { layoutSpellLabels } from '../src/lib/spellLabelLayout.js';

const label = (id, x = 0, y = 0, width = 32, height = 4) => ({ id, anchor: { x, y }, width, height });

test('labels sort by y, x and id without changing the input order', () => {
  const items = [label('c', 1), label('b'), label('first', 12, -20), label('a')];
  const layout = layoutSpellLabels(items);
  assert.deepEqual(layout.map(({ id }) => id), ['first', 'a', 'b', 'c']);
  assert.deepEqual(layoutSpellLabels([...items].reverse()), layout);
  assert.equal(items[0].id, 'c');
});

test('stacked labels move in 4 px steps and use a leader beyond 8 px', () => {
  const layout = layoutSpellLabels(['a', 'b', 'c', 'd'].map((id) => label(id)));
  assert.deepEqual(layout.map(({ dx, dy, leader }) => [dx, dy, leader]),
    [[0, 0, false], [0, 4, false], [0, 8, false], [0, 12, true]]);
  assert.deepEqual(layout[3], { id: 'd', dx: 0, dy: 12, leader: true, x1: 0, y1: 0, x2: 0, y2: 12 });
});

test('clustered labels alternate sides in width steps when down is blocked', () => {
  const items = ['a', 'b', 'c', 'd', 'e'].map((id) => label(id, 0, 0, 30, 20));
  const layout = layoutSpellLabels(items);
  assert.deepEqual(layout.map(({ dx, dy, leader }) => [dx, dy, leader]),
    [[0, 0, false], [30, 0, true], [-30, 0, true], [60, 0, true], [-60, 0, true]]);
  for (const [i, a] of layout.entries()) {
    for (const b of layout.slice(i + 1)) assert.ok(Math.abs(a.dx - b.dx) >= 30);
  }
});

test('when the bound leaves no free spot, the least-overlapping position wins', () => {
  const layout = layoutSpellLabels([label('a', 0, 0, 200, 40), label('b', 0, 0, 8, 20)]);
  assert.deepEqual(layout[1], { id: 'b', dx: 0, dy: 0, leader: false });
  const shorter = layoutSpellLabels([label('a', 0, 0, 200, 20), label('b', 0, 0, 8, 20)]);
  assert.equal(shorter[1].dy, 12);
});
