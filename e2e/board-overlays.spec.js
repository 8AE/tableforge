import { expect, test } from '@playwright/test';
import { makeProject } from '../src/lib/board.js';

test('GM overlays follow theme changes and player rendering keeps its existing styles', async ({ page, context, request }) => {
  const project = makeProject('Board overlays');
  const board = project.state.boards[0];
  board.lighting = {
    ...board.lighting,
    enabled: true,
    ambient: 'bright',
    walls: [{ id: 'wall', start: { x: 11, y: 2 }, end: { x: 11, y: 7 }, freeform: true }],
    lights: [{ id: 'torch', x: 5, y: 6, radiusFeet: 40, brightFeet: 20, visible: true }],
  };
  board.doors = [{ id: 'door', position: { x: 5, y: 6 }, state: 'closed' }];
  expect((await request.post('/api/projects', { data: project })).status()).toBe(201);
  try {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');
    await page.getByRole('button', { name: project.name, exact: true }).click();

    const map = page.locator('.board-gm');
    const token = map.getByRole('button', { name: 'Kara', exact: true });
    await token.click();
    await expect(token).toHaveClass(/\bselected\b/);

    const wall = map.locator('.lighting-wall line');
    const grid = map.locator('.square-grid-lines');
    const fog = map.locator('.lighting-darkness');
    const bright = map.locator('.bright-ring');
    const dim = map.locator('.dim-ring');
    await expect(wall).toHaveCSS('stroke-width', '4px');
    await expect(wall).toHaveCSS('stroke-linecap', 'square');
    await expect(grid).toHaveCSS('stroke-width', '1px');
    await expect(fog).toHaveCSS('opacity', '0.6');
    await expect(bright).toHaveCSS('stroke-dasharray', '2px, 5px');
    await expect(dim).toHaveCSS('stroke-dasharray', '2px, 6px');
    await expect(token).toHaveCSS('outline-style', 'dashed');
    await expect(token).toHaveCSS('outline-offset', '6px');

    const assertPalette = async ({ ink, wallColor, gridColor, floor, torch, inner, outer, surface, fogColor }) => {
      await expect(map).toHaveCSS('background-color', floor);
      await expect(wall).toHaveCSS('stroke', wallColor);
      await expect(grid).toHaveCSS('stroke', gridColor);
      await expect(fog).toHaveCSS('fill', fogColor);
      await expect(bright).toHaveCSS('stroke', torch);
      await expect(dim).toHaveCSS('stroke', torch);
      await expect(token).toHaveCSS('outline-color', ink);
      await expect(token).toHaveCSS('box-shadow',
        `${inner} 0px 0px 0px 1.5px, ${outer} 0px 0px 0px 3.5px, ${surface} 0px 0px 0px 6px`);
      await expect(token).toHaveCSS('background-color', 'rgb(62, 167, 255)');
    };
    await assertPalette({
      ink: 'rgb(13, 13, 13)', wallColor: 'rgb(13, 13, 13)', gridColor: 'rgba(13, 13, 13, 0.09)',
      floor: 'rgb(236, 230, 218)', torch: 'rgb(180, 83, 9)', inner: 'rgb(255, 255, 255)',
      outer: 'rgb(13, 13, 13)', surface: 'rgb(255, 255, 255)', fogColor: 'rgb(42, 42, 51)',
    });
    const document = await page.locator('body').elementHandle();
    await page.emulateMedia({ colorScheme: 'dark' });
    await assertPalette({
      ink: 'rgb(236, 236, 236)', wallColor: 'rgb(236, 236, 236)', gridColor: 'rgba(255, 255, 255, 0.07)',
      floor: 'rgb(58, 56, 51)', torch: 'rgb(255, 193, 90)', inner: 'rgb(13, 13, 13)',
      outer: 'rgb(255, 255, 255)', surface: 'rgb(47, 47, 47)', fogColor: 'rgb(10, 10, 12)',
    });
    expect(await document.evaluate((body) => body === window.document.body)).toBe(true);

    const toolbar = page.getByRole('group', { name: 'Map quick access tools' });
    await expect(toolbar.getByRole('button')).toHaveCount(9);
    await expect(toolbar.getByRole('button', { name: 'Select', exact: true })).toHaveAttribute('aria-pressed', 'true');
    const ruler = toolbar.getByRole('button', { name: 'Ruler / Measurement' });
    await ruler.hover();
    await expect(toolbar.getByRole('tooltip')).toHaveText('Ruler / MeasurementM');
    await page.keyboard.press('m');
    await expect(ruler).toHaveAttribute('aria-pressed', 'true');
    const viewport = await page.locator('.map-viewport').boundingBox();
    const tools = await toolbar.boundingBox();
    expect(tools.x + tools.width / 2).toBeCloseTo(viewport.x + viewport.width / 2, 0);
    expect(viewport.y + viewport.height - tools.y - tools.height).toBeCloseTo(16, 0);

    await page.getByRole('button', { name: 'Hide inspector' }).click();
    await expect(page.getByRole('complementary', { name: 'Board inspector' })).toBeHidden();
    const expanded = await page.locator('.map-viewport').boundingBox();
    const expandedTools = await toolbar.boundingBox();
    const legend = await page.getByRole('list', { name: 'Map legend' }).boundingBox();
    const navigation = await page.getByRole('group', { name: 'Board navigation' }).boundingBox();
    expect(expanded.width).toBeGreaterThan(viewport.width);
    expect(expandedTools.x + expandedTools.width / 2).toBeCloseTo(expanded.x + expanded.width / 2, 0);
    expect(legend.x - expanded.x).toBeCloseTo(10, 0);
    expect(expanded.x + expanded.width - navigation.x - navigation.width).toBeCloseTo(10, 0);

    expect((await request.post(`/api/projects/${project.id}/open`)).ok()).toBe(true);
    const player = await context.newPage();
    try {
      await player.goto('/?view=player');
      const playerMap = player.locator('.board-player');
      await expect(playerMap).toHaveCSS('background-color', 'rgb(29, 35, 48)');
      await expect(playerMap.locator('.lighting-wall')).toHaveCount(0);
      await expect(playerMap.locator('.door-icon rect')).toHaveCSS('fill', 'rgba(223, 93, 82, 0.92)');
      const gridStops = 'rgba(245, 243, 237, 0.2) 1px, rgba(0, 0, 0, 0) 1px';
      expect(await playerMap.evaluate((element) => getComputedStyle(element, '::after').backgroundImage))
        .toBe(`linear-gradient(${gridStops}), linear-gradient(90deg, ${gridStops})`);
    } finally {
      await player.close();
    }
  } finally {
    await request.delete(`/api/projects/${project.id}`);
  }
});

