import { test, expect } from '@playwright/test';
import { makeProject } from '../src/lib/board.js';

// The player window is the table TV: only the board, controls at the edges on hover.
const art = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="rgb(30,60,200)"/></svg>')}`;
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
  await page.getByRole('button', { name: 'Rotate board clockwise' }).hover();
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
  await page.getByRole('button', { name: 'Rotate board clockwise' }).hover();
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
    board.tokens = [tok('brom', 4, 4, 'Brom'), tok('dragon', 9, 4, 'Ancient Red Dragon', { color: '#2563EB' })];
  });
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    await page.goto('/?view=player');
    const brom = page.getByRole('button', { name: 'Brom', exact: true });
    await expect(brom.locator('.token-initials')).toHaveText('Br');
    await expect(brom).toHaveCSS('overflow', 'visible');
    await expect(brom.locator('.token-initials')).toHaveCSS('color', 'rgb(0, 0, 0)');
    const dragon = page.getByRole('button', { name: 'Ancient Red Dragon', exact: true }).locator('.token-initials');
    await expect(dragon).toHaveText('AR');
    await expect(dragon).toHaveCSS('color', 'rgb(255, 255, 255)');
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

test('scaled vehicle art is clipped and image tokens have no name pill', async ({ page, request }) => {
  await openScene(request, 'Player image token campaign', (board) => {
    board.tokens = [
      tok('ship', 4, 4, 'Ship', { tokenKind: 'vehicle', vehicle: { width: 4, height: 3, backgroundImage: art, imageScale: 2.5 } }),
      tok('portrait', 10, 4, 'Portrait', { image: art }),
    ];
  });
  await page.goto('/?view=player');
  const ship = page.getByTitle('Ship (player)');
  await expect(ship).toHaveClass(/vehicle-token/);
  await expect(ship).toHaveCSS('overflow', 'hidden');
  await expect(ship.locator('.vehicle-token-image')).toHaveCSS('transform', 'matrix(2.5, 0, 0, 2.5, 0, 0)');
  await expect(ship.locator('.token-label')).toHaveCount(0);
  const portrait = page.getByTitle('Portrait (player)');
  await expect(portrait.locator('img')).toBeVisible();
  await expect(portrait.locator('.token-label')).toHaveCount(0);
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

test('a wall keeps the player view dark behind it even within torch range', async ({ page, request }) => {
  await openScene(request, 'Player torch and wall campaign', (board) => {
    board.background = { ...board.background, src: art, opacity: 1, fitToBoard: true };
    board.grid = { ...board.grid, visibleToPlayers: false };
    board.lighting = { ...board.lighting, enabled: true, ambient: 'dark', darkness: 1, walls: [wall('w', 7, 0, 7, 14)] };
    board.tokens = [tok('brom', 4, 5, 'Brom', { visionEnabled: true, lightBrightFeet: 25, lightDimFeet: 0 })];
  });
  await page.goto('/?view=player');
  await expect(page.getByRole('button', { name: 'Brom', exact: true })).toBeVisible();
  const layer = await page.locator('.board-player svg.drawing-layer').boundingBox();
  const points = [5.5, 8.5].map((x) => [layer.x + x * layer.width / 20, layer.y + 5.5 * layer.height / 14]);
  await expect(async () => {
    const [lit, behindWall] = await pixels(page, points);
    expect(lit[2]).toBeGreaterThan(180);
    expect(Math.max(...behindWall)).toBeLessThanOrEqual(16);
  }).toPass({ timeout: 5000 });
});

for (const enabled of [false, true]) {
  test(`player walls are hidden with lighting ${enabled ? 'on' : 'off'}`, async ({ page, request }) => {
    const project = await openScene(request, `Player walls with lighting ${enabled ? 'on' : 'off'}`, (board) => {
      board.background = { ...board.background, src: art, opacity: 1, fitToBoard: true };
      board.grid = { ...board.grid, visibleToPlayers: false };
      board.lighting = {
        ...board.lighting, enabled, ambient: 'bright',
        walls: [
          wall('w', 10, 1, 10, 12),
          { ...wall('ds', 4, 1, 4, 12), source: 'dungeon-scrawl' },
          { ...wall('ink', 16, 1, 16, 12), source: 'inkarnate' },
        ],
      };
      board.tokens = [tok('brom', 6, 5, 'Brom', { visionEnabled: true })];
      board.doors = [
        { id: 'closed', position: { x: 7, y: 7 }, state: 'closed' },
        { id: 'open', position: { x: 8, y: 7 }, state: 'open' },
      ];
    });
    await page.goto('/?view=player');
    const player = page.locator('.board-player');
    await expect(player.locator('.door-icon.door-closed')).toBeVisible();
    await expect(player.locator('.door-icon.door-open')).toBeVisible();
    await expect(player.locator('.lighting-player')).toHaveCount(enabled ? 1 : 0);
    await expect(player.locator('.player-walls, .player-wall-line, .player-wall-halo, .lighting-wall')).toHaveCount(0);

    if (!enabled) {
      for (const colorScheme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme });
        await expect(async () => {
          const board = await player.boundingBox();
          // Cross the wall at column 10, halfway down row 3, clear of doors and tokens.
          const x = board.x + 10 * board.width / 20;
          const y = board.y + 3.5 * board.height / 14;
          const row = await pixels(page, Array.from({ length: 41 }, (_, i) => [x - 20 + i, y]));
          expect(row, colorScheme).toEqual(Array.from({ length: 41 }, () => [30, 60, 200]));
        }).toPass({ timeout: 5000 });
      }
    }

    await page.goto('/');
    await page.getByRole('button', { name: project.name, exact: true }).click();
    const gmWalls = page.locator('.board-gm .lighting-wall line:not(.wall-halo)');
    await expect(gmWalls).toHaveCount(1);
    const wallHeight = await gmWalls.first().evaluate(line => line.getBoundingClientRect().height);
    expect(wallHeight).toBeGreaterThan(50);
  });
}

