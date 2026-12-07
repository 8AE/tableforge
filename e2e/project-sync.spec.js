import { expect, test } from '@playwright/test';
import { makeProject } from '../src/lib/board.js';

test('the player ruler follows snapped endpoints and clears on cancel or release', async ({ page, context, request }) => {
  const project = makeProject('Live ruler');
  expect((await request.post('/api/projects', { data: project })).status()).toBe(201);
  const player = await context.newPage();
  try {
    await player.goto('/?view=player');
    await expect(player.locator('.board-shell')).toBeVisible();
    await page.goto('/');
    await page.getByRole('button', { name: project.name, exact: true }).click();
    await page.keyboard.press('m');
    const board = page.locator('.board');
    const { x, y } = await board.boundingBox();
    const { tileSize } = project.state.boards[0];
    const move = (column, offset = 0) => page.mouse.move(x + (column + 0.5) * tileSize + offset, y + tileSize / 2);
    const playerRuler = player.locator('.board line[marker-end="url(#arrow)"]');
    const dmRuler = board.locator('line[marker-end="url(#arrow)"]');
    const saves = [];
    page.on('request', (outgoing) => {
      if (outgoing.method() === 'PUT' && new URL(outgoing.url()).pathname === `/api/projects/${project.id}`) {
        saves.push(outgoing.postDataJSON().state.boards[0]);
      }
    });

    await move(0);
    await page.mouse.down();
    await move(2);
    await expect(dmRuler).toBeVisible();
    await expect(playerRuler).toBeVisible();
    await move(2, 3);
    await move(2, 5);
    await move(3);
    await move(4);
    await expect.poll(() => saves.at(-1)?.liveMeasurement?.end.x).toBe(4);
    expect(saves.map((saved) => saved.liveMeasurement.end.x)).toEqual([2, 4]);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(playerRuler).toHaveCount(0);
    expect(saves.filter((saved) => saved.liveMeasurement === null)).toHaveLength(1);
    expect(saves.at(-1).drawings.some((drawing) => drawing.type === 'measurement')).toBe(false);

    await move(0);
    await page.mouse.down();
    await move(2);
    await expect(playerRuler).toBeVisible();
    await move(5);
    await page.mouse.up();
    await expect.poll(() => saves.at(-1)?.drawings.find((drawing) => drawing.type === 'measurement')?.end.x).toBe(5);
    expect(saves.at(-1).liveMeasurement).toBeNull();
    await expect(playerRuler).toHaveCount(1);
  } finally {
    await player.close();
    await request.delete(`/api/projects/${project.id}`);
  }
});

test('idle player polls return 304 without committing a React update', async ({ page, request }) => {
  const project = makeProject('Idle polling');
  expect((await request.post('/api/projects', { data: project })).status()).toBe(201);
  try {
    await page.addInitScript(() => {
      window.reactCommits = 0;
      window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
        supportsFiber: true,
        inject: () => 1,
        onCommitFiberRoot: () => { window.reactCommits += 1; },
      };
    });
    const isProjectsResponse = (response) => new URL(response.url()).pathname === '/api/projects';
    const initial = page.waitForResponse(isProjectsResponse);
    await page.goto('/?view=player');
    expect((await initial).status()).toBe(200);
    await expect(page.locator('.board-shell')).toBeVisible();
    const commits = await page.evaluate(() => window.reactCommits);
    expect(commits).toBeGreaterThan(0);

    for (let count = 0; count < 2; count += 1) {
      const poll = await page.waitForResponse(isProjectsResponse);
      expect(poll.status()).toBe(304);
    }
    expect(await page.evaluate(() => window.reactCommits)).toBe(commits);
  } finally {
    await request.delete(`/api/projects/${project.id}`);
  }
});
