import { expect, test } from '@playwright/test';
import { makeProject } from '../src/lib/board.js';

const tok = (id, x, y, label) => ({ id, x, y, label, color: '#3ea7ff', layer: 'player', size: 1, visible: true, lightingRules: '5e' });
const defaults = { tvTextSize: 'medium', startFullScreen: false };

test.beforeEach(async ({ request }) => {
  expect((await request.put('/api/settings', { data: defaults })).ok()).toBe(true);
});

async function openProject(page, request, name, { tokens = [] } = {}) {
  const project = makeProject(name + ' ' + crypto.randomUUID().slice(0, 8));
  Object.assign(project.state.boards[0], { name: 'Blackstone Crossing', columns: 20, rows: 14, tileSize: 42, tokens, drawings: [], doors: [] });
  expect((await request.post('/api/projects', { data: project })).status()).toBe(201);
  expect((await request.post('/api/projects/' + project.id + '/open')).ok()).toBe(true);
  return project;
}

async function openSettings(page, project) {
  await page.goto('/');
  await page.getByRole('button', { name: project.name, exact: true }).click();
  await expect(page.locator('.board')).toBeVisible();
  await page.getByRole('navigation', { name: 'App settings' }).getByRole('button', { name: 'Settings' }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
}

test('Settings opens from the sidebar, replaces the board, and a board row brings the board back', async ({ page, request }) => {
  const project = await openProject(page, request, 'Settings nav');
  await page.emulateMedia({ colorScheme: 'light' });
  await openSettings(page, project);
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeFocused();
  const nav = page.getByRole('navigation', { name: 'App settings' }).getByRole('button', { name: 'Settings' });
  await expect(nav).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.board')).toBeHidden();
  await expect(page.getByRole('group', { name: 'Theme' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'TV text size' })).toBeVisible();
  await expect(page.getByRole('switch', { name: /Start in full screen/ })).toBeVisible();
  const address = page.getByRole('textbox', { name: 'Player view address' });
  await expect(address).toHaveValue(/\?view=player$/);
  await expect(address).toHaveAttribute('readonly', '');
  await address.focus();
  expect(await address.evaluate((input) => input.value.substring(input.selectionStart, input.selectionEnd))).toBe(await address.inputValue());
  // No black primary and no account section on this screen.
  await expect(page.locator('.settings-screen .btn-primary')).toHaveCount(0);
  await expect(page.locator('.settings-screen').getByText(/account|sign (in|out)|log ?(in|out)/i)).toHaveCount(0);
  // Board keys do nothing while the board is hidden.
  await page.keyboard.press('Delete');
  const boardRow = page.getByRole('navigation', { name: 'Boards' }).getByRole('button', { name: 'Blackstone Crossing' });
  await boardRow.click();
  await expect(page.locator('.board')).toBeVisible();
  await expect(boardRow).toBeFocused();
  await expect(page.locator('.settings-screen')).toHaveCount(0);
  await expect(nav).not.toHaveAttribute('aria-current', 'page');
});

test('Settings is available when the sidebar is collapsed', async ({ page, request }) => {
  const project = await openProject(page, request, 'Settings collapsed sidebar');
  await openSettings(page, project);
  await page.getByRole('button', { name: 'Hide sidebar' }).click();
  const settings = page.getByRole('navigation', { name: 'App settings' }).getByRole('button', { name: 'Settings' });
  await expect(settings).toBeVisible();
  await expect(settings).toHaveAttribute('title', 'Settings');
  await expect(settings).toHaveAttribute('aria-current', 'page');
});

test('adding or duplicating a board closes Settings and shows that board', async ({ page, request }) => {
  const project = await openProject(page, request, 'Settings board actions');
  await openSettings(page, project);
  const boards = page.getByRole('navigation', { name: 'Boards' });
  await page.getByLabel('Add new board', { exact: true }).click();
  await page.getByRole('button', { name: '5 ft Square Board' }).click();
  await expect(page.locator('.settings-screen')).toHaveCount(0);
  await expect(page.locator('.board')).toBeVisible();
  await expect(boards.getByRole('button', { name: 'Board 2', exact: true })).toHaveAttribute('aria-current', 'true');

  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  await boards.getByLabel('Actions for Blackstone Crossing', { exact: true }).click();
  await page.getByRole('button', { name: 'Duplicate board' }).click();
  await expect(page.locator('.settings-screen')).toHaveCount(0);
  await expect(page.locator('.board')).toBeVisible();
  await expect(boards.getByRole('button', { name: 'Blackstone Crossing Copy', exact: true })).toHaveAttribute('aria-current', 'true');
});

test('the copy button writes the address and announces success', async ({ page, request }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (text) => { window.copiedAddress = text; } },
    });
  });
  const project = await openProject(page, request, 'Settings copy');
  await openSettings(page, project);
  const address = page.getByRole('textbox', { name: 'Player view address' });
  const copy = page.getByRole('button', { name: 'Copy player view address' });
  await copy.click();
  const status = page.locator('.settings-screen [aria-live="polite"]');
  await expect(status).toHaveText('Copied');
  expect(await page.evaluate(() => window.copiedAddress)).toBe(await address.inputValue());
  await expect(copy.locator('.lucide-check')).toBeVisible();
  await expect(copy.locator('.lucide-copy')).toBeVisible();
  await expect(status).toBeEmpty();
});

