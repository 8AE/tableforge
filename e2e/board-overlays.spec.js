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

    const wall = map.locator('.lighting-wall line:not(.wall-halo)');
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
    await expect(toolbar.getByRole('button')).toHaveCount(10);
    await expect(toolbar.getByRole('button', { name: 'Spell effects', exact: true })).toBeVisible();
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

test('GM walls and doors stay 4 screen pixels wide at any zoom', async ({ page, request }) => {
  const project = makeProject('Wall zoom');
  const board = project.state.boards[0];
  board.tokens = [];
  board.drawings = [];
  board.lighting = { ...board.lighting, enabled: true, ambient: 'bright', lights: [],
    walls: [{ id: 'wall', start: { x: 6, y: 2 }, end: { x: 6, y: 8 }, freeform: true }] };
  board.doors = [{ id: 'door', position: { x: 3, y: 10 }, state: 'closed' }];
  expect((await request.post('/api/projects', { data: project })).status()).toBe(201);
  try {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');
    await page.getByRole('button', { name: project.name, exact: true }).click();
    const map = page.locator('.board-gm');
    const wall = map.locator('.lighting-wall line:not(.wall-halo)');
    await expect(wall).toHaveCount(1);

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

    // Door-coloured pixels across the door leaf, read from a real screenshot.
    const leaf = map.locator('.door-leaf');
    const doorWidth = async () => {
      await leaf.scrollIntoViewIfNeeded();
      const box = await leaf.boundingBox();
      const across = box.width >= box.height;
      const centre = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
      const clip = across ? { x: centre.x, y: centre.y - 20, width: 1, height: 40 } : { x: centre.x - 20, y: centre.y, width: 40, height: 1 };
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
        const pixels = context.getImageData(0, 0, image.width, image.height).data;
        let door = 0;
        for (let index = 0; index < pixels.length; index += 4) if (pixels[index] - pixels[index + 2] > 60) door += 1;
        return door;
      }, png);
    };
    const zoomLabel = page.getByRole('button', { name: /Reset to 100 percent/ });
    const strokePercent = () => map.evaluate((element) => Math.round(Number.parseFloat(element.style.getPropertyValue('--zoom')) * 100));
    const jamb = map.locator('.door-jamb');
    const jambGeometry = () => jamb.evaluate((element) => {
      const matrix = element.getScreenCTM();
      return {
        length: element.getBBox().height * Math.hypot(matrix.c, matrix.d),
        width: Number.parseFloat(getComputedStyle(element).strokeWidth) * Math.hypot(matrix.a, matrix.b),
      };
    });
    await zoomLabel.click();
    await expect(zoomLabel).toHaveText('100%');
    expect(await strokePercent()).toBe(100);
    const fullSizeJamb = await jambGeometry();
    expect(await screenWidth()).toBeGreaterThanOrEqual(3);
    expect(await screenWidth()).toBeLessThanOrEqual(5);
    expect(await doorWidth()).toBeGreaterThanOrEqual(3);
    expect(await doorWidth()).toBeLessThanOrEqual(5);
    for (let step = 0; step < 4; step += 1) await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
    await expect(zoomLabel).toHaveText('207%');
    expect(await strokePercent()).toBe(207);
    expect(await screenWidth()).toBeGreaterThanOrEqual(3);
    expect(await screenWidth()).toBeLessThanOrEqual(5);
    expect(await doorWidth()).toBeGreaterThanOrEqual(3);
    expect(await doorWidth()).toBeLessThanOrEqual(5);
    await zoomLabel.click();
    for (let step = 0; step < 5; step += 1) await page.getByRole('button', { name: 'Zoom out', exact: true }).click();
    await expect(zoomLabel).toHaveText('40%');
    expect(await strokePercent()).toBe(40);
    const smallJamb = await jambGeometry();
    expect(smallJamb.length).toBeGreaterThanOrEqual(fullSizeJamb.length - 1);
    expect(smallJamb.length).toBeGreaterThan(smallJamb.width * 2);
    expect(await screenWidth()).toBeGreaterThanOrEqual(3);
    expect(await screenWidth()).toBeLessThanOrEqual(5);
    expect(await doorWidth()).toBeGreaterThanOrEqual(3);
    expect(await doorWidth()).toBeLessThanOrEqual(5);

    await zoomLabel.click();
    // Capture the stroke zoom when the label first reflects the wheel update.
    const strokeDuringWheel = await zoomLabel.evaluate((label) => new Promise((resolve) => {
      const board = document.querySelector('.board-gm');
      const observer = new MutationObserver(() => {
        if (label.textContent === '100%') return;
        observer.disconnect();
        resolve(Number.parseFloat(board.style.getPropertyValue('--zoom')));
      });
      observer.observe(label, { childList: true, characterData: true, subtree: true });
      board.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY: 100 }));
    }));
    expect(strokeDuringWheel).toBe(1);
    await expect(zoomLabel).toHaveText('82%');
    await expect.poll(strokePercent, { timeout: 3000 }).toBe(82);
  } finally {
    await request.delete(`/api/projects/${project.id}`);
  }
});

