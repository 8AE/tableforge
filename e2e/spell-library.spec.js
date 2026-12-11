import { expect, test } from '@playwright/test';
import { fireball, openGm, seed } from './spellHelpers.js';

const library = (page) => page.getByRole('dialog', { name: 'Spell Library' });
const search = (dialog) => dialog.getByRole('searchbox', { name: 'Search spells' });
const card = (dialog, name) => dialog.getByRole('gridcell', { name, exact: true });
const detail = (dialog) => dialog.getByRole('region', { name: 'Spell details' });

async function openLibrary(page) {
  await page.keyboard.press('Shift+e');
  const dialog = library(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

async function placeAt(page, x, y) {
  const box = await page.locator('.board-gm > .drawing-layer').boundingBox();
  await page.mouse.click(box.x + box.width * x / 20, box.y + box.height * y / 14);
}

async function storedEffects(request, project) {
  const response = await request.get('/api/projects');
  const { projects } = await response.json();
  return projects.find(({ id }) => id === project.id).state.boards[0].effects;
}

test('opens from the shortcut, popover and sidebar and restores focus', async ({ page, request }) => {
  await openGm(page, await seed(request, 'Library entry points', () => {}));
  const sidebar = page.getByRole('button', { name: 'Spell library', exact: true });
  const tool = page.getByRole('button', { name: 'Spell effects', exact: true });

  await sidebar.focus();
  const dialog = await openLibrary(page);
  await expect(dialog.getByText('105 area spells · D&D 2024 rules')).toBeVisible();
  await expect(search(dialog)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(sidebar).toBeFocused();

  await page.keyboard.press('e');
  await page.getByRole('menuitem', { name: /Open spell library/ }).click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tool).toBeFocused();

  await sidebar.click();
  await expect(dialog).toBeVisible();
  await page.locator('.dialog-scrim').click({ position: { x: 4, y: 4 } });
  await expect(dialog).toHaveCount(0);
  await expect(sidebar).toBeFocused();
});

test('combines search, level, shape and concentration and clears filters', async ({ page, request }) => {
  await openGm(page, await seed(request, 'Library combined filters', () => {}));
  const dialog = await openLibrary(page);
  const count = dialog.getByRole('status');
  await search(dialog).fill('fire');
  await expect(count).not.toHaveText('105 spells');
  await expect(card(dialog, 'Fireball')).toBeVisible();
  await dialog.getByRole('button', { name: 'Level', exact: true }).click();
  const levels = dialog.getByRole('listbox', { name: 'Level' });
  await expect(levels.getByRole('option', { name: 'Cantrip' })).toBeFocused();
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Space');
  await expect(levels.getByRole('option', { name: '3', exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Escape');
  await expect(dialog.getByRole('button', { name: 'Level 3', exact: true })).toBeFocused();
  await dialog.getByRole('button', { name: 'Shape', exact: true }).click();
  await dialog.getByRole('option', { name: 'Sphere', exact: true }).click();
  await page.keyboard.press('Escape');
  await dialog.getByRole('button', { name: 'Concentration', exact: true }).click();
  await dialog.getByRole('option', { name: 'Not concentration' }).click();
  await expect(count).toHaveText('2 spells');
  await expect(card(dialog, 'Fireball')).toBeVisible();
  await dialog.getByRole('button', { name: /Concentration: Not concentration/ }).click();
  await dialog.getByRole('button', { name: 'Clear', exact: true }).click();
  await search(dialog).fill('no such spell');
  await expect(count).toHaveText('0 spells');
  await dialog.getByRole('button', { name: 'Clear filters' }).click();
  await expect(count).toHaveText('105 spells');
});

test('tabs, cards and details are keyboard reachable in order', async ({ page, request }) => {
  await openGm(page, await seed(request, 'Library keyboard navigation', () => {}));
  const dialog = await openLibrary(page);
  const grid = dialog.getByRole('grid');
  const cards = grid.getByRole('gridcell');

  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: 'Close spell library' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('tab', { name: 'All spells 105' })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(dialog.getByRole('tab', { name: 'Favorites 0' })).toBeFocused();
  await expect(dialog.getByRole('tab', { name: 'Favorites 0' })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Home');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(search(dialog)).toBeFocused();
  for (const name of ['Level', 'Shape', 'Damage type', 'Concentration', 'School', 'Family']) {
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('button', { name, exact: true })).toBeFocused();
  }
  await page.keyboard.press('Tab');
  await expect(cards.first()).toBeFocused();
  const columns = Number(await grid.getAttribute('aria-colcount'));
  await page.keyboard.press('ArrowRight');
  await expect(cards.nth(1)).toBeFocused();
  await expect(cards.nth(1)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowDown');
  await expect(cards.nth(columns + 1)).toBeFocused();
  await page.keyboard.press('End');
  await expect(cards.last()).toBeFocused();
  await page.keyboard.press('Home');
  await page.keyboard.press('Space');
  await expect(cards.first()).toHaveAttribute('aria-selected', 'true');
  const detailPanel = detail(dialog);
  await page.keyboard.press('Tab');
  await expect(detailPanel.locator('summary')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(detailPanel.getByRole('checkbox', { name: /Players see this effect/ })).toBeFocused();
  await page.keyboard.press('Tab');
  if (await detailPanel.getByRole('checkbox', { name: /Keep on the board/ }).count()) await page.keyboard.press('Tab');
  await expect(detailPanel.getByRole('button', { name: 'Favorite' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(detailPanel.getByRole('button', { name: 'Place on board' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('tab', { name: 'All spells 105' })).toBeFocused();
});

test('Enter and Place on board arm placement and preserve variant and toggles', async ({ page, request }) => {
  const project = await seed(request, 'Library placement options', () => {});
  await openGm(page, project);
  const tray = page.locator('.spell-placement-pill');

  let dialog = await openLibrary(page);
  await search(dialog).fill('Fireball');
  await detail(dialog).getByRole('checkbox', { name: /Players see this effect/ }).uncheck();
  await detail(dialog).getByRole('checkbox', { name: /Keep on the board/ }).check();
  await card(dialog, 'Fireball').press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(tray).toContainText('Fireball');
  await expect(page.locator('.board-shell-gm')).toBeFocused();
  await placeAt(page, 8, 6);
  await expect.poll(() => storedEffects(request, project)).toMatchObject([
    { spellId: 'fireball', variant: 'main', pinned: true, visibleToPlayers: false },
  ]);

  dialog = await openLibrary(page);
  await search(dialog).fill('Wall of Fire');
  await detail(dialog).getByRole('button', { name: 'Ring' }).click();
  await detail(dialog).getByRole('button', { name: 'Place on board' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(tray).toContainText('Wall of Fire');
  await placeAt(page, 12, 8);
  await expect.poll(() => storedEffects(request, project)).toMatchObject([
    { spellId: 'fireball' }, { spellId: 'wall-of-fire', variant: 'alt' },
  ]);

  dialog = await openLibrary(page);
  await search(dialog).fill('Shatter');
  await card(dialog, 'Shatter').dblclick();
  await expect(dialog).toHaveCount(0);
  await expect(tray).toContainText('Shatter');
});

test('favorites persist and the board tab lists distinct spells', async ({ page, request }) => {
  const project = await seed(request, 'Library favorites and board', (board) => {
    board.effects = [fireball, { ...fireball, id: 'second-fireball', x: 12, y: 8 }];
  });
  await openGm(page, project);
  let dialog = await openLibrary(page);
  await search(dialog).fill('Web');
  await card(dialog, 'Web').click();
  const favorite = () => detail(dialog).getByRole('button', { name: 'Favorite' });
  await favorite().click();
  await expect(favorite()).toHaveAttribute('aria-pressed', 'true');
  await openGm(page, project);
  dialog = await openLibrary(page);

  await dialog.getByRole('tab', { name: 'Favorites 1' }).click();
  await expect(dialog.getByRole('gridcell')).toHaveCount(1);
  await expect(card(dialog, 'Web')).toBeVisible();
  await expect(favorite()).toHaveAttribute('aria-pressed', 'true');
  await dialog.getByRole('tab', { name: 'On this board 1' }).click();
  await expect(dialog.getByRole('gridcell')).toHaveCount(1);
  await expect(card(dialog, 'Fireball')).toBeVisible();
});

test('shows all unsure notes in dark and light themes and respects reduced motion', async ({ page, request }) => {
  const project = await seed(request, 'Library unsure notes and motion', () => {});
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'no-preference' });
  await openGm(page, project);
  const dialog = await openLibrary(page);
  await expect(page.locator('body')).toHaveClass(/dark/);
  const cards = dialog.getByRole('gridcell');
  const first = cards.first();
  const last = cards.last();
  await expect(first.locator('.fx-anim')).not.toHaveCount(0);
  await expect(last.locator('.fx-anim')).toHaveCount(0);
  await first.press('End');
  await expect(last.locator('.fx-anim')).not.toHaveCount(0);
  await expect(first.locator('.fx-anim')).toHaveCount(0);
  await search(dialog).fill('Hunger of Hadar');
  const hunger = card(dialog, 'Hunger of Hadar');
  await expect(hunger.getByText('Unsure', { exact: true })).toBeVisible();
  await expect(hunger).toHaveAttribute('aria-description', /Non-SRD: verify against the 2024 PHB/);
  await expect(detail(dialog).getByText('Non-SRD: verify against the 2024 PHB')).toBeVisible();
  await expect(detail(dialog).getByText(/Difficult Terrain carried over from 2014/)).toBeVisible();
  await expect.poll(() => hunger.locator('.fx-anim').count()).toBeGreaterThan(0);

  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await expect(page.locator('body')).toHaveClass(/light/);
  await expect(hunger.locator('.fx-anim')).toHaveCount(0);
  await search(dialog).fill('Conjure Celestial');
  await expect(card(dialog, 'Conjure Celestial').getByText('Unsure', { exact: true })).toBeVisible();
  await expect(detail(dialog).getByText(/whether it also sheds Dim Light/)).toBeVisible();
  await expect(detail(dialog).getByText('SRD 5.2 attribution')).toBeVisible();
});

test('library previews honor Auto and Full under OS reduced motion', async ({ page, request }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect((await request.put('/api/settings', { data: { spellMotion: 'auto' } })).ok()).toBe(true);
  await openGm(page, await seed(request, 'Library preview motion override', () => {}));

  const runningAnimations = (preview) => preview.evaluate((node) =>
    node.getAnimations({ subtree: true }).filter(({ playState }) => playState === 'running').length);
  const preview = card(library(page), 'Hunger of Hadar').locator('.spell-library-preview');
  const showPreview = async () => {
    const dialog = await openLibrary(page);
    await search(dialog).fill('Hunger of Hadar');
    await expect(preview).toBeVisible();
    await card(dialog, 'Hunger of Hadar').click();
  };

  const detail = library(page).getByRole('region', { name: 'Spell details' }).locator('.spell-library-preview');
  await showPreview();
  expect(await runningAnimations(preview)).toBe(0);
  expect(await runningAnimations(detail)).toBe(0);
  await page.keyboard.press('Escape');
  await expect(library(page)).toHaveCount(0);

  try {
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await page.getByRole('navigation', { name: 'App settings' }).getByRole('button', { name: 'Settings' }).click();
    const full = settings.getByRole('group', { name: 'Spell animations' }).getByRole('button', { name: 'Full' });
    await full.click();
    await expect(full).toHaveAttribute('aria-pressed', 'true');
    await settings.getByRole('button', { name: 'Close settings' }).click();
    await showPreview();
    await expect.poll(() => runningAnimations(preview)).toBeGreaterThan(0);
    await expect.poll(() => runningAnimations(detail)).toBeGreaterThan(0);
    await page.keyboard.press('Escape');
    await page.getByRole('navigation', { name: 'App settings' }).getByRole('button', { name: 'Settings' }).click();
    await settings.getByRole('group', { name: 'Spell animations' }).getByRole('button', { name: 'Reduced', exact: true }).click();
    await settings.getByRole('button', { name: 'Close settings' }).click();
    await showPreview();
    expect(await runningAnimations(detail)).toBe(0);
  } finally {
    expect((await request.put('/api/settings', { data: { spellMotion: 'auto' } })).ok()).toBe(true);
  }
});
