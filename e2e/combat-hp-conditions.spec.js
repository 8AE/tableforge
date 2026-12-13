import { expect, test } from '@playwright/test';
import { openGm, seed, token } from './spellHelpers.js';

const select = (page, name = 'Kara') => page.locator(`[data-drag-item="token:${name}"]`).click({ force: true });
const field = (page, name) => page.getByLabel(name, { exact: true });
async function adjust(page, text) {
  const input = field(page, 'Adjust HP');
  await input.fill(text);
  await input.press('Enter');
  await expect(input).toHaveValue('');
}
async function stored(request, project) {
  const data = await (await request.get('/api/projects')).json();
  return data?.projects?.find(({ id }) => id === project.id)?.state?.boards?.[0];
}

test('HP, side, keyboard, history and manual death', async ({ page, request }) => {
  const project = await seed(request, 'Hit points', (board) => {
    board.tokens = [token('Kara', 4, 5)];
    board.combat = { order: [{ tokenId: 'Kara' }] };
  });
  await openGm(page, project);
  await select(page);
  await page.keyboard.press('a');
  const max = field(page, 'Max');
  const current = field(page, 'Current');
  const input = field(page, 'Adjust HP');
  await expect(max).toBeFocused();
  await max.fill('20');
  await max.press('Enter');
  await current.fill('20');
  await current.press('Enter');
  await field(page, 'Label').press('a');
  await expect(field(page, 'Label')).toBeFocused();
  await field(page, 'Label').blur();
  await page.keyboard.press('c');
  await page.keyboard.press('Shift+a');
  await expect(page.locator('.combat-row')).toBeVisible();
  await page.keyboard.press('a');
  await expect(input).toBeFocused();
  await input.fill('abc');
  await input.press('Enter');
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await expect(input).toHaveValue('abc');
  for (const [text, value] of [['-7', '13'], ['+5', '18'], ['+50', '20']]) {
    await adjust(page, text);
    await expect(current).toHaveValue(value);
  }
  const temp = field(page, 'Temp');
  await temp.fill('4');
  await temp.press('Enter');
  await adjust(page, '-7');
  await expect(current).toHaveValue('17');
  await expect(temp).toHaveValue('0');
  await input.blur();
  await page.keyboard.press('Control+z');
  await expect(current).toHaveValue('20');
  await expect(temp).toHaveValue('4');
  await expect(page.locator('.toast.warn')).toHaveCount(0);
  await adjust(page, '=0');
  await expect(page.locator('.combat-health')).toHaveText('Downed');
  await adjust(page, '20');
  await page.getByRole('button', { name: 'Foe', exact: true }).click();
  await adjust(page, '=0');
  await expect(page.locator('.combat-health')).toHaveText('Dead');
  await expect.poll(async () => (await stored(request, project))?.tokens?.[0]?.dead).toBe(true);
  await adjust(page, '+1');
  await expect(page.locator('.combat-health')).toHaveText('Bloodied');
  await page.locator('[data-drag-item="token:Kara"]').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Mark dead' }).click();
  await page.keyboard.press('c');
  await expect(page.locator('.combat-health')).toHaveText('Dead');
  await expect(page.locator('.combat-hp')).toHaveText('1/20');
});

test('condition chips, lighting, exhaustion bounds and saved TV status', async ({ page, request }) => {
  const project = await seed(request, 'Conditions', (board) => { board.tokens = [token('Kara', 4, 5)]; });
  await openGm(page, project);
  await select(page);
  const chip = page.getByRole('button', { name: 'Invisible', exact: true });
  const lighting = page.getByRole('checkbox', { name: 'Invisible' });
  await expect(page.locator('.condition-chips .chip')).toHaveCount(14);
  await chip.click();
  await expect(lighting).toBeChecked();
  await lighting.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Prone', exact: true }).click();
  const minus = field(page, 'Decrease exhaustion');
  const plus = field(page, 'Increase exhaustion');
  await expect(minus).toBeDisabled();
  for (let i = 0; i < 6; i++) await plus.click();
  await expect(plus).toBeDisabled();
  await minus.click();
  await expect(page.locator('.exhaustion-stepper span')).toHaveText('5');
  const tv = page.getByRole('switch', { name: 'Show status on TV' });
  await expect(tv).toBeChecked();
  await tv.click();
  await expect.poll(async () => (await stored(request, project))?.tokens?.[0]).toMatchObject({
    showStatusOnTv: false, conditions: ['prone'], exhaustion: 5,
  });
  await openGm(page, project);
  await select(page);
  await expect(tv).not.toBeChecked();
});

