import { expect, test as base } from '@playwright/test';
import { makeProject } from '../src/lib/board.js';

const tok = (id, x, y, label) => ({ id, x, y, label, color: '#3ea7ff', layer: 'player', size: 1, visible: true, lightingRules: '5e' });
const defaults = { tvTextSize: 'medium', startFullScreen: false, spellMotion: 'auto' };

const test = base.extend({
  createProject: async ({ request }, use) => {
    const ids = [];
    try {
      await use(async (name, { tokens = [] } = {}) => {
        const project = makeProject(name + ' ' + crypto.randomUUID().slice(0, 8));
        Object.assign(project.state.boards[0], { name: 'Blackstone Crossing', columns: 20, rows: 14, tileSize: 42, tokens, drawings: [], doors: [] });
        expect((await request.post('/api/projects', { data: project })).status()).toBe(201);
        ids.push(project.id);
        expect((await request.post('/api/projects/' + project.id + '/open')).ok()).toBe(true);
        return project;
      });
    } finally {
      for (const id of ids) await request.delete('/api/projects/' + id);
    }
  },
});

test.beforeEach(async ({ request }) => {
  expect((await request.put('/api/settings', { data: defaults })).ok()).toBe(true);
});

const settingsButton = (page) => page.getByRole('navigation', { name: 'App settings' }).getByRole('button', { name: 'Settings' });
const settingsDialog = (page) => page.getByRole('dialog', { name: 'Settings' });
const closeSettings = (page) => settingsDialog(page).getByRole('button', { name: 'Close settings' });

async function loadProject(page, project) {
  await page.goto('/');
  await page.getByRole('button', { name: project.name, exact: true }).click();
  await expect(page.locator('.board')).toBeVisible();
}

async function openSettings(page, project) {
  if (project) await loadProject(page, project);
  await settingsButton(page).press('Enter');
  await expect(settingsDialog(page)).toBeVisible();
}

test('Settings opens as a dialog over the visible board', async ({ page, createProject }) => {
  const project = await createProject('Settings nav');
  const viewport = { width: 1440, height: 900 };
  await page.setViewportSize(viewport);
  await page.emulateMedia({ colorScheme: 'light' });
  await loadProject(page, project);
  const nav = settingsButton(page);
  await expect(nav).toHaveAttribute('aria-haspopup', 'dialog');
  expect(await nav.getAttribute('aria-current')).toBeNull();

  await openSettings(page);
  const dialog = settingsDialog(page);
  await expect(page.locator('.board')).toBeVisible();
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  await expect(closeSettings(page)).toBeFocused();
  const closeBox = await closeSettings(page).boundingBox();
  expect(closeBox).toMatchObject({ width: 36, height: 36 });
  const box = await dialog.boundingBox();
  expect(box.width).toBe(640);
  expect(box.x + box.width / 2).toBeCloseTo(viewport.width / 2, 0);
  expect(box.y + box.height / 2).toBeCloseTo(viewport.height / 2, 0);

  await expect(dialog.getByRole('group', { name: 'Theme' })).toBeVisible();
  await expect(dialog.getByRole('group', { name: 'TV text size' })).toBeVisible();
  await expect(dialog.getByRole('switch', { name: 'Start in full screen' })).toBeVisible();
  await expect(dialog.getByRole('region', { name: 'About' })).toBeVisible();
  const address = dialog.getByRole('textbox', { name: 'Player view address' });
  await expect(address).toHaveValue(/\?view=player$/);
  await expect(address).toHaveAttribute('readonly', '');
  await address.focus();
  expect(await address.evaluate((input) => input.value.substring(input.selectionStart, input.selectionEnd))).toBe(await address.inputValue());
  await expect(dialog.locator('.btn-primary')).toHaveCount(0);
  await expect(dialog.getByText(/account|sign (in|out)|log ?(in|out)/i)).toHaveCount(0);
});

test('the close button, Escape and the scrim return focus to the Settings button', async ({ page, createProject }) => {
  const project = await createProject('Settings dismissal', { tokens: [tok('kara', 4, 4, 'Kara')] });
  await loadProject(page, project);
  await page.locator('.board').getByRole('button', { name: 'Kara', exact: true }).click();
  const selectedToken = page.getByRole('region', { name: 'Selected token' });
  await expect(selectedToken).toContainText('Kara');
  const board = page.getByRole('navigation', { name: 'Boards' }).getByRole('button', { name: 'Blackstone Crossing' });

  for (const dismiss of [
    () => closeSettings(page).click(),
    () => page.keyboard.press('Escape'),
    () => page.locator('.dialog-scrim').click({ position: { x: 10, y: 10 } }),
  ]) {
    await openSettings(page);
    await dismiss();
    await expect(settingsDialog(page)).toHaveCount(0);
    await expect(settingsButton(page)).toBeFocused();
    await expect(selectedToken).toContainText('Kara');
    await expect(board).toHaveAttribute('aria-current', 'true');
  }
});

