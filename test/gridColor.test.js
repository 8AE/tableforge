import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultGridAppearance, legacyDefaultGridColor, normalizeBoard, normalizeGrid } from '../src/lib/board.js';

test('a grid with no colour of its own stays unset so it follows the theme', () => {
  assert.equal(defaultGridAppearance.color, '');
  assert.equal(normalizeGrid({}).color, '');
  assert.equal(normalizeGrid({ color: 'not a colour' }).color, '');
});

test('the old stored default reads as unset, in any case or short form', () => {
  assert.equal(legacyDefaultGridColor, '#f5f3ed');
  for (const color of ['#f5f3ed', '#F5F3ED', ' #f5f3ed ']) assert.equal(normalizeGrid({ color }).color, '', color);
});

test('a colour the user chose is kept and normalised', () => {
  assert.equal(normalizeGrid({ color: '#336699' }).color, '#336699');
  assert.equal(normalizeGrid({ color: '#ABC' }).color, '#aabbcc');
  assert.equal(normalizeGrid(normalizeGrid({ color: '#336699' })).color, '#336699');
});

test('saved boards migrate without losing their other grid settings', () => {
  const board = normalizeBoard({ id: 'b', name: 'Old', columns: 10, rows: 8, grid: { mode: 'square-5ft', color: '#f5f3ed', thickness: 2, visibleToPlayers: false } });
  assert.deepEqual([board.grid.color, board.grid.thickness, board.grid.visibleToPlayers], ['', 2, false]);
  assert.equal(normalizeBoard(board).grid.color, '');
});
