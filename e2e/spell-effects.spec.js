import { test, expect } from '@playwright/test';
import { makeProject } from '../src/lib/board.js';

const columns = 20;
const rows = 14;
const tokenColor = '#3EA7FF';
const flatArt = (color) => `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="${color}"/></svg>`,
)}`;
const wall = (id, x1, y1, x2, y2) => ({ id, start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, freeform: true });
const door = { id: 'corner-door', state: 'closed', position: { x: 6, y: 5.5 }, edge: 'west', lightingSegment: [[6, 5], [6, 6]] };
const token = (id, x, y, extra = {}) => ({
  id, x, y, label: id, color: tokenColor, size: 1, layer: 'player', visible: true, visionEnabled: true, lightingRules: '5e', ...extra,
});
const fireball = { id: 'area-one', spellId: 'fireball', x: 4.5, y: 5.5 };

async function seed(request, name, configure) {
  const project = makeProject(name);
  const board = project.state.boards[0];
  Object.assign(board, {
    columns, rows, tileSize: 42, drawings: [], tokens: [],
    grid: { ...board.grid, visibleToDm: false, visibleToPlayers: false },
    background: { ...board.background, src: flatArt('#FFFFFF'), opacity: 1, fitToBoard: true },
  });
  configure(board);
  expect((await request.post('/api/projects', { data: project })).status()).toBe(201);
  expect((await request.post(`/api/projects/${project.id}/open`)).ok()).toBe(true);
  return project;
}

async function updateBoard(request, project, configure) {
  configure(project.state.boards[0]);
  project.updatedAt = new Date(Date.now() + 1000).toISOString();
  expect((await request.put(`/api/projects/${project.id}`, { data: project })).ok()).toBe(true);
}

async function openGm(page, project) {
  await page.goto('/');
  await page.getByRole('button', { name: project.name, exact: true }).click();
  await expect(page.locator('.board-gm')).toBeVisible();
}

async function pixels(page, cells, style) {
  await expect.poll(() => page.locator('.board-background').evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
  const board = await page.locator('svg.drawing-layer').boundingBox();
  const shot = (await page.screenshot({ scale: 'css', style })).toString('base64');
  return page.evaluate(async ({ shot, board, cells, columns, rows }) => {
    const image = new Image();
    image.src = `data:image/png;base64,${shot}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    return cells.map(([x, y]) => {
      const px = Math.round(board.x + x * board.width / columns);
      const py = Math.round(board.y + y * board.height / rows);
      if (px < 0 || py < 0 || px >= canvas.width || py >= canvas.height) {
        throw new Error(`Pixel sample (${px}, ${py}) is outside the screenshot`);
      }
      return [...ctx.getImageData(px, py, 1, 1).data.slice(0, 3)];
    });
  }, { shot, board, cells, columns, rows });
}

function nearColor(actual, expected, tolerance = 3) {
  expect(Math.max(...actual.map((channel, i) => Math.abs(channel - expected[i])))).toBeLessThanOrEqual(tolerance);
}

async function precedes(page, first, second) {
  await expect(page.locator(second).first()).toBeAttached();
  expect(await page.locator(first).first().evaluate((node, selector) => Boolean(
    node.compareDocumentPosition(node.parentElement.querySelector(selector)) & Node.DOCUMENT_POSITION_FOLLOWING,
  ), second)).toBe(true);
}

async function expectPrivateTV(page) {
  await expect(page.locator('.spell-effect-labels, .spell-effects-layer [aria-label], .spell-effects-layer title')).toHaveCount(0);
  await expect(page.locator('.spell-effects-layer .fx').first()).toHaveAttribute('aria-hidden', 'true');
  expect(await page.content()).not.toMatch(/Fireball|20 ft|Detect Magic|Wall of Force/i);
}

