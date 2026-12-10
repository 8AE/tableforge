import { expect, test } from '@playwright/test';
import { makeProject } from '../src/lib/board.js';
import { installFakeUpdates, pushUpdate } from './helpers/fakeUpdates.js';

const viewport = { width: 1440, height: 900 };
const region = (page) => page.locator('.update-region');
const notice = (page) => region(page).locator('.update-notice');
const calls = (page) => page.evaluate(() => window.__updateCalls);
const newest = 'Tableforge is up to date';

async function openLauncher(page, colorScheme = 'light', reducedMotion = 'no-preference') {
  await page.setViewportSize(viewport);
  await page.emulateMedia({ colorScheme, reducedMotion });
  await installFakeUpdates(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Open a project' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Check for updates' })).toBeVisible();
  await expect(page.locator('body')).toHaveClass(new RegExp(`\\b${colorScheme}\\b`));
  await expect(region(page)).toHaveAttribute('role', 'status');
  await expect(region(page)).toHaveAttribute('aria-live', 'polite');
  await expect(notice(page)).toHaveCount(0);
}

const cases = [
  { status: 'checking', title: 'Checking for updates…', glyph: '.update-spin' },
  { status: 'up-to-date', title: newest, glyph: '.lucide-circle-check', tone: 'ok' },
  {
    status: 'available', title: 'Tableforge 9.9.9 is available', glyph: '.lucide-download',
    state: { mode: 'manual', version: '9.9.9' }, action: 'Open release page', later: true,
  },
  {
    status: 'downloading', title: 'Downloading Tableforge 9.9.9', glyph: '.lucide-download', noClose: true,
    state: { version: '9.9.9', percent: 42, transferred: 42 * 1024 ** 2, total: 100 * 1024 ** 2, bytesPerSecond: 2 * 1024 ** 2 },
  },
  {
    status: 'ready', title: 'Tableforge 9.9.9 is ready to install', glyph: '.lucide-circle-check',
    tone: 'ok', state: { version: '9.9.9' }, action: 'Restart to install', later: true,
  },
  { status: 'error', title: 'Update check failed', glyph: '.lucide-triangle-alert', tone: 'bad', action: 'Try again' },
  {
    status: 'installing', title: 'Installing Tableforge 9.9.9…', glyph: '.update-spin',
    state: { version: '9.9.9' }, noClose: true,
  },
  {
    status: 'error', title: 'Update needs a manual install', glyph: '.lucide-triangle-alert',
    tone: 'warn', state: { version: '9.9.9', message: 'Download the installer from the release page.' },
    action: 'Open release page', extraAction: 'Dismiss',
  },
];

for (const theme of ['light', 'dark']) {
  for (const { status, title, glyph, tone, state, action, later, extraAction, noClose } of cases) {
    test(`${title} displays the update toast in ${theme} mode`, async ({ page }) => {
      await openLauncher(page, theme);
      const liveRegion = await region(page).elementHandle();
      await pushUpdate(page, { status, ...state });

      const toast = notice(page);
      await expect(toast.locator('.update-title')).toHaveText(title);
      expect(await liveRegion.evaluate((node) => node === document.querySelector('.update-region'))).toBe(true);
      await expect(region(page)).toHaveCSS('position', 'fixed');
      await expect.poll(async () => {
        const box = await toast.boundingBox();
        return [box.x, box.width, viewport.height - box.y - box.height].map(Math.round);
      }).toEqual([20, 380, 20]);
      const icon = toast.locator('.update-icon');
      await expect(icon.locator(glyph)).toBeVisible();
      await expect(icon).toHaveCSS('border-radius', '50%');
      expect(await icon.boundingBox()).toMatchObject({ width: 32, height: 32 });
      if (tone) await expect(toast).toHaveClass(new RegExp(`\\bupdate-${tone}\\b`));
      else await expect(toast).toHaveClass('update-notice');

      const close = toast.getByRole('button', { name: 'Dismiss update message' });
      if (noClose) await expect(close).toHaveCount(0);
      else await expect(close).toBeVisible();
      const actions = toast.locator('.update-actions').getByRole('button');
      await expect(actions).toHaveCount(Number(Boolean(action)) + Number(Boolean(later || extraAction)));
      if (action) {
        const button = toast.getByRole('button', { name: action, exact: true });
        await expect(button).toBeVisible();
        await expect(button).toHaveClass(/\bbtn-secondary\b/);
        await expect(button).toHaveCSS('border-radius', '999px');
      }
      if (later || extraAction) {
        const button = toast.getByRole('button', { name: extraAction ?? 'Later', exact: true });
        await expect(button).toBeVisible();
        await expect(button).toHaveCSS('border-radius', '999px');
      }
      if (status === 'downloading') {
        const progress = toast.getByRole('progressbar', { name: 'Update download progress' });
        await expect(progress).toHaveAttribute('aria-valuenow', '42');
        await expect(toast.locator('.update-meta')).toHaveText('42% · 42.0 MB of 100.0 MB · 2.0 MB/s');
      }
      if (action === 'Try again') {
        await toast.getByRole('button', { name: 'Try again' }).click();
        expect(await calls(page)).toEqual(['check']);
        await expect(toast.locator('.update-title')).toHaveText('Checking for updates…');
      }
    });
  }
}

