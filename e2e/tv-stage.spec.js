import { expect, test } from '@playwright/test';
import { fireball, openGm, seed, token } from './spellHelpers.js';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const resume = (page, mode) => button(page, `TV is showing ${mode}. Return to board.`);
const screen = (tv) => tv.locator('.player-screen');
const boardContent = '.map-token, canvas, .board-player, .tv-turns, .player-hud, .spell-effects-layer, .map-viewport';
const playerHeaders = { 'X-Tableforge-Player-Id': 'b'.repeat(32) };

async function readProject(request, project, headers) {
  const { projects } = await (await request.get('/api/projects', { headers })).json();
  return projects?.find(({ id }) => id === project.id);
}

async function readState(request, project, headers) {
  return (await readProject(request, project, headers))?.state;
}

async function expectStageAboveLayers(page) {
  const topbar = await page.locator('.gm-topbar').boundingBox();
  const pill = await page.locator('.stage-control').boundingBox();
  const layers = await page.locator('.layer-switcher').boundingBox();
  expect(pill.x).toBeGreaterThanOrEqual(0);
  expect(pill.x + pill.width).toBeLessThanOrEqual(page.viewportSize().width);
  expect(pill.y + pill.height).toBeLessThanOrEqual(layers.y);
  expect(topbar.y + topbar.height).toBeLessThanOrEqual(layers.y);
}

async function editor(page, covered = false) {
  await button(page, covered ? 'TV stage' : 'TV: Board').click();
  const menu = page.getByRole('menu', { name: 'Show on TV' });
  await expect(menu.getByRole('menuitem', { name: 'Handout...' })).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Splash card...' }).click();
  return page.getByRole('dialog', { name: 'Splash card' });
}

async function expectBlackout(tv) {
  await expect(screen(tv)).toHaveAttribute('data-stage', 'blackout');
  await expect(screen(tv)).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  await expect(screen(tv)).toBeEmpty();
  await expect(tv.locator(boardContent)).toHaveCount(0);
}

