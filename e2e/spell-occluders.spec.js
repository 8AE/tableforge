import { expect, test } from '@playwright/test';
import { openGm, pixels, seed, token, updateBoard, wall } from './spellHelpers.js';

const monster = (id, x, y) => token(id, x, y, { visionEnabled: false });
const enableLighting = (board, walls = []) => {
  board.lighting = { ...board.lighting, enabled: true, ambient: 'bright', darkness: 0.86, walls };
};
const openTv = (page, player = '') => page.goto(`/?view=player&motion=reduced${player ? `&player=${player}` : ''}`);
const tvToken = (page, id) => page.locator(`[data-token-id="${id}"]`);
const occluder = (page) => page.locator('.spell-occluder-layer .fx');

const testWithMediumTvText = test.extend({
  mediumTvText: async ({ request }, use) => {
    const settings = await request.get('/api/settings');
    expect(settings.ok()).toBe(true);
    const { tvTextSize } = await settings.json();
    expect((await request.put('/api/settings', { data: { tvTextSize: 'medium' } })).ok()).toBe(true);
    try {
      await use();
    } finally {
      expect((await request.put('/api/settings', { data: { tvTextSize } })).ok()).toBe(true);
    }
  },
});

for (const [name, spellId, placement] of [
  ['Fog Cloud', 'fog-cloud', { x: 8.5, y: 6.5 }],
  ['Wall of Stone', 'wall-of-stone', { x: 8.5, y: 1, angle: 90, sizeFt: 60 }],
  ['Darkness', 'darkness', { x: 8.5, y: 6.5 }],
]) {
  testWithMediumTvText(`${name} masks the map and blocks LOS to an Orc until ended or hidden`, async ({ page, request, mediumTvText }) => {
    const project = await seed(request, `PR7 ${name} live TV LOS`, (board) => {
      enableLighting(board, [wall('short-wall', 1, 1, 4, 1)]);
      board.tokens = [token('Kara', 2, 6), monster('Orc', 14, 6)];
      board.effects = [{ id: 'blocker', spellId, ...placement }];
    });
    await openTv(page);
    await expect(occluder(page)).toHaveCount(1);
    await expect(tvToken(page, 'Kara')).toBeVisible();
    await expect(tvToken(page, 'Orc')).toHaveCount(0);
    await expect(page.getByText('Orc', { exact: true })).toHaveCount(0);
    await expect(page.locator('.lighting-wall')).toHaveCount(0);

    const shade = page.locator('.tv-los-layer .lighting-darkness');
    const blockedMask = await shade.getAttribute('mask');
    // The ray from Kara to the floor sample crosses each blocker near (8.5, 5.5).
    // The sample is two rows above the Orc's centre, clear of its name pill.
    const sample = () => pixels(page, [[14.5, 4.5], [2.5, 8.5]]);
    const [behind, clear] = await sample();
    expect(behind[0]).toBeLessThan(clear[0] - 50);

    await updateBoard(request, project, (board) => { board.effects[0].roundsLeft = 0; });
    await expect(shade).not.toHaveAttribute('mask', blockedMask);
    await expect(occluder(page)).toHaveCount(0);
    await expect(tvToken(page, 'Orc')).toBeVisible();
    const [revealed] = await sample();
    expect(revealed[0]).toBeGreaterThan(behind[0] + 50);

    await updateBoard(request, project, (board) => { delete board.effects[0].roundsLeft; });
    await expect(shade).toHaveAttribute('mask', blockedMask);
    await expect(tvToken(page, 'Orc')).toHaveCount(0);
    await updateBoard(request, project, (board) => { board.effects[0].visibleToPlayers = false; });
    await expect(occluder(page)).toHaveCount(0);
    await expect(tvToken(page, 'Orc')).toBeVisible();
  });
}

for (const [name, spellId, placement] of [
  ['Darkness', 'darkness', { variant: 'alt' }],
  ['Tiny Hut', 'tiny-hut', {}],
]) {
  test(`attached ${name} from a visible non-party caster hides creatures inside and behind it on TV`, async ({ page, context, request }) => {
    const project = await seed(request, `PR7 attached ${name} non-party caster LOS`, (board) => {
      enableLighting(board);
      board.tokens = [token('Kara', 2, 6), monster('Cultist', 8, 6), monster('Goblin', 9, 6), monster('Orc', 14, 6)];
    });
    await openGm(page, project);
    const tv = await context.newPage();
    await openTv(tv);
    for (const id of ['Cultist', 'Goblin', 'Orc']) await expect(tvToken(tv, id)).toBeVisible();

    await updateBoard(request, project, (board) => {
      board.effects = [{ id: 'attached-blocker', spellId, casterId: 'Cultist', x: 8.5, y: 6.5, ...placement }];
    });
    await expect(occluder(tv)).toHaveCount(1);
    await expect(tvToken(tv, 'Kara')).toBeVisible();
    for (const id of ['Cultist', 'Goblin', 'Orc']) {
      await expect(tvToken(tv, id)).toHaveCount(0);
      await expect(tv.getByText(id, { exact: true })).toHaveCount(0);
    }
    for (const name of ['Cultist', 'Goblin']) {
      await expect(page.locator('.board-gm').getByRole('button', { name, exact: true })).toBeVisible();
    }

    await updateBoard(request, project, (board) => {
      board.lighting.walls = [wall('caster-divider', 5, 0, 5, 14)];
    });
    await expect(occluder(tv)).toHaveCount(0);
    await expect(tvToken(tv, 'Cultist')).toHaveCount(0);
  });
}

