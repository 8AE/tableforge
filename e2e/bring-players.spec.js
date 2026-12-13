import { expect, test } from '@playwright/test';
import { makeBoard, makeProject } from '../src/lib/board.js';

async function waitForNoPlayers(request) {
  await expect.poll(async () => (await (await request.get('/api/players')).json()).players, { timeout: 10000 }).toEqual([]);
}

async function openCampaign(page, request, name, extraBoards = []) {
  const project = makeProject(name);
  project.state.boards[0].name = 'Starting room';
  const target = makeBoard('Next room');
  project.state.boards.push(target, ...extraBoards);
  expect((await request.post('/api/projects', { data: project })).status()).toBe(201);
  await page.goto('/');
  await page.getByRole('button', { name, exact: true }).click();
  return { project, target };
}

const boardRow = (page, name) => page.getByRole('navigation', { name: 'Boards', exact: true })
  .getByRole('button', { name, exact: true });

async function savedBoard(request, id) {
  const { projects } = await (await request.get('/api/projects')).json();
  return projects.find((project) => project.id === id).state.playerBoardId;
}

const isProjectGet = (request) => request.method() === 'GET'
  && new URL(request.url()).pathname === '/api/projects';

test('a quiet GM board polls projects without player requests or DOM mutations', async ({ page, request }) => {
  await waitForNoPlayers(request);
  const playerGets = [];
  page.on('request', (req) => {
    if (req.method() === 'GET' && new URL(req.url()).pathname === '/api/players') playerGets.push(req);
  });
  const { project } = await openCampaign(page, request, 'Idle player presence');
  try {
    const isProjects304 = (response) => isProjectGet(response.request()) && response.status() === 304;
    const response = await page.waitForResponse(isProjects304);
    expect(response.request().headers()['x-tableforge-gm-presence']).toBe('1');
    expect(response.headers()['x-tableforge-player-locations']).toBe('%5B%5D');
    expect(response.headers().vary.toLowerCase()).toContain('x-tableforge-gm-presence');
    expect(response.headers()['cache-control']).toBe('no-store');
    const polls = [];
    page.on('response', (result) => { if (isProjects304(result)) polls.push(result); });
    const mutations = await page.evaluate(async () => {
      let count = 0;
      const observer = new MutationObserver((records) => { count += records.length; });
      observer.observe(document.body, { attributes: true, childList: true, characterData: true, subtree: true });
      await new Promise((resolve) => setTimeout(resolve, 6000));
      observer.disconnect();
      return count;
    });
    expect(polls.length).toBeGreaterThanOrEqual(2);
    expect(playerGets).toHaveLength(0);
    expect(mutations).toBe(0);
  } finally {
    await request.delete(`/api/projects/${project.id}`);
  }
});

test('a hidden GM tab skips project ticks and refreshes when visible', async ({ page, request }) => {
  const { project } = await openCampaign(page, request, 'GM visibility');
  const setVisibility = (state, notify = true) => page.evaluate(({ state, notify }) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
    if (notify) document.dispatchEvent(new Event('visibilitychange'));
  }, { state, notify });
  try {
    await page.waitForResponse((response) => isProjectGet(response.request()));
    const polls = [];
    page.on('request', (req) => { if (isProjectGet(req)) polls.push(req); });
    await setVisibility('hidden');
    const count = polls.length;
    await page.waitForTimeout(5200);
    expect(polls).toHaveLength(count);
    // Trigger visibility immediately after a periodic tick, so the next tick
    // cannot account for the request observed after visibilitychange.
    const periodic = page.waitForResponse((response) => isProjectGet(response.request()));
    await setVisibility('visible', false);
    await periodic;
    await setVisibility('hidden');
    const refresh = page.waitForRequest(isProjectGet, { timeout: 1500 });
    await setVisibility('visible');
    await refresh;
  } finally {
    await request.delete(`/api/projects/${project.id}`);
  }
});

