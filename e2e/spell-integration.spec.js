import { expect, test } from '@playwright/test';
import { spellById, spells } from '../src/lib/spellLibrary.js';
import { openGm, precedes, seed, token } from './spellHelpers.js';

const inspector = (page) => page.getByRole('region', { name: 'Placed effect', exact: true });
const privateMarkup = '.spell-effect-labels, .spell-effects-layer [aria-label], .spell-effects-layer title, .spell-effects-layer [data-spell-id], .spell-effects-layer [data-effect-id]';
const playArea = (page) => page.locator('.board-gm > .drawing-layer');

async function boardPoint(page, x, y) {
  const box = await playArea(page).boundingBox();
  return [box.x + box.width * x / 20, box.y + box.height * y / 14];
}

async function number(panel, name, value) {
  const field = panel.getByRole('spinbutton', { name, exact: true });
  await field.fill(String(value));
  await field.press('Enter');
}

test('a library cast completes its lifecycle on the GM board and a live TV', async ({ page, context, request }) => {
  test.setTimeout(90000);
  await context.addInitScript(() => Object.defineProperty(navigator, 'hardwareConcurrency', { value: 4 }));
  const settingsBefore = await (await request.get('/api/settings')).json();
  await request.put('/api/settings', { data: { spellMotion: 'auto' } });
  const project = await seed(request, 'PR8 complete spell lifecycle', (board) => {
    board.lighting.enabled = true;
    board.lighting.ambient = 'bright';
    board.tokens = [token('Party witness', 1, 1)];
  });
  try {
    await openGm(page, project);
    await page.getByRole('button', { name: 'Fit board to viewport' }).click();
    const tv = await context.newPage();
    await tv.goto('/?view=player');
    await expect(tv.locator('.board-player')).toBeVisible();
    await page.bringToFront();
    const gmEffect = page.locator('.board-gm .spell-effects-layer .fx-family-psychic');
    const tvEffect = tv.locator('.board-player .spell-effects-layer .fx-family-psychic');
    const panel = inspector(page);

    await test.step('Favorite Fear, place with a snapped origin and rotate 45°', async () => {
      await page.keyboard.press('Shift+e');
      const library = page.getByRole('dialog', { name: 'Spell Library' });
      await library.getByRole('searchbox', { name: 'Search spells' }).fill('Fear');
      const card = library.getByRole('gridcell', { name: 'Fear', exact: true });
      await card.click();
      await library.getByRole('button', { name: 'Favorite', exact: true }).click();
      await library.getByRole('tab', { name: /^Favorites/ }).click();
      await expect(card).toBeVisible();
      await library.getByRole('button', { name: 'Place on board' }).click();
      const preview = page.locator('.spell-placement-preview');
      await page.mouse.move(...await boardPoint(page, 5.2, 4.2));
      await expect(preview).toHaveAttribute('data-x', '5');
      await expect(preview).toHaveAttribute('data-y', '4');
      await page.keyboard.press('r');
      await expect(preview).toHaveAttribute('data-angle', '45');
      await page.keyboard.press('Enter');
      await expect(gmEffect).toHaveCount(1);
      await expect(tvEffect).toHaveCount(1);
      await expect(tvEffect.locator('g[transform="translate(210 168) rotate(45)"]')).toHaveCount(1);
      await expect(tv.locator(privateMarkup)).toHaveCount(0);
    });

    await test.step('Edit size, duration, position and player visibility', async () => {
      await page.mouse.click(...await boardPoint(page, 6, 5));
      await expect(panel.getByRole('heading', { name: 'Fear' })).toBeVisible();
      await number(panel, 'Size (ft)', 20);
      await number(panel, 'Rounds left', 2);
      await panel.getByRole('button', { name: 'Advanced', exact: true }).click();
      await number(panel, 'Origin X', 7);
      await expect(tvEffect.locator('g[transform="translate(294 168) rotate(45)"]')).toHaveCount(1);
      const visible = panel.getByRole('checkbox', { name: 'Visible to players' });
      await visible.uncheck();
      await expect(tvEffect).toHaveCount(0);
      await expect(gmEffect).toHaveCount(1);
      await visible.check();
      await expect(tvEffect).toHaveCount(1);
    });

    await test.step('Reload the GM and confirm the edited cast remains on the same live TV', async () => {
      await expect.poll(async () => {
        const { projects } = await (await request.get('/api/projects')).json();
        return projects.find(({ id }) => id === project.id).state.boards[0].effects;
      }).toMatchObject([{ spellId: 'fear', sizeFt: 20, roundsLeft: 2, x: 7, angle: 45, visibleToPlayers: true }]);
      await openGm(page, project);
      await page.getByRole('button', { name: 'Fit board to viewport' }).click();
      await expect(gmEffect).toHaveAttribute('aria-label', 'Fear, 20-foot cone, psychic');
      await expect(tvEffect).toHaveCount(1);
      await page.mouse.click(...await boardPoint(page, 8, 5));
      await expect(panel.getByRole('spinbutton', { name: 'Rounds left' })).toHaveValue('2');
    });

    await test.step('Shared Settings applies Auto, Full, Low power and Reduced on both clients', async () => {
      const settings = page.getByRole('navigation', { name: 'App settings' }).getByRole('button', { name: 'Settings' });
      await settings.click();
      const dialog = page.getByRole('dialog', { name: 'Settings' });
      const modes = dialog.getByRole('group', { name: 'Spell animations' });
      for (const [choice, gm, player] of [
        ['Full', /anim-phase/, /anim-phase/], ['Low power', /^(?!.*anim-)/, /^(?!.*anim-)/],
        ['Reduced', /anim-slow-pulse/, /anim-slow-pulse/], ['Auto', /anim-phase/, /^(?!.*anim-)/],
      ]) {
        await page.bringToFront();
        await modes.getByRole('button', { name: choice, exact: true }).click();
        await expect(gmEffect).toHaveClass(gm);
        await tv.bringToFront();
        await expect(tvEffect).toHaveClass(player, { timeout: 12000 });
      }
      await page.bringToFront();
      await dialog.getByRole('button', { name: 'Close settings' }).click();
    });

    await test.step('Next and Previous round, then expire, remove and verify the TV', async () => {
      const next = panel.getByRole('button', { name: 'Next round' });
      const rounds = panel.getByRole('spinbutton', { name: 'Rounds left' });
      await next.click();
      await expect(rounds).toHaveValue('1');
      await page.getByRole('button', { name: 'Round 2', exact: true }).click();
      await page.getByRole('dialog', { name: 'Round 2' }).getByRole('button', { name: 'Previous round' }).click();
      await expect(rounds).toHaveValue('2');
      await next.click();
      await next.click();
      const toast = page.locator('.spell-notice-card').filter({ hasText: 'Fear ended' });
      await expect(toast).toBeVisible();
      await expect(tv.locator('.spell-effects-layer .fx')).toHaveCount(0);
      await toast.getByRole('button', { name: 'Remove', exact: true }).click();
      await expect(page.getByRole('img', { name: /^Fear,/ })).toHaveCount(0);
      await expect(tv.locator(privateMarkup)).toHaveCount(0);
    });
  } finally {
    await request.put('/api/settings', { data: { spellMotion: settingsBefore.spellMotion } });
  }
});

