import { test, expect } from '@playwright/test';
import { makeProject } from '../src/lib/board.js';

// One cell is 5 ft. Brom carries a torch (20 ft bright + 20 ft dim) at (4,8).
const tok = (id, x, label, extra = {}) => ({ id, x, y: 8, label, color: '#df5d52', layer: 'player', size: 1, visible: true, lightingRules: '5e', ...extra });

test('player screen follows 5e light: bright clear, dim shaded, darkness hidden, world light changes it', async ({ page, context, request }, testInfo) => {
  const project = makeProject('Lighting rules campaign');
  const board = project.state.boards[0];
  board.lighting = { ...board.lighting, enabled: true, darkness: 1, ambient: 'dark' };
  board.drawings = [];
  board.tokens = [
    tok('brom', 4, 'Brom', { visionEnabled: true, lightBrightFeet: 20, lightDimFeet: 20 }),
    tok('kobold', 6, 'Kobold', { visionEnabled: false }), // 10 ft: bright light
    tok('goblin', 9, 'Goblin', { visionEnabled: false }), // 25 ft: dim light
    tok('lurker', 13, 'Lurker', { visionEnabled: false }), // 45 ft: darkness (orc's torch ends 40 ft from him too)
    tok('orc', 22, 'Orc', { visionEnabled: false, lightBrightFeet: 20, lightDimFeet: 20 }), // far away, own torch
  ];
  expect((await request.post('/api/projects', { data: project })).status()).toBe(201);
  expect((await request.post(`/api/projects/${project.id}/open`)).ok()).toBe(true);

  const player = await context.newPage();
  await player.goto('/?view=player');
  const token = (name) => player.getByRole('button', { name, exact: true });
  await expect(token('Brom')).toBeVisible();
  await expect(token('Kobold')).toHaveAttribute('data-light', 'bright');
  await expect(token('Goblin')).toHaveAttribute('data-light', 'dim');
  await expect(token('Goblin')).toHaveClass(/token-light-dim/);
  await expect(token('Orc')).toHaveAttribute('data-light', 'bright');
  await expect(token('Lurker')).toHaveCount(0);
  await expect(player.locator('.lighting-player[data-ambient="dark"]')).toHaveCount(1);
  await player.screenshot({ path: testInfo.outputPath('night-torch.png') });

  // The DM switches the world to daylight: everything in line of sight is bright.
  await page.goto('/');
  await page.getByRole('button', { name: 'Lighting rules campaign', exact: true }).click();
  await page.getByRole('tab', { name: 'Board setup', exact: true }).click();
  await page.getByRole('button', { name: 'Lighting', exact: true }).click();
  await page.getByLabel('World light').selectOption('bright');
  await expect(token('Lurker')).toHaveAttribute('data-light', 'bright', { timeout: 10000 });
  await expect(token('Goblin')).toHaveAttribute('data-light', 'bright');

  await page.getByLabel('World light').selectOption('dim');
  await expect(token('Lurker')).toHaveAttribute('data-light', 'dim', { timeout: 10000 });
  await expect(token('Kobold')).toHaveAttribute('data-light', 'bright');
  await player.screenshot({ path: testInfo.outputPath('twilight-torch.png') });

  const saved = (await (await request.get('/api/projects')).json()).projects.find((p) => p.id === project.id);
  expect(saved.state.boards[0].lighting.ambient).toBe('dim');
  await player.close();
});

const putBoard = async (request, project, mutate) => {
  mutate(project.state.boards[0]);
  project.updatedAt = new Date(Date.now() + 1000).toISOString();
  expect((await request.put(`/api/projects/${project.id}`, { data: project })).ok()).toBe(true);
};