test('a saved starting board turns green when the player opens and neutral promptly on pagehide', async ({ page, context, request }) => {
  await waitForNoPlayers(request);
  const { project, target } = await openCampaign(page, request, 'No connected player');
  let player;
  try {
    await page.emulateMedia({ colorScheme: 'light' });
    const start = boardRow(page, 'Starting room');
    const next = boardRow(page, target.name);
    await expect(start).toHaveAccessibleDescription('Players will start here');
    await next.click();
    const bring = page.getByRole('button', { name: 'Bring players here' });
    await expect(bring).toBeEnabled();
    await bring.click();
    const willStart = page.locator('.players-tag-neutral');
    await expect(willStart).toHaveText('Players will start here');
    expect(await savedBoard(request, project.id)).toBe(target.id);
    await expect(next).toHaveAccessibleDescription('Players will start here');
    await expect(next.locator('.board-player-pin svg')).toBeVisible();
    await expect(next).not.toHaveCSS('color', 'rgb(7, 113, 85)');
    await expect(start.locator('.board-player-pin svg')).toHaveCount(0);

    const projectsResponse = await request.get('/api/projects');
    const presenceHeaders = {
      'If-None-Match': projectsResponse.headers().etag,
      'X-Tableforge-GM-Presence': '1',
    };
    const popup = context.waitForEvent('page');
    await page.getByRole('link', { name: 'Open player view' }).click();
    player = await popup;
    await page.bringToFront();
    await expect(page.getByText('Players live here', { exact: true })).toBeVisible({ timeout: 5000 });
    const livePresence = await request.get('/api/projects', { headers: presenceHeaders });
    expect(livePresence.status()).toBe(304);
    expect(JSON.parse(decodeURIComponent(livePresence.headers()['x-tableforge-player-locations'])))
      .toEqual([[project.id, target.id]]);
    await expect(next).toHaveAccessibleDescription('Players here');
    await expect(next).toHaveCSS('color', 'rgb(7, 113, 85)');

    const closed = player.waitForEvent('close');
    await player.close({ runBeforeUnload: true });
    await closed;
    await expect(willStart).toBeVisible({ timeout: 5000 });
    const emptyPresence = await request.get('/api/projects', { headers: presenceHeaders });
    expect(emptyPresence.status()).toBe(304);
    expect(emptyPresence.headers()['x-tableforge-player-locations']).toBe('%5B%5D');
    await expect(next).toHaveAccessibleDescription('Players will start here');
  } finally {
    await player?.close();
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
    await page.bringToFront();
    await expect(player.locator('.board-shell')).toBeVisible();
    await expect(player.locator('.gm-topbar, .project-sidebar')).toHaveCount(0);
    await expect(page.getByText('Players live here', { exact: true })).toBeVisible();
    const unchanged = await request.get('/api/projects');
    const playerProjects = await request.get('/api/projects', {
      headers: { 'X-Tableforge-Player-Id': 'a'.repeat(32), 'If-None-Match': unchanged.headers().etag },
    });
    expect(playerProjects.status()).toBe(200);
    expect(playerProjects.headers().etag).toBeTruthy();
    expect(playerProjects.headers().etag).not.toBe(unchanged.headers().etag);
    const report = (await (await request.get('/api/players')).json()).players[0];
    expect(report.boardId).toBe(project.state.playerBoardId);
    const heartbeat = player.waitForResponse((response) => new URL(response.url()).pathname === '/api/projects');
    const heartbeatResponse = await heartbeat;
    expect(heartbeatResponse.status()).toBe(304);
    expect(heartbeatResponse.headers().etag).toBe(playerProjects.headers().etag);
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
    await expect(targetRow.locator('.board-player-pin svg')).toHaveCount(0);
    await expect(startRow).toHaveAccessibleDescription('Players here');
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

for (const retryMove of [false, true]) {
  test(retryMove ? 'failure stays on its board and retry saves the board being viewed' : 'late acknowledgement clears the timeout without a retry', async ({ page, context, request }) => {
    await waitForNoPlayers(request);
    await page.addInitScript(() => {
      window.tableforgePlayerAckTiming = { timeoutMs: 1500, pollMs: 75 };
    });
    const { project, target } = await openCampaign(page, request, `Acknowledgement ${retryMove}`);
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
      await page.bringToFront();
      const live = page.getByText('Players live here', { exact: true });
      await expect(live).toBeVisible();
      await boardRow(page, target.name).click();
      const bring = page.getByRole('button', { name: 'Bring players here' });
      await bring.click();
      const retry = page.getByRole('button', { name: 'Try again' });
      await expect(retry).toBeVisible();
      await expect(page.getByText("Couldn't reach the player view. Players are still on Starting room.")).toBeVisible();
      await expect(player.locator('.player-controls strong')).toHaveText(target.name);

      if (retryMove) {
        await boardRow(page, 'Starting room').click();
        await expect(retry).toHaveCount(0);
        await expect(live).toBeVisible();
        await boardRow(page, target.name).click();
        await expect(retry).toBeEnabled();
        await page.evaluate(() => { window.tableforgePlayerAckTiming.timeoutMs = 6000; });
        const put = page.waitForResponse((response) => response.request().method() === 'PUT'
          && response.request().postDataJSON()?.state.playerBoardId === target.id);
        await retry.click();
        expect((await put).ok()).toBe(true);
      }
      blocked = false;
      await expect(live).toBeVisible({ timeout: 6500 });
      await expect(retry).toHaveCount(0);
    } finally {
      await player.close();
      await request.delete(`/api/projects/${project.id}`);
    }
  });
}

test('a PUT held past the acknowledgement timeout still saves', async ({ page, context, request }) => {
  await waitForNoPlayers(request);
  await page.addInitScript(() => { window.tableforgePlayerAckTiming = { timeoutMs: 1000, pollMs: 75 }; });
  const { project, target } = await openCampaign(page, request, 'Held player board PUT');
  const player = await context.newPage();
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  try {
    await player.goto('/?view=player');
    await page.bringToFront();
    await expect(page.getByText('Players live here', { exact: true })).toBeVisible();
    await page.route(`**/api/projects/${project.id}`, async (route) => {
      if (route.request().method() === 'PUT' && route.request().postDataJSON().state.playerBoardId === target.id) await held;
      await route.continue();
    });
    await boardRow(page, target.name).click();
    await page.getByRole('button', { name: 'Bring players here' }).click();
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
    expect(await savedBoard(request, project.id)).toBe(project.state.playerBoardId);
    const put = page.waitForResponse((response) => response.request().method() === 'PUT'
      && response.request().postDataJSON()?.state.playerBoardId === target.id);
    release();
    expect((await put).ok()).toBe(true);
    await expect(page.getByText('Players live here', { exact: true })).toBeVisible();
    expect(await savedBoard(request, project.id)).toBe(target.id);
  } finally {
    release();
    await player.close();
    await request.delete(`/api/projects/${project.id}`);
  }
});

test('a failed PUT restores the saved board and later edits preserve the rollback', async ({ page, request }) => {
  await waitForNoPlayers(request);
  const { project, target } = await openCampaign(page, request, 'Failed player board PUT');
  try {
    await page.route(`**/api/projects/${project.id}`, (route) => (
      route.request().method() === 'PUT' && route.request().postDataJSON().state.playerBoardId === target.id
        ? route.fulfill({ status: 500, json: { error: 'Save failed' } }) : route.continue()
    ));
    const start = boardRow(page, 'Starting room');
    const next = boardRow(page, target.name);
    await next.click();
    await page.getByRole('button', { name: 'Bring players here' }).click();
    await expect(page.getByRole('button', { name: 'Try again' })).toBeEnabled();
    await expect(start).toHaveAccessibleDescription('Players will start here');
    await expect(next.locator('.board-player-pin svg')).toHaveCount(0);
    expect(await savedBoard(request, project.id)).toBe(project.state.playerBoardId);
    const put = page.waitForResponse((response) => response.request().method() === 'PUT'
      && response.request().postDataJSON()?.state.activeBoardId === project.state.playerBoardId);
    await start.click();
    expect((await put).ok()).toBe(true);
    expect(await savedBoard(request, project.id)).toBe(project.state.playerBoardId);
    await expect(page.locator('.players-tag-neutral')).toBeVisible();
  } finally {
    await request.delete(`/api/projects/${project.id}`);
  }
});

test('an aborted move shows a dismissible notice off-board and keeps the retry on its target', async ({ page, context, request }) => {
  await waitForNoPlayers(request);
  const third = makeBoard('Third room');
  const { project, target } = await openCampaign(page, request, 'Failed move after switching', [third]);
  const player = await context.newPage();
  let abortMove;
  const held = new Promise((resolve) => { abortMove = resolve; });
  const bring = page.getByRole('button', { name: 'Bring players here' });
  const retry = page.getByRole('button', { name: 'Try again' });
  const notice = page.locator('.player-action-error');
  const board = page.locator('.board-shell');
  const inspector = page.getByRole('complementary', { name: 'Board inspector' });
  const tabs = inspector.getByRole('tablist', { name: 'Dungeon master controls' });
  const layout = () => Promise.all([board.boundingBox(), inspector.boundingBox()]);
  const expectNoOverlap = async (control) => {
    const [message, box] = await Promise.all([notice.boundingBox(), control.boundingBox()]);
    expect(message.x < box.x + box.width && message.x + message.width > box.x
      && message.y < box.y + box.height && message.y + message.height > box.y).toBe(false);
  };
  try {
    await player.goto('/?view=player');
    await page.bringToFront();
    await expect(page.getByText('Players live here', { exact: true })).toBeVisible();
    const isMovePut = (req) => req.method() === 'PUT' && req.postDataJSON()?.state.playerBoardId === target.id;
    await page.route(`**/api/projects/${project.id}`, async (route) => {
      if (!isMovePut(route.request())) return route.continue();
      await held;
      return route.abort();
    });
    await boardRow(page, target.name).click();
    const beforeRetry = await layout();
    const put = page.waitForRequest(isMovePut);
    await bring.click();
    await put;
    await boardRow(page, third.name).click();
    const beforeNotice = await layout();
    abortMove();

    await expect(notice.getByRole('status')).toHaveText("Couldn't move players to Next room. Players are still on Starting room.");
    await expect(retry).toHaveCount(0);
    await expect(bring).toBeEnabled();
    expect(await layout()).toEqual(beforeNotice);
    await expectNoOverlap(bring);
    await expectNoOverlap(tabs);
    await page.getByRole('button', { name: 'Dismiss player move notice' }).click();
    await expect(notice).toHaveCount(0);
    expect(await layout()).toEqual(beforeNotice);
    await boardRow(page, target.name).click();
    await expect(retry).toBeEnabled();
    expect(await layout()).toEqual(beforeRetry);
    expect(await savedBoard(request, project.id)).toBe(project.state.playerBoardId);

    for (const width of [1440, 1100]) {
      await page.setViewportSize({ width, height: 1000 });
      await expectNoOverlap(retry);
      await expectNoOverlap(tabs);
    }
  } finally {
    abortMove();
    await player.close();
    await request.delete(`/api/projects/${project.id}`);
  }
});

test('player documents with a copied session id have independent presence', async ({ page, context, request }) => {
  await waitForNoPlayers(request);
  const { project } = await openCampaign(page, request, 'Independent player tabs');
  const displays = [await context.newPage(), await context.newPage()];
  try {
    for (const display of displays) {
      await display.addInitScript(() => sessionStorage.setItem('tableforge-player-id', 'a'.repeat(32)));
      await display.goto('/?view=player');
    }
    await page.bringToFront();
    const count = async () => (await (await request.get('/api/players')).json()).players.length;
    await expect.poll(count).toBe(2);
    const closed = displays[0].waitForEvent('close');
    await displays[0].close({ runBeforeUnload: true });
    await closed;
    await expect.poll(count, { timeout: 2000 }).toBe(1);
    await expect(page.getByText('Players live here', { exact: true })).toBeVisible();
  } finally {
    await Promise.all(displays.map((display) => display.close()));
    await request.delete(`/api/projects/${project.id}`);
  }
});
