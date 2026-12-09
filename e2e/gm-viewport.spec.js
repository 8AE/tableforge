import { expect, test } from '@playwright/test';
import { makeBoard, makeProject } from '../src/lib/board.js';

test('the GM viewport and navigation controls stay beside the inspector', async ({ page, request }) => {
  const project = makeProject('GM viewport layout');
  expect((await request.post('/api/projects', { data: project })).status()).toBe(201);
  try {
    await page.goto('/');
    await page.getByRole('button', { name: project.name, exact: true }).click();
    const viewport = page.locator('.board-shell');
    const board = viewport.locator('.board');
    const inspector = page.getByRole('complementary', { name: 'Board inspector' });
    const controls = page.getByRole('group', { name: 'Board navigation' });
    const toolbar = page.getByRole('group', { name: 'Map quick access tools' });
    await expect(board).toBeVisible();

    const checkLayout = async () => {
      const area = await viewport.boundingBox();
      expect((await inspector.boundingBox()).x - (area.x + area.width)).toBeCloseTo(20);
      expect((await controls.boundingBox()).y + (await controls.boundingBox()).height).toBeLessThan((await toolbar.boundingBox()).y);
      for (const locator of [controls, toolbar]) {
        const { x, y, width, height } = await locator.boundingBox();
        expect(x).toBeGreaterThanOrEqual(area.x);
        expect(y).toBeGreaterThanOrEqual(area.y);
        expect(x + width).toBeLessThanOrEqual(area.x + area.width);
        expect(y + height).toBeLessThanOrEqual(area.y + area.height);
      }
    };

    await expect(checkLayout).toPass({ timeout: 3000 });
    const initial = await viewport.boundingBox();
    await page.getByRole('button', { name: 'Hide sidebar' }).click();
    await expect.poll(async () => (await viewport.boundingBox()).width).toBeGreaterThan(initial.width);
    await expect(checkLayout).toPass({ timeout: 3000 });
    await page.getByRole('button', { name: 'Show sidebar' }).click();
    await expect(checkLayout).toPass({ timeout: 3000 });

    await page.getByRole('button', { name: 'Hide inspector' }).click();
    await expect(inspector).toBeHidden();
    await expect.poll(async () => (await viewport.boundingBox()).width).toBeGreaterThan(initial.width);
    const expanded = await viewport.boundingBox();
    expect(await page.evaluate(() => document.documentElement.clientWidth) - expanded.x - expanded.width).toBeCloseTo(10);
    await viewport.focus();
    await page.keyboard.press('b');
    await expect(page.getByRole('button', { name: 'Show sidebar' })).toBeVisible();
    await expect.poll(async () => (await viewport.boundingBox()).width).toBeGreaterThan(expanded.width);
    await page.keyboard.press('i');
    await expect(inspector).toBeVisible();
    await expect(page.getByRole('button', { name: 'Hide inspector' })).toBeVisible();
    await page.keyboard.press('b');
    await expect(checkLayout).toPass({ timeout: 3000 });

    const resize = page.getByRole('button', { name: 'Resize right sidebar' });
    const handle = await resize.boundingBox();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x + handle.width / 2 - 60, handle.y + handle.height / 2);
    await page.mouse.up();
    await expect.poll(async () => (await viewport.boundingBox()).width).toBeCloseTo(initial.width - 60);
    await expect(checkLayout).toPass({ timeout: 3000 });

    await expect(controls.getByRole('button', { name: /Reset to 100 percent/ })).toHaveText('100%');
    const dragDistance = 100;
    await viewport.focus();
    await expect(viewport).toBeFocused();
    await expect.poll(() => viewport.evaluate((element) =>
      element.scrollWidth - element.clientWidth - element.scrollLeft
    )).toBeGreaterThanOrEqual(dragDistance);
    const area = await viewport.boundingBox();
    const startX = (await board.boundingBox()).x;
    await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2);
    await page.keyboard.down('Space');
    await page.mouse.down();
    await page.mouse.move(area.x + area.width / 2 - dragDistance, area.y + area.height / 2);
    await page.mouse.up();
    await page.keyboard.up('Space');
    await expect.poll(async () => Math.abs((await board.boundingBox()).x - startX + dragDistance)).toBeLessThan(2);
  } finally {
    await request.delete(`/api/projects/${project.id}`);
  }
});

test('board action menus close on outside click and move focus on open and Escape', async ({ page, request }) => {
  const project = makeProject('Board menu focus');
  project.state.boards[0].name = 'First room';
  project.state.boards.push(makeBoard('Second room'), makeBoard('Third room'));
  expect((await request.post('/api/projects', { data: project })).status()).toBe(201);
  try {
    await page.goto('/');
    await page.getByRole('button', { name: project.name, exact: true }).click();
    const menus = page.locator('.board-row-menu');
    const second = page.getByLabel('Actions for Second room');
    const third = page.getByLabel('Actions for Third room');
    await second.focus();
    await page.keyboard.press('Enter');
    await expect(menus.nth(1).getByRole('button', { name: 'Bring players here' })).toBeFocused();
    await third.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.board-row-menu[open]')).toHaveCount(1);
    await expect(menus.nth(2).getByRole('button', { name: 'Bring players here' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('.board-row-menu[open]')).toHaveCount(0);
    await expect(third).toBeFocused();
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Hide inspector' }).click();
    await expect(page.locator('.board-row-menu[open]')).toHaveCount(0);
    await page.reload();
    const launcher = page.getByRole('button', { name: project.name, exact: true });
    await launcher.click();
    await expect(page.getByRole('button', { name: 'Show inspector' })).toBeVisible();
  } finally {
    await request.delete(`/api/projects/${project.id}`);
  }
});
