import { expect, test } from '@playwright/test';
import { installFakeUpdates, pushUpdate } from './helpers/fakeUpdates.js';
import { openGm, seed, token, wall } from './spellHelpers.js';

const effect = (id, spellId, x, y, settings = {}) => ({ id, spellId, x, y, ...settings });
const inspector = (page) => page.getByRole('region', { name: 'Placed effect', exact: true });
const bar = (page) => page.getByRole('group', { name: 'Placed effect actions' });
const shell = (page) => page.locator('.board-shell-gm');
const outline = (page) => page.locator('.spell-selection-outline');
const spellRows = (page) => inspector(page).getByRole('list', { name: 'Effects on this board' });

async function storedBoard(request, project, index = 0) {
  const response = await request.get('/api/projects');
  expect(response.ok()).toBeTruthy();
  const { projects } = await response.json();
  return projects.find(({ id }) => id === project.id).state.boards[index];
}

const storedEffects = async (request, project) => (await storedBoard(request, project)).effects;
const withDefaults = (effects) => effects.map((item) => ({ angle: 0, variant: 'main', wallsBlock: true, ...item }));

async function boardPoint(page, x, y) {
  const box = await page.locator('.board-gm > .drawing-layer').boundingBox();
  return [box.x + x * box.width / 20, box.y + y * box.height / 14];
}

async function selectAt(page, x, y) {
  await page.mouse.click(...await boardPoint(page, x, y));
}

async function openAdvanced(panel) {
  const advanced = panel.getByRole('button', { name: 'Advanced', exact: true });
  if (await advanced.getAttribute('aria-expanded') === 'false') await advanced.click();
}

async function number(panel, name, value) {
  if (/^(Origin|Angle)/.test(name)) await openAdvanced(panel);
  const input = panel.getByRole('spinbutton', { name, exact: true });
  await input.fill(String(value));
  await input.press('Enter');
}

async function editAndCheckHistory(page, request, project, change) {
  // The first save fills in defaults that can be absent from the seed.
  const readWithDefaults = async () => withDefaults(await storedEffects(request, project));
  const before = await readWithDefaults();
  await change();
  await expect.poll(readWithDefaults).not.toEqual(before);
  const after = await storedEffects(request, project);
  await shell(page).focus();
  await page.keyboard.press('Control+z');
  await expect.poll(readWithDefaults).toEqual(before);
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(() => storedEffects(request, project)).toEqual(after);
  return after;
}

test('click selection, overlap cycling, token priority and keyboard-reachable rows', async ({ page, request }) => {
  const project = await seed(request, 'Select placed effects', (board) => {
    board.effects = [effect('lower', 'fireball', 8, 6), effect('upper', 'magic-circle', 8, 6)];
    board.tokens = [token('Caster', 7, 6)];
    board.lighting.walls = [wall('priority', 9, 6, 9, 8)];
    board.effects.forEach((item) => { item.wallsBlock = false; });
  });
  await openGm(page, project);
  const initial = await storedEffects(request, project);
  const panel = inspector(page);
  await expect(panel).toHaveCount(0);
  await expect(page.getByText('2 effects', { exact: true })).toBeVisible();
  await selectAt(page, 8.5, 5.5);
  await expect(panel.getByRole('heading', { name: 'Magic Circle' })).toBeVisible();
  await expect(outline(page).locator('polygon')).toHaveCSS('vector-effect', 'non-scaling-stroke');
  await selectAt(page, 8.5, 5.5);
  await expect(panel.getByRole('heading', { name: 'Fireball' })).toBeVisible();
  const row = spellRows(page).getByRole('button', { name: /^Magic Circle/ });
  await row.focus();
  await page.keyboard.press('Enter');
  await expect(row).toHaveAttribute('aria-current', 'true');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await selectAt(page, 7.5, 6.5);
  await expect(page.getByRole('region', { name: 'Selected token' })).toBeVisible();
  await selectAt(page, 9, 7);
  await expect(panel).toHaveCount(0);
  await page.keyboard.press('v');
  await selectAt(page, 8.5, 5.5);
  await expect(panel.getByRole('heading', { name: 'Magic Circle' })).toBeVisible();
  await selectAt(page, 1, 1);
  await expect(panel).toHaveCount(0);
  await page.mouse.move(...await boardPoint(page, 6, 4));
  await page.mouse.down();
  await page.mouse.move(...await boardPoint(page, 11, 8), { steps: 6 });
  await page.mouse.up();
  await expect(panel).toHaveCount(0);
  expect(await storedEffects(request, project)).toEqual(initial);

  await page.keyboard.press('Shift+e');
  await expect(page.getByRole('searchbox', { name: 'Search spells' })).toBeFocused();
});

