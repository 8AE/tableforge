import { expect, test } from '@playwright/test';
import { makeProject } from '../src/lib/board.js';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=', 'base64');

async function openBoardSetup(page, request, name) {
  const project = makeProject(`${name} ${crypto.randomUUID().slice(0, 8)}`);
  expect((await request.post('/api/projects', { data: project })).status()).toBe(201);
  const upload = await request.post(`/api/projects/${project.id}/assets`, { multipart: { category: 'map', file: { name: 'Cragmaw-Hideout.png', mimeType: 'image/png', buffer: png } } });
  expect(upload.status()).toBe(201);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await page.getByRole('button', { name: project.name, exact: true }).click();
  await expect(page.locator('.board')).toBeVisible();
  await page.getByRole('tab', { name: 'Board setup' }).click();
  return { project, asset: (await upload.json()).asset };
}

async function savedBoard(request, id) {
  const { projects } = await (await request.get('/api/projects')).json();
  const state = projects.find((project) => project.id === id).state;
  return state.boards.find((board) => board.id === state.activeBoardId) || state.boards[0];
}

const setup = (page) => page.getByRole('tabpanel', { name: 'Board setup' });

test('board settings and the background layer keep every control', async ({ page, request }) => {
  const { project, asset } = await openBoardSetup(page, request, 'Board setup background');
  const panel = setup(page);
  await panel.getByLabel('Name', { exact: true }).fill('Cragmaw Hideout');
  await expect.poll(async () => (await savedBoard(request, project.id)).name).toBe('Cragmaw Hideout');
  await expect(panel.getByRole('combobox', { name: /^Grid/ })).toHaveValue('square-5ft');
  await expect(panel.getByLabel('Cells wide')).toBeVisible();
  await expect(panel.getByLabel('Cells high')).toBeVisible();
  await expect(panel.getByRole('slider', { name: 'Cell pixels' }).or(panel.getByLabel('Cell pixels'))).toHaveCount(1);

  const media = panel.getByText('Background media', { exact: true });
  const choose = panel.getByRole('button', { name: 'Choose from Project Assets' });
  const [mediaBox, chooseBox] = [await media.boundingBox(), await choose.boundingBox()];
  expect(chooseBox.height, 'button label stays on one line').toBeLessThan(36);
  expect(mediaBox.height).toBeGreaterThan(0);
  await expect(choose).toHaveAttribute('aria-expanded', 'false');
  await choose.click();
  await expect(choose).toHaveAttribute('aria-expanded', 'true');
  const picker = panel.getByRole('list', { name: 'Project backgrounds' });
  const option = picker.getByRole('button', { name: new RegExp(asset.name) });
  await expect(option).toHaveAttribute('aria-pressed', 'false');
  await expect(option.locator('strong')).toHaveCSS('font-weight', '500');
  expect(await option.evaluate((node) => getComputedStyle(node, '::before').content)).toBe('none');
  await option.click();
  // A pick applies at once and closes the picker.
  await expect(picker).toHaveCount(0);
  await expect(choose).toHaveAttribute('aria-expanded', 'false');
  await expect(choose).toBeFocused();
  await expect.poll(async () => (await savedBoard(request, project.id)).background.src).toBe(asset.path);
  await expect(panel.locator('.inspector-background-asset')).toContainText(asset.name);

  // Reopened, the current background is marked: fill, ink bar, heavier name and a check, not just a grey fill.
  await choose.click();
  await expect(option).toHaveAttribute('aria-pressed', 'true');
  await expect(option.locator('strong')).toHaveCSS('font-weight', '600');
  await expect(option).toHaveCSS('font-weight', '600');
  await expect(option.locator('.background-picker-check')).toBeVisible();
  const bar = await option.evaluate((node) => { const s = getComputedStyle(node, '::before'); return { width: s.width, height: s.height, color: s.backgroundColor, content: s.content }; });
  const ink = await option.locator('strong').evaluate((node) => getComputedStyle(node).color);
  expect(bar).toEqual({ width: '3px', height: '16px', color: ink, content: '""' });
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  expect((await savedBoard(request, project.id)).background.src).toBe(asset.path);

  const fit = panel.getByLabel('Fit background to board');
  await fit.check();
  await expect(panel.getByLabel('Scale')).toBeDisabled();
  await expect(panel.getByLabel('X offset')).toBeDisabled();
  await expect(panel.getByText('Turn off Fit to set scale and offsets.')).toBeVisible();
  await fit.uncheck();
  await expect(panel.getByText('Turn off Fit to set scale and offsets.')).toHaveCount(0);
  // Raw while typing, two decimals on Enter, blur or a step.
  await panel.getByLabel('Scale').fill('1.5');
  await expect(panel.getByLabel('Scale')).toHaveValue('1.5');
  await panel.getByLabel('Scale').press('Enter');
  await expect(panel.getByLabel('Scale')).toHaveValue('1.50');
  await panel.getByLabel('Opacity').fill('0.75');
  await expect(panel.getByLabel('Opacity')).toHaveValue('0.75');
  await panel.getByLabel('Opacity').press('ArrowUp');
  await expect(panel.getByLabel('Opacity')).toHaveValue('0.80');
  await panel.getByLabel('Opacity').fill('0.8');
  await panel.getByLabel('Opacity').blur();
  await expect(panel.getByLabel('Opacity')).toHaveValue('0.80');
  await panel.getByLabel('X offset').fill('12');
  await panel.getByLabel('Y offset').fill('-6');
  await expect.poll(async () => {
    const { background } = await savedBoard(request, project.id);
    return [background.fitToBoard, background.scale, background.opacity, background.x, background.y];
  }).toEqual([false, 1.5, 0.8, 12, -6]);
});

