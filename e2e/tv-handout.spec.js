import { expect, test } from '@playwright/test';
import { fireball, openGm, seed, token } from './spellHelpers.js';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const radio = (dialog, name) => dialog.getByRole('radio', { name, exact: true });
const headers = { 'X-Tableforge-Player-Id': 'd'.repeat(32) };
const unique = (name) => name + ' ' + crypto.randomUUID().slice(0, 8);
const library = (page) => page.getByRole('dialog', { name: 'Handouts' });

async function openLibrary(page, covered = false) {
  await button(page, covered ? 'TV stage' : 'TV: Board').click();
  await page.getByRole('menuitem', { name: 'Handout...' }).click();
  await expect(library(page)).toBeVisible();
  return library(page);
}

async function picture(page, name, mimeType = 'image/png', width = 48) {
  const bytes = await page.evaluate(({ mimeType, width }) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = 32;
    canvas.getContext('2d').fillRect(0, 0, width, 32);
    return canvas.toDataURL(mimeType).split(',')[1];
  }, { mimeType, width });
  return { name, mimeType, buffer: Buffer.from(bytes, 'base64') };
}

async function upload(dialog, file) {
  await dialog.locator('input[type=file]').setInputFiles(file);
  await expect(radio(dialog, file.name)).toBeChecked();
}

async function action(dialog, name, item) {
  await button(dialog, 'Actions for ' + name).click();
  await dialog.getByRole('menuitem', { name: item }).click();
}

test('handout formats, keyboard selection, rename, undo and picker isolation', async ({ page, request }) => {
  const project = await seed(request, unique('Handout picker'), (board) => { board.tokens = [token('Kara', 6, 5)]; });
  const endpoint = `/api/projects/${project.id}/assets`;
  const map = await picture(page, 'land.png');
  expect((await request.post(endpoint, { multipart: { category: 'map', file: map } })).status()).toBe(201);
  await openGm(page, project);
  const dialog = await openLibrary(page);
  await expect(button(dialog, 'Close handouts')).toBeFocused();
  await expect(button(dialog, 'Show on TV')).toBeDisabled();
  const file = dialog.locator('input[type=file]');
  for (const [name, mimeType] of [['bad.svg', 'image/svg+xml'], ['bad.txt', 'text/plain']]) {
    await file.setInputFiles({ name, mimeType, buffer: Buffer.from('bad') });
    await expect(dialog.getByRole('alert')).toHaveText("That file type isn't supported. Use PNG, JPEG or WebP.");
  }
  await upload(dialog, await picture(page, 'letter.png'));
  await upload(dialog, await picture(page, 'secret.jpeg', 'image/jpeg'));
  await upload(dialog, await picture(page, 'clue.webp', 'image/webp'));
  await expect(dialog.getByText('3 images')).toBeVisible();
  await radio(dialog, 'clue.webp').press('ArrowLeft');
  await expect(radio(dialog, 'secret.jpeg')).toBeChecked();
  await action(dialog, 'secret.jpeg', 'Rename');
  const field = dialog.getByRole('textbox', { name: 'Handout name' });
  await field.fill('Discard');
  await field.press('Escape');
  await action(dialog, 'secret.jpeg', 'Rename');
  await field.fill('  Riddle  ');
  await field.press('Enter');
  await expect(radio(dialog, 'Riddle')).toBeChecked();
  await action(dialog, 'Riddle', 'Delete');
  await expect(radio(dialog, 'Riddle')).toHaveCount(0);
  await button(dialog, 'Undo').click();
  await expect(radio(dialog, 'Riddle')).toBeVisible();
  await button(dialog, 'Cancel').click();
  await button(page, 'TV: Board').click();
  await page.getByRole('menuitem', { name: 'Splash card...' }).click();
  const splash = page.getByRole('dialog', { name: 'Splash card' });
  await button(splash, 'Choose image').click();
  await expect(button(splash, 'Riddle')).toBeVisible();
  await button(splash, 'Cancel').click();
  await button(page.locator('.board-gm'), 'Kara').click();
  await page.getByText('Pick image from project assets', { exact: true }).click();
  await expect(page.locator('.asset-picker-grid button')).toHaveText(['land.png']);
  await page.getByRole('tab', { name: 'Board setup' }).click();
  await button(page, 'Choose from Project Assets').click();
  await expect(page.locator('.background-picker-option strong')).toHaveText(['land.png']);
  await page.getByRole('tab', { name: 'Assets', exact: true }).click();
  await expect(page.locator('.project-asset-card strong')).toHaveText(['land.png']);
});