test('GM walls over map art get a constant-width halo; plain boards do not', async ({ page, request }) => {
  const art = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="rgb(30,60,200)"/></svg>')}`;
  const project = makeProject('Wall halo');
  const [plain] = project.state.boards;
  const walls = [{ id: 'wall', start: { x: 6, y: 2 }, end: { x: 6, y: 8 }, freeform: true }];
  plain.tokens = [];
  plain.drawings = [];
  plain.lighting = { ...plain.lighting, enabled: true, ambient: 'bright', lights: [], walls };
  const mapped = { ...structuredClone(plain), id: 'mapped-board', name: 'Mapped board', background: { ...plain.background, src: art, type: 'image', opacity: 1, fitToBoard: true } };
  project.state.boards = [plain, mapped];
  project.state.activeBoardId = mapped.id;
  expect((await request.post('/api/projects', { data: project })).status()).toBe(201);
  try {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');
    await page.getByRole('button', { name: project.name, exact: true }).click();
    const map = page.locator('.board-gm');
    const wall = map.locator('.lighting-wall line:not(.wall-halo)');
    const halo = map.locator('.lighting-wall .wall-halo');
    await expect(map).toHaveClass(/\bboard-has-art\b/);
    await expect(halo).toHaveCSS('stroke', 'rgb(255, 255, 255)');
    await expect(halo).toHaveCSS('stroke-opacity', '0.85');

    // Across the wall: ink is the dark pixels; ink plus halo is everything that isn't the blue art.
    const strip = async () => {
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
        canvas.height = 1;
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0);
        const pixels = context.getImageData(0, 0, image.width, 1).data;
        const counts = { ink: 0, halo: 0, light: 0 };
        // halo counts every pixel that isn't the blue art: the ink, the halo and their blended edges.
        for (let x = 0; x < image.width; x += 1) {
          const [r, g, b] = pixels.slice(x * 4, x * 4 + 3);
          if (Math.max(r, g, b) < 80) counts.ink += 1;
          if (b - r <= 50) counts.halo += 1;
          if (r > 245 && g > 245 && b > 240) counts.light += 1;
        }
        return counts;
      }, png);
    };
    const zoomLabel = page.getByRole('button', { name: /Reset to 100 percent/ });
    const checkHalo = async (label) => {
      await expect(zoomLabel).toHaveText(label);
      const { ink, halo: haloPixels } = await strip();
      expect(ink, `ink at ${label}`).toBeGreaterThanOrEqual(3);
      expect(ink, `ink at ${label}`).toBeLessThanOrEqual(5);
      expect(haloPixels, `ink and halo at ${label}`).toBeGreaterThanOrEqual(6);
      expect(haloPixels, `ink and halo at ${label}`).toBeLessThanOrEqual(8);
    };
    await zoomLabel.click();
    await checkHalo('100%');
    for (let step = 0; step < 4; step += 1) await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
    await checkHalo('207%');
    await zoomLabel.click();
    for (let step = 0; step < 5; step += 1) await page.getByRole('button', { name: 'Zoom out', exact: true }).click();
    await checkHalo('40%');

    await page.emulateMedia({ colorScheme: 'dark' });
    // Dark mode: the halo follows the dark --surface under the light ink.
    const darkHalo = () => map.evaluate((element) => {
      const probe = document.createElement('span');
      probe.style.color = 'var(--surface)';
      element.append(probe);
      const surface = getComputedStyle(probe).color;
      probe.remove();
      return { surface, halo: getComputedStyle(element.querySelector('.lighting-wall .wall-halo')).stroke };
    });
    await expect.poll(async () => (await darkHalo()).surface).not.toBe('rgb(255, 255, 255)');
    const { surface, halo: darkStroke } = await darkHalo();
    expect(darkStroke).toBe(surface);

    // The plain board has no art, so no halo: the floor next to the ink is untouched.
    await page.emulateMedia({ colorScheme: 'light' });
    await page.getByRole('button', { name: plain.name, exact: true }).first().click();
    await expect(map).not.toHaveClass(/\bboard-has-art\b/);
    await expect(halo).toBeHidden();
    await zoomLabel.click();
    await expect(zoomLabel).toHaveText('100%');
    const { ink, light } = await strip();
    expect(ink).toBeGreaterThanOrEqual(3);
    expect(ink).toBeLessThanOrEqual(5);
    expect(light).toBe(0);
  } finally {
    await request.delete(`/api/projects/${project.id}`);
  }
});