test('inspector edits are undoable and persist across reload', async ({ page, request }) => {
  const project = await seed(request, 'Edit placed effect fields', (board) => {
    board.effects = [effect('edit-me', 'fireball', 7, 6, { pinned: true })];
    board.tokens = [token('Brom', 4, 4)];
  });
  await openGm(page, project);
  await selectAt(page, 8, 6);
  const panel = inspector(page);
  await expect(panel.getByText('Placed effect · Fire · Level 3')).toBeVisible();
  await expect(panel.getByRole('spinbutton', { name: 'Size (ft)' })).toHaveValue('20');
  await openAdvanced(panel);
  await expect(panel.getByRole('spinbutton', { name: 'Origin X' })).toHaveValue('7.0');
  const edit = (change) => editAndCheckHistory(page, request, project, change);

  expect(await edit(() => number(panel, 'Size (ft)', 25))).toMatchObject([{ sizeFt: 25 }]);
  expect(await edit(() => panel.getByLabel('Colour', { exact: true }).selectOption('cold'))).toMatchObject([{ family: 'cold' }]);
  await expect(page.getByRole('img', { name: /Fireball, 25-foot radius sphere, Cold/ })).toBeAttached();
  expect(await edit(() => panel.getByLabel('Spell', { exact: true }).selectOption('grease:main'))).toMatchObject([{ spellId: 'grease', pinned: false, roundsLeft: 10 }]);
  await expect(panel.getByLabel('Colour', { exact: true })).toHaveValue('');
  await number(panel, 'Angle (deg)', 44);
  await expect(panel.getByRole('spinbutton', { name: 'Angle (deg)' })).toHaveValue('0');
  expect(await edit(() => number(panel, 'Angle (deg)', 46))).toMatchObject([{ angle: 90 }]);
  await expect(panel.getByRole('spinbutton', { name: 'Angle (deg)' })).toHaveValue('90');
  expect(await edit(() => number(panel, 'Origin X', 7.8))).toMatchObject([{ x: 8 }]);
  expect(await edit(() => number(panel, 'Origin Y', 7.2))).toMatchObject([{ y: 7 }]);
  expect(await edit(() => panel.getByLabel('Attached to').selectOption('Brom'))).toMatchObject([{ casterId: 'Brom', x: 8, y: 7 }]);
  expect(await edit(() => panel.getByRole('checkbox', { name: 'Concentration' }).check())).toMatchObject([{ concentration: true }]);
  expect(await edit(() => panel.getByRole('checkbox', { name: 'Walls block it' }).uncheck())).toMatchObject([{ wallsBlock: false }]);
  expect(await edit(() => panel.getByRole('checkbox', { name: 'Visible to players' }).uncheck())).toMatchObject([{ visibleToPlayers: false }]);
  expect(await edit(() => number(panel, 'Rounds left', 4))).toMatchObject([{ roundsLeft: 4 }]);
  expect(await edit(() => number(panel, 'Size (ft)', 15))).toMatchObject([{ sizeFt: 15 }]);
  expect(await edit(() => panel.getByLabel('Colour', { exact: true }).selectOption('psychic'))).toMatchObject([{ family: 'psychic' }]);
  await number(panel, 'Size (ft)', -5);
  await expect(panel.getByRole('spinbutton', { name: 'Size (ft)' })).toHaveValue('15');

  await openGm(page, project);
  await selectAt(page, 8, 7);
  await expect(panel.getByRole('heading', { name: 'Grease' })).toBeVisible();
  await expect(panel.getByLabel('Spell', { exact: true })).toHaveValue('grease:main');
  await expect(panel.getByLabel('Colour', { exact: true })).toHaveValue('psychic');
  await expect(panel.getByLabel('Attached to')).toHaveValue('Brom');
  await expect(panel.getByLabel('Size (ft)')).toHaveValue('15');
  await openAdvanced(panel);
  await expect(panel.getByLabel('Angle (deg)')).toHaveValue('90');
  await expect(panel.getByLabel('Origin X')).toHaveValue('8.5');
  await expect(panel.getByLabel('Origin Y')).toHaveValue('7.5');
  await expect(panel.getByLabel('Rounds left')).toHaveValue('4');
  await expect(panel.getByRole('checkbox', { name: 'Concentration' })).toBeChecked();
  await expect(panel.getByRole('checkbox', { name: 'Visible to players' })).not.toBeChecked();
  await expect(panel.getByRole('checkbox', { name: 'Walls block it' })).not.toBeChecked();
});