test('GM-layer tokens never show to players, and their light only counts once the party can see them', async ({ context, request }) => {
  const project = makeProject('GM light campaign');
  const board = project.state.boards[0];
  board.lighting = { ...board.lighting, enabled: true, darkness: 1, ambient: 'dark' };
  board.drawings = [];
  board.tokens = [
    tok('brom', 4, 'Brom', { visionEnabled: true, lightBrightFeet: 20, lightDimFeet: 20 }),
    tok('gm-lantern', 20, 'Cultist', { layer: 'dm', lightBrightFeet: 30, lightDimFeet: 30 }), // 80 ft away
    tok('kobold', 21, 'Kobold', { visionEnabled: false }), // next to the GM light
  ];
  expect((await request.post('/api/projects', { data: project })).status()).toBe(201);
  expect((await request.post(`/api/projects/${project.id}/open`)).ok()).toBe(true);
  const player = await context.newPage();
  await player.goto('/?view=player');
  const token = (name) => player.getByRole('button', { name, exact: true });
  await expect(token('Brom')).toBeVisible();
  await expect(token('Cultist')).toHaveCount(0);
  await expect(token('Kobold')).toHaveCount(0); // the hidden GM light doesn't reveal it

  // The cultist steps into Brom's torchlight: its lantern now lights the kobold.
  await putBoard(request, project, (b) => {
    b.tokens.find((t) => t.id === 'gm-lantern').x = 7; // 15 ft from Brom
    b.tokens.find((t) => t.id === 'kobold').x = 13; // 45 ft from Brom, 30 ft from the lantern
  });
  await expect(token('Kobold')).toHaveAttribute('data-light', /bright|dim/, { timeout: 10000 });
  await expect(token('Cultist')).toHaveCount(0);
  await player.close();
});