test('old saves start on board, K respects focus, cover survives reload and undo, and return shows edits without casting', async ({ page, context, request }) => {
  const project = await seed(request, 'TV stage legacy board', (board, campaign) => {
    delete campaign.state.tvStage;
    board.tokens = [token('Kara', 6, 5)];
    board.effects = [fireball];
  });
  await openGm(page, project);
  const tv = await context.newPage();
  await tv.goto('/?view=player&motion=full');
  await expect(tv.locator('.token-label')).toHaveText('Kara');
  const board = button(page, 'TV: Board');
  await expect(board).toBeVisible();
  await button(page.locator('.project-sidebar'), 'Keyboard shortcuts').click();
  const shortcuts = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(shortcuts.locator('.shortcut-row').filter({ hasText: 'Blackout' }).locator('kbd')).toHaveText('K');
  await page.keyboard.press('k');
  await button(shortcuts, 'Close keyboard shortcuts').click();
  await expect(board).toBeVisible();

  const label = page.getByRole('region', { name: 'Selected token' }).getByLabel('Label', { exact: true });
  await button(page.locator('.board-gm'), 'Kara').click();
  await label.fill('Before');
  await label.press('k');
  await expect(label).toHaveValue('Beforek');
  await label.blur();
  await expect(board).toBeVisible();
  for (const key of ['Shift+K', 'Control+k', 'Meta+k', 'Alt+k']) {
    await page.keyboard.press(key);
    await expect(board).toBeVisible();
  }
  await page.keyboard.press('k');
  await expect(resume(page, 'Blackout')).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(label).toHaveValue('Before');
  await page.keyboard.press('Control+Shift+z');
  await expect(label).toHaveValue('Beforek');
  await expect(resume(page, 'Blackout')).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(label).toHaveValue('Before');
  await expect(resume(page, 'Blackout')).toBeVisible();
  await expectBlackout(tv);
  await expect.poll(async () => (await readState(request, project))?.boards?.[0]?.tokens?.[0]?.label).toBe('Before');
  await tv.reload();
  await expectBlackout(tv);
  await page.reload();
  // The GM starts at the campaign launcher on reload.
  await button(page, project.name).click();
  await expect(resume(page, 'Blackout')).toBeVisible();
  await page.keyboard.press('k');
  await expect(tv.locator('.token-label')).toHaveText('Before');
  await board.click();
  await page.getByRole('menuitem', { name: 'Blackout' }).click();
  await expectBlackout(tv);
  await button(page.locator('.board-gm'), 'Before').click();
  await label.fill('After');
  await expect.poll(async () => (await readState(request, project))?.boards?.[0]?.tokens?.[0]?.label).toBe('After');
  await expectBlackout(tv);
  await tv.evaluate(() => {
    window.replayed = false;
    new MutationObserver(() => {
      if (document.querySelector('.fx.is-cast')) window.replayed = true;
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  });
  await resume(page, 'Blackout').click();
  await expect(tv.locator('.token-label')).toHaveText('After');
  await expect(tv.locator('.spell-effects-layer .fx').first()).toBeAttached();
  expect(await tv.evaluate(() => window.replayed)).toBe(false);
});

test('splash preview, cancel, text size, per-player screens and private fields', async ({ page, context, request }) => {
  const project = await seed(request, 'Splash on personal screens', (board) => {
    board.tokens = [token('Kara', 3, 5, { controlledBy: 'Sam' })];
    board.lighting = { ...board.lighting, enabled: true, partyVision: 'per-player', ambient: 'bright' };
  });
  const original = (await (await request.get('/api/settings')).json()).tvTextSize;
  const size = async (tvTextSize) => expect((await request.put('/api/settings', { data: { tvTextSize } })).ok()).toBe(true);
  try {
    await size('medium');
    await openGm(page, project);
    const tv = await context.newPage();
    await tv.goto('/?view=player&player=Sam&motion=full');
    await expect(tv.locator('.board-player')).toBeVisible();
    const dialog = await editor(page);
    await expect(button(dialog, 'Close splash card')).toBeFocused();
    await page.keyboard.press('k');
    const title = dialog.getByRole('textbox', { name: 'Title', exact: true });
    await title.fill('Intermission');
    await dialog.getByRole('textbox', { name: 'Subtitle' }).fill('Back at eight');
    await expect(dialog.getByText('12 / 80')).toBeVisible();
    await expect(dialog.locator('.sp-prev h1')).toHaveText('Intermission');
    await button(dialog, 'Dark').click();
    await expect(dialog.locator('.tv-splash')).toHaveCSS('background-color', 'rgb(33, 33, 33)');
    await button(dialog, 'Show on TV').click();
    const heading = tv.locator('.tv-splash h1');
    await expect(heading).toHaveText('Intermission');
    await expect(tv.locator('.tv-splash p')).toHaveText('Back at eight');
    await expect(heading).toHaveCSS('font-size', '72px');
    await expect(tv.locator(boardContent)).toHaveCount(0);
    await size('large');
    await tv.reload();
    await expect(heading).toHaveCSS('font-size', '97.2px');
    await expect(tv.locator('.tv-splash p')).toHaveCSS('font-size', '43.2px');
    await editor(page, true);
    await expect(button(dialog, 'Update TV')).toBeVisible();
    await title.fill('Discard this');
    await button(dialog, 'Cancel').click();
    await expect(resume(page, 'Splash')).toBeVisible();
    for (const mode of ['board', 'blackout']) {
      await page.keyboard.press('k');
      await expect(screen(tv)).toHaveAttribute('data-stage', mode);
      await expect.poll(async () => (await readState(request, project, playerHeaders))?.tvStage).toEqual({ mode });
      expect((await readState(request, project))?.tvStage?.splash?.title).toBe('Intermission');
      expect(await tv.content()).not.toMatch(/Intermission|Back at eight|Discard this/);
    }
    await expectBlackout(tv);
  } finally {
    await size(original);
  }
});

for (const motion of ['low-power', 'reduced']) {
  test(`${motion} swaps stages without motion at a narrow GM width`, async ({ page, context, request }) => {
    const project = await seed(request, 'TV motion ' + motion, () => {});
    await page.setViewportSize({ width: 380, height: 850 });
    await openGm(page, project);
    const tv = await context.newPage();
    await tv.goto('/?view=player&motion=' + motion);
    await expect(tv.locator('.board-player')).toBeVisible();
    await expectStageAboveLayers(page);
    await page.keyboard.press('k');
    await expect(resume(page, 'Blackout')).toBeVisible();
    await expectStageAboveLayers(page);
    await resume(page, 'Blackout').click();
    await tv.evaluate(() => {
      window.transitions = 0;
      const start = document.startViewTransition?.bind(document);
      if (start) document.startViewTransition = (...args) => { window.transitions++; return start(...args); };
    });
    const dialog = await editor(page);
    await button(dialog, 'Show on TV').click();
    await expect(tv.locator('.tv-splash .logo-mark')).toBeVisible();
    await expect(screen(tv)).toHaveAttribute('data-motion', motion);
    for (const node of [screen(tv), tv.locator('.tv-splash')]) {
      await expect(node).toHaveCSS('transition-duration', '0s');
      await expect(node).toHaveCSS('animation-name', 'none');
    }
    await expectStageAboveLayers(page);
    await resume(page, 'Splash').click();
    await expect(tv.locator('.board-player')).toBeVisible();
    expect(await tv.evaluate(() => window.transitions)).toBe(0);
  });
}

test('splash backgrounds use project images and Remove applies on Update TV', async ({ page, context, request }) => {
  const project = await seed(request, 'TV splash backgrounds', () => {});
  await openGm(page, project);
  const tv = await context.newPage();
  await tv.goto('/?view=player');
  const dialog = await editor(page);
  const file = dialog.locator('input[type=file]');
  await file.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('notes') });
  await expect(dialog.getByRole('alert')).toContainText('PNG, JPEG or WebP only');
  const buffer = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 4;
    canvas.getContext('2d').fillRect(0, 0, 4, 4);
    return canvas.toDataURL().split(',')[1];
  });
  const upload = await request.post(`/api/projects/${project.id}/assets`, {
    multipart: { assetType: 'image', file: { name: 'dawn.png', mimeType: 'image/png', buffer: Buffer.from(buffer, 'base64') } },
  });
  expect(upload.status()).toBe(201);
  const { asset } = await upload.json();
  await file.setInputFiles({ name: 'night.png', mimeType: 'image/png', buffer: Buffer.from(buffer, 'base64') });
  await expect(dialog.locator('.sp-prev img')).toBeVisible();
  await button(dialog, 'Remove').click();
  const player = () => readProject(request, project, playerHeaders);
  const playerAssets = async () => (await request.get(`/api/projects/${project.id}/assets`, { headers: playerHeaders })).json();
  expect(await player()).toMatchObject({ assets: [], state: { tvStage: { mode: 'board' } } });
  expect(await playerAssets()).toEqual({ assets: [] });
  await button(dialog, 'Choose image').click();
  await button(dialog, 'dawn.png').click();
  await button(dialog, 'Show on TV').click();
  const image = tv.locator('.tv-splash img');
  await expect.poll(async () => (await player()).assets).toEqual([asset]);
  expect(await playerAssets()).toEqual({ assets: [asset] });
  await expect(image).toHaveAttribute('src', asset.path);
  await expect(image).toHaveCSS('object-fit', 'cover');
  await expect.poll(() => image.evaluate((node) => node?.naturalWidth)).toBe(4);
  await editor(page, true);
  await button(dialog, 'Remove').click();
  await expect(image).toBeVisible();
  await button(dialog, 'Update TV').click();
  await expect(tv.locator('.tv-splash .logo-mark')).toBeVisible();
  await expect(image).toHaveCount(0);
});