test('float bar and shortcuts move, rotate, pin, duplicate, copy and delete effects', async ({ page, request }) => {
  const project = await seed(request, 'Placed effect commands', (board) => {
    board.effects = [effect('instant', 'thunderwave', 7, 6, { angle: 0, pinned: false })];
  });
  await openGm(page, project);
  await selectAt(page, 8, 6);
  const actions = bar(page);
  await expect(actions.getByRole('button')).toHaveCount(5);
  await actions.getByRole('button', { name: 'Move', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(actions.getByRole('button', { name: 'Rotate' })).toBeFocused();
  await actions.getByRole('button', { name: 'Rotate' }).click();
  await expect.poll(() => storedEffects(request, project)).toMatchObject([{ angle: 90 }]);
  await page.keyboard.press('Shift+r');
  await expect.poll(() => storedEffects(request, project)).toMatchObject([{ angle: 0 }]);
  await actions.getByRole('button', { name: 'Pin' }).click();
  await expect(actions.getByRole('button', { name: 'Pin' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('p');
  await expect(actions.getByRole('button', { name: 'Pin' })).toHaveAttribute('aria-pressed', 'false');

  const original = await storedEffects(request, project);
  const handle = await actions.getByRole('button', { name: 'Move' }).boundingBox();
  const from = await boardPoint(page, 7, 6);
  const to = await boardPoint(page, 9, 7);
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2 + to[0] - from[0], handle.y + handle.height / 2 + to[1] - from[1], { steps: 6 });
  await expect(outline(page).locator('.fx.is-preview')).toBeAttached();
  expect(await storedEffects(request, project)).toEqual(original);
  await page.mouse.up();
  await expect.poll(() => storedEffects(request, project)).toMatchObject([{ x: 9, y: 7 }]);
  await page.keyboard.press('Control+z');
  await expect.poll(() => storedEffects(request, project)).toEqual(original);
  await page.keyboard.press('Control+Shift+z');

  const originHandle = outline(page).locator('.spell-move-handle');
  const origin = await originHandle.boundingBox();
  await page.mouse.move(origin.x + origin.width / 2, origin.y + origin.height / 2);
  await page.mouse.down();
  await page.mouse.move(...await boardPoint(page, 9, 8), { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => storedEffects(request, project)).toMatchObject([{ x: 9, y: 8 }]);

  const rotation = await outline(page).locator('.spell-rotate-handle').boundingBox();
  await page.mouse.move(rotation.x + rotation.width / 2, rotation.y + rotation.height / 2);
  await page.mouse.down();
  await page.mouse.move(...await boardPoint(page, 9, 11), { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => storedEffects(request, project)).toMatchObject([{ angle: 90 }]);

  await shell(page).focus();
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(() => storedEffects(request, project)).toMatchObject([{ x: 10, y: 8 }]);
  await actions.getByRole('button', { name: 'Duplicate' }).click();
  await expect(page.locator('.spell-effect-notice')).toHaveText('Thunderwave duplicated');
  await expect.poll(() => storedEffects(request, project)).toMatchObject([
    { id: 'instant', x: 10, y: 8 }, { x: 11, y: 9, angle: 90 },
  ]);
  await actions.getByRole('button', { name: 'Delete' }).click();
  await expect(shell(page)).toBeFocused();
  await expect(page.locator('.spell-effect-notice')).toHaveText('Thunderwave removed');
  await expect.poll(() => storedEffects(request, project)).toHaveLength(1);
  await selectAt(page, 10, 9);
  await page.keyboard.press('Control+d');
  await expect.poll(() => storedEffects(request, project)).toHaveLength(2);
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await expect.poll(() => storedEffects(request, project)).toHaveLength(3);
  await page.keyboard.press('Delete');
  await expect.poll(() => storedEffects(request, project)).toHaveLength(2);
  await expect(inspector(page)).toHaveCount(0);
});

test('Next round updates all timed effects once, and the TV syncs only visible effects', async ({ page, context, request }) => {
  const project = await seed(request, 'Effect rounds and TV privacy', (board) => {
    board.effects = [
      effect('circle', 'magic-circle', 4, 5, { roundsLeft: 7 }),
      effect('zone', 'zone-of-truth', 10, 5, { roundsLeft: 1 }),
      effect('antimagic', 'antimagic-field', 16, 5),
      effect('darkness-hidden', 'darkness', 13, 10, { visibleToPlayers: false }),
      effect('instant', 'fireball', 4, 10, { pinned: true, visibleToPlayers: false }),
    ];
  });
  await openGm(page, project);
  await selectAt(page, 4, 5);
  const tv = await context.newPage();
  await tv.goto('/?view=player&motion=full');
  await expect(tv.locator('.board-player')).toBeVisible();
  const regular = tv.locator('.drawing-layer .spell-effects-layer .fx');
  const at = (x, y) => regular.locator(`g[transform^="translate(${x * 42} ${y * 42})"]`);
  await expect(regular).toHaveCount(1);
  await expect(at(4, 5)).toHaveCount(1);
  await expect(at(10, 5)).toHaveCount(0);
  await expect(at(16, 5)).toHaveCount(0);
  await expect(tv.locator('.spell-occluder-layer .fx')).toHaveCount(0);
  await expect(tv.locator('.spell-effect-labels, .spell-selection-outline, .spell-effect-floatbar')).toHaveCount(0);
  await expect(page.getByRole('img', { name: /Zone of Truth.*hidden from players/ })).toBeAttached();

  const panel = inspector(page);
  await panel.getByRole('button', { name: 'Next round' }).click();
  await expect(page.getByText('Round 2', { exact: true })).toBeVisible();
  await expect(spellRows(page).getByRole('button', { name: 'Zone of Truth Ended' })).toBeVisible();
  await expect(page.getByRole('img', { name: /Zone of Truth.*ended/ })).toBeAttached();
  await expect.poll(async () => (await storedBoard(request, project)).round).toBe(2);
  const next = await storedBoard(request, project);
  expect(next.effects[0].roundsLeft).toBe(6);
  expect(next.effects[1].roundsLeft).toBe(0);
  expect(next.effects[2].roundsLeft).toBe(599);
  expect(next.effects[4].roundsLeft).toBeUndefined();
  await page.keyboard.press('Control+z');
  await expect(page.getByText('Round 1', { exact: true })).toBeVisible();
  await expect.poll(async () => (await storedBoard(request, project)).effects[1].roundsLeft).toBe(1);
  await page.keyboard.press('Control+Shift+z');
  await expect(page.getByText('Round 2', { exact: true })).toBeVisible();

  const show = spellRows(page).getByRole('button', { name: 'Show Zone of Truth to players' });
  await expect(show).toHaveAttribute('aria-pressed', 'false');
  await show.click();
  await expect(at(10, 5)).toHaveCount(0);
  await expect(regular).toHaveCount(1);
  await spellRows(page).getByRole('button', { name: 'Zone of Truth Ended' }).click();
  await expect(panel.getByRole('heading', { name: 'Zone of Truth', exact: true })).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'Magic Circle', exact: true })).toHaveCount(0);
  await expect(panel.getByRole('checkbox', { name: 'Visible to players' })).toHaveCount(1);
  await expect(panel.getByRole('checkbox', { name: 'Visible to players' })).toBeChecked();
  await number(panel, 'Rounds left', 1);
  await expect(at(10, 5)).toHaveCount(1);
  await expect(regular).toHaveCount(2);
  await panel.getByRole('checkbox', { name: 'Visible to players' }).uncheck();
  await expect(at(10, 5)).toHaveCount(0);
  await expect(at(4, 5)).toHaveCount(1);
  await spellRows(page).getByRole('button', { name: 'Show Darkness to players' }).click();
  await expect(tv.locator('.spell-occluder-layer .fx')).toHaveCount(1);
  await spellRows(page).getByRole('button', { name: 'Hide Darkness from players' }).click();
  await expect(tv.locator('.spell-occluder-layer .fx')).toHaveCount(0);
});

test('an emanation follows its caster and keeps its last origin when the caster is deleted', async ({ page, request }) => {
  const project = await seed(request, 'Follow an emanation caster', (board) => {
    board.tokens = [token('Brom', 5, 5)];
    board.effects = [effect('guardians', 'spirit-guardians', 5.5, 5.5, { casterId: 'Brom' })];
  });
  await openGm(page, project);
  await selectAt(page, 6.7, 5.5);
  const panel = inspector(page);
  await openAdvanced(panel);
  await expect(panel.getByText('Follows Brom')).toBeVisible();
  await expect(panel.locator('option[value=""]').filter({ hasText: 'No caster' })).toHaveAttribute('disabled', '');
  await expect(bar(page).getByRole('button', { name: 'Move' })).toHaveCount(0);
  await page.keyboard.press('ArrowRight');
  expect(await storedEffects(request, project)).toMatchObject([{ x: 5.5, y: 5.5 }]);

  await selectAt(page, 5.5, 5.5);
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await storedBoard(request, project)).tokens[0].x).toBe(6);
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await storedBoard(request, project)).tokens).toHaveLength(0);
  const [guardians] = await storedEffects(request, project);
  expect(guardians).toMatchObject({ x: 6.5, y: 5.5 });
  expect(guardians.casterId).toBeUndefined();
  await page.keyboard.press('Control+z');
  await expect.poll(() => storedEffects(request, project)).toMatchObject([{ casterId: 'Brom' }]);
});