test('Escape closes Settings and restores focus after clicking help text', async ({ page, createProject }) => {
  await openSettings(page, await createProject('Settings Escape outside focus'));
  const dialog = settingsDialog(page);
  await dialog.getByText("System follows this device's light or dark setting.").click();
  expect(await dialog.evaluate((node) => node.contains(document.activeElement))).toBe(false);

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(settingsButton(page)).toBeFocused();
});

test('clicking inside Settings or dragging from the address to the scrim keeps it open', async ({ page, createProject }) => {
  await openSettings(page, await createProject('Settings scrim drag'));
  const dialog = settingsDialog(page);
  await dialog.getByRole('heading', { name: 'Settings' }).click();
  await expect(dialog).toBeVisible();

  const address = dialog.getByRole('textbox', { name: 'Player view address' });
  await address.scrollIntoViewIfNeeded();
  const box = await address.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(10, 10, { steps: 5 });
  await page.mouse.up();
  await expect(dialog).toBeVisible();
});

test('Tab and Shift+Tab wrap focus inside Settings', async ({ page, createProject }) => {
  await openSettings(page, await createProject('Settings focus trap'));
  const dialog = settingsDialog(page);
  await expect(closeSettings(page)).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: 'Copy player view address' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(closeSettings(page)).toBeFocused();

  for (let index = 0; index < 14; index += 1) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate((node) => node.contains(document.activeElement))).toBe(true);
  }
});

test('Settings blocks board shortcuts and preserves the selected token and tool', async ({ page, createProject }) => {
  const project = await createProject('Settings board shortcuts', { tokens: [tok('kara', 4, 4, 'Kara')] });
  await loadProject(page, project);
  const token = page.locator('.board').getByRole('button', { name: 'Kara', exact: true });
  await token.click();
  const selectedToken = page.getByRole('region', { name: 'Selected token' });
  await expect(selectedToken).toContainText('Kara');
  const pan = page.getByRole('button', { name: 'Pan board', exact: true });
  await pan.click();
  await expect(pan).toHaveAttribute('aria-pressed', 'true');
  await expect(selectedToken).toContainText('Kara');
  const tokenBox = await token.boundingBox();

  await openSettings(page);
  for (const key of ['Delete', 'v', '?', 'b', 'i']) {
    await page.keyboard.press(key);
    await expect(settingsDialog(page)).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toHaveCount(0);
  }
  await closeSettings(page).click();
  await expect(token).toBeVisible();
  expect(await token.boundingBox()).toEqual(tokenBox);
  await expect(selectedToken).toContainText('Kara');
  await expect(pan).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Hide sidebar' })).toBeVisible();
  await expect(page.locator('.gm-shell')).not.toHaveClass(/\binspector-hidden\b/);
  await expect(page.getByRole('navigation', { name: 'Boards' }).getByRole('button', { name: 'Blackstone Crossing' })).toHaveAttribute('aria-current', 'true');
});

test('Settings is available when the sidebar is collapsed', async ({ page, createProject }) => {
  await loadProject(page, await createProject('Settings collapsed sidebar'));
  await page.getByRole('button', { name: 'Hide sidebar' }).click();
  const settings = settingsButton(page);
  await expect(settings).toBeVisible();
  await expect(settings).toHaveAttribute('title', 'Settings');
  await openSettings(page);
  await closeSettings(page).click();
  await expect(settingsDialog(page)).toHaveCount(0);
  await expect(settings).toBeFocused();
});

test('Settings keeps the header in place while the body scrolls and stacks Theme on narrow screens', async ({ page, createProject }) => {
  await page.setViewportSize({ width: 520, height: 600 });
  await openSettings(page, await createProject('Settings small window'));
  const dialog = settingsDialog(page);
  const body = dialog.locator('.settings-body');
  const header = dialog.locator('.dialog-header');
  expect((await dialog.boundingBox()).width).toBe(496);
  const headerTop = (await header.boundingBox()).y;
  const scroll = await body.evaluate((node) => {
    node.scrollTop = node.scrollHeight;
    return { height: node.scrollHeight, client: node.clientHeight, top: node.scrollTop };
  });
  expect(scroll.height).toBeGreaterThan(scroll.client);
  expect(scroll.top).toBeGreaterThan(0);
  expect(Math.abs(scroll.height - scroll.client - scroll.top)).toBeLessThanOrEqual(1);
  expect((await header.boundingBox()).y).toBe(headerTop);
  await expect(closeSettings(page)).toBeInViewport();

  await page.setViewportSize({ width: 360, height: 640 });
  await body.evaluate((node) => { node.scrollTop = 0; });
  expect(await body.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);
  const themeGroup = page.getByRole('group', { name: 'Theme', exact: true });
  const row = dialog.locator('.settings-row').filter({ has: themeGroup });
  const control = row.getByRole('group', { name: 'Theme', exact: true });
  const label = row.locator(':scope > div').first();
  expect((await control.boundingBox()).y).toBeGreaterThan((await label.boundingBox()).y);
});

