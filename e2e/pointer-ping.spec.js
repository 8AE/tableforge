import { expect, test } from '@playwright/test';
import { makeBoard } from '../src/lib/board.js';
import { openGm, seed } from './spellHelpers.js';

const ready = (tv) => expect(tv.locator('.pointer-overlay')).toHaveAttribute('data-connected', 'true');
const ping = (page) => page.locator('.pointer-ping');
const laser = (page) => page.locator('.pointer-laser');

async function openPair(page, context, project) {
  await openGm(page, project);
  const tv = await context.newPage();
  await tv.goto('/?view=player');
  await ready(tv);
  await page.keyboard.press('g');
  await expect(page.getByRole('button', { name: 'Pointer', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const board = await page.locator('.board-gm').boundingBox();
  await page.mouse.move(board.x + board.width * 0.4, board.y + board.height * 0.4);
  return tv;
}

async function click(page) {
  const posted = page.waitForResponse((response) => response.url().endsWith('/api/live/pointer')
    && response.request().postDataJSON()?.kind === 'ping');
  await page.mouse.down();
  await page.mouse.up();
  expect((await posted).status()).toBe(204);
  await expect(ping(page).last()).toBeAttached();
}

test('G pings both boards without saving, and reload does not replay a ping', async ({ page, context, request }) => {
  const project = await seed(request, 'Pointer ping', () => {});
  const tv = await openPair(page, context, project);
  const saves = [];
  page.on('request', (req) => {
    if (req.method() === 'PUT' && req.url().includes('/api/projects/')) saves.push(req.url());
  });
  await click(page);
  await expect(ping(tv).locator('.pointer-dot')).toBeVisible();
  const board = await tv.locator('.board-player').boundingBox();
  const dot = await ping(tv).locator('.pointer-dot').boundingBox();
  expect(Math.abs(dot.x + dot.width / 2 - board.x - board.width * 0.4)).toBeLessThan(3);
  expect(Math.abs(dot.y + dot.height / 2 - board.y - board.height * 0.4)).toBeLessThan(3);
  await page.keyboard.press('Enter');
  await expect(ping(tv)).toHaveCount(2);
  await tv.reload();
  await ready(tv);
  await expect(ping(tv)).toHaveCount(0);
  await page.reload();
  await page.getByRole('button', { name: project.name, exact: true }).click();
  await expect(page.locator('.board-gm')).toBeVisible();
  await expect(ping(page)).toHaveCount(0);
  expect(saves).toEqual([]);
});

test('held laser follows the GM and clears on release and tool change', async ({ page, context, request }) => {
  const project = await seed(request, 'Pointer laser', () => {});
  const tv = await openPair(page, context, project);
  await page.mouse.down();
  await expect(laser(page).locator('.pointer-dot')).toBeVisible();
  await expect(laser(tv).locator('.pointer-dot')).toBeVisible();
  const before = await laser(tv).locator('.pointer-dot').boundingBox();
  const board = await page.locator('.board-gm').boundingBox();
  await page.mouse.move(board.x + board.width * 0.6, board.y + board.height * 0.4, { steps: 10 });
  await expect.poll(async () => (await laser(tv).locator('.pointer-dot').boundingBox())?.x).toBeGreaterThan(before.x + 20);
  await page.mouse.up();
  await expect(laser(page)).toHaveCount(0);
  await expect(laser(tv)).toHaveCount(0, { timeout: 1200 });
  await page.mouse.down();
  await expect(laser(tv)).toHaveCount(1);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(laser(page)).toHaveCount(0);
  await expect(laser(tv)).toHaveCount(0, { timeout: 1200 });
  await page.mouse.up();
  await page.mouse.down();
  await expect(laser(tv)).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(laser(tv)).toHaveCount(0, { timeout: 1200 });
  await page.mouse.up();
  await expect(ping(tv)).toHaveCount(0);
});

test('blackout drops pings without replay and another board ignores them', async ({ page, context, request }) => {
  const other = makeBoard('Other pointer board');
  const project = await seed(request, 'Pointer gates', (_, campaign) => campaign.state.boards.push(other));
  const tv = await openPair(page, context, project);
  await page.keyboard.press('k');
  await expect(tv.locator('.player-screen')).toHaveAttribute('data-stage', 'blackout');
  await click(page);
  await expect(tv.locator('.player-screen')).toBeEmpty();
  await page.keyboard.press('k');
  await ready(tv);
  await expect(ping(tv)).toHaveCount(0);
  await page.getByRole('navigation', { name: 'Boards' }).getByRole('button', { name: other.name, exact: true }).click();
  await page.keyboard.press('g');
  const board = await page.locator('.board-gm').boundingBox();
  await page.mouse.move(board.x + board.width / 2, board.y + board.height / 2);
  await click(page);
  // A later matching frame confirms the stream has processed the other board's ping.
  const data = { kind: 'laser', id: 'marker', boardId: project.state.playerBoardId, x: 1, y: 1, t: Date.now() };
  expect((await request.post('/api/live/pointer', { data })).status()).toBe(204);
  await expect(laser(tv)).toHaveCount(1);
  await expect(ping(tv)).toHaveCount(0);
});

test('reduced motion holds static rings until removal', async ({ page, context, request }) => {
  const project = await seed(request, 'Pointer reduced', () => {});
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const tv = await openPair(page, context, project);
  await tv.emulateMedia({ reducedMotion: 'reduce' });
  await expect(tv.locator('.player-screen')).toHaveAttribute('data-motion', 'reduced');
  await expect(page.locator('.gm-shell')).toHaveAttribute('data-motion', 'reduced');
  await click(page);
  for (const screen of [page, tv]) {
    await expect(ping(screen)).toHaveCSS('animation-name', 'none');
    await expect(ping(screen).locator('.ping-ring').first()).toHaveCSS('animation-name', 'none');
    await expect(ping(screen)).toHaveCSS('opacity', '1');
  }
  await expect(ping(tv)).toHaveCount(0, { timeout: 3000 });
  await expect(ping(page)).toHaveCount(0);
});

test('hidden TV drops frames and low-power rings fade without scaling', async ({ page, context, request }) => {
  const project = await seed(request, 'Pointer visibility', () => {});
  const tv = await openPair(page, context, project);
  await tv.goto('/?view=player&motion=low-power');
  await ready(tv);
  const visibility = (value) => tv.evaluate((state) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
    document.dispatchEvent(new Event('visibilitychange'));
  }, value);
  await visibility('hidden');
  await expect(tv.locator('.pointer-overlay')).toHaveAttribute('data-connected', 'false');
  await click(page);
  await visibility('visible');
  await ready(tv);
  await expect(ping(tv)).toHaveCount(0);
  await click(page);
  await expect(ping(tv)).toHaveCSS('animation-name', 'ping-fade');
  await expect(ping(tv)).toHaveCSS('animation-duration', '2s');
  await expect(ping(tv).locator('.ping-ring').first()).toHaveCSS('animation-name', 'none');
});
