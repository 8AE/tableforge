import { expect, test } from '@playwright/test';
import { flatArt, nearColor, openGm, pixels, seed, token, wall } from './spellHelpers.js';

const preview = (page) => page.locator('.spell-placement-preview');
const count = (page) => page.locator('.spell-square-count');
const searchBox = (page) => page.getByRole('searchbox', { name: 'Search spells', exact: true });
const spellRow = (root, name) => root.getByRole('menuitem', { name, exact: true });
const fireballRow = 'Fireball 20 ft radius';
const lightningBoltRow = 'Lightning Bolt 100 × 5 ft line';
const spellTool = (page) => page.getByRole('button', { name: 'Spell effects', exact: true });

async function storedEffects(request, project) {
  const response = await request.get('/api/projects');
  expect(response.ok()).toBeTruthy();
  const { projects } = await response.json();
  return projects.find(({ id }) => id === project.id).state.boards[0].effects;
}

async function boardPoint(page, x, y) {
  const box = await page.locator('.board-gm > .drawing-layer').boundingBox();
  return [box.x + x * box.width / 20, box.y + y * box.height / 14];
}

async function drag(page, from, to) {
  await page.mouse.move(...await boardPoint(page, ...from));
  await page.mouse.down();
  await page.mouse.move(...await boardPoint(page, ...to), { steps: 4 });
}

async function pick(page, name, row) {
  await page.keyboard.press('e');
  const quickSearch = spellRow(page, 'Search spells');
  if (await quickSearch.isVisible()) await quickSearch.click();
  const search = searchBox(page);
  await expect(search).toBeFocused();
  await search.fill(name);
  await spellRow(page, row).click();
}

async function openTv(context) {
  const tv = await context.newPage();
  await tv.goto('/?view=player&motion=full');
  await expect(tv.locator('.board-player')).toBeVisible();
  return tv;
}

