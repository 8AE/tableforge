import { test, expect } from '@playwright/test';
import { makeProject, normalizeBoard } from '../src/lib/board.js';
import { CONE_5E_DEGREES, getLightingScene, partyPerceptionAt } from '../src/lib/lighting5e.js';

const TILE = 42;
const svgBackground = (fill) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="${fill}"/></svg>`)}`;
const pc = (id, x, y, extra = {}) => ({ id, x, y, label: id[0].toUpperCase() + id.slice(1), color: '#3ea7ff', layer: 'player', size: 1, visible: true, visionEnabled: true, lightingRules: '5e', ...extra });
const npc = (id, x, y, extra = {}) => pc(id, x, y, { visionEnabled: false, color: '#df5d52', ...extra });

async function openCampaign(request, name, setup) {
  const project = makeProject(name);
  const board = project.state.boards[0];
  Object.assign(board, { columns: 24, rows: 16, tileSize: TILE, grid: { ...board.grid, visibleToPlayers: false }, drawings: [], doors: [] });
  board.background = { ...board.background, src: svgBackground('#ffffff'), opacity: 1, fitToBoard: true };
  board.lighting = { ...board.lighting, enabled: true, darkness: 1, ambient: 'dark', walls: [], lights: [] };
  setup(board);
  expect((await request.post('/api/projects', { data: project })).status()).toBe(201);
  expect((await request.post(`/api/projects/${project.id}/open`)).ok()).toBe(true);
  return { project, board };
}