test('grid appearance, lighting and light sources stay reachable in their sections', async ({ page, request }) => {
  const { project } = await openBoardSetup(page, request, 'Board setup lighting');
  const panel = setup(page);

  const gridSection = panel.getByRole('button', { name: 'Grid appearance' });
  await expect(gridSection).toHaveAttribute('aria-expanded', 'false');
  await gridSection.click();
  await panel.getByLabel('Show in DM view').setChecked(false);
  await panel.getByLabel('Grid color hex').fill('#336699');
  await panel.getByLabel('Grid color hex').press('Enter');
  await expect(panel.getByLabel('Grid color picker')).toHaveValue('#336699');
  await expect.poll(async () => {
    const { grid } = await savedBoard(request, project.id);
    return [grid.visibleToDm, grid.color];
  }).toEqual([false, '#336699']);
  await expect(panel.getByRole('slider', { name: /Line thickness/ })).toBeVisible();

  await panel.getByRole('button', { name: 'Lighting', exact: true }).click();
  await panel.getByLabel('Enable board lighting').setChecked(true);
  await expect(panel.getByLabel('World light')).toBeVisible();
  await expect(panel.getByLabel('Party vision')).toBeVisible();
  await expect(panel.getByLabel('Snap lighting walls to grid')).toBeVisible();
  for (const name of ['Clear reveal areas', 'Clear light walls']) {
    const box = await panel.getByRole('button', { name }).boundingBox();
    expect(box.height, name + ' stays on one line').toBeLessThan(36);
  }

  await panel.getByRole('button', { name: 'Light sources' }).click();
  await panel.getByRole('button', { name: 'Add light', exact: true }).click();
  const card = panel.locator('.light-source-card');
  await expect(card).toHaveCount(1);
  await expect(card.getByRole('checkbox', { name: 'Torch' })).toBeChecked();
  await expect(card.getByLabel('Colour')).toHaveValue('#ffcc80');
  await expect(card).toContainText('#FFCC80');
  await expect(panel.getByRole('button', { name: 'Light sources' })).toHaveAccessibleDescription('1 torch');
  await panel.getByRole('button', { name: 'Add magical darkness' }).click();
  await expect(card).toHaveCount(2);
  await expect(card.nth(1).getByLabel('Colour')).toHaveCount(0);
  await expect.poll(async () => (await savedBoard(request, project.id)).lighting.lights.map((light) => light.kind)).toEqual(['light', 'darkness']);
  await card.nth(0).getByRole('button', { name: 'Remove' }).click();
  await expect(card).toHaveCount(1);
  await expect.poll(async () => (await savedBoard(request, project.id)).lighting.lights.map((light) => light.kind)).toEqual(['darkness']);
});

test('the background picker closes on Escape or an outside click without changing the background', async ({ page, request }) => {
  const { project, asset } = await openBoardSetup(page, request, 'Board setup picker');
  const panel = setup(page);
  const choose = panel.getByRole('button', { name: 'Choose from Project Assets' });
  const picker = panel.getByRole('list', { name: 'Project backgrounds' });
  await choose.click();
  // Escape with focus still on the toggle closes it too.
  await expect(choose).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await choose.click();
  await picker.getByRole('button', { name: new RegExp(asset.name) }).focus();
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await expect(choose).toBeFocused();
  await choose.click();
  await expect(picker).toBeVisible();
  await page.mouse.click(5, 300);
  await expect(picker).toHaveCount(0);
  expect((await savedBoard(request, project.id)).background.src).toBe('');
});

test('a grid with no colour of its own follows the theme in both themes; a chosen colour wins', async ({ page, request }) => {
  const { project } = await openBoardSetup(page, request, 'Board setup grid theme');
  const board = project.state.boards[0];
  // An older save stored the old default as though it were chosen; it reads as unset.
  board.grid = { ...board.grid, color: '#f5f3ed', visibleToDm: true };
  project.updatedAt = new Date(Date.now() + 1000).toISOString();
  expect((await request.put('/api/projects/' + project.id, { data: project })).ok()).toBe(true);
  await page.reload();
  await page.getByRole('button', { name: project.name, exact: true }).click().catch(() => {});
  await expect(page.locator('.board')).toBeVisible();
  const lines = page.locator('.board-gm .square-grid-lines').first();
  const themeGrid = () => page.evaluate(() => {
    const probe = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    const board = document.querySelector('.board-gm');
    probe.style.stroke = 'var(--ov-grid)';
    board.querySelector('svg').append(probe);
    const value = getComputedStyle(probe).stroke;
    probe.remove();
    return value;
  });
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    await expect(page.locator('body')).toHaveClass(new RegExp(colorScheme));
    const expected = await themeGrid();
    expect(expected).toBe(colorScheme === 'light' ? 'rgba(13, 13, 13, 0.09)' : 'rgba(255, 255, 255, 0.07)');
    await expect(lines).toHaveCSS('stroke', expected);
  }
  await page.getByRole('tab', { name: 'Board setup' }).click();
  const panel = setup(page);
  await panel.getByRole('button', { name: 'Grid appearance' }).click();
  await expect(panel.getByLabel('Grid color hex')).toHaveValue('');
  await expect(panel.getByLabel('Grid color hex')).toHaveAttribute('placeholder', 'Theme');
  await panel.getByLabel('Grid color hex').fill('#336699');
  await panel.getByLabel('Grid color hex').press('Enter');
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    await expect(lines).toHaveCSS('stroke', 'rgb(51, 102, 153)');
  }
  // Clearing the field hands the grid back to the theme.
  await panel.getByLabel('Grid color hex').fill('');
  await panel.getByLabel('Grid color hex').press('Enter');
  await expect.poll(async () => (await savedBoard(request, project.id)).grid.color).toBe('');
  await expect(lines).toHaveCSS('stroke', await themeGrid());
});