test('search, preview, cancel, place, sync and undo a Fireball', async ({ page, context, request }) => {
  const project = await seed(request, 'Place a Fireball', () => {});
  await openGm(page, project);
  const tv = await openTv(context);
  await page.keyboard.press('e');
  await expect(spellTool(page)).toHaveAttribute('aria-expanded', 'true');
  const search = searchBox(page);
  await expect(search).toBeFocused();
  await search.fill('Fireball');
  await spellRow(page, fireballRow).click();
  await page.mouse.move(...await boardPoint(page, 8.2, 5.8));
  await expect(preview(page)).toHaveAttribute('data-x', '8');
  await expect(preview(page)).toHaveAttribute('data-y', '6');
  await expect(count(page)).toHaveText('52 squares');
  await expect(preview(page).locator('.spell-preview-cells')).toHaveCSS('stroke-dasharray', '4px, 3px');
  await expect(preview(page).locator('.fx')).toHaveClass(/is-preview/);
  await expect(preview(page).locator('.fx-fill')).toHaveCSS('fill-opacity', '0.12');
  await expect(preview(page)).toHaveAttribute('data-map-tone', 'light');
  await expect(preview(page).locator('.fx-fill')).toHaveCSS('fill', 'rgb(194, 65, 12)');
  await expect(tv.locator('.spell-effects-layer .fx, .spell-placement-preview')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(preview(page)).toHaveCount(0);
  await expect(page.locator('.board-shell-gm')).toBeFocused();
  expect(await storedEffects(request, project)).toEqual([]);

  await pick(page, 'Fireball', fireballRow);
  await page.getByRole('checkbox', { name: /Keep on the board/ }).check();
  await page.evaluate(() => {
    const board = document.querySelector('.board-gm');
    const observer = new MutationObserver(() => {
      if (board.querySelector('.fx.is-cast')) {
        board.dataset.sawSpellCast = 'true';
        observer.disconnect();
      }
    });
    observer.observe(board, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  });
  await page.mouse.click(...await boardPoint(page, 8.2, 5.8));
  await expect(page.locator('.board-gm')).toHaveAttribute('data-saw-spell-cast', 'true');
  await expect(preview(page)).toHaveCount(0);
  await expect(page.locator('.board-shell-gm')).toBeFocused();
  await expect.poll(() => storedEffects(request, project)).toMatchObject([{ spellId: 'fireball', x: 8, y: 6, pinned: true }]);
  await expect(tv.locator('.spell-effects-layer .fx')).toHaveCount(1);
  await expect(tv.locator('.spell-placement-preview, .spell-placement-label')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect.poll(() => storedEffects(request, project)).toEqual([]);
  await page.keyboard.press('e');
  await expect(spellRow(page.getByRole('menu', { name: 'Recent spells' }), fireballRow)).toBeFocused();
  await spellRow(page, 'Search spells').click();
  await expect(searchBox(page)).toBeFocused();
  await searchBox(page).fill('Wall of Fire');
  await expect(page.getByRole('menu', { name: 'Spell search results' }).getByRole('menuitem')).toHaveCount(2);
});

test('square count is announced after pointer idle and only when the text changes', async ({ page, request }) => {
  const project = await seed(request, 'Settle spell square count', () => {});
  await openGm(page, project);
  const now = Date.now();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 1000);
  await page.keyboard.press('e');
  await searchBox(page).fill('Fireball');
  await searchBox(page).press('Enter');
  const status = page.locator('.spell-placement-tray').getByRole('status');
  await expect(status).toHaveText('');

  const move = async (x, y = 6) => {
    await page.mouse.move(...await boardPoint(page, x, y));
    await page.clock.runFor(32); // Flush the preview's pointer animation frame.
    await expect(preview(page)).toHaveAttribute('data-x', String(x));
  };
  for (const x of [8, 9, 10]) {
    await move(x);
    await expect(count(page)).toHaveText('52 squares');
    await page.clock.runFor(200);
    await expect(status).toHaveText('');
  }
  await page.clock.runFor(50);
  await expect(status).toHaveText('52 squares');

  await status.evaluate((node) => {
    window.squareCountMutations = [];
    new MutationObserver((records) => {
      window.squareCountMutations.push(...records.map(() => node.textContent));
    }).observe(node, { subtree: true, childList: true, characterData: true });
  });
  const mutations = () => page.evaluate(() => window.squareCountMutations);
  for (const x of [9, 8]) {
    await move(x);
    await page.clock.runFor(300);
    await expect(status).toHaveText('52 squares');
  }
  expect(await mutations()).toEqual([]);

  await move(2, 2);
  const nextText = await count(page).textContent();
  expect(nextText).toMatch(/^\d+ squares$/);
  expect(nextText).not.toBe('52 squares');
  await page.clock.runFor(200);
  await expect(status).toHaveText('52 squares');
  expect(await mutations()).toEqual([]);
  await page.clock.runFor(50);
  await expect(status).toHaveText(nextText);
  expect(await mutations()).toEqual([nextText]);
});

test('caster-edge aim, momentary snap overrides and Thunderwave', async ({ page, request }) => {
  const project = await seed(request, 'Aim from a caster', (board) => {
    board.tokens = [token('Brom', 4, 4)];
  });
  await openGm(page, project);
  await page.mouse.click(...await boardPoint(page, 4.5, 4.5));
  await pick(page, 'Cone of Cold', 'Cone of Cold 60 ft cone');
  await expect(page.getByLabel('Cast by')).toHaveValue('Brom');
  await page.mouse.move(...await boardPoint(page, 9.5, 9.5));
  await expect(preview(page)).toHaveAttribute('data-x', '5');
  await expect(preview(page)).toHaveAttribute('data-y', '5');
  await expect(preview(page)).toHaveAttribute('data-angle', '45');

  await page.mouse.move(...await boardPoint(page, 9.5, 7.5));
  await expect(preview(page)).toHaveAttribute('data-angle', '30');
  await page.keyboard.down('Alt');
  await expect(preview(page)).toHaveAttribute('data-angle', /^3[01]\./);
  await expect(page.locator('.spell-placement-label')).toContainText('Alt free');
  await page.keyboard.up('Alt');
  await expect(preview(page)).toHaveAttribute('data-angle', '30');
  await page.getByRole('button', { name: 'Free', exact: true }).click();
  await page.mouse.move(...await boardPoint(page, 9.5, 7.5));
  await expect(preview(page)).toHaveAttribute('data-angle', /^3[01]\./);
  await page.keyboard.down('Shift');
  await expect(preview(page)).toHaveAttribute('data-angle', '30');
  await page.keyboard.up('Shift');
  await page.keyboard.press('Escape');

  await pick(page, 'Thunderwave', 'Thunderwave 15 ft cube');
  await page.mouse.move(...await boardPoint(page, 9.5, 9.7));
  await expect(preview(page)).toHaveAttribute('data-x', '4.5');
  await expect(preview(page)).toHaveAttribute('data-y', '5');
  await expect(preview(page)).toHaveAttribute('data-angle', '90');
  await expect(count(page)).toHaveText('9 squares');
  await page.mouse.click(...await boardPoint(page, 9.5, 9.7));
  await expect.poll(() => storedEffects(request, project)).toMatchObject([{ spellId: 'thunderwave', x: 4.5, y: 5, angle: 90, casterId: 'Brom' }]);
});

test('drag a casterless Lightning Bolt and a straight Wall of Fire', async ({ page, request }) => {
  const project = await seed(request, 'Drag directional spells', () => {});
  await openGm(page, project);
  await pick(page, 'Lightning Bolt', lightningBoltRow);
  await expect(page.getByLabel('Cast by')).toHaveValue('');
  await drag(page, [7, 5], [7, 9]);
  await expect(preview(page)).toHaveAttribute('data-x', '7');
  await expect(preview(page)).toHaveAttribute('data-y', '5');
  await expect(preview(page)).toHaveAttribute('data-angle', '90');
  await page.mouse.up();
  await pick(page, 'Wall of Fire', 'Wall of Fire 60 ft long, 20 ft high');
  await drag(page, [5, 5], [10, 5]);
  await expect(preview(page)).toHaveAttribute('data-angle', '0');
  await page.mouse.up();
  await expect.poll(() => storedEffects(request, project)).toMatchObject([
    { spellId: 'lightning-bolt', x: 7, y: 5, angle: 90 },
    { spellId: 'wall-of-fire', x: 5, y: 5, angle: 0, variant: 'main' },
  ]);
});

test('switch metrics while previewing, then place using only the keyboard', async ({ page, request }) => {
  const project = await seed(request, 'Spell templates and keys', () => {});
  await openGm(page, project);
  await pick(page, 'Fireball', fireballRow);
  await page.mouse.move(...await boardPoint(page, 9, 7));
  await expect(count(page)).toHaveText('52 squares');
  await page.getByRole('tab', { name: 'Board setup' }).click();
  await page.getByLabel('Diagonals').selectOption('555');
  await expect(count(page)).toHaveText('64 squares');
  await page.getByLabel('Diagonals').selectOption('5105');
  await expect(count(page)).toHaveText('44 squares');
  await page.getByRole('button', { name: 'Cancel spell placement' }).click();

  await page.keyboard.press('e');
  await searchBox(page).fill('Lightning Bolt');
  await page.keyboard.press('ArrowDown');
  await expect(spellRow(page, lightningBoltRow)).toBeFocused();
  await page.keyboard.press('Enter');
  const x = Number(await preview(page).getAttribute('data-x'));
  const y = Number(await preview(page).getAttribute('data-y'));
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('r');
  await expect(preview(page)).toHaveAttribute('data-angle', '45');
  await page.keyboard.press('Enter');
  await expect.poll(() => storedEffects(request, project)).toMatchObject([{ spellId: 'lightning-bolt', x: x - 1, y: y - 1, angle: 45 }]);
});

test('mid-wall placement keeps the pointer side on TV after reload', async ({ page, context, request }) => {
  const project = await seed(request, 'Persist a wall side', (board) => {
    board.background.src = flatArt('#FFFFFF');
    board.lighting.walls = [wall('mid', 1, 7, 19, 7)];
  });
  await openGm(page, project);
  const tv = await openTv(context);
  const samples = [[9.5, 6.5], [9.5, 7.5]];
  const baseline = await pixels(tv, samples);
  await pick(page, 'Fireball', fireballRow);
  await page.getByRole('checkbox', { name: /Keep on the board/ }).check();
  await page.mouse.move(...await boardPoint(page, 9.1, 6.8));
  await expect(count(page)).toHaveText('26 squares');
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(() => storedEffects(request, project)).toMatchObject([
    { spellId: 'fireball', x: 9, y: 7, sideHint: { x: expect.any(Number), y: expect.any(Number) } },
  ]);
  expect((await storedEffects(request, project))[0].sideHint.y).toBeLessThan(7);
  await expect(tv.locator('.spell-effects-layer .fx')).toHaveCount(1);
  await expect(tv.locator('.fx.is-cast')).toHaveCount(0);
  const freeze = '.fx-anim { animation: none !important; opacity: 0 !important; }';
  const [upper, lower] = await pixels(tv, samples, freeze);
  expect(Math.max(...upper.map((channel, i) => Math.abs(channel - baseline[0][i])))).toBeGreaterThan(10);
  nearColor(lower, baseline[1]);
  await tv.reload();
  await expect(tv.locator('.spell-effects-layer .fx')).toHaveCount(1);
  const [reloadedUpper, reloadedLower] = await pixels(tv, samples, freeze);
  nearColor(reloadedUpper, upper);
  nearColor(reloadedLower, lower);
});


test('E focuses the last cast so Enter and a board click repeat Fireball', async ({ page, request }) => {
  const project = await seed(request, 'Repeat Fireball through E recents', (board) => {
    board.background.src = flatArt('#202020');
  });
  await openGm(page, project);
  await pick(page, 'Lightning Bolt', lightningBoltRow);
  await drag(page, [3, 3], [3, 6]);
  await page.mouse.up();
  await pick(page, 'Fireball', fireballRow);
  await page.mouse.click(...await boardPoint(page, 8, 6));

  await page.keyboard.press('e');
  const menu = page.getByRole('menu', { name: 'Recent spells' });
  const first = menu.getByRole('menuitem').first();
  await expect(first).toHaveAccessibleName(fireballRow);
  await expect(first).toBeFocused();
  await expect(first).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await page.keyboard.press('Enter');
  await expect(page.locator('.spell-placement-pill')).toContainText('Fireball');
  await page.mouse.move(...await boardPoint(page, 12, 8));
  await expect(preview(page)).toHaveAttribute('data-map-tone', 'dark');
  await expect(preview(page).locator('.fx-fill')).toHaveCSS('fill', 'rgb(255, 138, 76)');
  await expect(preview(page).locator('.fx-fill')).toHaveCSS('fill-opacity', '0.12');
  await page.mouse.click(...await boardPoint(page, 12, 8));
  await expect.poll(() => storedEffects(request, project)).toMatchObject([
    { spellId: 'lightning-bolt' },
    { spellId: 'fireball', x: 8, y: 6 },
    { spellId: 'fireball', x: 12, y: 8 },
  ]);
});

test('Cone of Cold snaps a straight aim ray to a cell midpoint on a 2 by 2 caster', async ({ page, request }) => {
  const project = await seed(request, 'Aim from a large Cone of Cold caster', (board) => {
    board.tokens = [token('Giant', 4, 4, { size: 2 })];
  });
  await openGm(page, project);
  await page.mouse.click(...await boardPoint(page, 5, 5));
  await pick(page, 'Cone of Cold', 'Cone of Cold 60 ft cone');
  await expect(page.getByLabel('Cast by')).toHaveValue('Giant');
  await page.mouse.move(...await boardPoint(page, 10, 5));
  await expect(preview(page)).toHaveAttribute('data-x', '6');
  await expect(preview(page)).toHaveAttribute('data-y', '5');
  await expect(preview(page)).toHaveAttribute('data-angle', '0');
  await page.mouse.move(...await boardPoint(page, 10, 7.9));
  await expect(preview(page)).toHaveAttribute('data-x', '6');
  await expect(preview(page)).toHaveAttribute('data-y', '5.5');
  await expect(preview(page)).toHaveAttribute('data-angle', '30');
  await page.mouse.click(...await boardPoint(page, 10, 7.9));
  await expect.poll(() => storedEffects(request, project)).toMatchObject([
    { spellId: 'cone-of-cold', casterId: 'Giant', x: 6, y: 5.5, angle: 30 },
  ]);
});