test('GM caster hits replace one check and end all listed spells in one edit', async ({ page, request }) => {
  const project = await seed(request, 'GM concentration', (board) => {
    board.tokens = [token('Kara', 4, 5, { layer: 'dm', hp: { max: 80, cur: 80, temp: 30 } })];
    board.effects = ['fog-cloud', 'darkness'].map((spellId, i) => ({
      id: spellId, spellId, x: 12 + i, y: 8, roundsLeft: 2, concentration: true, casterId: 'Kara',
    }));
  });
  await openGm(page, project);
  await select(page);
  const rows = page.locator('.concentration-row');
  await expect(rows).toHaveCount(2);
  const toast = page.locator('.toast.warn');
  await adjust(page, '-30');
  await expect(toast.locator('strong')).toHaveText('Kara: Concentration check DC 15 (Fog Cloud, Darkness)');
  await expect(field(page, 'Current')).toHaveValue('80');
  await adjust(page, '=75');
  await expect(toast).toHaveCount(1);
  await expect(toast.locator('strong')).toHaveText('Kara: Concentration check DC 10 (Fog Cloud, Darkness)');
  await toast.getByRole('button', { name: 'End concentration' }).click();
  await expect(rows).toHaveCount(0);
  await expect(toast).toHaveCount(0);
  await expect.poll(async () => (await stored(request, project))?.effects?.map((effect) => effect?.roundsLeft)).toEqual([0, 0]);
  await page.keyboard.press('Control+z');
  await expect(rows).toHaveCount(2);
  await rows.first().getByRole('button').click();
  await expect(rows).toHaveCount(1);
  await adjust(page, '+5');
  await expect(toast).toHaveCount(0);
  await adjust(page, '-1');
  await toast.getByRole('button', { name: /Dismiss/ }).click();
  await expect(toast).toHaveCount(0);
});

test('library import starts with parsed bestiary HP', async ({ page, request }) => {
  const project = await seed(request, 'Bestiary HP', (board, project) => {
    project.state.tokenLibrary = [token('Ogre', 0, 0, { meta: { hp: '45 (6d10+12)' } })];
  });
  await openGm(page, project);
  await page.getByRole('navigation', { name: 'Project actions' }).getByRole('button', { name: 'Token library' }).click();
  await page.getByRole('row', { name: /Ogre/ }).getByRole('button', { name: 'Import', exact: true }).click();
  await expect.poll(async () => (await stored(request, project))?.tokens?.find((item) => item?.label === 'Ogre')?.hp)
    .toEqual({ cur: 45, max: 45, temp: 0 });
});

test('HP fields reject negatives and an empty Max keeps tracking', async ({ page, request }) => {
  const project = await seed(request, 'HP validation', (board) => {
    board.tokens = [token('Kara', 4, 5, { hp: { cur: 9, max: 20, temp: 3 } })];
  });
  await openGm(page, project);
  await select(page);
  for (const name of ['Current', 'Max', 'Temp']) {
    const input = field(page, name);
    await input.fill('-1');
    await input.press('Enter');
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('.hp-grid .hp-error')).toBeVisible();
    await input.fill('');
    await input.blur();
    await expect(input).toHaveAttribute('aria-invalid', 'false');
  }
  const max = field(page, 'Max');
  await max.fill('');
  await max.press('Enter');
  await expect(max).toHaveValue('20');
  await expect(field(page, 'Current')).toHaveValue('9');
  await expect(field(page, 'Temp')).toHaveValue('3');
});

test('the GM can revive a fallen foe or keep it dead after healing', async ({ page, request }) => {
  const project = await seed(request, 'Revival', (board) => {
    board.tokens = [token('Kara', 4, 5, { side: 'foe' })];
    board.combat = { order: [{ tokenId: 'Kara' }] };
  });
  await openGm(page, project);
  const mark = async (name) => {
    await page.locator('[data-drag-item="token:Kara"]').click({ button: 'right' });
    const actions = page.getByRole('menuitem', { name: /^Mark (alive|dead)$/ });
    await expect(actions).toHaveText([name]);
    await actions.click();
  };
  await mark('Mark dead');
  await page.keyboard.press('c');
  await expect(page.locator('.combat-row .combat-health')).toHaveText('Dead');
  await mark('Mark alive');
  await select(page);
  await page.keyboard.press('a');
  await field(page, 'Max').fill('10');
  await field(page, 'Max').press('Enter');
  await adjust(page, '=0');
  await mark('Mark alive');
  await expect(field(page, 'Current')).toHaveValue('1');
  await mark('Mark dead');
  await adjust(page, '+2');
  await expect(page.locator('.token-combat .combat-health')).toHaveText('Dead');
});

test('ending Hallow concentration leaves an Ended chip in the effect inspector', async ({ page, request }) => {
  const project = await seed(request, 'Untimed spell', (board) => {
    board.tokens = [token('Kara', 4, 5)];
    board.effects = [{ id: 'holy', spellId: 'hallow', x: 11, y: 8, concentration: true, casterId: 'Kara' }];
  });
  await openGm(page, project);
  await select(page);
  await page.getByRole('button', { name: 'End concentration' }).click();
  const box = await page.locator('.board-gm > .drawing-layer').boundingBox();
  await page.mouse.click(box.x + 11 * box.width / 20, box.y + 8 * box.height / 14);
  await expect(page.locator('.spell-placement-heading .spell-inspector-chip')).toHaveText('Ended');
});