test('centres just inside Darkness and Fog Cloud have no TV token, label or exit ghost', async ({ page, request }) => {
  const project = await seed(request, 'PR7 opaque edge token centres', (board) => {
    enableLighting(board);
    board.tokens = [
      token('Kara', 2, 6),
      monster('Dark edge inside', 4.55, 3), monster('Dark edge outside', 4.45, 3),
      monster('Fog edge inside', 4.55, 10), monster('Fog edge outside', 4.45, 10),
      monster('Moving into Darkness', 3, 3),
    ];
    board.effects = [
      { id: 'void', spellId: 'darkness', x: 8, y: 3.5 },
      { id: 'fog', spellId: 'fog-cloud', x: 9, y: 10.5 },
    ];
  });
  await openTv(page);
  await expect(occluder(page)).toHaveCount(2);
  for (const name of ['Dark edge inside', 'Fog edge inside']) {
    await expect(tvToken(page, name)).toHaveCount(0);
    await expect(page.locator('.map-token').filter({ hasText: name })).toHaveCount(0);
    await expect(page.getByText(name, { exact: true })).toHaveCount(0);
  }
  for (const name of ['Dark edge outside', 'Fog edge outside']) await expect(tvToken(page, name)).toBeVisible();

  await expect(tvToken(page, 'Moving into Darkness')).toBeVisible();
  await updateBoard(request, project, (board) => { board.tokens.at(-1).x = 4.55; });
  await expect(tvToken(page, 'Moving into Darkness')).toHaveCount(0);
  await expect(page.locator('.map-token.player-object-exit')).toHaveCount(0);
});

test('shared and per-player TVs lift the applicable party tokens above Darkness', async ({ page, request }) => {
  await seed(request, 'PR7 lifted shared and private party', (board) => {
    enableLighting(board);
    board.lighting.partyVision = 'per-player';
    board.tokens = [token('Kara', 7, 6, { controlledBy: 'Sam' }), token('Brom', 9, 6, { controlledBy: 'Alex' })];
    board.effects = [{ id: 'void', spellId: 'darkness', x: 8.5, y: 6.5 }];
  });
  await openTv(page);
  await expect(page.locator('.tv-party-token')).toHaveCount(2);
  await expect(tvToken(page, 'Kara')).toHaveCSS('z-index', '9');
  await expect(tvToken(page, 'Brom')).toHaveCSS('z-index', '9');
  const occluderLayer = page.locator('.spell-occluder-layer');
  await expect(occluderLayer).toBeAttached();
  const stackingOrder = (element) => Number(getComputedStyle(element).zIndex);
  expect(await occluderLayer.evaluate(stackingOrder)).toBeLessThan(await tvToken(page, 'Kara').evaluate(stackingOrder));

  await openTv(page, 'Sam');
  await expect(page.locator('.tv-party-token')).toHaveCount(1);
  await expect(tvToken(page, 'Kara')).toBeVisible();
  await expect(tvToken(page, 'Brom')).toBeAttached();
  await expect(tvToken(page, 'Brom')).not.toHaveClass(/tv-party-token/);
  expect(await tvToken(page, 'Brom').evaluate(stackingOrder)).toBeLessThan(await occluderLayer.evaluate(stackingOrder));
});

test('Spirit Guardians follows a non-party caster into TV sight on the same page', async ({ page, context, request }) => {
  const project = await seed(request, 'PR7 emanation caster sight sync', (board) => {
    enableLighting(board, [wall('divider', 8, 0, 8, 14)]);
    board.tokens = [token('Kara', 2, 6), monster('Cleric', 10, 6)];
    board.effects = [{ id: 'guardians', spellId: 'spirit-guardians', casterId: 'Cleric', x: 10.5, y: 6.5, wallsBlock: false }];
  });
  await openGm(page, project);
  const gmEffect = page.getByRole('img', { name: /Spirit Guardians/ });
  await expect(gmEffect).toBeAttached();
  const tv = await context.newPage();
  await openTv(tv);
  await expect(tvToken(tv, 'Kara')).toBeVisible();
  await expect(tvToken(tv, 'Cleric')).toHaveCount(0);
  await expect(tv.locator('.fx-emanation')).toHaveCount(0);

  await updateBoard(request, project, (board) => { board.tokens[1].x = 5; });
  await expect(tvToken(tv, 'Cleric')).toBeVisible();
  await expect(tv.locator('.fx-emanation')).toHaveCount(1);
  await expect(gmEffect).toBeAttached();
  await updateBoard(request, project, (board) => { board.tokens[1].x = 10; });
  await expect(tv.locator('.fx-emanation')).toHaveCount(0);
});

test('Cloudkill adds its family wash to the TV fog surface', async ({ page, request }) => {
  await seed(request, 'PR7 Cloudkill TV family wash', (board) => {
    enableLighting(board);
    board.tokens = [token('Kara', 2, 6)];
    board.effects = [{ id: 'cloud', spellId: 'cloudkill', x: 8.5, y: 6.5 }];
  });
  await openTv(page);
  await expect(occluder(page).locator('.fx-fill')).toHaveCSS('fill-opacity', '0.94');
  await expect(occluder(page).locator('.fx-fog-wash')).toHaveCSS('fill-opacity', '0.3');
  await expect(occluder(page).locator('.fx-fog-wash')).toHaveCSS('fill', 'rgb(116, 219, 138)');
});
