import { expect, test } from '@playwright/test';
import { makeProject } from '../src/lib/board.js';

test('inspector tabs, accordions and token edits work in the GM board', async ({ page, request }) => {
  const project = makeProject('Inspector campaign');
  const token = project.state.boards[0].tokens.find(({ layer }) => layer === 'dm');
  token.label = 'Cave Guard';
  expect((await request.post('/api/projects', { data: project })).status()).toBe(201);
  try {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');
    await page.getByRole('button', { name: project.name, exact: true }).click();

    const inspector = page.getByRole('complementary', { name: 'Board inspector' });
    const tabs = inspector.getByRole('tablist');
    const assertTab = async (name) => {
      await expect(tabs.getByRole('tab', { selected: true })).toHaveText(name);
      await expect(inspector.getByRole('tabpanel', { name, exact: true })).toBeVisible();
    };

    await assertTab('Board items');
    await tabs.getByRole('tab', { name: 'Assets' }).click();
    await assertTab('Assets');
    const imports = inspector.getByRole('button', { name: 'Import map', exact: true });
    const scrawl = inspector.getByRole('button', { name: 'Import Dungeon Scrawl (.ds)', exact: true });
    await expect(imports).toHaveAttribute('aria-expanded', 'false');
    await expect(scrawl).toBeHidden();
    await imports.click();
    await expect(imports).toHaveAttribute('aria-expanded', 'true');
    await expect(scrawl).toBeVisible();
    await imports.click();
    await expect(imports).toHaveAttribute('aria-expanded', 'false');

    await tabs.getByRole('tab', { name: 'Assets' }).press('ArrowRight');
    await assertTab('Audio');
    await expect(tabs.getByRole('tab', { name: 'Audio' })).toBeFocused();
    const combat = tabs.getByRole('tab', { name: 'Combat', exact: true });
    const boardSetup = tabs.getByRole('tab', { name: 'Board setup', exact: true });
    const boardItems = tabs.getByRole('tab', { name: 'Board items', exact: true });
    await page.keyboard.press('End');
    await assertTab('Combat');
    await expect(combat).toBeFocused();

    await boardSetup.click();
    await assertTab('Board setup');
    const settings = inspector.getByRole('button', { name: 'Board settings', exact: true });
    await expect(settings).toHaveAttribute('aria-expanded', 'true');
    await settings.click();
    await expect(settings).toHaveAttribute('aria-expanded', 'false');
    await expect(inspector.getByLabel('Cells wide')).toBeHidden();
    await settings.click();
    await expect(inspector.getByLabel('Cells wide')).toBeVisible();
    await boardSetup.press('ArrowRight');
    await assertTab('Combat');
    await expect(combat).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await assertTab('Board items');
    await expect(boardItems).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await assertTab('Combat');
    await expect(combat).toBeFocused();
    await page.keyboard.press('Home');
    await assertTab('Board items');
    await expect(boardItems).toBeFocused();

    await page.locator('.board-gm').getByRole('button', { name: token.label, exact: true }).click();
    const edit = inspector.getByRole('region', { name: 'Selected token' });
    await expect(edit.getByRole('heading', { name: token.label })).toBeVisible();
    await expect(edit.getByText('Selected token · DM layer', { exact: true })).toBeVisible();
    await expect(edit.locator('.tok-badge')).toHaveText('DM');
    const row = inspector.locator('.lrow').filter({ has: page.getByRole('textbox', { name: 'Rename Cave Guard', exact: true }) });
    await expect(row).toHaveClass(/\blrow-selected\b/);
    await expect(row).toHaveCSS('background-color', 'rgb(236, 236, 236)');

    await edit.getByLabel('Label', { exact: true }).fill('Gate Guard');
    await edit.getByRole('spinbutton', { name: 'Size', exact: true }).fill('3');
    await edit.getByRole('spinbutton', { name: 'Darkvision (ft)', exact: true }).fill('60');
    const savedToken = async () => {
      const { projects } = await (await request.get('/api/projects')).json();
      return projects.find(({ id }) => id === project.id)?.state.boards[0].tokens.find(({ id }) => id === token.id);
    };
    await expect.poll(savedToken).toMatchObject({ label: 'Gate Guard', size: 3, darkvisionFeet: 60, visible: true });
    // The eye toggle keeps one label and reports hidden as pressed.
    const hide = inspector.getByRole('button', { name: 'Hide Gate Guard from players' });
    await expect(hide).toHaveAttribute('aria-pressed', 'false');
    await hide.click();
    await expect(hide).toHaveAttribute('aria-pressed', 'true');
    await expect(edit.locator('.tok')).toHaveClass(/\btok-hidden\b/);
    await expect.poll(savedToken).toMatchObject({ visible: false });
    await hide.click();
    await expect(hide).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(savedToken).toMatchObject({ visible: true });

    const dmTag = inspector.locator('.tag-dm').first();
    const playerTag = inspector.locator('.tag-player').first();
    await expect(dmTag).toHaveCSS('color', 'rgb(124, 58, 237)');
    await expect(dmTag).toHaveCSS('background-color', 'rgb(243, 237, 254)');
    await expect(playerTag).toHaveCSS('color', 'rgb(37, 99, 235)');
    await expect(playerTag).toHaveCSS('background-color', 'rgb(234, 241, 254)');

    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(dmTag).toHaveCSS('color', 'rgb(196, 165, 248)');
    await expect(dmTag).toHaveCSS('background-color', 'rgba(183, 148, 246, 0.16)');
    await expect(playerTag).toHaveCSS('color', 'rgb(122, 180, 251)');
    await expect(playerTag).toHaveCSS('background-color', 'rgba(96, 165, 250, 0.16)');
    await expect(inspector.locator('.lrow-selected')).toHaveCSS('background-color', 'rgb(58, 58, 58)');
  } finally {
    await request.delete(`/api/projects/${project.id}`);
  }
});

