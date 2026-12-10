import { expect, test } from '@playwright/test';
import { makeProject } from '../src/lib/board.js';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC';

async function setup({ page, request }, baseName, configure = () => {}) {
  // Campaign names are unique on the server, so a repeated or retried test gets its own campaign.
  const name = `${baseName} ${crypto.randomUUID().slice(0, 8)}`;
  const project = makeProject(name);
  const initial = project.state.boards[0];
  configure(initial);
  expect((await request.post('/api/projects', { data: project })).status()).toBe(201);
  await page.goto('/');
  await page.getByRole('button', { name, exact: true }).click();
  const board = page.locator('.board');
  await expect(board).toBeVisible();
  await page.getByRole('button', { name: /Reset to 100 percent/ }).click();
  await page.locator('.board-shell').evaluate((element) => element.scrollTo(0, 0));
  const { x, y } = await board.boundingBox();
  const tile = initial.tileSize;
  const at = (column, row) => [x + column * tile, y + row * tile];
  const move = (column, row) => page.mouse.move(...at(column, row));
  const saves = [];
  page.on('request', (outgoing) => {
    if (outgoing.method() === 'PUT' && new URL(outgoing.url()).pathname === `/api/projects/${project.id}`) {
      saves.push(outgoing.postDataJSON().state.boards[0]);
    }
  });
  return { board, at, move, tile, saves, undo: page.getByRole('button', { name: 'Undo', exact: true }).first() };
}

const tokenPositions = (board) => board?.tokens.map(({ x, y }) => [x, y]);

async function expectNoSaveYet(page, saves) {
  // A mistaken preview or cancellation commit would fire after the 250 ms save debounce.
  await page.waitForTimeout(400);
  expect(saves).toHaveLength(0);
}

test('freehand commits one simplified stroke with tile coordinates only', async ({ page, request }) => {
  const { board, move, tile, saves } = await setup({ page, request }, 'Freehand stroke', (initial) => {
    initial.drawings = [];
    initial.tileSize = 72;
  });
  await page.keyboard.press('d');
  await page.getByRole('button', { name: 'Freehand' }).click();
  await move(6, 6);
  await page.mouse.down();
  await move(7, 6);
  // A 1.5 px deviation must survive even though it is well below 0.025 tile.
  await move(8, 6 + 1.5 / tile);
  await move(9, 6);
  await page.mouse.up();

  await expect(board.locator('[data-drag-item^="drawing:"] path')).toHaveCount(1);
  await expect.poll(() => saves.at(-1)?.drawings.length).toBe(1);
  const [drawing] = saves.at(-1).drawings;
  expect(drawing.type).toBe('path');
  expect(drawing.points).toHaveLength(3);
  const expected = [[6, 6], [8, 6 + 1.5 / tile], [9, 6]];
  for (const [index, point] of drawing.points.entries()) {
    const [x, y] = expected[index];
    expect(Object.keys(point).sort()).toEqual(['x', 'y']);
    expect(point.x).toBeCloseTo(x, 2);
    expect(point.y).toBeCloseTo(y, 2);
  }
});

test('background previews without saving and releases one save and one undo entry', async ({ page, request }) => {
  const { board, move, tile, saves, undo } = await setup({ page, request }, 'Background drag', (initial) => {
    initial.background.src = PNG;
  });
  await page.getByRole('button', { name: 'Map', exact: true }).first().click();
  const image = board.locator('.board-background');
  await move(2, 2);
  await page.mouse.down();
  await move(4, 3);
  await expect(image).toHaveCSS('left', `${2 * tile}px`);
  await expect(image).toHaveCSS('top', `${tile}px`);
  await expect(undo).toBeDisabled();
  await expectNoSaveYet(page, saves);
  await move(5, 4);
  await page.mouse.up();
  await expect.poll(() => saves.length).toBe(1);
  expect(saves[0].background).toMatchObject({ x: 3 * tile, y: 2 * tile });
  await expect(image).toHaveCSS('left', `${3 * tile}px`);

  await undo.click();
  await expect(image).toHaveCSS('left', '0px');
  await expect(image).toHaveCSS('top', '0px');
  await expect(undo).toBeDisabled();
  await expect.poll(() => saves.length).toBe(2);
  expect(saves[1].background).toMatchObject({ x: 0, y: 0 });
});

