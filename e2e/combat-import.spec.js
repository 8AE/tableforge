import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { normalizeBoard } from '../src/lib/board.js';
import { openGm, seed, token } from './spellHelpers.js';

const fixture = (name) => fileURLToPath(new URL('../test/fixtures/initiative/' + name, import.meta.url));
const button = (page, name) => page.getByRole('button', { name, exact: true });

async function setup(page, request, name, active = false) {
  await page.route('**/api/5etools?**', (route) => {
    const url = new URL(route.request().url()).searchParams.get('url');
    if (url.endsWith('/index.json')) return route.fulfill({ json: { MM: 'bestiary-mm.json' } });
    if (url.endsWith('/bestiary-mm.json')) return route.fulfill({ json: {
      monster: [{ name: 'Ogre', source: 'MM', size: ['L'], hp: { average: 59 }, hasToken: true }],
    } });
    return route.abort();
  });
  await page.route('https://5e.tools/**', (route) => route.fulfill({
    contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
  }));
  const project = await seed(request, name, (board) => {
    board.tokens = [token('Kara', 5, 5), token('SecretScout', 6, 6)];
    if (active) {
      board.round = 5;
      board.combat = { active: true, turn: 0, order: [{ tokenId: 'SecretScout' }, { tokenId: 'Kara', initiative: 2 }] };
    }
    // Persist the same defaults that the GM loads into undo history.
    Object.assign(board, normalizeBoard(board));
  });
  await openGm(page, project);
  await page.keyboard.press('c');
  await button(page, 'Import 5e.tools').click();
  const dialog = page.getByRole('dialog', { name: 'Import from 5e.tools' });
  await expect(button(dialog, 'Close import')).toBeFocused();
  const stored = async () => {
    const { projects } = await (await request.get('/api/projects')).json();
    return projects?.find(({ id }) => id === project.id)?.state?.boards?.[0];
  };
  return { dialog, stored };
}

test('upload a DM Screen, keep a private turn off the TV, place it and undo both edits', async ({ page, request, context }) => {
  const { dialog, stored } = await setup(page, request, 'Import DM Screen');
  await dialog.locator('input[type=file]').setInputFiles(fixture('encounter.dm-screen'));
  await expect(dialog.getByRole('table')).toBeVisible();
  await expect(dialog.getByLabel('Match for Kara')).toHaveValue('token:Kara');
  await expect(dialog.getByLabel('Match for SecretOgre')).toHaveValue('spawn');
  await dialog.getByLabel('Match for PrivateMage').selectOption('only');
  await button(dialog, 'Import 4 combatants').click();
  await expect(page.getByText('Imported 4 combatants (2 matched, 1 spawned, 1 tracker-only). Skipped conditions: Drunk. Hidden from players: SecretScout.')).toBeVisible();
  await expect.poll(async () => (await stored())?.combat?.combatants?.[0]?.name).toBe('PrivateMage');
  const board = await stored();
  expect(board.tokens[1].visible).toBe(false);
  expect(board.tokens[2]).toMatchObject({ label: 'SecretOgre', size: 2, layer: 'dm', hp: { cur: 59 } });
  expect(board.tokens[2].image).toContain('/MM/Ogre.webp');
  const mage = page.getByRole('listitem', { name: 'PrivateMage' });
  await expect(mage).toHaveAttribute('aria-current', 'step');
  await expect(mage).toContainText('3721/9353');
  await expect(mage.getByLabel('stunned')).toBeVisible();

  const tv = await context.newPage();
  await tv.goto('/?view=player');
  await expect(tv.locator('.tv-round')).toHaveText('Round 4');
  await expect(tv.locator('.tv-turn')).toHaveCount(1);
  await expect(tv.locator('.tv-turn[aria-current]')).toHaveCount(0);
  const html = await tv.locator('body').evaluate((body) => body.outerHTML);
  expect(html).not.toMatch(/PrivateMage|SecretOgre|SecretScout|\b3721\b|\b9353\b|stunned/i);
  expect(html).not.toContain(board.combat.combatants[0].id);
  await tv.close();

  await button(page, 'Actions for PrivateMage').click();
  await page.getByRole('menuitem', { name: 'Place on board' }).click();
  await expect.poll(async () => (await stored())?.tokens?.[3]?.label).toBe('PrivateMage');
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await stored())?.combat?.combatants?.[0]?.name).toBe('PrivateMage');
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await stored())?.combat?.order?.length).toBe(0);
  const before = await stored();
  expect(before.tokens).toHaveLength(2);
  expect(before.tokens[1].visible).toBe(true);
  expect(before.tokens[0].hp).toBeUndefined();
  expect(before.round).toBe(1);
});

test('legacy JSON picker, manual match and confirmation before replacing active combat', async ({ page, request }) => {
  const { dialog, stored } = await setup(page, request, 'Import legacy', true);
  await dialog.locator('input[type=file]').setInputFiles(fixture('legacy.json'));
  await expect(dialog.getByRole('radio')).toHaveCount(2);
  await dialog.getByRole('radio', { name: /1 creature: Kara/ }).check();
  await button(dialog, 'Preview').click();
  await expect(dialog.getByLabel('Match for Kara')).toHaveValue('token:Kara');
  await button(dialog, 'Back').click();
  await dialog.getByRole('radio', { name: /2 creatures: Aria, Brom/ }).check();
  await button(dialog, 'Preview').click();
  await expect(dialog.getByText('12/15')).toBeVisible();
  await dialog.getByLabel('Match for Brom').selectOption('token:Kara');
  await expect(button(dialog, 'Replace combat')).toHaveClass(/btn-danger-solid/);
  expect((await stored()).round).toBe(5);
  await button(dialog, 'Replace combat').click();
  await expect.poll(async () => (await stored())?.round).toBe(2);
  const after = await stored();
  expect(after.combat.active).toBe(true);
  expect(after.combat.order.map(({ tokenId }) => tokenId)).toEqual([after.tokens[2].id, 'Kara']);
  expect(after.tokens[0]).toMatchObject({ hp: { cur: 12, max: 15 }, exhaustion: 1 });
});

test('paste errors leave the encounter intact, then merge a bare tracker and undo once', async ({ page, request }) => {
  const { dialog, stored } = await setup(page, request, 'Paste tracker', true);
  const before = await stored();
  await button(dialog, 'Paste JSON').click();
  const paste = async (text) => {
    await dialog.getByRole('textbox').fill(text);
    await button(dialog, 'Preview').click();
  };
  await paste('{');
  await expect(dialog.getByRole('alert')).toContainText('Invalid JSON');
  expect(await stored()).toEqual(before);
  await paste('{"mv":0,"ps":[{"t":51}]}');
  await expect(dialog.getByRole('alert')).toContainText('No Initiative Tracker found in this file.');
  expect(await stored()).toEqual(before);
  await paste(JSON.stringify({ n: 2, r: [{ n: 'Kara', i: 19, a: true }, { n: 'Guest', i: 5, s: 'Missing' }] }));
  await button(dialog, 'Merge').click();
  await button(dialog, 'Import 2 combatants').click();
  await expect.poll(async () => (await stored())?.combat?.order?.length).toBe(3);
  const after = await stored();
  expect(after.round).toBe(5);
  expect(after.combat.order[after.combat.turn]).toMatchObject({ tokenId: 'Kara', initiative: 19 });
  expect(after.combat.order).toContainEqual(expect.objectContaining({ tokenId: 'SecretScout' }));
  expect(after.tokens[2]).toMatchObject({ label: 'Guest', image: '' });
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await stored())?.combat?.order?.length).toBe(2);
  expect(await stored()).toEqual(before);
});
