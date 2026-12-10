import { expect, test } from '@playwright/test';
import { makeProject } from '../src/lib/board.js';

test('GM overlays follow theme changes and the player view uses its TV mapping', async ({ page, context, request }) => {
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
      // The player view is the table TV: theme floor, door token, grid at 25% of the ink.
      await expect(playerMap).toHaveCSS('background-color', 'rgb(236, 230, 218)');
      await expect(playerMap.locator('.lighting-wall')).toHaveCount(0);
      await expect(playerMap.locator('.door-icon rect')).toHaveCSS('fill', 'rgb(138, 90, 43)');
      const gridImage = await playerMap.evaluate((element) => getComputedStyle(element, '::after').backgroundImage);
      expect(gridImage).toMatch(/^linear-gradient\(.*0\.25.*1px.*\), linear-gradient\(90deg, .*0\.25.*1px/);
    } finally {
      await player.close();
    }
  } finally {
    await request.delete(`/api/projects/${project.id}`);
  }
});