test('the up-to-date toast dismisses after five seconds and leaves the live region mounted', async ({ page }) => {
  await page.clock.install();
  await openLauncher(page, 'light', 'reduce');
  await pushUpdate(page, { status: 'up-to-date' });
  await expect(notice(page)).toContainText(newest);
  await page.clock.fastForward(4000);
  await expect(notice(page)).toBeVisible();
  expect(await calls(page)).toEqual([]);
  await page.clock.fastForward(1000);
  await expect(notice(page)).toHaveCount(0);
  await expect(region(page)).toHaveAttribute('role', 'status');
  expect(await calls(page)).toEqual(['dismiss']);
});

test('hover pauses dismissal and leaving the toast starts a three-second timer', async ({ page }) => {
  await page.clock.install();
  await openLauncher(page, 'light', 'reduce');
  await pushUpdate(page, { status: 'up-to-date' });
  const toast = notice(page);
  await toast.hover();
  await page.clock.fastForward(6000);
  await expect(toast).toContainText(newest);
  expect(await calls(page)).toEqual([]);

  await page.mouse.move(viewport.width - 1, 1);
  await page.clock.fastForward(2000);
  await expect(toast).toBeVisible();
  await page.clock.fastForward(1000);
  await expect(toast).toHaveCount(0);
  expect(await calls(page)).toEqual(['dismiss']);
});

test('reduced motion disables the toast entrance and checking spinner animations', async ({ page }) => {
  await openLauncher(page, 'dark', 'reduce');
  await pushUpdate(page, { status: 'checking' });
  const toast = notice(page);
  await expect(toast).toHaveCSS('animation-name', 'none');
  const spinner = toast.locator('.update-icon .update-spin');
  await expect(spinner).toBeVisible();
  await expect(spinner).toHaveCSS('animation-name', 'none');
});

test('the update toast sits above Settings and preserves dialog focus', async ({ page, request }) => {
  const project = makeProject(`Update toast Settings ${crypto.randomUUID()}`);
  expect((await request.post('/api/projects', { data: project })).status()).toBe(201);
  try {
    await openLauncher(page, 'dark', 'reduce');
    await page.getByRole('button', { name: project.name, exact: true }).click();
    await page.getByRole('navigation', { name: 'App settings' }).getByRole('button', { name: 'Settings' }).press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Settings' });
    const close = dialog.getByRole('button', { name: 'Close settings' });
    await expect(close).toBeFocused();

    await pushUpdate(page, { status: 'error' });
    const toast = notice(page);
    await expect(toast.locator('.update-title')).toHaveText('Update check failed');
    const toastLayer = await region(page).evaluate((node) => Number(getComputedStyle(node).zIndex));
    const dialogLayer = await dialog.evaluate((node) => Number(getComputedStyle(node.closest('.dialog-scrim')).zIndex));
    expect(toastLayer).toBeGreaterThan(dialogLayer);
    expect(await toast.evaluate((node) => {
      const { x, y, width, height } = node.getBoundingClientRect();
      return node.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    })).toBe(true);
    await expect(close).toBeFocused();
    await toast.getByRole('button', { name: 'Try again' }).click();
    expect(await calls(page)).toEqual(['check']);
    await expect(toast.locator('.update-title')).toHaveText('Checking for updates…');
    await expect(close).toBeFocused();
  } finally {
    await request.delete(`/api/projects/${project.id}`);
  }
});
