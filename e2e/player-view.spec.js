import { test, expect } from '@playwright/test';
import { makeProject } from '../src/lib/board.js';

// The player window is the table TV: only the board, controls at the edges on hover.
const wall = (id, x1, y1, x2, y2) => ({ id, start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, freeform: true });
const tok = (id, x, y, label, extra = {}) => ({ id, x, y, label, color: '#3ea7ff', layer: 'player', size: 1, visible: true, lightingRules: '5e', ...extra });

async function openScene(request, name, mutate) {
  const project = makeProject(name);
  const board = project.state.boards[0];
  Object.assign(board, { name: 'Blackstone Crossing', columns: 20, rows: 14, tileSize: 42, drawings: [], doors: [] });
  mutate(board);
  expect((await request.post('/api/projects', { data: project })).status()).toBe(201);
  expect((await request.post('/api/projects/' + project.id + '/open')).ok()).toBe(true);
  return project;
}

function channels(value) {
  const rgb = value.match(/rgba?\(([^)]+)\)/);
  if (rgb) { const parts = rgb[1].split(',').map(Number); return parts.length === 3 ? [...parts, 1] : parts; }
  const srgb = value.match(/color\(srgb ([^)]+)\)/);
  if (srgb) { const [r, g, b, , a] = srgb[1].split(/[\s/]+/).map(Number); return [r * 255, g * 255, b * 255, a ?? 1]; }
  throw new Error('Unparsed colour ' + value);
}

async function pixels(page, points) {
  const shot = (await page.screenshot()).toString('base64');
  return page.evaluate(async ({ shot, points }) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + shot;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width; canvas.height = image.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    return points.map(([x, y]) => Array.from(ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data.slice(0, 3)));
  }, { shot, points });
}

// Luminance of the 41 pixels on a row crossing the vertical wall on screen.
async function wallRow(page) {
  const line = await page.locator('.player-wall-line').first().evaluate((node) => {
    const box = node.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  });
  const row = await pixels(page, Array.from({ length: 41 }, (_, i) => [line.x - 20 + i, line.y]));
  return row.map(([r, g, b]) => (r + g + b) / 3);
}

async function wallRun(page, predicate) {
  return (await wallRow(page)).filter(predicate).length;
}

test('edge controls appear near the edges, hide again, and wake for the keyboard', async ({ page, request }) => {
  await openScene(request, 'Player hover campaign', (board) => { board.tokens = [tok('kara', 4, 4, 'Kara')]; });
  await page.goto('/?view=player');
  const header = page.locator('.player-controls');
  const navigation = page.getByRole('group', { name: 'Board navigation' });
  await expect(page.getByRole('button', { name: 'Kara', exact: true })).toBeVisible();
  const viewport = page.viewportSize();
  await page.mouse.move(viewport.width / 2, viewport.height / 2);
  await expect(header).toHaveCSS('opacity', '0');
  await expect(navigation).toHaveCSS('opacity', '0');
  await page.mouse.move(viewport.width - 40, 8);
  await expect(header).toHaveCSS('opacity', '1');
  await expect(navigation).toHaveCSS('opacity', '0');
  await page.mouse.move(viewport.width - 20, viewport.height - 20);
  await expect(navigation).toHaveCSS('opacity', '1');
  await expect(header).toHaveCSS('opacity', '0');
  await page.mouse.move(viewport.width / 2, viewport.height / 2);
  await expect(navigation).toHaveCSS('opacity', '0');
  // Only the board shows: the controls float over it instead of taking a row.
  expect((await page.locator('.map-viewport').boundingBox()).y).toBe(0);
  await page.keyboard.press('Tab');
  await expect(header).toHaveCSS('opacity', '1');
  // A mouse click does not pin the bar open.
  await page.mouse.move(viewport.width - 40, 8);
  await page.getByRole('button', { name: 'Rotate board clockwise' }).click();
  await page.mouse.move(viewport.width / 2, viewport.height / 2);
  await expect(header).toHaveCSS('opacity', '0');
});

test('full screen toggles both ways from the same button', async ({ page, request }) => {
  await openScene(request, 'Player fullscreen campaign', (board) => { board.tokens = [tok('kara', 4, 4, 'Kara')]; });
  await page.goto('/?view=player');
  await page.getByRole('button', { name: 'Full screen', exact: true }).click();
  await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true);
  await expect(page.locator('.player-screen')).toHaveClass(/fullscreen-active/);
  await page.getByRole('button', { name: 'Exit full screen' }).click();
  await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(false);
  await expect(page.getByRole('button', { name: 'Full screen', exact: true })).toBeVisible();
});

test('names sit in dark pills under the token with initials inside', async ({ page, request }) => {
  await openScene(request, 'Player pill campaign', (board) => {
    board.tokens = [tok('brom', 4, 4, 'Brom'), tok('dragon', 9, 4, 'Ancient Red Dragon')];
  });
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    await page.goto('/?view=player');
    const brom = page.getByRole('button', { name: 'Brom', exact: true });
    await expect(brom.locator('.token-initials')).toHaveText('Br');
    await expect(page.getByRole('button', { name: 'Ancient Red Dragon', exact: true }).locator('.token-initials')).toHaveText('AR');
    const pill = await brom.locator('.token-label').evaluate((node) => {
      const token = node.closest('.map-token').getBoundingClientRect();
      const label = node.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(node);
      const style = getComputedStyle(node);
      return { below: label.top >= token.bottom, lines: new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size, background: style.backgroundColor, color: style.color };
    });
    expect(pill.below, colorScheme).toBe(true);
    expect(pill.lines, colorScheme).toBe(1);
    const [r, g, b, a] = channels(pill.background);
    expect(Math.max(r, g, b), colorScheme).toBeLessThan(20);
    expect(a, colorScheme).toBeGreaterThan(0.8);
    expect(Math.min(...channels(pill.color).slice(0, 3)), colorScheme).toBeGreaterThan(230);
  }
});