test('without clipboard access the copy button leaves the address selected for manual copying', async ({ page, request }) => {
  await page.addInitScript(() => {
    delete Navigator.prototype.clipboard;
    document.execCommand = () => false;
  });
  const project = await openProject(page, request, 'Settings manual copy');
  await openSettings(page, project);
  expect(await page.evaluate(() => typeof navigator.clipboard)).toBe('undefined');
  await page.getByRole('button', { name: 'Copy player view address' }).click();
  await expect(page.locator('.settings-screen [aria-live="polite"]')).toHaveText('Press Ctrl+C or ⌘C to copy');
  const address = page.getByRole('textbox', { name: 'Player view address' });
  await expect(address).toBeFocused();
  expect(await address.evaluate((input) => input.value.substring(input.selectionStart, input.selectionEnd))).toBe(await address.inputValue());
});

test('the theme picker switches the app, survives a reload, and System follows the OS again', async ({ page, request }) => {
  const project = await openProject(page, request, 'Settings theme');
  await page.emulateMedia({ colorScheme: 'light' });
  await openSettings(page, project);
  const picker = page.getByRole('group', { name: 'Theme' });
  await expect(picker.getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('body')).toHaveClass(/light/);
  const card = page.locator('.settings-card').first();
  const lightSurface = await card.evaluate((node) => getComputedStyle(node).backgroundColor);
  await picker.getByRole('button', { name: 'Dark' }).click();
  await expect(page.locator('body')).toHaveClass(/dark/);
  await expect(picker.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true');
  expect(await card.evaluate((node) => getComputedStyle(node).backgroundColor)).not.toBe(lightSurface);
  expect(await page.evaluate(() => document.documentElement.style.colorScheme)).toBe('dark');
  await page.reload();
  await expect(page.locator('body')).toHaveClass(/dark/);
  await page.getByRole('button', { name: project.name, exact: true }).click();
  await page.getByRole('navigation', { name: 'App settings' }).getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Light' }).click();
  await expect(page.locator('body')).toHaveClass(/light/);
  await page.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'System' }).click();
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('body')).toHaveClass(/dark/);
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('body')).toHaveClass(/light/);
  expect(await page.evaluate(() => window.localStorage.getItem('tableforge.theme'))).toBeNull();
});

test('TV text size is saved on the host and scales the name pills and the board title on the player view', async ({ page, request, browser }) => {
  const project = await openProject(page, request, 'Settings tv', { tokens: [tok('kara', 4, 4, 'Kara')] });
  await openSettings(page, project);
  const picker = page.getByRole('group', { name: 'TV text size' });
  await expect(picker.getByRole('button', { name: 'Medium' })).toHaveAttribute('aria-pressed', 'true');

  const tv = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
  await tv.goto('/?view=player');
  const label = tv.locator('.token-label');
  const title = tv.locator('.board-title-button strong');
  await expect(label).toHaveText('Kara');
  const sizes = async () => ({ label: parseFloat(await label.evaluate((node) => getComputedStyle(node).fontSize)), title: parseFloat(await title.evaluate((node) => getComputedStyle(node).fontSize)) });
  const medium = await sizes();

  await picker.getByRole('button', { name: 'Large' }).click();
  await expect.poll(async () => (await (await request.get('/api/settings')).json()).tvTextSize).toBe('large');
  // The open TV window picks it up without a reload.
  await expect(tv.locator('.player-screen')).toHaveAttribute('data-tv-text', 'large', { timeout: 12000 });
  const large = await sizes();
  expect(large.title / medium.title).toBeCloseTo(1.35, 1);
  expect(large.label / medium.label).toBeCloseTo(1.35, 1);

  await picker.getByRole('button', { name: 'Small' }).click();
  await expect.poll(async () => (await (await request.get('/api/settings')).json()).tvTextSize).toBe('small');
  await tv.reload();
  await expect(tv.locator('.player-screen')).toHaveAttribute('data-tv-text', 'small');
  const small = await sizes();
  expect(small.title / medium.title).toBeCloseTo(0.85, 1);
  expect(small.label / medium.label).toBeCloseTo(0.85, 1);
  await tv.context().close();
});

