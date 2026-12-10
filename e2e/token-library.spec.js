import { expect, test } from '@playwright/test';
import { makeProject } from '../src/lib/board.js';

const libraryToken = (id, label, color, layer, extra = {}) => ({ id, tokenKind: 'creature', label, color, layer, size: 1, image: '', thumbnail: '', ...extra });

async function openCampaign(page, request, name) {
  const project = makeProject(`${name} ${crypto.randomUUID().slice(0, 8)}`);
  project.state.tokenLibrary = [
    libraryToken('lib-goblin', 'Goblin', '#2e7d46', 'dm', { darkvisionFeet: 60, visionFeet: 60, meta: { cr: '1/4', type: 'humanoid', sizeName: 'Small', ac: '15', hp: '7', source: 'MM' } }),
    libraryToken('lib-wolf', 'Wolf', '#62677a', 'dm', { meta: { cr: '1/4', type: 'beast', sizeName: 'Medium', ac: '13', hp: '11', source: 'MM' } }),
    libraryToken('lib-brom', 'Brom', '#f2c14e', 'player', { darkvisionFeet: 60, visionFeet: 60 }),
  ];
  expect((await request.post('/api/projects', { data: project })).status()).toBe(201);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await page.getByRole('button', { name: project.name, exact: true }).click();
  await expect(page.locator('.board')).toBeVisible();
  return project;
}

const libraryOpener = (page) => page.getByRole('navigation', { name: 'Project actions' }).getByRole('button', { name: 'Token library', exact: true });
const openLibrary = (page) => libraryOpener(page).click();

async function readLibrary(request, id) {
  const { projects } = await (await request.get('/api/projects')).json();
  return projects.find((project) => project.id === id).state.tokenLibrary;
}

// Names of the buttons in the dialog whose fill is the theme's primary (black in light mode) colour.
const primaryButtons = (dialog) => dialog.evaluate((element) => {
  const probe = document.createElement('span');
  probe.style.backgroundColor = 'var(--primary)';
  element.append(probe);
  const primary = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return [...element.querySelectorAll('button')]
    .filter((button) => getComputedStyle(button).backgroundColor === primary)
    .map((button) => button.textContent.trim());
});