test('GM walls stay 4 screen pixels wide at any zoom', async ({ page, request }) => {
  const project = makeProject('Wall zoom');
  const board = project.state.boards[0];
  board.tokens = [];
  board.lighting = { ...board.lighting, enabled: true, ambient: 'bright', lights: [],
    walls: [{ id: 'wall', start: { x: 6, y: 2 }, end: { x: 6, y: 8 }, freeform: true }] };
  expect((await request.post('/api/projects', { data: project })).status()).toBe(201);
  try {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');
    await page.getByRole('button', { name: project.name, exact: true }).click();
    const map = page.locator('.board-gm');
    const wall = map.locator('.lighting-wall line');
    await expect(wall).toBeVisible();

    // Dark pixels across the wall, read from a real screenshot.
    const screenWidth = async () => {
      await wall.scrollIntoViewIfNeeded();
      const box = await wall.boundingBox();
      const clip = { x: Math.round(box.x + box.width / 2) - 30, y: Math.round(box.y + box.height / 2), width: 60, height: 1 };
      const png = (await page.screenshot({ clip })).toString('base64');
      return page.evaluate(async (data) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0);
        const pixels = context.getImageData(0, 0, image.width, 1).data;
        let dark = 0;
        for (let x = 0; x < image.width; x += 1) if (pixels[x * 4] < 100) dark += 1;
        return dark;
      }, png);
    };
    const zoomLabel = page.getByRole('button', { name: /Reset to 100 percent/ });
    await zoomLabel.click();
    await expect(zoomLabel).toHaveText('100%');
    expect(await screenWidth()).toBeGreaterThanOrEqual(3);
    expect(await screenWidth()).toBeLessThanOrEqual(5);
    for (let step = 0; step < 4; step += 1) await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
    await expect(zoomLabel).toHaveText('207%');
    expect(await screenWidth()).toBeGreaterThanOrEqual(3);
    expect(await screenWidth()).toBeLessThanOrEqual(5);
    await zoomLabel.click();
    for (let step = 0; step < 5; step += 1) await page.getByRole('button', { name: 'Zoom out', exact: true }).click();
    await expect(zoomLabel).toHaveText('40%');
    expect(await screenWidth()).toBeGreaterThanOrEqual(3);
    expect(await screenWidth()).toBeLessThanOrEqual(5);
  } finally {
    await request.delete(`/api/projects/${project.id}`);
  }
});