test('Start in full screen is saved and the player window goes full screen on its first click on the board', async ({ page, request, browser }) => {
  const project = await openProject(page, request, 'Settings fullscreen', { tokens: [tok('kara', 4, 4, 'Kara')] });
  await openSettings(page, project);
  const toggle = page.getByRole('switch', { name: /Start in full screen/ });
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await expect.poll(async () => (await (await request.get('/api/settings')).json()).startFullScreen).toBe(true);

  const tv = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
  // A page opened from a link may be granted full screen once at load; make that case refuse,
  // so the test shows the click is what does it.
  await tv.addInitScript(() => {
    let clicked = false;
    window.addEventListener('pointerdown', () => { clicked = true; }, true);
    const real = Element.prototype.requestFullscreen;
    Element.prototype.requestFullscreen = function requestFullscreen(...args) {
      return clicked ? real.apply(this, args) : Promise.reject(new TypeError('Needs a user gesture'));
    };
  });
  await tv.goto('/?view=player');
  await expect(tv.locator('.token-label')).toHaveText('Kara');
  expect(await tv.evaluate(() => Boolean(document.fullscreenElement))).toBe(false);
  await tv.mouse.click(60, 500);
  await expect.poll(() => tv.evaluate(() => Boolean(document.fullscreenElement))).toBe(true);
  await tv.context().close();

  await toggle.uncheck();
  await expect.poll(async () => (await (await request.get('/api/settings')).json()).startFullScreen).toBe(false);
  const quiet = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
  await quiet.goto('/?view=player');
  await expect(quiet.locator('.token-label')).toHaveText('Kara');
  await quiet.mouse.click(60, 500);
  expect(await quiet.evaluate(() => Boolean(document.fullscreenElement))).toBe(false);
  await quiet.context().close();
});

test('the settings API keeps what it is sent and ignores the rest', async ({ request }) => {
  expect(await (await request.put('/api/settings', { data: { tvTextSize: 'large' } })).json()).toEqual({ tvTextSize: 'large', startFullScreen: false });
  expect(await (await request.put('/api/settings', { data: { startFullScreen: true, tvTextSize: 'huge', other: 1 } })).json()).toEqual({ tvTextSize: 'large', startFullScreen: true });
  expect(await (await request.get('/api/settings')).json()).toEqual({ tvTextSize: 'large', startFullScreen: true });
});

test('overlapping patches preserve both settings and array bodies are rejected', async ({ request }) => {
  const responses = await Promise.all([
    request.put('/api/settings', { data: { tvTextSize: 'large' } }),
    request.put('/api/settings', { data: { startFullScreen: true } }),
  ]);
  for (const response of responses) expect(response.ok()).toBe(true);
  expect((await request.put('/api/settings', { data: [] })).status()).toBe(400);
  expect(await (await request.get('/api/settings')).json()).toEqual({ tvTextSize: 'large', startFullScreen: true });
});

test('a failed save restores the last confirmed settings even when the recovery read fails', async ({ page, request }) => {
  const project = await openProject(page, request, 'Settings save error');
  await openSettings(page, project);
  const picker = page.getByRole('group', { name: 'TV text size' });
  const large = picker.getByRole('button', { name: 'Large' });
  await large.click();
  await expect.poll(async () => (await (await request.get('/api/settings')).json()).tvTextSize).toBe('large');

  await page.route('**/api/settings', (route) => route.fulfill({ status: 500 }));
  const toggle = page.getByRole('switch', { name: 'Start in full screen' });
  await toggle.click();
  await expect(page.getByRole('alert')).toContainText('That setting could not be saved');
  await expect(toggle).not.toBeChecked();
  await expect(large).toHaveAttribute('aria-pressed', 'true');
});