test('caster-aimed cone keeps its facing until deliberately aimed and regains Origin on detach', async ({ page, request }) => {
  const project = await seed(request, 'Cone origin and arrows', (board) => {
    board.tokens = [token('Brom', 5, 5)];
    board.effects = [effect('cone', 'cone-of-cold', 6, 6, { casterId: 'Brom', angle: 45, pinned: true })];
  });
  await openGm(page, project);
  await selectAt(page, 7, 7);
  const panel = inspector(page);
  await openAdvanced(panel);
  await expect(panel.getByText('Aims from Brom', { exact: true })).toBeVisible();
  await expect(panel.getByRole('spinbutton', { name: /^Origin [XY]$/ })).toHaveCount(0);
  await expect(panel.getByLabel('Angle (deg)')).toHaveValue('45');
  const aim = bar(page).getByRole('button', { name: 'Aim', exact: true });
  await expect(aim).toBeVisible();

  await shell(page).focus();
  await page.keyboard.press('ArrowRight');
  await expect(panel.getByLabel('Angle (deg)')).toHaveValue('45');
  await panel.getByLabel('Attached to').selectOption('');
  await expect.poll(() => storedEffects(request, project)).toMatchObject([{ x: 6, y: 6, angle: 45 }]);
  await expect(panel.getByLabel('Origin X')).toHaveValue('6.0');
  await expect(panel.getByLabel('Origin Y')).toHaveValue('6.0');
  await number(panel, 'Origin X', 3);
  await expect.poll(() => storedEffects(request, project)).toMatchObject([{ x: 3, y: 6, angle: 45 }]);

  await panel.getByLabel('Attached to').selectOption('Brom');
  const handle = await aim.boundingBox();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(...await boardPoint(page, 10, 5.5), { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => storedEffects(request, project)).toMatchObject([{ angle: 0 }]);
  await page.keyboard.press('r');
  await expect.poll(() => storedEffects(request, project)).toMatchObject([{ angle: 45 }]);
});

for (const [destination, deleteKey] of [['selected row', 'Backspace'], ['board', 'Delete'], ['body', 'Backspace']]) {
  test(`effect shortcuts respect focus and work on the ${destination}`, async ({ page, request }) => {
    const project = await seed(request, `Spell inspector shortcut focus on the ${destination}`, (board) => {
      board.effects = [
        effect('selected', 'fireball', 5, 5, { pinned: true }),
        effect('other', 'magic-circle', 14, 10),
      ];
    });
    await openGm(page, project);
    await selectAt(page, 5, 5);
    const panel = inspector(page);
    await openAdvanced(panel);
    const selectedRow = spellRows(page).getByRole('button', { name: /^Fireball/ });
    await expect(selectedRow).toHaveAttribute('aria-current', 'true');
    for (const control of [
      bar(page).getByRole('button', { name: 'Duplicate' }),
      spellRows(page).getByRole('button', { name: /^Magic Circle/ }),
      panel.getByRole('button', { name: 'Duplicate effect' }),
    ]) {
      await control.focus();
      for (const key of ['ArrowRight', 'Backspace', 'Delete']) {
        await page.keyboard.press(key);
        await expect(panel.getByLabel('Origin X')).toHaveValue('5.0');
        await expect(control).toBeFocused();
      }
      await expect(selectedRow).toHaveAttribute('aria-current', 'true');
    }

    if (destination === 'selected row') await selectedRow.focus();
    else if (destination === 'board') await shell(page).focus();
    else {
      await shell(page).focus();
      await shell(page).evaluate((element) => element.blur());
      await expect(page.locator('body')).toBeFocused();
    }
    await page.keyboard.press('ArrowRight');
    await expect(panel.getByLabel('Origin X')).toHaveValue('6.0');
    await expect.poll(() => storedEffects(request, project)).toMatchObject([{ id: 'selected', x: 6, y: 5 }, { id: 'other' }]);
    await page.keyboard.press(deleteKey);
    await expect(panel).toHaveCount(0);
    await expect.poll(() => storedEffects(request, project)).toMatchObject([{ id: 'other' }]);
  });
}

test('Round chip supports next, previous and reset with one undo each', async ({ page, request }) => {
  const project = await seed(request, 'Round chip controls', (board) => {
    board.round = 3;
    board.effects = [effect('circle', 'magic-circle', 7, 5, { roundsLeft: 5 })];
  });
  await openGm(page, project);
  const chip = page.getByRole('button', { name: /^Round \d+$/ });
  const popover = page.getByRole('dialog', { name: /^Round \d+$/ });
  const read = async () => {
    const board = await storedBoard(request, project);
    return [board.round, board.effects[0].roundsLeft];
  };
  await chip.press('Enter');
  await expect(chip).toHaveAttribute('aria-haspopup', 'dialog');
  await expect(chip).toHaveAttribute('aria-expanded', 'true');
  await expect(popover.getByRole('button', { name: 'Next round' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(popover).toHaveCount(0);
  await expect(chip).toBeFocused();

  await chip.click();
  await page.getByRole('button', { name: 'Fit board to viewport' }).click();
  await expect(popover).toHaveCount(0);
  for (const [action, round, remaining] of [['Next round', 4, 4], ['Previous round', 2, 6], ['Reset to 1', 1, 5]]) {
    await chip.click();
    await expect(popover.getByRole('heading', { name: 'Round 3' })).toBeVisible();
    await popover.getByRole('button', { name: action }).click();
    await expect(chip).toHaveText(`Round ${round}`);
    await expect.poll(read).toEqual([round, remaining]);
    if (round === 1) {
      await chip.click();
      await expect(popover.getByRole('button', { name: 'Previous round' })).toBeDisabled();
      await expect(popover.getByRole('button', { name: 'Reset to 1' })).toBeDisabled();
      await page.keyboard.press('Escape');
    }
    await expect(chip).toBeFocused();
    await page.keyboard.press('Control+z');
    await expect(chip).toHaveText('Round 3');
    await expect.poll(read).toEqual([3, 5]);
  }
});

test('ended occluders leave both TV passes and GM notices can be removed, undone or dismissed', async ({ page, context, request }) => {
  const project = await seed(request, 'Ended spell notices', (board) => {
    board.effects = [
      effect('dark', 'darkness', 5, 5, { roundsLeft: 1 }),
      effect('fog', 'fog-cloud', 14, 5, { roundsLeft: 1 }),
      effect('circle', 'magic-circle', 9, 11, { roundsLeft: 4 }),
    ];
  });
  await openGm(page, project);
  await selectAt(page, 5, 5);
  const panel = inspector(page);
  await expect(panel.getByText("Default 15 ft radius. Fixed so players' sight stays accurate", { exact: true })).toBeVisible();
  await expect(panel.getByLabel('Colour', { exact: true })).toBeDisabled();
  const tv = await context.newPage();
  await tv.goto('/?view=player&motion=reduced');
  await expect(tv.locator('.board-player')).toBeVisible();
  const tvOccluders = tv.locator('.spell-occluder-layer :is(.fx-void, .fx-fog)');
  await expect(tvOccluders).toHaveCount(2);
  const notices = page.locator('.spell-notice-region');
  const next = panel.getByRole('button', { name: 'Next round' });
  await next.click();
  await expect(next).toBeFocused();
  await expect(notices.getByText('Darkness ended', { exact: true })).toBeVisible();
  await expect(notices.getByText('Fog Cloud ended', { exact: true })).toBeVisible();
  await expect(page.locator('.spell-effect-label').filter({ hasText: /Darkness/ }).getByText('Ended', { exact: true })).toBeVisible();
  await expect(page.getByRole('img', { name: /Darkness.*ended/ })).toHaveClass(/is-spent/);
  await expect(tv.locator('.spell-occluder-layer :is(.fx-void, .fx-fog):not(.is-dismiss)')).toHaveCount(0);
  await expect(tv.locator('.board-player :is(.fx-void, .fx-fog)')).toHaveCount(0);
  await expect(tv.locator('.drawing-layer .spell-effects-layer .fx')).toHaveCount(1);

  await page.keyboard.press('Control+z');
  await expect(notices.locator('.spell-notice-card')).toHaveCount(0);
  await expect(tvOccluders).toHaveCount(2);
  await next.click();
  await notices.locator('.spell-notice-card').filter({ hasText: 'Darkness ended' }).getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole('img', { name: /Darkness/ })).toHaveCount(0);
  await expect.poll(() => storedEffects(request, project)).toHaveLength(2);
  await page.keyboard.press('Control+z');
  await expect(page.getByRole('img', { name: /Darkness.*ended/ })).toBeAttached();
  await expect(notices.getByText('Darkness ended', { exact: true })).toHaveCount(0);
  await notices.getByRole('button', { name: 'Dismiss Fog Cloud ended notification' }).click();
  await expect(notices.locator('.spell-notice-card')).toHaveCount(0);
  await expect(page.getByRole('img', { name: /Fog Cloud.*ended/ })).toBeAttached();
  await expect.poll(() => storedEffects(request, project)).toHaveLength(3);
  await openGm(page, project);
  await expect(page.getByRole('img', { name: /Fog Cloud.*ended/ })).toBeAttached();
  await expect(notices.locator('.spell-notice-card')).toHaveCount(0);
});

test('Advanced starts closed and Enter and Space reveal fields with working angle snapping', async ({ page, request }) => {
  const project = await seed(request, 'Advanced effect fields', (board) => {
    board.effects = [effect('cube', 'grease', 8, 6, { angle: 0 })];
  });
  await openGm(page, project);
  await selectAt(page, 8.4, 6.4);
  const panel = inspector(page);
  const disclosure = panel.getByRole('button', { name: 'Advanced' });
  await expect(disclosure).toHaveAttribute('aria-expanded', 'false');
  await expect(panel.getByRole('spinbutton', { name: 'Angle (deg)' })).toHaveCount(0);
  await disclosure.press('Enter');
  await expect(disclosure).toHaveAttribute('aria-expanded', 'true');
  await expect(panel.getByRole('spinbutton', { name: 'Origin X' })).toBeVisible();
  await disclosure.press('Space');
  await expect(disclosure).toHaveAttribute('aria-expanded', 'false');
  await disclosure.press('Space');
  await expect(disclosure).toHaveAttribute('aria-expanded', 'true');
  await number(panel, 'Angle (deg)', 46);
  await expect(panel.getByRole('spinbutton', { name: 'Angle (deg)' })).toHaveValue('90');
});

test('the inspector scrolls with a visible footer and remembers the list disclosure per board', async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 640 });
  const project = await seed(request, 'Effect list layout', (board, campaign) => {
    board.name = 'First effects board';
    board.effects = Array.from({ length: 16 }, (_, i) => effect(`circle-${i}`, 'magic-circle', 8, 6));
    campaign.state.boards.push({ ...structuredClone(board), id: `${board.id}-second`, name: 'Second effects board' });
  });
  const toggle = inspector(page).getByRole('button', { name: 'Effects on this board', exact: true });
  const footer = page.locator('.inspector-footer');
  const scroll = page.locator('.inspector-scroll');
  await openGm(page, project);
  await page.getByRole('button', { name: 'Fit board to viewport' }).click();
  await selectAt(page, 8, 6);
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(await spellRows(page).evaluate((node) => ({
    scroll: node.scrollHeight - node.clientHeight,
    overflow: getComputedStyle(node).overflowY,
  }))).toEqual({ scroll: 0, overflow: 'visible' });
  await expect(footer).toBeInViewport({ ratio: 1 });
  await scroll.evaluate((node) => { node.scrollTop = node.scrollHeight; });
  expect(await scroll.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
  await expect(footer).toBeInViewport({ ratio: 1 });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(spellRows(page)).toHaveCount(0);
  await openGm(page, project);
  await page.getByRole('button', { name: 'Fit board to viewport' }).click();
  await selectAt(page, 8, 6);
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  const boards = page.getByRole('navigation', { name: 'Boards' });
  await boards.getByRole('button', { name: 'Second effects board', exact: true }).click();
  await page.getByRole('button', { name: 'Fit board to viewport' }).click();
  await selectAt(page, 8, 6);
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await boards.getByRole('button', { name: 'First effects board', exact: true }).click();
  await page.getByRole('button', { name: 'Fit board to viewport' }).click();
  await selectAt(page, 8, 6);
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
});

test('a manual zero ends a spell and Previous round keeps its notice', async ({ page, request }) => {
  const project = await seed(request, 'Rewind ended spell', (board) => {
    board.round = 2;
    board.tokens = [token('Kara', 2, 2)];
    board.effects = [effect('circle', 'magic-circle', 8, 6, { roundsLeft: 1 })];
  });
  await installFakeUpdates(page);
  await openGm(page, project);
  await selectAt(page, 8, 6);
  const panel = inspector(page);
  const notices = page.locator('.spell-notice-region');
  await expect(notices).toBeAttached();
  await expect(notices).toBeEmpty();
  await number(panel, 'Rounds left', 0);
  await expect(notices).toHaveText(/Magic Circle ended/);
  await expect(notices).toHaveAttribute('aria-live', 'polite');
  await pushUpdate(page, { status: 'checking' });
  const update = page.locator('.update-region .update-notice');
  await expect(update).toContainText('Checking for updates…');
  await expect(page.locator('.update-region')).toHaveAttribute('role', 'status');
  expect(await notices.getAttribute('role')).toBeNull();
  await expect.poll(async () => {
    const spell = await notices.boundingBox();
    const desktop = await update.boundingBox();
    return spell && desktop ? desktop.y - (spell.y + spell.height) : -1;
  }).toBeGreaterThanOrEqual(8);
  await pushUpdate(page, { status: 'idle' });
  const chip = page.getByRole('button', { name: /^Round \d+$/ });
  await chip.click();
  await page.getByRole('dialog', { name: 'Round 2' }).getByRole('button', { name: 'Previous round' }).click();
  await expect(chip).toHaveText('Round 1');
  await expect(notices).toHaveText(/Magic Circle ended/);
  await expect(panel.getByRole('spinbutton', { name: 'Rounds left' })).toHaveValue('0');
  await page.keyboard.press('Control+z');
  await expect(chip).toHaveText('Round 2');
  await page.keyboard.press('Control+z');
  await expect(notices).toBeEmpty();
  await expect(panel.getByRole('spinbutton', { name: 'Rounds left' })).toHaveValue('1');
});

test('the ended stack caps at three individual notices and Remove all is one undo', async ({ page, request }) => {
  const project = await seed(request, 'Ended spell notice overflow', (board) => {
    board.effects = Array.from({ length: 5 }, (_, i) =>
      effect(`circle-${i}`, 'magic-circle', 4 + i * 2, 6, { roundsLeft: 1 }));
  });
  await openGm(page, project);
  await selectAt(page, 4, 6);
  await inspector(page).getByRole('button', { name: 'Next round' }).click();
  const notices = page.locator('.spell-notice-region');
  await expect(notices.getByText('Magic Circle ended', { exact: true })).toHaveCount(3);
  await expect(notices.getByText('5 effects ended', { exact: true })).toBeVisible();
  await notices.getByRole('button', { name: 'Remove all', exact: true }).click();
  await expect(notices.locator('.spell-notice-card')).toHaveCount(0);
  await expect.poll(() => storedEffects(request, project)).toHaveLength(0);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await storedEffects(request, project)).map(({ roundsLeft }) => roundsLeft))
    .toEqual([0, 0, 0, 0, 0]);
  await expect(notices.locator('.spell-notice-card')).toHaveCount(0);
});

