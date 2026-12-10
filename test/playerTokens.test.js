import assert from 'node:assert/strict';
import test from 'node:test';
import { tokenInitials, tokenInitialsTone } from '../src/lib/playerTokens.js';

test('player token initials keep Unicode code points intact', () => {
  assert.equal(tokenInitials('🐉 Dragon'), '🐉D');
  assert.equal(tokenInitials('Aa Bb'), 'AB');
  assert.equal(tokenInitials('🐉🐲a'), '🐉🐲');
  assert.equal(tokenInitials('Brom'), 'Br');
  assert.equal(tokenInitials(''), '');
});

test('player token initials use the higher WCAG contrast', () => {
  for (const color of ['#1d3557', '#8b0000', '#2563EB', '#757575', '#000']) {
    assert.equal(tokenInitialsTone(color), 'light', color);
  }
  for (const color of ['#ffffff', '#3ea7ff', '#767676', '#fff', '#zzzzzz', undefined]) {
    assert.equal(tokenInitialsTone(color), 'dark', color);
  }
});
