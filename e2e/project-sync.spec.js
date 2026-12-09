import { expect, test } from '@playwright/test';
import { makeProject } from '../src/lib/board.js';

test('the player ruler follows snapped endpoints and clears when the drag ends', async ({ page, context, request }) => {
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
    await page.getByRole('button', { name: /Reset to 100 percent/ }).click();
    await page.locator('.board-shell').evaluate((element) => element.scrollTo(0, 0));
    const { x, y } = await board.boundingBox();
    const { tileSize } = project.state.boards[0];
    const move = (column, offset = 0) => page.mouse.move(x + (column + 0.5) * tileSize + offset, y + 2.5 * tileSize);
    const ruler = 'g:has(> line[marker-end="url(#arrow)"])';
    const playerRuler = player.locator('.board').locator(ruler);
    const dmRuler = board.locator(ruler);
    const saves = [];
    page.on('request', (outgoing) => {
      if (outgoing.method() === 'PUT' && new URL(outgoing.url()).pathname === `/api/projects/${project.id}`) {
        saves.push(outgoing.postDataJSON().state.boards[0]);
      }
    });

    await move(3);
    await page.mouse.down();
    await move(5);
    await expect(dmRuler).toBeVisible();
    await move(5, 3);
    await move(5, 5);
    await move(7);
    await expect(playerRuler).toBeVisible();
    await expect.poll(() => saves.at(-1)?.liveMeasurement?.end.x).toBe(7);
    expect(saves.map((saved) => saved.liveMeasurement.end.x)).toEqual([5, 7]);
    await expect(page.getByRole('button', { name: 'Undo', exact: true }).first()).toBeDisabled();
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(playerRuler).toHaveCount(0);
    expect(saves.filter((saved) => saved.liveMeasurement === null)).toHaveLength(1);
    expect(saves.at(-1).drawings.some((drawing) => drawing.type === 'measurement')).toBe(false);
    await expect(page.getByRole('button', { name: 'Undo', exact: true }).first()).toBeDisabled();

    await move(3);
    await page.mouse.down();
    await move(5);
    await expect(playerRuler).toBeVisible();
    await move(8);
    await page.mouse.up();
    await expect.poll(() => saves.at(-1)?.drawings.find((drawing) => drawing.type === 'measurement')?.end.x).toBe(8);
    expect(saves.at(-1).liveMeasurement).toBeNull();
    await expect(playerRuler).toHaveCount(1);

    await move(3);
    await page.mouse.down();
    await move(6);
    await expect(playerRuler).toHaveCount(2);
    // Click without moving the captured pointer so only unmount ends this drag.
    await page.getByRole('button', { name: 'Project home' }).dispatchEvent('click');
    await expect(board).toHaveCount(0);
    await page.mouse.up();
    await expect(playerRuler).toHaveCount(1);
    expect(saves.filter((saved) => saved.liveMeasurement === null)).toHaveLength(3);
  } finally {
    await player.close();
    await request.delete(`/api/projects/${project.id}`);
  }
});

test('a stalled initial projects response releases loading and polling resumes', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const fetch = window.fetch.bind(window);
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    AbortSignal.timeout = (ms) => timeout(ms === 10000 ? 1000 : ms);
    let stall = true;
    window.fetch = (url, options) => {
      if (url !== '/api/projects' || !stall) return fetch(url, options);
      stall = false;
      return Promise.resolve(new Response(new ReadableStream({
        start(controller) {
          options.signal?.addEventListener('abort', () => controller.error(options.signal.reason));
        },
      })));
    };
  });

  const recovered = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/projects');
  await page.goto('/');
  await expect(page.getByText('Loading projects...')).toBeVisible();
  await expect(page.getByText('Loading projects...')).toBeHidden({ timeout: 2000 });
  expect((await recovered).status()).toBe(200);
  expect(errors).toEqual([]);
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

test('a pending board edit survives an asset upload that bumps the project stamp', async ({ page, request }) => {
  const project = makeProject('Pending edit campaign');
  expect((await request.post('/api/projects', { data: project })).status()).toBe(201);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
  try {
    await page.goto('/');
    await page.getByRole('button', { name: project.name, exact: true }).click();
    await page.getByRole('button', { name: 'Board setup', exact: true }).click();
    let releaseSave;
    const paused = new Promise((resolve) => { releaseSave = resolve; });
    await page.route(`**/api/projects/${project.id}`, async (route) => {
      if (route.request().method() === 'PUT') await paused;
      await route.continue();
    });
    await page.getByLabel('Name', { exact: true }).fill('Edited before upload');
    await page.getByRole('button', { name: 'Assets', exact: true }).click();
    await page.locator('.asset-dropzone input[type="file"]').setInputFiles({ name: 'dot.png', mimeType: 'image/png', buffer: png });
    await expect(page.getByText('dot.png')).toBeVisible();
    const refresh = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/projects' && response.request().method() === 'GET');
    await page.evaluate(() => {
      const channel = new BroadcastChannel('tableforge-board-sync');
      channel.postMessage({ type: 'refresh' });
      channel.close();
    });
    expect((await refresh).ok()).toBe(true);
    await page.getByRole('button', { name: 'Board setup', exact: true }).click();
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Edited before upload');
    releaseSave();
    await expect.poll(async () => {
      const saved = (await (await request.get('/api/projects')).json()).projects.find((item) => item.id === project.id);
      return saved?.state.boards[0].name;
    }).toBe('Edited before upload');
    expect((await (await request.get(`/api/projects/${project.id}/assets`)).json()).assets.length).toBeGreaterThan(0);
  } finally {
    await request.delete(`/api/projects/${project.id}`);
  }
});