test('token library lists, filters, edits in a side panel and deletes saved tokens', async ({ page, request }) => {
  const project = await openCampaign(page, request, 'Token library');
  await openLibrary(page);
  const dialog = page.getByRole('dialog', { name: 'Token library', exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Token Library' })).toBeVisible();
  await expect(dialog.getByText('3 saved tokens in this project', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('tab', { name: 'Saved Tokens 3' })).toHaveAttribute('aria-selected', 'true');
  await expect(dialog.getByRole('columnheader')).toHaveText(['Token', 'Size', 'Vision', 'Layer', 'Actions']);

  const row = (name) => dialog.getByRole('row').filter({ hasText: name });
  await expect(row('Goblin')).toContainText('CR 1/4 · humanoid · Small · AC 15 · HP 7 · MM');
  await expect(row('Goblin')).toContainText('1 x 1 cells');
  await expect(row('Goblin')).toContainText('Darkvision 60 ft');
  await expect(row('Wolf')).toContainText('Normal vision');
  await expect(row('Goblin').locator('.tag-dm')).toHaveText('DM');
  await expect(row('Brom').locator('.tag-player')).toHaveText('Player');

  const search = dialog.getByRole('textbox', { name: 'Search saved tokens' });
  await expect(search).toBeFocused();
  await search.fill('beast');
  await expect(dialog.locator('tbody tr')).toHaveCount(1);
  await expect(dialog.locator('tbody tr')).toContainText('Wolf');
  await search.fill('');
  await expect(dialog.locator('tbody tr')).toHaveCount(3);

  await expect(dialog.getByText('Select a token to edit it.', { exact: true })).toBeVisible();
  await row('Goblin').getByRole('button', { name: 'Edit', exact: true }).click();
  const panel = dialog.getByRole('complementary', { name: 'Edit Goblin' });
  await expect(panel).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(row('Goblin')).toHaveClass(/\bis-selected\b/);
  await expect(panel.getByText('CR 1/4 · humanoid · Small', { exact: true })).toBeVisible();

  await panel.getByLabel('Name', { exact: true }).fill('Goblin Boss');
  await dialog.getByRole('complementary', { name: 'Edit Goblin Boss' }).getByRole('spinbutton', { name: 'Size', exact: true }).fill('2');
  await dialog.getByRole('complementary', { name: 'Edit Goblin Boss' }).getByRole('spinbutton', { name: 'Darkvision (ft)', exact: true }).fill('120');
  await expect.poll(async () => {
    const saved = (await readLibrary(request, project.id)).find((token) => token.id === 'lib-goblin');
    return [saved.label, saved.size, saved.darkvisionFeet];
  }).toEqual(['Goblin Boss', 2, 120]);
  await expect(row('Goblin Boss')).toContainText('2 x 2 cells');
  await expect(row('Goblin Boss')).toContainText('Darkvision 120 ft');

  expect(await primaryButtons(dialog)).toEqual(['Done']);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('body')).toHaveClass(/\bdark\b/);
  expect(await primaryButtons(dialog)).toEqual(['Done']);
  await page.emulateMedia({ colorScheme: 'light' });

  await dialog.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(dialog.getByRole('complementary', { name: 'Edit Goblin Boss' })).toHaveCount(0);
  await expect(row('Goblin Boss')).not.toHaveClass(/\bis-selected\b/);
  await expect(dialog).toBeVisible();

  // Clicking a row opens the same panel; its Delete removes the token.
  await row('Wolf').getByText('Wolf', { exact: true }).click();
  await dialog.getByRole('complementary', { name: 'Edit Wolf' }).getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(row('Wolf')).toHaveCount(0);
  await expect(row('Brom').getByRole('button', { name: 'Edit', exact: true })).toBeFocused();
  await expect.poll(async () => (await readLibrary(request, project.id)).map((token) => token.id)).toEqual(['lib-goblin', 'lib-brom']);

  await row('Brom').getByRole('button', { name: 'Remove from library', exact: true }).click();
  await expect.poll(async () => (await readLibrary(request, project.id)).map((token) => token.id)).toEqual(['lib-goblin']);
  await expect(dialog.getByRole('tab', { name: 'Saved Tokens 1' })).toBeVisible();
});

test('the token library keeps Tab inside and gives focus back to its button on close', async ({ page, request }) => {
  await openCampaign(page, request, 'Token library focus');
  const opener = libraryOpener(page);
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Token library', exact: true });
  await expect(dialog).toBeVisible();
  await expect.poll(() => dialog.evaluate((node) => node.contains(document.activeElement))).toBe(true);
  for (let i = 0; i < 40; i += 1) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate((node) => node.contains(document.activeElement)), 'Tab ' + i).toBe(true);
  }
  for (let i = 0; i < 40; i += 1) {
    await page.keyboard.press('Shift+Tab');
    expect(await dialog.evaluate((node) => node.contains(document.activeElement)), 'Shift+Tab ' + i).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();

  await opener.click();
  await dialog.getByRole('button', { name: 'Close token library', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test('the overlaid editor traps Tab in the dialog and restores focus after deletion', async ({ page, request }) => {
  await page.setViewportSize({ width: 900, height: 844 });
  await openCampaign(page, request, 'Overlaid token editor focus');
  await openLibrary(page);
  const dialog = page.getByRole('dialog', { name: 'Token library', exact: true });
  const row = (name) => dialog.getByRole('row').filter({ hasText: name });
  const edit = (name) => row(name).getByRole('button', { name: 'Edit', exact: true });
  const deleteToken = dialog.getByRole('button', { name: 'Delete', exact: true });
  await edit('Brom').click();
  await expect(dialog.locator('.tokenlib-main')).toHaveAttribute('inert', '');
  await expect(dialog.getByRole('textbox', { name: 'Name' })).toBeFocused();

  const saved = dialog.getByRole('tab', { name: /^Saved Tokens/ });
  const done = dialog.getByRole('button', { name: 'Done', exact: true });
  await done.focus();
  await page.keyboard.press('Tab');
  await expect(saved).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(done).toBeFocused();

  for (const key of ['Tab', 'Shift+Tab']) {
    for (let i = 0; i < 24; i += 1) {
      await page.keyboard.press(key);
      expect(await dialog.evaluate((node) => node.contains(document.activeElement)
        && !document.activeElement.closest('[inert]')), key + ' ' + i).toBe(true);
    }
  }

  await deleteToken.click();
  await expect(edit('Wolf')).toBeFocused();
  const search = dialog.getByRole('textbox', { name: 'Search saved tokens' });
  await search.fill('Wolf');
  await edit('Wolf').click();
  await deleteToken.click();
  await expect(search).toBeFocused();
});

test('token library tabs switch with the keyboard and Escape closes the panel, then the dialog', async ({ page, request }) => {
  await openCampaign(page, request, 'Token library keys');
  await openLibrary(page);
  const dialog = page.getByRole('dialog', { name: 'Token library', exact: true });
  const saved = dialog.getByRole('tab', { name: /^Saved Tokens/ });
  const find = dialog.getByRole('tab', { name: 'Find Monsters', exact: true });

  await saved.focus();
  await page.keyboard.press('ArrowRight');
  await expect(find).toBeFocused();
  await expect(find).toHaveAttribute('aria-selected', 'true');
  await expect(dialog.getByRole('tabpanel')).toBeVisible();
  await expect(dialog.getByLabel('Monster or NPC name', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('group', { name: 'Monster source' })).toBeVisible();
  await expect(dialog.getByText('Search for monsters and NPCs', { exact: true })).toBeVisible();
  expect(await primaryButtons(dialog)).toEqual([]);
  await page.keyboard.press('ArrowLeft');
  await expect(saved).toBeFocused();
  await expect(saved).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('End');
  await expect(find).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Home');
  await expect(saved).toHaveAttribute('aria-selected', 'true');

  await dialog.getByRole('row').filter({ hasText: 'Wolf' }).getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(dialog.getByRole('complementary', { name: 'Edit Wolf' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog.getByRole('complementary', { name: 'Edit Wolf' })).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('the token library fits small and large windows', async ({ page, request }) => {
  await openCampaign(page, request, 'Token library sizes');
  for (const [width, height, vision] of [[1024, 720, false], [1600, 1000, true]]) {
    await page.setViewportSize({ width, height });
    await openLibrary(page);
    const dialog = page.getByRole('dialog', { name: 'Token library', exact: true });
    await dialog.getByRole('row').filter({ hasText: 'Goblin' }).getByRole('button', { name: 'Edit', exact: true }).click();
    const box = await dialog.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.y + box.height).toBeLessThanOrEqual(height);
    const visionHeader = dialog.locator('th.tokenlib-vision');
    if (vision) await expect(visionHeader).toBeVisible();
    else await expect(visionHeader).toBeHidden();
    const remove = dialog.getByRole('row').filter({ hasText: 'Brom' }).getByRole('button', { name: 'Remove from library', exact: true });
    await expect(remove).toBeInViewport();
    await expect(dialog.getByRole('button', { name: 'Done', exact: true })).toBeInViewport();
    await dialog.getByRole('button', { name: 'Close token library', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
});

test('the New token dialog has one primary action and closes with Escape', async ({ page, request }) => {
  await openCampaign(page, request, 'New token dialog');
  await page.getByRole('button', { name: 'Place Token', exact: true }).click();
  const board = await page.locator('.board').boundingBox();
  await page.mouse.click(board.x + 4.4 * board.width / 24, board.y + 4.4 * board.height / 16);
  await page.getByRole('button', { name: 'New token…', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'New token', exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'New Token' })).toBeVisible();
  await expect(dialog.getByLabel('Label', { exact: true })).toBeFocused();
  await expect(dialog.getByRole('button', { name: 'Import from 5eTools', exact: true })).toBeVisible();
  expect(await primaryButtons(dialog)).toEqual(['Place token']);
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await primaryButtons(dialog)).toEqual(['Place token']);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('saved tokens keep their actions and Done on screen at every width', async ({ page, request }) => {
  const project = makeProject(`Token library widths ${crypto.randomUUID().slice(0, 8)}`);
  project.state.tokenLibrary = [
    libraryToken('lib-devil', 'Horned Devil', '#a33a2a', 'dm', { darkvisionFeet: 120, visionFeet: 120, blindsightFeet: 30, tremorsenseFeet: 30, truesightFeet: 60, meta: { cr: '11', type: 'fiend', sizeName: 'Large', ac: '18', hp: '178', source: 'MM' } }),
    libraryToken('lib-wolf', 'Wolf', '#62677a', 'dm'),
  ];
  expect((await request.post('/api/projects', { data: project })).status()).toBe(201);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await page.getByRole('button', { name: project.name, exact: true }).click();
  await openLibrary(page);
  const dialog = page.getByRole('dialog', { name: 'Token library', exact: true });
  await expect(dialog).toBeVisible();
  const row = dialog.locator('tr[data-token-id="lib-devil"]');
  await expect(row.locator('td.tokenlib-vision')).toHaveAttribute('title', /Tremorsense 30 ft/);
  const edit = row.locator('.tokenlib-edit');
  const panel = dialog.getByRole('complementary', { name: 'Edit Horned Devil' });
  const done = panel.getByRole('button', { name: 'Done', exact: true });
  const table = dialog.locator('.tokenlib-main');

  const inView = async (locator) => {
    const box = await locator.boundingBox();
    const viewport = page.viewportSize();
    return Boolean(box) && box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width + 0.5 && box.y + box.height <= viewport.height + 0.5;
  };
  const tableFits = async (width) => {
    const overflow = await dialog.locator('.tokenlib-table-wrap').evaluate((element) => element.scrollWidth - element.clientWidth);
    expect(overflow, `table scrolls sideways at ${width}px`).toBeLessThanOrEqual(0);
    for (const name of ['Import', 'Edit']) expect(await inView(row.getByRole('button', { name, exact: true })), `${name} at ${width}px`).toBe(true);
    expect(await inView(row.getByRole('button', { name: 'Remove from library' })), `Remove at ${width}px`).toBe(true);
  };

  for (const width of [1300, 1101, 961, 960, 900, 850, 800, 390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    await tableFits(width);
    await edit.click();
    await expect(edit).toHaveAttribute('aria-pressed', 'true');
    await expect(dialog.locator('th.tokenlib-vision')).toBeHidden();
    for (const column of ['size', 'layer']) {
      const header = dialog.locator(`th.tokenlib-${column}`);
      if (width <= 960) await expect(header).toBeHidden();
      else await expect(header).toBeVisible();
    }
    await expect(done).toBeVisible();
    expect(await inView(done), `Done on screen at ${width}px`).toBe(true);
    if (width > 960) {
      // The panel sits beside the table, and both stay usable.
      await tableFits(width);
      await expect(table).not.toHaveAttribute('inert');
      await done.click();
    } else {
      // The panel covers the table: focus moves into it, the table is inert,
      // and Done or Escape hands focus back to the row's Edit button.
      await expect(table).toHaveAttribute('inert', '');
      await expect(panel.getByRole('textbox', { name: 'Name' })).toBeFocused();
      if (width === 850 || width === 360) await page.keyboard.press('Escape');
      else await done.click();
    }
    await expect(panel).toBeHidden();
    await expect(edit).toHaveAttribute('aria-pressed', 'false');
    if (width <= 960) await expect(edit).toBeFocused();
    await expect(table).not.toHaveAttribute('inert');
  }
});
