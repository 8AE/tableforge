import { expect, test } from '@playwright/test';
import { openGm, seed, token } from './spellHelpers.js';

async function encounter(page, request, name) {
  const project = await seed(request, name, (board) => {
    board.tokens = [
      token('Kara', 4, 5, { hp: { cur: 5, max: 10 }, conditions: ['prone'] }),
      token('Brom', 8, 5, { layer: 'dm' }),
    ];
    board.effects = [{ id: 'fog', spellId: 'fog-cloud', x: 12, y: 8, roundsLeft: 1, concentration: true, casterId: 'Kara' }];
  });
  await openGm(page, project);
  await page.keyboard.press('c');
  await expect(page.getByRole('tab', { name: 'Combat' })).toHaveAttribute('aria-selected', 'true');
  return async () => {
    const { projects } = await (await request.get('/api/projects')).json();
    return projects?.find(({ id }) => id === project.id)?.state?.boards?.[0];
  };
}

test('initiative, two rounds, undo, shortcuts, and end combat', async ({ page, request }) => {
  const stored = await encounter(page, request, 'Two rounds');
  const panel = page.getByRole('tabpanel', { name: 'Combat' });
  const chip = page.locator('.gm-topbar .spell-round-chip');
  const row = (name) => panel.getByRole('listitem', { name });
  const start = panel.getByRole('button', { name: 'Start combat' });
  await expect(start).toBeDisabled();
  await panel.getByRole('button', { name: 'Add tokens' }).first().click();
  await page.getByRole('menuitem', { name: 'All tokens on board' }).click();
  await expect(panel.getByText('2 have no initiative and go last.')).toBeVisible();
  const score = panel.getByLabel('Initiative for Kara', { exact: true });
  await score.fill('14');
  await score.press('Enter');
  await expect(score).toHaveValue('14');
  const brom = panel.getByLabel('Initiative for Brom', { exact: true });
  await brom.fill('+20');
  await brom.press('Enter');
  await expect(brom).toHaveValue(/^(2[1-9]|3\d|40)$/);
  await start.click();
  const turn = async (round, name) => {
    await expect(chip).toHaveText(`Round ${round} · ${name}`);
    await expect(panel.locator('.combat-round')).toContainText(`Round ${round}`);
    await expect(row(name)).toHaveAttribute('aria-current', 'step');
    await expect(page.locator('.board-gm .map-token.combat-turn')).toHaveAttribute('data-drag-item', 'token:' + name);
  };
  await turn(1, 'Brom');
  await expect(panel.getByRole('button', { name: 'Previous turn' })).toBeDisabled();
  await score.focus();
  await page.keyboard.type('cn');
  await expect(score).toHaveValue('cn');
  await score.press('Enter');
  await expect(score).toHaveAttribute('aria-invalid', 'true');
  await expect(score).toHaveValue('14');
  await turn(1, 'Brom');
  await row('Brom').focus();
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('n');
  await page.keyboard.press('c');
  await page.keyboard.press('Escape');
  await turn(1, 'Brom');
  await row('Brom').press('Alt+ArrowDown');
  await expect(panel.getByText('Moved Brom to position 2 of 2')).toBeAttached();
  await turn(1, 'Brom');
  await row('Brom').press('Alt+ArrowUp');
  await expect(row('Brom')).toBeFocused();
  await page.keyboard.press('n');
  await turn(1, 'Kara');
  await page.keyboard.press('Shift+n');
  await turn(1, 'Brom');
  await page.keyboard.press('n');
  await panel.getByRole('button', { name: /Next turn/ }).click();
  await turn(2, 'Brom');
  await expect(page.getByText('Fog Cloud ended', { exact: true })).toBeVisible();
  await expect.poll(async () => (await stored())?.effects?.[0]?.roundsLeft).toBe(0);
  await page.keyboard.press('Control+z');
  await turn(1, 'Kara');
  await expect.poll(async () => (await stored())?.effects?.[0]?.roundsLeft).toBe(1);
  await page.keyboard.press('n');
  await turn(2, 'Brom');
  await page.keyboard.press('n');
  await turn(2, 'Kara');
  await page.keyboard.press('n');
  await turn(3, 'Brom');
  await panel.getByRole('switch').click();
  await expect.poll(async () => (await stored())?.combat?.showOnTv).toBe(false);
  await chip.click();
  await expect(page.getByRole('dialog').getByText('Next round')).toHaveCount(0);
  await page.getByRole('button', { name: 'End combat' }).click();
  await page.keyboard.press('n');
  await expect(chip).toHaveText('Round 3');
  await expect(start).toBeEnabled();
  await expect.poll(async () => (await stored())?.combat?.active).toBe(false);
  expect((await stored()).tokens[0]).toMatchObject({ hp: { cur: 5 }, conditions: ['prone'] });
});