test('reveal pauses spell frames, preserves history and keeps dismissed art private', async ({ page, context, request }) => {
  const project = await seed(request, unique('TV letter'), (board) => {
    board.tokens = [token('Kara', 6, 5)];
    board.effects = [fireball];
  });
  const player = async () => (await (await page.request.get('/api/projects', { headers })).json())
    .projects?.find(({ id }) => id === project.id);
  await openGm(page, project);
  await button(page.locator('.board-gm'), 'Kara').click();
  const label = page.getByRole('region', { name: 'Selected token' }).getByLabel('Label', { exact: true });
  await label.fill('Changed');
  await label.blur();
  const dialog = await openLibrary(page);
  await upload(dialog, await picture(page, 'letter.png', 'image/png', 3200));
  await dialog.getByPlaceholder('Optional caption').fill('  Royal seal  ');
  const tv = await context.newPage();
  await tv.route('**/api/settings', (route) => route.fulfill({ json: { spellMotion: 'auto', tvTextSize: 'medium' } }));
  await tv.addInitScript(() => {
    Object.defineProperty(navigator, 'hardwareConcurrency', { value: 8 });
    const raf = window.requestAnimationFrame.bind(window);
    const callbacks = new WeakSet();
    window.loopFrames = 0;
    window.requestAnimationFrame = (callback) => {
      if (callbacks.has(callback)) window.loopFrames++;
      callbacks.add(callback);
      return raf(callback);
    };
    window.sampleFrames = async () => {
      const before = window.loopFrames;
      for (let i = 0; i < 8; i++) await new Promise(raf);
      return window.loopFrames - before;
    };
  });
  await tv.goto('/?view=player');
  await expect(tv.locator('.spell-effects-layer.full .fx').first()).toBeAttached();
  await expect.poll(() => tv.evaluate(() => window.loopFrames)).toBeGreaterThan(2);
  await button(dialog, 'Show on TV').click();
  const resume = button(page, 'TV is showing Handout. Return to board.');
  await expect(resume).toBeVisible();
  const art = tv.locator('.tv-handout img');
  await expect(art).toHaveCSS('object-fit', 'contain');
  await expect.poll(() => art.evaluate((node) => node?.naturalWidth)).toBe(2560);
  await expect(tv.locator('.handout-caption')).toHaveText('Royal seal');
  await expect(tv.locator('.map-token, canvas, .board-player, .spell-effects-layer')).toHaveCount(0);
  expect(await tv.evaluate(() => window.sampleFrames())).toBe(0);
  await page.keyboard.press('Control+z');
  await expect(label).toHaveValue('Kara');
  await expect(resume).toBeVisible();
  await expect.poll(async () => (await player())?.state?.tvStage?.handout?.caption).toBe('Royal seal');
  const revealed = await player();
  expect(revealed.assets).toHaveLength(1);
  expect(revealed.assets[0]).toMatchObject({ category: 'handout', name: 'letter.png' });
  expect(revealed.assets[0].thumbnail).toBeUndefined();
  expect(await (await page.request.get(`/api/projects/${project.id}/assets`, { headers })).json())
    .toEqual({ assets: revealed.assets });
  await tv.evaluate(() => {
    window.replayed = false;
    new MutationObserver(() => {
      if (document.querySelector('.fx.is-cast')) window.replayed = true;
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  });
  await openLibrary(page, true);
  await expect(button(dialog, 'Update TV')).toBeEnabled();
  await button(dialog, 'Dismiss handout').click();
  await expect(tv.locator('.token-label')).toHaveText('Kara');
  await expect(tv.locator('.spell-effects-layer .fx').first()).toBeAttached();
  expect(await tv.evaluate(() => window.replayed)).toBe(false);
  await expect.poll(async () => (await player())?.state?.tvStage).toEqual({ mode: 'board' });
  const hidden = await player();
  expect(hidden.assets).toEqual([]);
  expect(JSON.stringify(hidden)).not.toContain(revealed.assets[0].id);
  expect(JSON.stringify(hidden)).not.toMatch(/Royal seal|letter.png/);
  expect(await (await page.request.get(`/api/projects/${project.id}/assets`, { headers })).json()).toEqual({ assets: [] });
  await openLibrary(page);
  await button(dialog, 'Show on TV').click();
  await expect(art).toBeVisible();
  await page.keyboard.press('k');
  await expect(tv.locator('.board-player')).toBeVisible();
  await openLibrary(page);
  await button(dialog, 'Show on TV').click();
  await expect(art).toBeVisible();
  await openLibrary(page, true);
  await action(dialog, 'letter.png', 'Delete');
  const confirm = page.getByRole('dialog', { name: 'Delete this handout?' });
  await expect(confirm).toContainText('It is on the TV now. The TV will return to the board.');
  await expect(button(confirm, 'Cancel')).toBeFocused();
  await button(confirm, 'Delete').click();
  await expect(dialog.getByText(/No handouts yet/)).toBeVisible();
  await expect(tv.locator('.board-player')).toBeVisible();
});

for (const motion of ['low-power', 'reduced']) {
  test(`handouts swap instantly in ${motion} at narrow GM width`, async ({ page, context, request }) => {
    const project = await seed(request, unique('Handout ' + motion), () => {});
    await page.setViewportSize({ width: 380, height: 850 });
    await openGm(page, project);
    const tv = await context.newPage();
    await tv.goto('/?view=player&motion=' + motion);
    await expect(tv.locator('.board-player')).toBeVisible();
    await tv.evaluate(() => {
      window.transitions = 0;
      const start = document.startViewTransition?.bind(document);
      if (start) document.startViewTransition = (...args) => { window.transitions++; return start(...args); };
    });
    const dialog = await openLibrary(page);
    await upload(dialog, await picture(page, 'small.png'));
    expect(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await button(dialog, 'Show on TV').click();
    await expect(tv.locator('.player-screen')).toHaveAttribute('data-motion', motion);
    await expect(tv.locator('.tv-handout img')).toHaveCSS('width', '48px');
    await expect(tv.locator('.tv-handout')).toHaveCSS('transition-duration', '0s');
    await expect(tv.locator('.tv-handout')).toHaveCSS('animation-name', 'none');
    await page.keyboard.press('k');
    await expect(tv.locator('.board-player')).toBeVisible();
    expect(await tv.evaluate(() => window.transitions)).toBe(0);
  });
}