test('token previews and drops at the last move when pointerup is in the same frame', async ({ page, request }) => {
  const { board, at, move, tile, saves } = await setup({ page, request }, 'Token drag');
  const token = board.locator('[data-drag-item="token:hero-1"]');
  await move(5.5, 7.5);
  await page.mouse.down();
  await move(7.5, 7.5);
  await expect(token).toHaveCSS('translate', `${2 * tile}px`);
  expect(saves).toHaveLength(0);

  await board.evaluate((element, [clientX, clientY]) => {
    const pointer = { pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, clientX, clientY };
    element.dispatchEvent(new PointerEvent('pointermove', { ...pointer, buttons: 1 }));
    element.dispatchEvent(new PointerEvent('pointerup', pointer));
  }, at(10.5, 9.5));
  await page.mouse.up();

  await expect(token).toHaveCSS('translate', 'none');
  await expect.poll(() => tokenPositions(saves.at(-1))?.[0]).toEqual([10, 9]);
});

test('group drag previews and drops selected tokens and drawing together', async ({ page, request }) => {
  const { board, move, tile, saves } = await setup({ page, request }, 'Group drag');
  const kara = board.locator('[data-drag-item="token:hero-1"]');
  const brom = board.locator('[data-drag-item="token:hero-2"]');
  const drawing = board.locator('[data-drag-item="drawing:draw-1"]');
  const shape = drawing.locator('rect.drawing-player');
  await move(2.5, 2.5);
  await page.mouse.down();
  await move(10.5, 9.5);
  await page.mouse.up();
  await expect(kara).toHaveClass(/\bselected\b/);
  await expect(brom).toHaveClass(/\bselected\b/);
  await expect(drawing.locator('.selected-drawing')).toHaveCount(1);

  await move(5.5, 7.5);
  await page.mouse.down();
  await move(8.5, 9.5);
  for (const item of [kara, brom, drawing]) {
    await expect(item).toHaveCSS('translate', `${3 * tile}px ${2 * tile}px`);
  }
  await expect(shape).toHaveAttribute('x', String(3 * tile));
  expect(saves).toHaveLength(0);
  await page.mouse.up();
  for (const item of [kara, brom, drawing]) await expect(item).toHaveCSS('translate', 'none');
  await expect(shape).toHaveAttribute('x', String(6 * tile));
  await expect.poll(() => tokenPositions(saves.at(-1))).toEqual([[8, 9], [10, 10], [15, 5]]);
  expect(saves.at(-1).drawings[0]).toMatchObject({ start: { x: 6, y: 5 }, end: { x: 12, y: 8 } });
});

for (const cancel of ['Escape', 'window blur']) {
  test(`${cancel} clears the token preview without committing`, async ({ page, request }) => {
    const { board, move, tile, saves, undo } = await setup({ page, request }, `Cancel drag with ${cancel}`);
    const token = board.locator('[data-drag-item="token:hero-1"]');
    await move(5.5, 7.5);
    await page.mouse.down();
    await move(8.5, 7.5);
    await expect(token).toHaveCSS('translate', `${3 * tile}px`);
    if (cancel === 'Escape') await page.keyboard.press('Escape');
    else await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await expect(token).toHaveCSS('translate', 'none');
    await page.mouse.up();
    await expect(undo).toBeDisabled();
    await expectNoSaveYet(page, saves);
  });
}

test('pointerdown recovers a drag whose capture disappeared before lostpointercapture', async ({ page, request }) => {
  const { board, at, move, tile, saves } = await setup({ page, request }, 'Recover stale drag');
  const kara = board.locator('[data-drag-item="token:hero-1"]');
  const brom = board.locator('[data-drag-item="token:hero-2"]');
  await move(5.5, 7.5);
  await page.mouse.down();
  await move(8.5, 7.5);
  await expect(kara).toHaveCSS('translate', `${3 * tile}px`);

  const hadCapture = await board.evaluate((element, [clientX, clientY]) => {
    const pointerId = 1;
    const hadCapture = element.hasPointerCapture(pointerId);
    element.releasePointerCapture(pointerId);
    // Dispatch the next down before the browser can deliver lostpointercapture.
    element.dispatchEvent(new PointerEvent('pointerdown', {
      pointerId, pointerType: 'mouse', isPrimary: true, bubbles: true, buttons: 1, clientX, clientY,
    }));
    return hadCapture;
  }, at(7.5, 8.5));
  expect(hadCapture).toBe(true);
  await expect(kara).toHaveCSS('translate', 'none');
  await move(9.5, 9.5);
  await expect(brom).toHaveCSS('translate', `${2 * tile}px ${tile}px`);
  await page.mouse.up();

  await expect.poll(() => tokenPositions(saves.at(-1))).toEqual([[5, 7], [9, 9], [15, 5]]);
});
