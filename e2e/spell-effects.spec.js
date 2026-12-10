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

async function expectPrivateTV(page, { opaqueCount = 0, privateIds = [] } = {}) {
  await expect(page.locator('.spell-effect-labels, .spell-effects-layer [aria-label], .spell-effects-layer title')).toHaveCount(0);
  const layers = page.locator('.spell-effects-layer');
  const occluders = page.locator('.spell-occluder-layer');
  await expect(occluders.locator('.fx')).toHaveCount(opaqueCount);
  await expect(layers.locator('.fx').first()).toHaveAttribute('aria-hidden', 'true');
  await expect(occluders.locator('[aria-label], title, [data-spell-id], [data-effect-id]')).toHaveCount(0);
  const markup = (await layers.evaluateAll((nodes) => nodes.map((node) => node.outerHTML))).join('');
  expect(markup).not.toMatch(/Fireball|20(?:-foot| ft)|Detect Magic|Wall of Force|Fog Cloud|\bDarkness\b|fog-cloud|area-(?:one|two|three)/i);
  for (const id of privateIds) expect(markup).not.toContain(id);
  expect(await page.content()).not.toMatch(/Fireball|20 ft|Detect Magic|Wall of Force/i);
}

test('Fireball sits above GM lighting, between the TV dim shade and fog and under tokens on both views', async ({ page, context, request }) => {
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
  await precedes(tv, '.lighting-player > .lighting-dim', '.spell-effects-layer');
  await precedes(tv, '.lighting-player > .spell-effects-layer', '.lighting-darkness');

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

test('TV Fireballs have the same blend strength in bright and dim light and stay hidden in fog', async ({ page, request }) => {
  const spots = [[4.5, 5.5], [10.5, 5.5], [12.5, 5.5]];
  const project = await seed(request, 'Spell shading', (board) => {
    board.effects = spots.map(([x, y], i) => ({ ...fireball, id: `flare-${i}`, x, y, sizeFt: 5 }));
    board.tokens = [token('Viewer', 3, 5)];
    board.lighting = {
      ...board.lighting, enabled: true, ambient: 'dark', darkness: 0.8,
      lights: [
        { id: 'torch', x: 5.5, y: 5.5, brightFeet: 20, radiusFeet: 40, color: '#ffffff', visible: true },
        { id: 'void', kind: 'darkness', x: 12.5, y: 5.5, radiusFeet: 5, visible: true },
      ],
    };
  });

  await page.goto('/?view=player');
  await expect(page.locator('.lighting-player .fx')).toHaveCount(3);
  await expect(page.locator('.spell-effects-layer')).toHaveAttribute('data-map-tone', 'light');
  await precedes(page, '.lighting-player > .lighting-dim', '.spell-effects-layer');
  await precedes(page, '.lighting-player > .spell-effects-layer', '.lighting-darkness');
  const painted = await pixels(page, spots);
  await updateBoard(request, project, (board) => { board.effects = []; });
  await expect(page.locator('.lighting-player .fx')).toHaveCount(0);
  const floor = await pixels(page, spots);
  expect(floor[0][1] - floor[1][1]).toBeGreaterThan(40);
  const deep = [194, 65, 12];
  const strength = (index) => painted[index].map((channel, i) =>
    (channel - floor[index][i]) / (deep[i] - floor[index][i]));
  for (const [i, bright] of strength(0).entries()) {
    expect(Math.abs(bright - 0.28)).toBeLessThan(0.035);
    expect(Math.abs(bright - strength(1)[i])).toBeLessThan(0.035);
  }
  expect(painted[2]).toEqual(floor[2]);
});

test('GM labels for nearby Detect Magic and Cone of Cold separate, and TV has no labels', async ({ page, context, request }) => {
  const project = await seed(request, 'Nearby spell labels', (board) => {
    board.effects = [
      { id: 'cone', spellId: 'cone-of-cold', x: 7.5, y: 7 },
      { id: 'detect', spellId: 'detect-magic', x: 7.25, y: 6.75 },
    ];
  });
  await page.setViewportSize({ width: 900, height: 660 });
  await openGm(page, project);
  const labels = page.locator('.spell-effect-label');
  await expect(labels).toHaveCount(2);
  const zoomOut = page.getByRole('button', { name: 'Zoom out' });
  await zoomOut.click();
  await zoomOut.click();
  await expect(page.locator('.spell-effect-leaders line')).toHaveCount(1);
  await expect.poll(async () => {
    const [a, b] = await labels.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()));
    return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.1
      && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.1;
  }).toBe(false);
  const tv = await context.newPage();
  await tv.goto('/?view=player');
  await expect(tv.locator('.spell-effects-layer .fx')).toHaveCount(1);
  await expect(tv.locator('.spell-effect-labels')).toHaveCount(0);
});

test('Magic Circle defaults to visible and Antimagic Field can override its hidden default', async ({ page, request }) => {
  const project = await seed(request, 'Ward visibility overrides', (board) => {
    board.effects = [
      { id: 'circle', spellId: 'magic-circle', x: 4, y: 4 },
      { id: 'field', spellId: 'antimagic-field', x: 12, y: 4 },
    ];
  });
  await page.goto('/?view=player');
  await expect(page.locator('.spell-effects-layer .fx')).toHaveCount(1);
  await updateBoard(request, project, (board) => { board.effects[0].visibleToPlayers = false; });
  await expect(page.locator('.spell-effects-layer .fx')).toHaveCount(0);
  await updateBoard(request, project, (board) => { board.effects[1].visibleToPlayers = true; });
  await expect(page.locator('.spell-effects-layer .fx')).toHaveCount(1);
});