test('unseen areas and the surround are black in both themes', async ({ page, request }) => {
  await openScene(request, 'Player unseen campaign', (board) => {
    board.lighting = { ...board.lighting, enabled: true, darkness: 1, ambient: 'dark' };
    board.tokens = [tok('brom', 2, 2, 'Brom', { visionEnabled: true, lightBrightFeet: 10, lightDimFeet: 0 })];
  });
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    await page.goto('/?view=player');
    await expect(page.getByRole('button', { name: 'Brom', exact: true })).toBeVisible();
    await expect(page.locator('.board-player .lighting-darkness')).toHaveCSS('fill', 'rgb(13, 13, 13)');
    await expect(page.locator('.player-screen')).toHaveCSS('background-color', 'rgb(13, 13, 13)');
    const board = await page.locator('.board-player').boundingBox();
    const [far, outside] = await pixels(page, [[board.x + board.width - 30, board.y + board.height - 30], [board.x + board.width + 20, board.y + board.height / 2]]);
    expect(Math.max(...far), colorScheme).toBeLessThanOrEqual(16);
    expect(Math.max(...outside), colorScheme).toBeLessThanOrEqual(16);
  }
});

test('walls keep a constant screen width at any zoom, with a contrasting halo', async ({ page, request }) => {
  await openScene(request, 'Player wall campaign', (board) => {
    board.grid = { ...board.grid, visibleToPlayers: false };
    board.lighting = { ...board.lighting, enabled: false, walls: [wall('w', 10, 1, 10, 12), { ...wall('ds', 4, 1, 4, 12), source: 'dungeon-scrawl' }] };
    board.tokens = [];
  });
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/?view=player');
  // Imported walls are already in the map art; only drawn walls are added.
  await expect(page.locator('.player-wall-line')).toHaveCount(1);
  await expect(page.locator('.player-wall-line')).toHaveCSS('stroke', 'rgb(236, 236, 236)');
  await expect(page.locator('.player-wall-halo')).toHaveCSS('stroke', 'rgb(47, 47, 47)');
  await expect(page.locator('.player-wall-halo')).toHaveCSS('stroke-opacity', '0.85');
  const zoomIn = page.getByRole('button', { name: 'Zoom in' });
  const zoomOut = page.getByRole('button', { name: 'Zoom out' });
  const widths = {};
  widths.base = await wallRun(page, (lum) => lum > 200);
  await zoomIn.click(); await zoomIn.click(); await zoomIn.click();
  await expect(page.getByRole('button', { name: /^Zoom 173 percent/ })).toBeVisible();
  widths.in = await wallRun(page, (lum) => lum > 200);
  for (let i = 0; i < 6; i += 1) await zoomOut.click();
  await expect(page.getByRole('button', { name: /^Zoom 58 percent/ })).toBeVisible();
  widths.out = await wallRun(page, (lum) => lum > 200);
  for (const [zoom, width] of Object.entries(widths)) expect(Math.abs(width - 6), zoom + ' ' + width).toBeLessThanOrEqual(1);

  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('.player-wall-line')).toHaveCSS('stroke', 'rgb(13, 13, 13)');
  await expect(page.locator('.player-wall-halo')).toHaveCSS('stroke', 'rgb(255, 255, 255)');
  expect(Math.abs(await wallRun(page, (lum) => lum < 40) - 6)).toBeLessThanOrEqual(1);
  // The light halo shows on both sides of the ink line, brighter than the floor beside it.
  const row = await wallRow(page);
  const first = row.findIndex((lum) => lum < 40);
  const last = row.length - 1 - [...row].reverse().findIndex((lum) => lum < 40);
  // The halo is 1.5px a side, so take the brighter of the two pixels beside each edge (one is antialiased).
  expect(Math.max(row[first - 1], row[first - 2])).toBeGreaterThan(row[0] + 10);
  expect(Math.max(row[last + 1], row[last + 2])).toBeGreaterThan(row[row.length - 1] + 10);
});

test('the player view follows the OS theme live', async ({ page, request }) => {
  await openScene(request, 'Player theme campaign', (board) => { board.tokens = [tok('kara', 4, 4, 'Kara')]; });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/?view=player');
  const map = page.locator('.board-player');
  await expect(map).toHaveCSS('background-color', 'rgb(236, 230, 218)');
  const grid = () => map.evaluate((element) => getComputedStyle(element, '::after').backgroundImage);
  expect(await grid()).toContain('0.25');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('body')).toHaveClass(/dark/);
  await expect(map).toHaveCSS('background-color', 'rgb(58, 56, 51)');
  expect(await grid()).toContain('0.25');
});