const representative = {
  acid: 'acid-splash', ward: 'magic-circle', necrotic: 'circle-of-death', healing: 'mass-cure-wounds',
  control: 'grease', force: 'conjure-barrage', fire: 'fireball', lightning: 'lightning-bolt',
  psychic: 'calm-emotions', physical: 'cloud-of-daggers', poison: 'cloudkill', cold: 'cone-of-cold',
  radiant: 'moonbeam', darkness: 'darkness', thunder: 'shatter', obscure: 'fog-cloud',
};

test('structural fixtures cover every catalog family', () => {
  expect(Object.keys(representative).sort()).toEqual([...new Set(spells.map((spell) => spell.effect.family))].sort());
});

for (const [family, spellId] of Object.entries(representative)) {
  test(`PR8 structure · ${family} on GM and TV`, async ({ page, context, request }) => {
    const spell = spellById(spellId);
    const opaque = ['darkness', 'obscure', 'poison'].includes(family);
    const project = await seed(request, `PR8 family structure ${family}`, (board) => {
      board.lighting.enabled = true;
      board.lighting.ambient = 'bright';
      board.tokens = [token('Structure witness', 2, 3)];
      board.effects = [{ id: 'private-family-fixture', spellId, x: 11, y: 7, pinned: true, visibleToPlayers: true }];
    });
    await openGm(page, project);
    const tv = await context.newPage();
    await tv.goto('/?view=player&motion=low-power');
    const gm = page.locator(`.board-gm .drawing-layer .spell-effects-layer .fx-family-${family}`);
    // With lighting on, open effects render in the TV lighting layer and opaque ones in the occluder layer.
    const tvLayer = opaque ? '.spell-occluder-layer .spell-effects-layer' : '.board-player .spell-effects-layer:not(.spell-occluder-layer *)';
    const fx = tv.locator(`${tvLayer} .fx`);
    await expect(gm).toHaveAttribute('role', 'img');
    const name = await gm.getAttribute('aria-label');
    // "Name, <size and shape>, family"; cylinders name both radius and height.
    expect(name.startsWith(`${spell.name}, `)).toBe(true);
    expect(name.endsWith(`, ${family}`)).toBe(true);
    expect(name).toContain('-foot');
    await expect(gm.locator('.fx-fill')).toHaveCount(1);
    await expect(gm.locator('.fx-edge')).toHaveCount(1);
    await expect(page.locator('.spell-effect-label')).toContainText(spell.name);

    await expect(fx).toHaveCount(1);
    await expect(fx).toHaveAttribute('aria-hidden', 'true');
    if (['darkness', 'obscure'].includes(family)) {
      await expect(fx).toHaveClass(family === 'darkness' ? /fx-void/ : /fx-fog/);
    } else {
      await expect(fx).toHaveClass(new RegExp(`fx-family-${family}`));
    }
    await expect(fx.locator('.fx-fill')).toHaveCount(1);
    await expect(fx.locator('.fx-edge')).toHaveCount(opaque ? 0 : 1);
    await expect(fx.locator('.fx-fog-wash')).toHaveCount(family === 'poison' ? 1 : 0);
    await expect(tv.locator(privateMarkup)).toHaveCount(0);
    expect(await fx.evaluate((node) => node.outerHTML)).not.toContain('private-family-fixture');
    await precedes(tv, opaque ? '.board-player .map-token' : tvLayer, opaque ? tvLayer : '.board-player .map-token');
  });
}