test('Next twice and Previous twice restore one round left with one undo per step', async ({ page, context, request }) => {
  const project = await seed(request, 'Reverse spell rounds', (board) => {
    board.effects = [
      effect('circle', 'magic-circle', 8, 6, { roundsLeft: 1 }),
      effect('already-ended', 'darkness', 4, 4, { roundsLeft: 0, visibleToPlayers: true }),
    ];
  });
  await openGm(page, project);
  const tv = await context.newPage();
  await tv.goto('/?view=player&motion=full');
  const circle = tv.locator('.drawing-layer .spell-effects-layer .fx');
  const darkness = tv.locator('.board-player .fx-void');
  await expect(circle).toHaveCount(1);
  await expect(darkness).toHaveCount(0);
  // Record the transient dismissal even if it completes during the GM save.
  await tv.locator('.board-player').evaluate((board) => {
    const inspect = () => {
      const body = board.querySelector('.drawing-layer .spell-effects-layer .is-dismiss .fx-body');
      if (body) board.dataset.observedDismiss = getComputedStyle(body).animationName;
      if (board.querySelector('.fx-void')) board.dataset.resurrectedDarkness = 'true';
    };
    new MutationObserver(inspect).observe(board, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  });
  const chip = page.getByRole('button', { name: /^Round \d+$/ });
  const popover = page.getByRole('dialog', { name: /^Round \d+$/ });
  const read = async () => {
    const { round, effects } = await storedBoard(request, project);
    return [round, ...effects.map(({ roundsLeft, endedRound }) => [roundsLeft, endedRound ?? null])];
  };
  const states = [[1, [1, null], [0, null]]];
  for (const [action, round, left, endedRound] of [
    ['Next round', 2, 0, 2], ['Next round', 3, 0, 2],
    ['Previous round', 2, 0, 2], ['Previous round', 1, 1, null],
  ]) {
    await chip.click();
    await popover.getByRole('button', { name: action }).click();
    const expected = [round, [left, endedRound], [0, null]];
    await expect.poll(read).toEqual(expected);
    states.push(expected);
    if (states.length === 2) {
      await expect(tv.locator('.board-player')).toHaveAttribute('data-observed-dismiss', 'fx-fade');
      await expect(circle).toHaveCount(0);
    }
  }
  await expect(circle).toHaveCount(1);
  await expect(darkness).toHaveCount(0);
  expect(await tv.locator('.board-player').getAttribute('data-resurrected-darkness')).toBeNull();

  for (const previous of states.slice(0, -1).reverse()) {
    await page.keyboard.press('Control+z');
    await expect.poll(read).toEqual(previous);
  }
});

test('Reset clears the expiration stamp without bringing the effect back to the TV', async ({ page, context, request }) => {
  const project = await seed(request, 'Reset expired spell', (board) => {
    board.effects = [effect('circle', 'magic-circle', 8, 6, { roundsLeft: 1 })];
  });
  await openGm(page, project);
  await selectAt(page, 8, 6);
  const tv = await context.newPage();
  await tv.goto('/?view=player&motion=full');
  const circle = tv.locator('.drawing-layer .spell-effects-layer .fx');
  await expect(circle).toHaveCount(1);

  const chip = page.getByRole('button', { name: /^Round \d+$/ });
  const popover = page.getByRole('dialog', { name: /^Round \d+$/ });
  const ended = spellRows(page).getByRole('button', { name: 'Magic Circle Ended' });
  const read = async () => {
    const { round, effects: [{ roundsLeft, endedRound }] } = await storedBoard(request, project);
    return [round, roundsLeft, endedRound ?? null];
  };
  for (const [action, round, stamp] of [
    ['Next round', 2, 2], ['Reset to 1', 1, null], ['Next round', 2, null], ['Previous round', 1, null],
  ]) {
    await chip.click();
    await popover.getByRole('button', { name: action }).click();
    await expect.poll(read).toEqual([round, 0, stamp]);
    await expect(ended).toBeVisible();
    await expect(circle).toHaveCount(0);
  }

  for (const expected of [[2, 0, null], [1, 0, null], [2, 0, 2]]) {
    await page.keyboard.press('Control+z');
    await expect.poll(read).toEqual(expected);
  }
  await chip.click();
  await popover.getByRole('button', { name: 'Previous round' }).click();
  await expect.poll(read).toEqual([1, 1, null]);
  await expect(circle).toHaveCount(1);
});

for (const viewport of [null, { width: 800, height: 600 }]) {
  const viewportLabel = viewport ? `${viewport.width}×${viewport.height}` : 'default viewport';
  test(`ended notices clear the legend and round chip at ${viewportLabel}`, async ({ page, request }) => {
    if (viewport) await page.setViewportSize(viewport);
    const count = viewport ? 4 : 3;
    const project = await seed(request, `Ended toast layout at ${viewportLabel}`, (board) => {
      board.tokens = [token('Kara', 2, 2)];
      board.effects = Array.from({ length: count }, (_, i) => effect(`circle-${i}`, 'magic-circle', 5 + i, 6, { roundsLeft: 1 }));
    });
    await openGm(page, project);
    const chip = page.getByRole('button', { name: 'Round 1', exact: true });
    await chip.click();
    await page.getByRole('dialog', { name: 'Round 1' }).getByRole('button', { name: 'Next round' }).click();
    const region = page.locator('.spell-notice-region');
    const cards = region.locator('.spell-notice-card');
    await expect(cards).toHaveCount(count);
    await expect(region.getByRole('button', { name: 'Remove all' })).toHaveCount(viewport ? 1 : 0);
    await expect.poll(() => cards.evaluateAll((nodes) => nodes.filter((node) =>
      getComputedStyle(node).opacity === '1' &&
      node.getAnimations().every((animation) => !animation.pending && animation.playState !== 'running')).length))
      .toBe(count);

    const regionBounds = await region.boundingBox();
    expect(regionBounds).toBeTruthy();
    const controls = [
      ['legend', page.locator('.map-legend')],
      ['round chip', page.locator('.spell-round-chip')],
    ];
    const minGap = 4;
    const controlTops = [];
    for (const [label, control] of controls) {
      const box = await control.boundingBox();
      expect(box).toBeTruthy();
      controlTops.push([label, box.y]);
      expect(regionBounds.y + regionBounds.height, `notice region clears the ${label}`).toBeLessThanOrEqual(box.y - minGap);
    }
    const { width, height } = page.viewportSize();
    for (const card of await cards.all()) {
      const box = await card.boundingBox();
      expect(box).toBeTruthy();
      const bottom = box.y + box.height;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(bottom).toBeLessThanOrEqual(height);
      for (const [label, top] of controlTops) {
        expect(bottom, `notice card clears the ${label}`).toBeLessThanOrEqual(top - minGap);
      }
    }
  });
}

test('cross-board clipboard paste clamps an outward cone and snaps its new aim', async ({ page, request }) => {
  const project = await seed(request, 'Cross-board effect clipboard', (board, campaign) => {
    board.name = 'Large board';
    board.effects = [effect('outward', 'cone-of-cold', 18, 10, { angle: 0 })];
    campaign.state.boards.push({ ...structuredClone(board), id: `${board.id}-small`,
      name: 'Small board', columns: 10, rows: 6, effects: [] });
  });
  await openGm(page, project);
  await page.getByRole('button', { name: 'Fit board to viewport' }).click();
  await selectAt(page, 19, 10.2);
  await expect(inspector(page).getByRole('heading', { name: 'Cone of Cold' })).toBeVisible();
  await page.keyboard.press('Control+c');
  await page.getByRole('navigation', { name: 'Boards' }).getByRole('button', { name: 'Small board', exact: true }).click();
  await shell(page).focus();
  await page.keyboard.press('Control+v');
  await expect.poll(async () => (await storedBoard(request, project, 1)).effects)
    .toMatchObject([{ spellId: 'cone-of-cold', x: 10, y: 6, angle: 210 }]);
  await expect.poll(() => storedEffects(request, project)).toMatchObject([{ id: 'outward', x: 18, y: 10, angle: 0 }]);
});

test('switching between placed effects leaves one set of inspector fields', async ({ page, request }) => {
  const project = await seed(request, 'Independent effect controls', (board) => {
    board.effects = [
      effect('cone', 'cone-of-cold', 5.5, 3.5, { angle: 0, sizeFt: 15 }),
      effect('cube', 'grease', 14, 9, { angle: 0 }),
    ];
  });
  await openGm(page, project);
  const panel = inspector(page);
  const expectFields = async (name) => {
    const heading = panel.locator('.spell-placement-heading').getByRole('heading');
    await expect(heading).toHaveText(name);
    await openAdvanced(panel);
    await expect(panel.getByRole('checkbox', { name: 'Visible to players', exact: true })).toHaveCount(1);
    await expect(panel.getByRole('spinbutton', { name: 'Angle (deg)', exact: true })).toHaveCount(1);
  };
  await selectAt(page, 7, 3.5);
  await expectFields('Cone of Cold');
  await number(panel, 'Origin X', 6.8);
  await expect(panel.getByRole('spinbutton', { name: 'Origin Y' })).toHaveValue('3.5');
  await expect.poll(() => storedEffects(request, project)).toMatchObject([{ id: 'cone', x: 7, y: 3.5 }, { id: 'cube' }]);
  await selectAt(page, 14.4, 9.4);
  await expectFields('Grease');
  await spellRows(page).getByRole('button', { name: /^Cone of Cold/ }).click();
  await expectFields('Cone of Cold');
});