test('a minimal board token opens in the inspector and saves label edits', async ({ page, request }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const project = makeProject('Minimal token campaign');
  const token = { id: 'portrait', x: 2, y: 2, label: 'Portrait', layer: 'player', size: 1, visible: true };
  project.state.boards[0].tokens = [token];
  expect((await request.post('/api/projects', { data: project })).status()).toBe(201);
  try {
    await page.goto('/');
    await page.getByRole('button', { name: project.name, exact: true }).click();
    await page.locator('.board-gm').getByRole('button', { name: token.label, exact: true }).click();

    const edit = page.getByRole('region', { name: 'Selected token' });
    await expect(edit.getByRole('heading', { name: token.label })).toBeVisible();
    await expect(edit.locator('input[type="color"]')).toHaveValue('#000000');
    await expect(edit.getByText('#000000', { exact: true })).toBeVisible();
    await edit.getByLabel('Label', { exact: true }).fill('Renamed portrait');
    await expect.poll(async () => {
      const { projects } = await (await request.get('/api/projects')).json();
      return projects.find(({ id }) => id === project.id)?.state.boards[0].tokens.find(({ id }) => id === token.id)?.label;
    }).toBe('Renamed portrait');
    expect(errors).toEqual([]);
  } finally {
    await request.delete(`/api/projects/${project.id}`);
  }
});

test('selecting a drawing opens the Drawing panel even after it mounted collapsed', async ({ page, request }) => {
  const project = makeProject('Drawing panel campaign');
  const board = project.state.boards[0];
  const token = board.tokens[0];
  board.drawings = [{ id: 'sketch', type: 'path', color: '#36d399', layer: 'player', visible: true, points: [{ x: 2, y: 14 }, { x: 4, y: 15 }, { x: 6, y: 14 }] }];
  expect((await request.post('/api/projects', { data: project })).status()).toBe(201);
  try {
    await page.goto('/');
    await page.getByRole('button', { name: project.name, exact: true }).click();
    const inspector = page.getByRole('complementary', { name: 'Board inspector' });
    const tabs = inspector.getByRole('tablist');

    await page.locator('.board-gm').getByRole('button', { name: token.label, exact: true }).click();
    await expect(inspector.getByRole('region', { name: 'Selected token' })).toBeVisible();
    // Duplicate lives only in the token header; the footer keeps the main actions.
    await expect(inspector.getByRole('region', { name: 'Selected token' }).getByRole('button', { name: 'Duplicate token' })).toHaveAttribute('title', 'Duplicate token (Ctrl+D)');
    await expect(inspector.locator('.inspector-footer').getByRole('button')).toHaveText(['Delete']);
    await tabs.getByRole('tab', { name: 'Assets' }).click();
    await tabs.getByRole('tab', { name: 'Board items' }).click();
    const drawingPanel = inspector.getByRole('button', { name: 'Drawing', exact: true });
    await expect(drawingPanel).toHaveAttribute('aria-expanded', 'false');

    await inspector.locator('#inspector-drawing-list').getByRole('button', { name: 'Freehand 1', exact: true }).click();
    await expect(drawingPanel).toHaveAttribute('aria-expanded', 'true');
    await expect(inspector.getByText('Selected drawing', { exact: true })).toBeVisible();
    await expect(inspector.getByRole('button', { name: 'Hide drawing' })).toBeVisible();

    // The user can still collapse it while the drawing stays selected.
    await drawingPanel.click();
    await expect(drawingPanel).toHaveAttribute('aria-expanded', 'false');
  } finally {
    await request.delete(`/api/projects/${project.id}`);
  }
});
