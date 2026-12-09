import { expect, test } from '@playwright/test';
import { makeBoard, makeProject } from '../src/lib/board.js';

async function waitForNoPlayers(request) {
  await expect.poll(async () => (await (await request.get('/api/players')).json()).players, { timeout: 10000 }).toEqual([]);
}

async function openCampaign(page, request, name) {
  const project = makeProject(name);
  project.state.boards[0].name = 'Starting room';
  const target = makeBoard('Next room');
  project.state.boards.push(target);
  expect((await request.post('/api/projects', { data: project })).status()).toBe(201);
  await page.goto('/');
  await page.getByRole('button', { name, exact: true }).click();
  return { project, target };
}

test('without a player window the primary is disabled and describes how to open one', async ({ page, request }) => {
  // Reports from a display closed by another spec age out after 7.5 seconds.
  await waitForNoPlayers(request);
  const { project } = await openCampaign(page, request, 'No connected player');
  try {
    const bring = page.getByRole('button', { name: 'Bring players here' });
    await expect(bring).toBeDisabled();
    await expect(page.getByText('Players live here', { exact: true })).toHaveCount(0);
    const boards = page.getByRole('navigation', { name: 'Boards', exact: true });
    const startRow = boards.getByRole('button', { name: 'Starting room', exact: true });
    await expect(startRow.locator('.board-player-pin svg')).toBeVisible();
    await expect(startRow).toHaveAccessibleDescription('Players are here');
    await boards.getByRole('button', { name: 'Next room', exact: true }).click();
    await expect(startRow.locator('.board-player-pin svg')).toBeVisible();
    await expect(boards.getByRole('button', { name: 'Next room', exact: true }).locator('.board-player-pin svg')).toHaveCount(0);
    await expect(page.getByText('No player view is open. Use Open player view first.')).toBeVisible();
    await expect(bring).toHaveAccessibleDescription('No player view is open. Use Open player view first.');
  } finally {
    await request.delete(`/api/projects/${project.id}`);
  }
});

test('the sidebar shows the player location and a move waits for the display acknowledgement', async ({ page, context, request }) => {
  await waitForNoPlayers(request);
  const { project, target } = await openCampaign(page, request, 'Confirmed player move');
  const popup = context.waitForEvent('page');
  await page.getByRole('link', { name: 'Open player view' }).click();
  const player = await popup;
  let release;
  const allowAcknowledgement = new Promise((resolve) => { release = resolve; });
  try {
    await player.waitForLoadState();
    await expect(player.locator('.board-shell')).toBeVisible();
    await expect(player.locator('.gm-topbar, .project-sidebar')).toHaveCount(0);
    await expect(page.getByText('Players live here', { exact: true })).toBeVisible();
    const unchanged = await request.get('/api/projects');
    const report = (await (await request.get('/api/players')).json()).players[0];
    expect(report.boardId).toBe(project.state.playerBoardId);
    const heartbeat = player.waitForResponse((response) => new URL(response.url()).pathname === '/api/projects');
    const heartbeatResponse = await heartbeat;
    expect(heartbeatResponse.status()).toBe(304);
    expect(heartbeatResponse.headers().etag).toBe(unchanged.headers().etag);
    const afterHeartbeat = await request.get('/api/projects');
    expect(afterHeartbeat.headers().etag).toBe(unchanged.headers().etag);
    expect(await afterHeartbeat.json()).toEqual(await unchanged.json());

    const boards = page.getByRole('navigation', { name: 'Boards', exact: true });
    const startRow = boards.getByRole('button', { name: 'Starting room', exact: true });
    const targetRow = boards.getByRole('button', { name: 'Next room', exact: true });
    await expect(startRow.locator('.board-player-pin svg')).toBeVisible();
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(startRow).toHaveCSS('color', 'rgb(7, 113, 85)');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(startRow).toHaveCSS('color', 'rgb(52, 211, 153)');
    await targetRow.click();
    await expect(targetRow).toHaveAttribute('aria-current', 'true');

    await player.route('**/api/players', async (route) => {
      if (route.request().postDataJSON()?.boardId === target.id) await allowAcknowledgement;
      await route.continue();
    });
    await player.route('**/api/projects', async (route) => {
      const headers = route.request().headers();
      if (headers['x-tableforge-player-board'] === target.id) await allowAcknowledgement;
      await route.continue();
    });
    await page.getByRole('button', { name: 'Bring players here' }).click();
    const moving = page.getByRole('button', { name: 'Moving players…' });
    await expect(moving).toHaveAttribute('aria-busy', 'true');
    await expect(moving).toBeDisabled();
    await expect(player.locator('.player-controls strong')).toHaveText(target.name);
    await expect(moving).toBeVisible();
    await expect(targetRow.locator('.board-player-pin svg')).toBeVisible();
    await expect(startRow.locator('.board-player-pin svg')).toHaveCount(0);
    await expect(page.getByText('Players live here', { exact: true })).toHaveCount(0);
    release();
    await expect(page.getByText('Players live here', { exact: true })).toBeVisible();
    await expect(targetRow.locator('.board-player-pin svg')).toBeVisible();
  } finally {
    release();
    await player.close();
    await request.delete(`/api/projects/${project.id}`);
  }
});

test('a missing acknowledgement times out and a retry can confirm', async ({ page, context, request }) => {
  await waitForNoPlayers(request);
  await page.addInitScript(() => {
    window.tableforgePlayerAckTiming = { timeoutMs: 1500, pollMs: 75 };
  });
  const { project, target } = await openCampaign(page, request, 'Player acknowledgement retry');
  const player = await context.newPage();
  let blocked = true;
  try {
    await player.route('**/api/players', (route) => blocked && route.request().postDataJSON()?.boardId === target.id
      ? route.abort() : route.continue());
    await player.route('**/api/projects', (route) => {
      const headers = route.request().headers();
      if (blocked && headers['x-tableforge-player-board'] === target.id) delete headers['x-tableforge-player-id'];
      return route.continue({ headers });
    });
    await player.goto('/?view=player');
    await expect(page.getByText('Players live here', { exact: true })).toBeVisible();
    await page.getByRole('navigation', { name: 'Boards', exact: true }).getByRole('button', { name: target.name, exact: true }).click();
    await page.getByRole('button', { name: 'Bring players here' }).click();
    await expect(page.getByRole('button', { name: 'Moving players…' })).toBeVisible();
    const retry = page.getByRole('button', { name: 'Try again' });
    await expect(retry).toBeVisible();
    await expect(page.getByText("Couldn't reach the player view. Players are still on Starting room.")).toBeVisible();

    blocked = false;
    await page.evaluate(() => { window.tableforgePlayerAckTiming.timeoutMs = 6000; });
    await retry.click();
    await expect(page.getByText('Players live here', { exact: true })).toBeVisible({ timeout: 6500 });
    await expect(player.locator('.player-controls strong')).toHaveText(target.name);
  } finally {
    await player.close();
    await request.delete(`/api/projects/${project.id}`);
  }
});
