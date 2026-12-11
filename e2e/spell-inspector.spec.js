import { expect, test } from '@playwright/test';
import { openGm, seed, token, wall } from './spellHelpers.js';

const effect = (id, spellId, x, y, settings = {}) => ({ id, spellId, x, y, ...settings });
const inspector = (page) => page.getByRole('region', { name: 'Placed effect', exact: true });
const bar = (page) => page.getByRole('group', { name: 'Placed effect actions' });
const shell = (page) => page.locator('.board-shell-gm');
const outline = (page) => page.locator('.spell-selection-outline');
const spellRows = (page) => inspector(page).getByRole('list', { name: 'Effects on this board' });

async function storedBoard(request, project) {
  const response = await request.get('/api/projects');
  expect(response.ok()).toBeTruthy();
  const { projects } = await response.json();
  return projects.find(({ id }) => id === project.id).state.boards[0];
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

async function number(panel, name, value) {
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
  await expect(at(10, 5)).toHaveCount(1);
  await expect(regular).toHaveCount(2);
  await spellRows(page).getByRole('button', { name: 'Zone of Truth Ended' }).click();
  await expect(panel.getByRole('heading', { name: 'Zone of Truth' })).toBeVisible();
  await expect(panel.getByRole('checkbox', { name: 'Visible to players' })).toBeChecked();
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