async function openDoorScene(page, request, name = 'Player door campaign') {
  await openScene(request, name, (board) => {
    board.lighting = { ...board.lighting, enabled: false };
    board.tokens = [];
    board.doors = [{ id: 'door', position: { x: 10, y: 7 }, state: 'closed', lightingSegment: [[9.5, 7], [10.5, 7]] }];
  });
  await page.goto('/?view=player');
  return page.locator('.board-player .door-icon rect');
}

async function expectSixPixelDoor(door) {
  await expect.poll(async () => {
    const height = await door.evaluate((node) => node.getBoundingClientRect().height);
    return Math.abs(height - 6);
  }, { timeout: 2000 }).toBeLessThanOrEqual(1);
}

test('doors keep their screen thickness through zoom changes', async ({ page, request }) => {
  const door = await openDoorScene(page, request);
  const zoomIn = page.getByRole('button', { name: 'Zoom in' });
  const zoomOut = page.getByRole('button', { name: 'Zoom out' });
  for (const [clicks, percent] of [[0, 100], [-3, 58], [6, 173], [3, 299]]) {
    for (let i = 0; i < Math.abs(clicks); i += 1) {
      await (clicks < 0 ? zoomOut : zoomIn).click();
    }
    await expect(page.getByRole('button', { name: new RegExp(`^Zoom ${percent} percent`) })).toBeVisible();
    await expectSixPixelDoor(door);
    const { width, strokeWidth } = await door.evaluate((node) => ({
      width: node.getBoundingClientRect().width,
      strokeWidth: parseFloat(getComputedStyle(node).strokeWidth) * node.getScreenCTM().a,
    }));
    expect(width / 26).toBeCloseTo(percent / 100, 2);
    expect(strokeWidth).toBeCloseTo(2, 1);
  }
});