test('pick on board, dice, keyboard selection, skip and removal', async ({ page, request }) => {
  const stored = await encounter(page, request, 'Picking combatants');
  await page.getByRole('button', { name: 'Add tokens' }).last().click();
  await page.getByRole('menuitem', { name: 'Pick on board' }).click();
  for (const name of ['Kara', 'Brom']) await page.locator(`[data-drag-item="token:${name}"]`).click({ force: true });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Done' })).toHaveCount(0);
  const rows = page.locator('.combat-row');
  await expect(rows).toHaveCount(2);
  await page.getByRole('button', { name: 'Roll initiative for Kara' }).click();
  await expect(page.getByLabel('Initiative for Kara', { exact: true })).toHaveValue(/^\d+$/);
  await rows.first().focus();
  await page.keyboard.press('ArrowDown');
  await expect(rows.last()).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(rows.last()).toHaveClass(/selected/);
  await page.keyboard.press('Space');
  await expect(rows.last()).not.toHaveClass(/selected/);
  await page.keyboard.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Skip turn' }).click();
  await expect.poll(async () => (await stored())?.combat?.order?.[1]?.skip).toBe(true);
  await page.getByRole('button', { name: 'Actions for Brom' }).click();
  await page.getByRole('menuitem', { name: 'Remove from combat' }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toBeFocused();
  await page.keyboard.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Remove from combat' }).click();
  await expect(page.getByRole('button', { name: 'Add tokens' }).first()).toBeFocused();
});

test('Combat returns to Assets and rolls only unscored eligible foes', async ({ page, request }) => {
  const project = await seed(request, 'Foe rolls', (board) => {
    board.tokens = [
      token('One', 4, 5, { side: 'foe', hp: { cur: 3, max: 10 }, conditions: ['prone', 'restrained', 'stunned', 'unconscious'] }),
      token('Two', 7, 5, { layer: 'dm' }),
    ];
    board.effects = [{ id: 'fog', spellId: 'fog-cloud', x: 12, y: 8, roundsLeft: 2, concentration: true, casterId: 'One' }];
    board.combat = { order: [{ tokenId: 'One', initiative: 33 }, { tokenId: 'Two' }] };
  });
  await openGm(page, project);
  const assets = page.getByRole('tab', { name: 'Assets' });
  await assets.click();
  await page.keyboard.press('Shift+c');
  await expect(assets).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('c');
  const roll = page.getByRole('button', { name: 'Roll all foes' });
  await roll.click();
  await expect(page.getByLabel('Initiative for One', { exact: true })).toHaveValue('33');
  await expect(page.getByLabel('Initiative for Two', { exact: true })).toHaveValue(/^\d+$/);
  await expect(roll).toBeDisabled();
  const badge = page.locator('.combat-more');
  await expect(badge).toHaveAttribute('title', /2 more conditions: stunned, unconscious/);
  expect(await badge.evaluate((node) => node.getBoundingClientRect().right <= node.parentElement.getBoundingClientRect().right + 1)).toBe(true);
  await page.keyboard.press('c');
  await expect(assets).toHaveAttribute('aria-selected', 'true');
});

test('a busy combat row keeps the health word and overflow count in view', async ({ page, request }) => {
  const project = await seed(request, 'Crowded combat row', (board) => {
    board.tokens = [token('Kara', 4, 5, { hp: { cur: 0, max: 20 }, conditions: ['prone', 'stunned', 'unconscious'] })];
    board.effects = [{ id: 'cloud', spellId: 'fog-cloud', x: 14, y: 8, concentration: true, casterId: 'Kara' }];
    board.combat = { order: [{ tokenId: 'Kara' }] };
  });
  await openGm(page, project);
  await page.keyboard.press('c');
  const status = page.locator('.combat-row .combat-status');
  await expect(status.locator('.combat-health')).toHaveText('Downed');
  await expect(status.locator('.combat-concentration')).toBeVisible();
  await expect(status.locator('.combat-more')).toBeVisible();
  expect(await status.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
});
