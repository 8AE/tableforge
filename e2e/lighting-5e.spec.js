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
  await page.getByRole('button', { name: 'Board Setup', exact: true }).click();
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