test('Fireball sits above GM lighting, below the TV mask and under tokens on both views', async ({ page, context, request }) => {
  const project = await seed(request, 'Effect layer order', (board) => {
    board.effects = [{ ...fireball, wallsBlock: false }];
    board.tokens = [token('Kara', 4, 5, { image: flatArt(tokenColor) })];
    board.doors = [{ ...door, state: 'open' }];
    board.lighting = {
      ...board.lighting, enabled: true, ambient: 'bright',
      walls: [wall('los', 7, 0, 7, 14)],
      lights: [{ id: 'lamp', x: 10, y: 5, radiusFeet: 5, brightFeet: 5, visible: true }],
    };
  });

  await openGm(page, project);
  const tv = await context.newPage();
  await tv.goto('/?view=player');
  await precedes(page, '.lighting-preview', '.spell-effects-layer');
  await precedes(page, '.light-sconce', '.spell-effects-layer');
  await precedes(page, '.spell-effects-layer', '.lighting-wall');
  await precedes(page, '.spell-effects-layer', '.door-icon');
  await precedes(tv, '.spell-effects-layer', '.door-icon');
  await precedes(tv, '.spell-effects-layer', '.lighting-player');

  for (const view of [page, tv]) {
    await expect(view.locator('.spell-effects-layer')).toHaveAttribute('data-map-tone', 'light');
    await expect(view.locator('.map-token img')).toBeVisible();
    await expect.poll(() => view.locator('.map-token img').evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
    const [centre, edge] = await pixels(view, [[4.5, 5.5], [5.35, 5.5]]);
    nearColor(centre, [62, 167, 255]);
    nearColor(edge, [238, 202, 187]);
  }
  const [masked] = await pixels(tv, [[7.75, 5.5]]);
  expect(Math.max(...masked)).toBeLessThan(20);
  await expectPrivateTV(tv);
});

test('Lightning Bolt stops at the board edge on the GM and TV views', async ({ page, context, request }) => {
  const project = await seed(request, 'Effect board edge', (board) => {
    board.effects = [{ id: 'bolt', spellId: 'lightning-bolt', x: 18.5, y: 5.5, wallsBlock: false }];
    board.lighting.enabled = false;
  });
  const viewport = { width: 1800, height: 800 };
  await page.setViewportSize(viewport);
  await openGm(page, project);
  const tv = await context.newPage();
  await tv.setViewportSize(viewport);
  await tv.goto('/?view=player');

  const exposeOverflow = '.board-stage, .board, .drawing-layer { overflow: visible !important }';
  for (const view of [page, tv]) {
    await expect(view.locator('.spell-effects-layer')).toHaveAttribute('data-map-tone', 'light');
    const outside = [[20.25, 5.5], [20.25, 5]];
    const baseline = await pixels(view, outside, `${exposeOverflow}
      .spell-effects-layer, .spell-effect-labels { visibility: hidden }`);
    const [inside, ...pastEdge] = await pixels(view, [[19, 5.5], ...outside], exposeOverflow);
    nearColor(inside, [206, 203, 248]);
    expect(pastEdge).toEqual(baseline);
  }
});

test('Fireball stops at a wall or a closed door on both views and reaches through the open door', async ({ page, context, request }) => {
  const project = await seed(request, 'Effect doorway', (board) => {
    board.effects = [fireball];
    board.doors = [door];
    board.lighting.walls = [wall('north', 6, 0, 6, 5), wall('south', 6, 6, 6, 10)];
  });
  await openGm(page, project);
  const tv = await context.newPage();
  await tv.goto('/?view=player');
  const positions = [[5.35, 5.5], [6.8, 4.4], [6.8, 5.5]];
  const check = async (view, open) => {
    await expect(view.locator('.spell-effects-layer')).toHaveAttribute('data-map-tone', 'light');
    const [visible, behindWall, throughDoor] = await pixels(view, positions);
    nearColor(visible, [238, 202, 187]);
    nearColor(behindWall, [255, 255, 255]);
    nearColor(throughDoor, open ? [238, 202, 187] : [255, 255, 255]);
  };
  await check(page, false);
  await check(tv, false);
  await updateBoard(request, project, (board) => { board.doors = [{ ...door, state: 'open' }]; });
  await openGm(page, project);
  await expect(tv.locator('.board-player .door-icon.door-open')).toBeAttached();
  await check(page, true);
  await check(tv, true);
});

test('GM labels, detection defaults and the force dome survive save and reload', async ({ page, context, request }) => {
  const project = await seed(request, 'Spell visibility', (board) => {
    board.effects = [fireball, { id: 'area-two', spellId: 'detect-magic', x: 10, y: 8 },
      { id: 'area-three', spellId: 'wall-of-force', variant: 'alt', x: 15, y: 6 }];
    board.tokens = [token('Kara', 8, 3)];
    board.lighting.ambient = 'bright';
  });
  await openGm(page, project);
  await expect(page.getByRole('img', { name: 'Fireball, 20-foot radius sphere, fire' })).toBeAttached();
  await expect(page.locator('.spell-effect-labels').getByText('Fireball', { exact: true })).toBeVisible();
  await expect(page.locator('.spell-effect-labels').getByText('20 ft radius', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('img', { name: /^Detect Magic,/ })).toBeAttached();
  await expect(page.locator('.fx-enclosed')).toHaveCSS('fill-opacity', '0.08');
  await expect(page.locator('.fx-enclosed')).toHaveCSS('fill', 'rgb(236, 236, 236)');

  const tv = await context.newPage();
  await tv.goto('/?view=player');
  await expect(tv.locator('.spell-effects-layer .fx')).toHaveCount(2);
  await expectPrivateTV(tv);
  await updateBoard(request, project, (board) => { board.lighting.enabled = true; });
  await expect(tv.locator('.lighting-player')).toBeAttached();
  await expect(tv.locator('.spell-effects-layer .fx')).toHaveCount(2);
  await expectPrivateTV(tv);
  await updateBoard(request, project, (board) => { board.effects[1].visibleToPlayers = true; });
  await expect(tv.locator('.spell-effects-layer .fx')).toHaveCount(3);
  await expectPrivateTV(tv);
});

test('TV magical darkness stops at the corner and reaches through the doorway after it opens', async ({ page, request }) => {
  const project = await seed(request, 'Darkness doorway', (board) => {
    board.doors = [door];
    board.lighting = {
      ...board.lighting, enabled: true, ambient: 'bright', darkness: 1,
      walls: [wall('north', 6, 0, 6, 5), wall('corner', 6, 5, 9, 5), wall('south', 6, 6, 6, 10)],
      lights: [{ id: 'void', kind: 'darkness', x: 4.5, y: 5.5, radiusFeet: 15, visible: true }],
    };
    board.tokens = [token('Kara', 2, 5), token('Bram', 8, 3), token('Brom', 8, 7)];
  });
  await page.goto('/?view=player');
  await expect(page.locator('.board-player .door-icon.door-closed')).toBeAttached();
  const spots = [[5.3, 5.5], [6.8, 4.4], [6.8, 5.5], [7.8, 5.5]];
  const check = async (open) => {
    const [inside, pastWall, pastDoor, outOfRange] = await pixels(page, spots);
    expect(Math.max(...inside)).toBeLessThan(20);
    nearColor(pastWall, [255, 255, 255]);
    if (open) expect(Math.max(...pastDoor)).toBeLessThan(20);
    else nearColor(pastDoor, [255, 255, 255]);
    nearColor(outOfRange, [255, 255, 255]);
  };
  await check(false);
  await updateBoard(request, project, (board) => { board.doors = [{ ...door, state: 'open' }]; });
  // The TV hides the open door once magical darkness reaches its centre.
  await expect(() => check(true)).toPass({ timeout: 10000 });
});