test('TV occluders cover monsters, leave party tokens visible, stop at a wall, and stay inside the seen region', async ({ page, context, request }) => {
  const project = await seed(request, 'Opaque spell occluders', (board) => {
    board.effects = [
      { id: 'void', spellId: 'darkness', x: 4.5, y: 5.5 },
      { id: 'secret-occluder-effect', spellId: 'fog-cloud', x: 10.5, y: 5.5 },
    ];
    board.tokens = [
      token('In darkness', 4, 5, { image: flatArt(tokenColor), visionEnabled: false }),
      token('In fog', 10, 5, { image: flatArt(tokenColor), visionEnabled: false }),
      token('Party in darkness', 5, 5, { image: flatArt(tokenColor) }),
      token('Outside', 12, 5, { image: flatArt(tokenColor) }),
    ];
    board.lighting = { ...board.lighting, ambient: 'bright', darkness: 0.8, walls: [wall('cloud-stop', 12, 0, 12, 14)] };
  });

  const tv = await context.newPage();
  await tv.goto('/?view=player');
  await openGm(page, project);
  const spots = [[4.5, 5.5], [10.5, 5.5], [12.5, 5.5], [13.5, 5.5], [5.5, 5.5]];
  const blue = [62, 167, 255];
  const check = async () => {
    await expect(tv.locator('.spell-occluder-layer .fx-fill')).toHaveCount(2);
    await expect(tv.locator('.spell-occluder-layer .fx-edge, :is(.drawing-layer, .lighting-player-layer) .fx')).toHaveCount(0);
    await expect(tv.locator('.map-token img')).toHaveCount(4);
    await expectPrivateTV(tv, { opaqueCount: 2 });
    const [dark, fog, outside, acrossWall, party] = await pixels(tv, spots);
    nearColor(dark, [0, 0, 0]);
    nearColor(fog, [185, 185, 198]);
    nearColor(outside, blue);
    nearColor(acrossWall, [255, 255, 255]);
    nearColor(party, blue);
  };
  await check();
  await updateBoard(request, project, (board) => { board.lighting.enabled = true; });
  await expect(tv.locator('.spell-occluder-layer .spell-effects-layer')).toHaveAttribute('mask', /^url\(#seen-/);
  await check();
  await openGm(page, project);
  await expect(page.locator('.map-token img')).toHaveCount(4);
  const [gmDark, gmFog] = await pixels(page, spots.slice(0, 2));
  nearColor(gmDark, blue);
  nearColor(gmFog, blue);

  await updateBoard(request, project, (board) => { board.tokens = board.tokens.slice(3); });
  await expect(tv.locator('.map-token img')).toHaveCount(1);
  const [unseenFog] = await pixels(tv, [spots[1]]);
  await updateBoard(request, project, (board) => { board.effects[1].visibleToPlayers = false; });
  await expect(tv.locator('.fx-fog')).toHaveCount(0);
  await expectPrivateTV(tv, { opaqueCount: 1, privateIds: ['secret-occluder-effect'] });
  const [fogBaseline] = await pixels(tv, [spots[1]]);
  expect(unseenFog).toEqual(fogBaseline);
});

test('a per-player TV lifts only that player’s party tokens above Darkness', async ({ page, request }) => {
  await seed(request, 'Per-player spell occluder', (board) => {
    board.effects = [{ id: 'void', spellId: 'darkness', x: 5.5, y: 5.5 }];
    board.tokens = [
      token('Sam’s token', 4, 5, { controlledBy: 'Sam', image: flatArt(tokenColor) }),
      token('Alex’s token', 5, 5, { controlledBy: 'Alex', image: flatArt(tokenColor) }),
    ];
    board.lighting = { ...board.lighting, enabled: true, ambient: 'bright', partyVision: 'per-player' };
  });
  await page.goto('/?view=player&player=Sam');
  await expect(page.locator('.spell-occluder-layer .fx-fill')).toHaveCount(1);
  await expect(page.locator('.map-token img')).toHaveCount(2);
  const [sam, alex] = await pixels(page, [[4.5, 5.5], [5.5, 5.5]]);
  nearColor(sam, [62, 167, 255]);
  nearColor(alex, [0, 0, 0]);
});

test('Fireball on a wall renders on one side and Darkness on a wall end covers both', async ({ page, context, request }) => {
  const project = await seed(request, 'Spells snapped to walls', (board) => {
    board.effects = [{ ...fireball, x: 6 }];
    board.lighting = { ...board.lighting, enabled: false, walls: [wall('vertical', 6, 0, 6, 14)] };
  });
  await openGm(page, project);
  const tv = await context.newPage();
  await tv.goto('/?view=player');
  for (const view of [page, tv]) {
    await expect(view.locator('.spell-effects-layer')).toHaveAttribute('data-map-tone', 'light');
    const [left, right] = await pixels(view, [[5.25, 5.5], [6.75, 5.5]]);
    nearColor(left, [238, 202, 187]);
    nearColor(right, [255, 255, 255]);
  }

  await updateBoard(request, project, (board) => {
    board.effects = [{ id: 'endpoint-occluder', spellId: 'darkness', x: 6, y: 5.5 }];
    board.lighting.walls = [wall('vertical', 6, 5.5, 6, 14)];
  });
  await expectPrivateTV(tv, { opaqueCount: 1, privateIds: ['endpoint-occluder'] });
  await expect(tv.locator('.spell-occluder-layer .fx-void .fx-fill')).toHaveCount(1);
  const [left, right] = await pixels(tv, [[5.25, 5.5], [6.75, 5.5]]);
  nearColor(left, [0, 0, 0]);
  nearColor(right, [0, 0, 0]);
});
