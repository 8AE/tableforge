import { expect } from '@playwright/test';
import { makeProject } from '../src/lib/board.js';

const columns = 20;
const rows = 14;
export const tokenColor = '#3EA7FF';
export const flatArt = (color) => `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="${color}"/></svg>`,
)}`;
export const wall = (id, x1, y1, x2, y2) => ({ id, start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, freeform: true });
export const cornerDoor = (state = 'closed') => ({
  id: 'corner-door', state, position: { x: 6, y: 5.5 }, edge: 'west', lightingSegment: [[6, 5], [6, 6]],
});
export const token = (id, x, y, extra = {}) => ({
  id, x, y, label: id, color: tokenColor, size: 1, layer: 'player', visible: true, visionEnabled: true, lightingRules: '5e', ...extra,
});
export const fireball = { id: 'area-one', spellId: 'fireball', x: 4.5, y: 5.5, pinned: true };

export async function seed(request, name, configure) {
  const project = makeProject(name);
  const board = project.state.boards[0];
  Object.assign(board, {
    columns, rows, tileSize: 42, drawings: [], tokens: [],
    grid: { ...board.grid, visibleToDm: false, visibleToPlayers: false },
    background: { ...board.background, src: flatArt('#FFFFFF'), opacity: 1, fitToBoard: true },
  });
  configure(board, project);
  expect((await request.post('/api/projects', { data: project })).status()).toBe(201);
  expect((await request.post(`/api/projects/${project.id}/open`)).ok()).toBe(true);
  return project;
}

export async function updateBoard(request, project, configure) {
  configure(project.state.boards[0]);
  project.updatedAt = new Date(Math.max(Date.now(), Date.parse(project.updatedAt) + 1)).toISOString();
  expect((await request.put(`/api/projects/${project.id}`, { data: project })).ok()).toBe(true);
}

export async function openGm(page, project) {
  await page.goto('/');
  await page.getByRole('button', { name: project.name, exact: true }).click();
  await expect(page.locator('.board-gm')).toBeVisible();
}

export async function pixels(page, cells, style) {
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

export function nearColor(actual, expected, tolerance = 3) {
  expect(Math.max(...actual.map((channel, i) => Math.abs(channel - expected[i])))).toBeLessThanOrEqual(tolerance);
}

export async function precedes(page, first, second) {
  await expect(page.locator(first).first()).toBeAttached();
  await expect(page.locator(second).first()).toBeAttached();
  expect(await page.evaluate(([before, after]) => {
    const firstNode = document.querySelector(before);
    const secondNode = document.querySelector(after);
    return Boolean(firstNode && secondNode
      && (firstNode.compareDocumentPosition(secondNode) & Node.DOCUMENT_POSITION_FOLLOWING));
  }, [first, second]), `${first} should precede ${second}`).toBe(true);
}

export async function expectPrivateTV(page, { opaqueCount = 0, privateIds = [] } = {}) {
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