test('doors settle to 6px after a wheel zoom', async ({ page, request }) => {
  const door = await openDoorScene(page, request, 'Player door wheel campaign');
  await expect(door).toBeVisible();
  const board = await page.locator('.map-viewport').boundingBox();
  await page.mouse.move(board.x + board.width / 2, board.y + board.height / 2);

  for (const [delta, percent] of [[274, 58], [-548, 173], [-274, 299]]) {
    await page.keyboard.down('Alt');
    await page.mouse.wheel(0, delta);
    await page.keyboard.up('Alt');
    await expect(page.getByRole('button', { name: new RegExp(`^Zoom ${percent} percent`) })).toBeVisible();

    // Strokes follow the board scale during the gesture and settle about 200 ms after the last event.
    await expectSixPixelDoor(door);
    const width = await door.evaluate((node) => node.getBoundingClientRect().width);
    expect(width / 26).toBeCloseTo(percent / 100, 2);
  }
});

test('the gap between top pills passes wheel zoom through to the board', async ({ page, request }) => {
  await openScene(request, 'Player header campaign', () => {});
  await page.goto('/?view=player');
  await expect(page.locator('.board-player')).toBeVisible();
  const title = await page.locator('.board-title-button').boundingBox();
  const actions = await page.locator('.top-actions').boundingBox();
  const x = (title.x + title.width + actions.x) / 2;
  const y = title.y + title.height / 2;
  expect(await page.evaluate(([x, y]) => Boolean(document.elementFromPoint(x, y)?.closest('.board-shell')), [x, y])).toBe(true);

  await page.mouse.move(x, y);
  await page.keyboard.down('Alt');
  await page.mouse.wheel(0, -100);
  await page.keyboard.up('Alt');
  await expect(page.getByRole('button', { name: /^Zoom 122 percent/ })).toBeVisible();
  const navigation = page.getByRole('button', { name: 'Navigation' });
  await navigation.click();
  await expect(navigation).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('group', { name: 'Board navigation' })).toHaveCount(0);
});

test('hidden tokens, DM content and fog-covered tokens stay out of the player DOM', async ({ page, request }) => {
  await openScene(request, 'Player secrets campaign', (board) => {
    board.lighting = { ...board.lighting, enabled: true, ambient: 'dark', darkness: 1 };
    board.tokens = [
      tok('brom', 4, 4, 'Brom', { visionEnabled: true, lightBrightFeet: 20, lightDimFeet: 0 }),
      tok('hidden', 5, 4, 'Hidden Wraith', { visible: false, visionEnabled: false }),
      tok('dm', 6, 4, 'DM Cultist', { layer: 'dm', visionEnabled: false }),
      tok('fogged', 14, 4, 'Fogged Lurker', { visionEnabled: false }),
    ];
    board.drawings = [{ id: 'dm-path', layer: 'dm', type: 'path', points: [{ x: 4, y: 5 }, { x: 6, y: 5 }], color: '#ff0000', strokeWidth: 4 }];
  });
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    await page.goto('/?view=player');
    await expect(page.getByRole('button', { name: 'Brom', exact: true })).toBeVisible();
    await expect(page.locator('.lighting-player .lighting-darkness')).toHaveCount(1);
    await expect(page.locator('.token-hidden, .token-dm, .drawing-gm')).toHaveCount(0);
    for (const name of ['Hidden Wraith', 'DM Cultist', 'Fogged Lurker']) {
      await expect(page.getByText(name, { exact: true })).toHaveCount(0);
      await expect(page.getByRole('button', { name, includeHidden: true })).toHaveCount(0);
      await expect(page.getByTitle(new RegExp(name))).toHaveCount(0);
    }
    const fogPoint = await page.locator('.board-player').evaluate((node) => {
      const box = node.getBoundingClientRect();
      return [box.x + 14.5 * box.width / 20, box.y + 4.5 * box.height / 14];
    });
    const [fog] = await pixels(page, [fogPoint]);
    expect(Math.max(...fog)).toBeLessThanOrEqual(16);
  }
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