// Screenshot pixels at cell centres, read back through a canvas.
async function sampleCells(page, cells) {
  const layer = await page.locator('svg.drawing-layer').boundingBox();
  const shot = (await page.screenshot()).toString('base64');
  return page.evaluate(async ({ shot, layer, cells, boardWidth, tile }) => {
    const image = new Image();
    image.src = `data:image/png;base64,${shot}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width; canvas.height = image.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const scale = layer.width / boardWidth;
    const dpr = image.width / window.innerWidth; // screenshot pixels per CSS pixel
    return cells.map((c) => [...ctx.getImageData(Math.round((layer.x + c.x * tile * scale) * dpr), Math.round((layer.y + c.y * tile * scale) * dpr), 1, 1).data].slice(0, 3));
  }, { shot, layer, cells, boardWidth: 24 * TILE, tile: TILE });
}

// Cells whose whole interior has one engine level (edges are anti-aliased).
function stableCells(board, player = '') {
  const normalized = normalizeBoard(board);
  const scene = getLightingScene(normalized, TILE, player);
  const level = (cx, cy) => partyPerceptionAt({ x: cx * TILE, y: cy * TILE }, scene);
  // The name pill sits in the cell under each token on the player screen.
  const occupied = new Set(normalized.tokens.flatMap((t) => [`${t.x},${t.y}`, `${t.x},${t.y + 1}`]));
  const cells = [];
  for (let x = 0; x < normalized.columns; x += 1) {
    for (let y = 0; y < normalized.rows; y += 1) {
      if (occupied.has(`${x},${y}`)) continue;
      const centre = level(x + 0.5, y + 0.5);
      const stable = [[0.15, 0.15], [0.85, 0.15], [0.15, 0.85], [0.85, 0.85]].every(([dx, dy]) => {
        const corner = level(x + dx, y + dy);
        return corner.level === centre.level && corner.grayscale === centre.grayscale;
      });
      if (stable) cells.push({ x: x + 0.5, y: y + 0.5, ...centre });
    }
  }
  return cells;
}

// White map: bright stays white, dim is shaded, darkness is black.
async function expectShadingMatchesEngine(page, board, player = '') {
  const cells = stableCells(board, player);
  const rgb = await sampleCells(page, cells);
  const rendered = rgb.map(([r, g, b]) => { const lum = (r + g + b) / 3; return lum > 200 ? 'bright' : lum > 60 ? 'dim' : 'dark'; });
  expect(cells.filter((c, i) => rendered[i] !== c.level).map((c) => `${c.x},${c.y} expected ${c.level}`)).toEqual([]);
  return cells.reduce((acc, c) => ({ ...acc, [c.level]: (acc[c.level] || 0) + 1 }), {});
}

test('bullseye lantern cone and a placed cone light shade the player screen like the engine', async ({ context, request }) => {
  const { board } = await openCampaign(request, 'Cone light campaign', (b) => {
    b.tokens = [pc('scout', 3, 7, { lightBrightFeet: 60, lightDimFeet: 60, lightConeDegrees: CONE_5E_DEGREES, facingDegrees: 90 })];
    b.lighting.lights = [{ id: 'beam', name: 'Beam', x: 20.5, y: 1.5, radiusFeet: 30, brightFeet: 15, coneDegrees: 90, facingDegrees: 180, color: '#ffffff', intensity: 1, visible: true }];
  });
  const player = await context.newPage();
  await player.goto('/?view=player');
  await expect(player.getByRole('button', { name: 'Scout', exact: true })).toBeVisible();
  const counts = await expectShadingMatchesEngine(player, board);
  expect(counts.bright).toBeGreaterThan(20);
  expect(counts.dark).toBeGreaterThan(20);
  await player.close();
});

test('invisible creatures and tremorsense: hidden, sensed as an anonymous marker, or seen with truesight', async ({ page, context, request }) => {
  const { project } = await openCampaign(request, 'Invisibility campaign', (b) => {
    b.lighting.ambient = 'bright';
    b.tokens = [
      pc('dwarf', 3, 7, { tremorsenseFeet: 30 }),
      npc('ghost', 6, 7, { invisible: true }), // 15 ft from the dwarf: sensed
      npc('imp', 15, 7, { invisible: true }), // 60 ft: unknown
      npc('orc', 12, 12), // visible in daylight
    ];
  });
  const player = await context.newPage();
  await player.goto('/?view=player');
  const token = (name) => player.getByRole('button', { name, exact: true });
  await expect(token('Dwarf')).toBeVisible();
  await expect(token('Orc')).toHaveAttribute('data-light', 'bright');
  await expect(token('Ghost')).toHaveCount(0);
  await expect(token('Imp')).toHaveCount(0);
  const sensed = player.locator('.token-sensed');
  await expect(sensed).toHaveCount(1);
  await expect(sensed).toHaveText('');
  // Nothing in the page names the hidden creatures.
  const html = await player.content();
  expect(html).not.toContain('Ghost');
  expect(html).not.toContain('Imp');

  // The DM sees invisible creatures faded.
  await page.goto('/');
  await page.getByRole('button', { name: 'Invisibility campaign', exact: true }).click();
  await expect(page.locator('.map-token.token-invisible')).toHaveCount(2);

  // Give the dwarf truesight 60 ft: both are seen.
  const board = project.state.boards[0];
  board.tokens[0].truesightFeet = 60;
  project.updatedAt = new Date(Date.now() + 1000).toISOString();
  expect((await request.put(`/api/projects/${project.id}`, { data: project })).ok()).toBe(true);
  await expect(token('Ghost')).toBeVisible({ timeout: 10000 });
  await expect(token('Imp')).toBeVisible();
  await expect(sensed).toHaveCount(0);
  await player.close();
});

test('Daylight dispels an overlapping Darkness on the player screen', async ({ context, request }) => {
  const { board, project } = await openCampaign(request, 'Daylight campaign', (b) => {
    b.tokens = [pc('cleric', 2, 7)];
    b.lighting.lights = [
      { id: 'dark', kind: 'darkness', name: 'Darkness', x: 12.5, y: 7.5, radiusFeet: 15, brightFeet: 0, visible: true, spellLevel: 2 },
      { id: 'day', name: 'Daylight', x: 16.5, y: 7.5, radiusFeet: 120, brightFeet: 60, visible: false, spellLevel: 3, color: '#ffffff', intensity: 1 },
    ];
  });
  const player = await context.newPage();
  await player.goto('/?view=player');
  await expect(player.getByRole('button', { name: 'Cleric', exact: true })).toBeVisible();
  const before = await sampleCells(player, [{ x: 12.5, y: 7.5 }]);
  expect(before[0].reduce((a, b) => a + b) / 3).toBeLessThan(60);
  // The cleric casts Daylight next to the Darkness: the Darkness ends.
  board.lighting.lights[1].visible = true;
  project.updatedAt = new Date(Date.now() + 1000).toISOString();
  expect((await request.put(`/api/projects/${project.id}`, { data: project })).ok()).toBe(true);
  await expect.poll(async () => {
    const [[r, g, b]] = await sampleCells(player, [{ x: 12.5, y: 7.5 }]);
    return (r + g + b) / 3;
  }, { timeout: 10000 }).toBeGreaterThan(200);
  await expectShadingMatchesEngine(player, board);
  await player.close();
});

test('a hidden GM-layer Daylight does not dispel a Darkness the players can see', async ({ context, request }) => {
  const { board } = await openCampaign(request, 'GM daylight campaign', (b) => {
    b.tokens = [
      pc('cleric', 2, 7),
      pc('gm-sun', 17, 7, { layer: 'dm', label: 'Hidden Sun', lightBrightFeet: 60, lightDimFeet: 60, lightSpellLevel: 3 }),
    ];
    b.lighting.lights = [{ id: 'dark', kind: 'darkness', name: 'Darkness', x: 12.5, y: 7.5, radiusFeet: 15, brightFeet: 0, visible: true, spellLevel: 2 }];
  });
  const player = await context.newPage();
  await player.goto('/?view=player');
  await expect(player.getByRole('button', { name: 'Cleric', exact: true })).toBeVisible();
  const [[r, g, b]] = await sampleCells(player, [{ x: 12.5, y: 7.5 }]);
  expect((r + g + b) / 3).toBeLessThan(60);
  await expectShadingMatchesEngine(player, board);
  expect(await player.content()).not.toContain('Hidden Sun');
  await player.close();
});

test('per-player vision: each player screen sees only through its own tokens', async ({ context, request }) => {
  const { board } = await openCampaign(request, 'Per-player campaign', (b) => {
    b.lighting.partyVision = 'per-player';
    b.lighting.walls = [{ id: 'w', start: { x: 12, y: 0 }, end: { x: 12, y: 16 }, freeform: true }];
    b.tokens = [
      pc('kara', 4, 7, { darkvisionFeet: 60, controlledBy: 'Sam' }),
      pc('brom', 19, 7, { lightBrightFeet: 20, lightDimFeet: 20, controlledBy: 'Alex' }),
      npc('goblin', 7, 7), // Kara's side of the wall, in darkness
      npc('orc', 21, 9), // Brom's side, in his torchlight
    ];
  });
  const sam = await context.newPage();
  await sam.goto('/?view=player&player=Sam');
  const alex = await context.newPage();
  await alex.goto('/?view=player&player=Alex');
  const token = (page, name) => page.getByRole('button', { name, exact: true });
  await expect(token(sam, 'Goblin')).toHaveAttribute('data-light', 'dim');
  await expect(token(sam, 'Orc')).toHaveCount(0);
  await expect(token(alex, 'Orc')).toHaveAttribute('data-light', 'bright');
  await expect(token(alex, 'Goblin')).toHaveCount(0);
  // Party tokens always show, so players know where their friends are.
  await expect(token(sam, 'Brom')).toBeVisible();
  await expect(sam.getByLabel('Seeing as')).toHaveValue('Sam');
  await expectShadingMatchesEngine(sam, board, 'Sam');
  await expectShadingMatchesEngine(alex, board, 'Alex');
  // Switching the picker to the whole party combines both views.
  await alex.getByLabel('Seeing as').selectOption('');
  await expect(token(alex, 'Goblin')).toBeVisible();
  expect(new URL(alex.url()).searchParams.get('player')).toBeNull();
  await expectShadingMatchesEngine(alex, board, '');
  await sam.close();
  await alex.close();
});

test('darkvision in darkness renders in grey, and only there', async ({ context, request }) => {
  const { board } = await openCampaign(request, 'Grey darkvision campaign', (b) => {
    b.background = { ...b.background, src: svgBackground('#d03030') };
    b.tokens = [pc('kara', 6, 7, { darkvisionFeet: 30, lightBrightFeet: 0, lightDimFeet: 0 }), pc('brom', 17, 7, { lightBrightFeet: 15, lightDimFeet: 10 })];
  });
  const player = await context.newPage();
  await player.goto('/?view=player');
  await expect(player.getByRole('button', { name: 'Kara', exact: true })).toBeVisible();
  const cells = stableCells(board).filter((c) => c.level !== 'dark');
  const rgb = await sampleCells(player, cells);
  const saturation = rgb.map(([r, g, b]) => Math.max(r, g, b) - Math.min(r, g, b));
  const wrong = cells.filter((c, i) => (c.grayscale ? saturation[i] > 12 : saturation[i] < 40)).map((c, i) => `${c.x},${c.y} grey=${c.grayscale}`);
  expect(wrong).toEqual([]);
  expect(cells.filter((c) => c.grayscale).length).toBeGreaterThan(5);
  expect(cells.filter((c) => !c.grayscale).length).toBeGreaterThan(5);
  await player.close();
});

test('the sensed marker is anonymous: fixed one-cell size, no name, an aria label that names nobody', async ({ context, request }) => {
  await openCampaign(request, 'Sensed marker campaign', (b) => {
    b.tokens = [
      pc('dwarf', 3, 7, { tremorsenseFeet: 60 }),
      npc('rat', 6, 7, { label: 'Giant Rat' }),
      npc('ogre', 8, 10, { label: 'Ogre Chief', size: 2, image: svgBackground('#7c3aed') }),
    ];
  });
  const player = await context.newPage();
  await player.goto('/?view=player');
  await expect(player.getByRole('button', { name: 'Dwarf', exact: true })).toBeVisible();
  const markers = player.getByRole('img', { name: 'Unseen creature sensed nearby' });
  await expect(markers).toHaveCount(2);
  const boxes = await markers.evaluateAll((nodes) => nodes.map((node) => { const rect = node.getBoundingClientRect(); return [Math.round(rect.width), Math.round(rect.height)]; }));
  expect(boxes[0]).toEqual(boxes[1]);
  expect(boxes[0][0]).toBe(boxes[0][1]);
  const html = await player.content();
  for (const name of ['Giant Rat', 'Ogre Chief', 'Ogre', 'rat']) expect(html).not.toContain(name);
  // A Large creature's marker is centred on the creature, not its corner.
  const [large] = await markers.evaluateAll((nodes) => nodes.map((node) => [node.offsetLeft + node.offsetWidth / 2, node.offsetTop + node.offsetHeight / 2]));
  expect(large[0]).toBeGreaterThan(0);
  await player.close();
});

test('a creature that turns invisible fades out without its name or art appearing in the page', async ({ context, request }) => {
  const { project } = await openCampaign(request, 'Fade out campaign', (b) => {
    b.lighting.ambient = 'bright';
    b.tokens = [pc('dwarf', 3, 7), npc('imp', 8, 7, { label: 'Secret Imp', image: svgBackground('#dc2626') })];
  });
  const player = await context.newPage();
  await player.goto('/?view=player');
  await expect(player.locator('button[title^="Secret Imp"]')).toBeVisible();
  await player.evaluate(() => {
    window.__exitMarkup = [];
    new MutationObserver((records) => records.forEach((record) => record.addedNodes.forEach((node) => {
      if (node.nodeType === 1 && node.matches?.('.player-object-exit')) window.__exitMarkup.push(node.outerHTML);
    }))).observe(document.body, { childList: true, subtree: true });
  });
  project.state.boards[0].tokens.find((t) => t.id === 'imp').invisible = true;
  project.updatedAt = new Date(Date.now() + 1000).toISOString();
  expect((await request.put(`/api/projects/${project.id}`, { data: project })).ok()).toBe(true);
  await expect(player.locator('button[title^="Secret Imp"]')).toHaveCount(0, { timeout: 10000 });
  const markup = await player.evaluate(() => window.__exitMarkup);
  expect(markup.length).toBeGreaterThan(0);
  for (const html of markup) {
    expect(html).not.toContain('Secret Imp');
    expect(html).not.toContain('data:image');
  }
  expect(await player.content()).not.toContain('Secret Imp');
  await player.close();
});