// Reads the rendered player screen and compares each cell's shade with the
// rules engine, including the grey presentation inside revealed magical darkness.
test('rendered shading matches the rules engine, including after tokens move', async ({ context, request }) => {
  const { lightingMaskRecipe, partyPerceptionAt, pointInPolygon, recipePerceptionAt } = await import('../src/lib/lighting5e.js');
  const { getTvSpellVisibility } = await import('../src/lib/spellOccluders.js');
  const { normalizeBoard } = await import('../src/lib/board.js');
  const white = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="#fff"/></svg>')}`;
  const project = makeProject('Shading check campaign');
  const board = project.state.boards[0];
  Object.assign(board, { columns: 24, rows: 16, tileSize: 42, grid: { ...board.grid, visibleToPlayers: false }, drawings: [], doors: [] });
  board.background = { ...board.background, src: white, opacity: 1, fitToBoard: true };
  board.lighting = {
    ...board.lighting, enabled: true, darkness: 1, ambient: 'dark',
    walls: [{ id: 'w', start: { x: 12, y: 0 }, end: { x: 12, y: 7 }, freeform: true }],
    lights: [
      { id: 'md', kind: 'darkness', x: 18.5, y: 12.5, radiusFeet: 15, brightFeet: 0, visible: true },
      { id: 'lamp', x: 21.5, y: 4.5, radiusFeet: 20, brightFeet: 5, color: '#ffffff', visible: true },
    ],
  };
  board.tokens = [
    { id: 'vex', x: 3, y: 3, label: 'Vex', layer: 'player', size: 1, visible: true, visionEnabled: true, lightingRules: '5e', devilsSight: true },
    { id: 'kara', x: 16, y: 10, label: 'Kara', layer: 'player', size: 1, visible: true, visionEnabled: true, lightingRules: '5e', darkvisionFeet: 30 },
    { id: 'brom', x: 6, y: 13, label: 'Brom', layer: 'player', size: 1, visible: true, visionEnabled: true, lightingRules: '5e', lightBrightFeet: 10, lightDimFeet: 30 },
  ];
  expect((await request.post('/api/projects', { data: project })).status()).toBe(201);
  expect((await request.post(`/api/projects/${project.id}/open`)).ok()).toBe(true);
  const player = await context.newPage();
  await player.goto('/?view=player');
  await expect(player.getByRole('button', { name: 'Vex', exact: true })).toBeVisible();
  await expect.poll(() => player.locator('img.board-background').evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);

  const check = async () => {
    const normalized = normalizeBoard(board);
    const tile = 42;
    const { scene, darknessZones } = getTvSpellVisibility(normalized, tile);
    const recipe = lightingMaskRecipe(scene);
    const level = (cx, cy) => {
      const point = { x: cx * tile, y: cy * tile };
      const perception = partyPerceptionAt(point, scene);
      if (perception.level === 'bright' && darknessZones.some((zone) => pointInPolygon(point, zone))) return 'revealed';
      return perception.level;
    };
    // The name pill sits in the cell under each token on the player screen.
    const occupied = new Set(normalized.tokens.flatMap((t) => [`${t.x},${t.y}`, `${t.x},${t.y + 1}`]));
    const samples = [];
    for (let x = 0; x < 24; x += 1) {
      for (let y = 0; y < 16; y += 1) {
        if (occupied.has(`${x},${y}`)) continue;
        const expected = level(x + 0.5, y + 0.5);
        const stable = [[0.2, 0.2], [0.8, 0.2], [0.2, 0.8], [0.8, 0.8]].every(([dx, dy]) => level(x + dx, y + dy) === expected);
        if (stable) samples.push({ x: x + 0.5, y: y + 0.5, expected });
      }
    }
    for (const { x, y } of samples) {
      const point = { x: x * tile, y: y * tile };
      expect(recipePerceptionAt(point, recipe), `mask at ${x},${y}`).toEqual(partyPerceptionAt(point, scene));
    }
    const layer = await player.locator('svg.drawing-layer').boundingBox();
    const shot = (await player.screenshot({ scale: 'css' })).toString('base64');
    const rgb = await player.evaluate(async ({ shot, layer, samples, boardWidth }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${shot}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width; canvas.height = image.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      const scale = layer.width / boardWidth;
      return samples.map((s) => {
        return [...ctx.getImageData(Math.round(layer.x + s.x * 42 * scale), Math.round(layer.y + s.y * 42 * scale), 1, 1).data.slice(0, 3)];
      });
    }, { shot, layer, samples, boardWidth: 24 * 42 });
    // White map over the void (about 10/255), at 62% opacity with a 28% black veil.
    const revealed = (255 * 0.62 + 10 * 0.38) * 0.72;
    const ranges = { bright: [201, 255], dim: [120, 200], dark: [0, 60], revealed: [revealed - 3, revealed + 3] };
    const mismatches = samples.flatMap(({ x, y, expected }, i) => {
      const [min, max] = ranges[expected];
      return rgb[i].every((channel) => channel >= min && channel <= max)
        ? [] : [`${x},${y} expected ${expected}, got RGB ${rgb[i].join(',')}`];
    });
    expect(mismatches).toEqual([]);
    const counts = samples.reduce((acc, s) => ({ ...acc, [s.expected]: (acc[s.expected] || 0) + 1 }), {});
    expect(counts.bright).toBeGreaterThan(10);
    expect(counts.dim).toBeGreaterThan(5);
    expect(counts.dark).toBeGreaterThan(10);
    expect(counts.revealed).toBeGreaterThan(10);
  };
  await check();
  // Move two viewers; the masks must redraw (Chromium caches nested masks).
  await putBoard(request, project, (b) => {
    b.tokens.find((t) => t.id === 'vex').x = 19;
    b.tokens.find((t) => t.id === 'kara').y = 4;
  });
  board.tokens.find((t) => t.id === 'vex').x = 19;
  board.tokens.find((t) => t.id === 'kara').y = 4;
  await expect(player.getByRole('button', { name: 'Vex', exact: true })).toHaveCSS('left', `${19 * 42}px`, { timeout: 10000 });
  // Poll until the redrawn masks match the engine instead of sleeping a fixed time.
  await expect(async () => { await check(); }).toPass({ timeout: 10000 });
  await player.close();
});
