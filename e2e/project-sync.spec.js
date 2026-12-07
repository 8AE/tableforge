import { expect, test } from '@playwright/test';
import { makeProject } from '../src/lib/board.js';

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