test('the copy button writes the address and announces success', async ({ page, createProject }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (text) => { window.copiedAddress = text; } },
    });
  });
  const project = await createProject('Settings copy');
  await openSettings(page, project);
  const address = page.getByRole('textbox', { name: 'Player view address' });
  const copy = page.getByRole('button', { name: 'Copy player view address' });
  await copy.click();
  const status = page.locator('.settings-dialog [aria-live="polite"]');
  await expect(status).toHaveText('Copied');
  expect(await page.evaluate(() => window.copiedAddress)).toBe(await address.inputValue());
  await expect(copy.locator('.lucide-check')).toBeVisible();
  await expect(copy.locator('.lucide-copy')).toBeVisible();
  await expect(status).toBeEmpty();
});

test('without clipboard access the copy button leaves the address selected for manual copying', async ({ page, createProject }) => {
  await page.addInitScript(() => {
    delete Navigator.prototype.clipboard;
    document.execCommand = () => false;
  });
  const project = await createProject('Settings manual copy');
  await openSettings(page, project);
  expect(await page.evaluate(() => typeof navigator.clipboard)).toBe('undefined');
  await page.getByRole('button', { name: 'Copy player view address' }).click();
  await expect(page.locator('.settings-dialog [aria-live="polite"]')).toHaveText('Press Ctrl+C or ⌘C to copy');
  const address = page.getByRole('textbox', { name: 'Player view address' });
  await expect(address).toBeFocused();
  expect(await address.evaluate((input) => input.value.substring(input.selectionStart, input.selectionEnd))).toBe(await address.inputValue());
});

test('the theme picker switches the app, survives a reload, and System follows the OS again', async ({ page, createProject }) => {
  const project = await createProject('Settings theme');
  await page.emulateMedia({ colorScheme: 'light' });
  await openSettings(page, project);
  const picker = page.getByRole('group', { name: 'Theme' });
  await expect(picker.getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('body')).toHaveClass(/light/);
  const card = settingsDialog(page);
  const lightSurface = await card.evaluate((node) => getComputedStyle(node).backgroundColor);
  await picker.getByRole('button', { name: 'Dark' }).click();
  await expect(page.locator('body')).toHaveClass(/dark/);
  await expect(picker.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true');
  expect(await card.evaluate((node) => getComputedStyle(node).backgroundColor)).not.toBe(lightSurface);
  expect(await page.evaluate(() => document.documentElement.style.colorScheme)).toBe('dark');
  await page.reload();
  await expect(page.locator('body')).toHaveClass(/dark/);
  await page.getByRole('button', { name: project.name, exact: true }).click();
  await openSettings(page);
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

test('TV text size is saved on the host and scales the name pills and the board title on the player view', async ({ page, request, browser, createProject }) => {
  const project = await createProject('Settings tv', { tokens: [tok('kara', 4, 4, 'Kara')] });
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

test('Start in full screen is saved and the player window goes full screen on its first click on the board', async ({ page, request, browser, createProject }) => {
  const project = await createProject('Settings fullscreen', { tokens: [tok('kara', 4, 4, 'Kara')] });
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
  expect(await (await request.put('/api/settings', { data: { tvTextSize: 'large' } })).json()).toEqual({ ...defaults, tvTextSize: 'large', startFullScreen: false });
  expect(await (await request.put('/api/settings', { data: { startFullScreen: true, tvTextSize: 'huge', other: 1 } })).json()).toEqual({ ...defaults, tvTextSize: 'large', startFullScreen: true });
  expect(await (await request.get('/api/settings')).json()).toEqual({ ...defaults, tvTextSize: 'large', startFullScreen: true });
});

test('overlapping patches preserve both settings and array bodies are rejected', async ({ request }) => {
  const responses = await Promise.all([
    request.put('/api/settings', { data: { tvTextSize: 'large' } }),
    request.put('/api/settings', { data: { startFullScreen: true } }),
  ]);
  for (const response of responses) expect(response.ok()).toBe(true);
  expect((await request.put('/api/settings', { data: [] })).status()).toBe(400);
  expect(await (await request.get('/api/settings')).json()).toEqual({ ...defaults, tvTextSize: 'large', startFullScreen: true });
});

test('a failed save restores the last confirmed settings even when the recovery read fails', async ({ page, request, createProject }) => {
  const project = await createProject('Settings save error');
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
