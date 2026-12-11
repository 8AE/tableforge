import { expect, test } from '@playwright/test';
import { cornerDoor, flatArt, nearColor, openGm, pixels, seed, token, updateBoard, wall } from './spellHelpers.js';

const brom = (patch) => token('Brom', 2, 6, { controlledBy: 'Sam', ...patch });
const kara = (patch) => token('Kara', 3, 8, { controlledBy: 'Jo', ...patch });
const gob = (x = 8, patch) => token('Gob', x, 6, { visionEnabled: false, ...patch });
const area = (spellId = 'darkness', patch) => ({ id: spellId, spellId, x: 8.5, y: 6.5, ...patch });
const openTv = (page, player = '') => page.goto(`/?view=player&motion=reduced${player ? `&player=${encodeURIComponent(player)}` : ''}`);
const tvToken = (page, id) => page.locator(`[data-token-id="${id}"]`);
const reveal = (page) => page.locator('.tv-darkness-reveal');
const floor = [7.5, 5.5];

function setup(board, { tokens = [brom(), gob()], effects = [area()], lighting = {}, columns = 20 } = {}) {
  Object.assign(board, { columns, tokens, effects });
  board.lighting = { ...board.lighting, enabled: true, ambient: 'bright', walls: [], ...lighting };
  board.background.src = flatArt('#52B8E6');
}

test("Devil's Sight reveals an in-range enemy in grey and masks the opaque fill", async ({ page, request }) => {
  const project = await seed(request, 'PR7b TV grey reveal', (board) => setup(board));
  await openTv(page);
  await expect(page.locator('.spell-occluder-layer .fx-void')).toHaveCount(1);
  await expect(tvToken(page, 'Gob')).toHaveCount(0);
  const [opaque] = await pixels(page, [floor]);
  await updateBoard(request, project, (board) => { board.tokens[0].devilsSight = true; });
  await expect(tvToken(page, 'Gob')).toHaveClass(/token-light-gray/);
  await expect(tvToken(page, 'Gob')).toHaveClass(/tv-sensed-token/);
  await expect(page.locator('.spell-occluder-layer g[mask$="-opaque)"] .fx-void')).toHaveCount(1);
  await expect(reveal(page)).toBeAttached();
  await expect.poll(async () => {
    const [[red, green, blue]] = await pixels(page, [floor]);
    return red > opaque[0] + 25 && Math.max(red, green, blue) - Math.min(red, green, blue) <= 3;
  }).toBe(true);
});

test("Devil's Sight leaves a creature beyond 120 ft entirely hidden", async ({ page, request }) => {
  await seed(request, 'PR7b TV beyond Devil range', (board) => setup(board, {
    columns: 36, tokens: [brom({ devilsSight: true }), gob(30)], effects: [area('darkness', { x: 30.5 })],
  }));
  await openTv(page);
  await expect(page.locator('.spell-occluder-layer .fx-void')).toHaveCount(1);
  await expect(tvToken(page, 'Brom')).toBeVisible();
  await expect(tvToken(page, 'Gob')).toHaveCount(0);
  await expect(page.getByText('Gob', { exact: true })).toHaveCount(0);
});

test('shared TV combines viewers and per-player TV scopes sight to the named player', async ({ page, context, request }) => {
  const project = await seed(request, 'PR7b shared and named Darkness TV', (board) => setup(board, {
    tokens: [brom(), kara({ truesightFeet: 60 }), gob()],
  }));
  await openTv(page);
  await expect(tvToken(page, 'Gob')).toHaveClass(/token-light-gray/);
  const personal = await context.newPage();
  await openTv(personal, 'Sam');
  await expect(tvToken(personal, 'Gob')).toHaveClass(/token-light-gray/);
  await expect(personal.locator('.tv-party-token')).toHaveCount(2);

  await updateBoard(request, project, (board) => { board.lighting.partyVision = 'per-player'; });
  await expect(personal.locator('.tv-party-token')).toHaveCount(1);
  await expect(personal.locator('.tv-party-token[data-token-id="Brom"]')).toBeVisible();
  await expect(tvToken(personal, 'Gob')).toHaveCount(0);
  await expect(reveal(personal)).toHaveCount(0);
  await openTv(personal, 'Jo');
  await expect(tvToken(personal, 'Gob')).toHaveClass(/token-light-gray/);
});

test("Fog Cloud stays opaque to Devil's Sight and Blindsight perceives the creature through it", async ({ page, request }) => {
  const project = await seed(request, 'PR7b Fog Cloud and Blindsight', (board) => setup(board, {
    tokens: [brom({ devilsSight: true }), gob()], effects: [area('fog-cloud')],
  }));
  await openTv(page);
  await expect(page.locator('.spell-occluder-layer .fx-fog')).toHaveCount(1);
  await expect(tvToken(page, 'Gob')).toHaveCount(0);
  const [fog] = await pixels(page, [floor]);
  await updateBoard(request, project, (board) => { board.tokens[0].blindsightFeet = 35; });
  await expect(tvToken(page, 'Gob')).toHaveClass(/tv-sensed-token.*token-light-gray/);
  await expect(reveal(page)).toHaveCount(0);
  nearColor((await pixels(page, [floor]))[0], fog);
  await updateBoard(request, project, (board) => {
    board.tokens[0].blindsightFeet = 0;
    board.tokens[0].tremorsenseFeet = 35;
  });
  await expect(page.getByRole('img', { name: 'Unseen creature sensed nearby' })).toHaveClass(/tv-sensed-token/);
  await expect(tvToken(page, 'Gob')).toHaveCount(0);
});

test('an invisible non-party caster does not expose attached Darkness with lighting off', async ({ page, context, request }) => {
  const project = await seed(request, 'PR7b private attachment without lighting', (board) => setup(board, {
    tokens: [brom(), gob(8, { invisible: true })], effects: [area('darkness', { variant: 'alt', casterId: 'Gob' })],
    lighting: { enabled: false },
  }));
  await openGm(page, project);
  await expect(page.locator('.board-gm .fx-void')).toHaveCount(1);
  const tv = await context.newPage();
  await openTv(tv);
  await expect(tvToken(tv, 'Brom')).toBeVisible();
  await expect(tvToken(tv, 'Gob')).toHaveCount(0);
  await expect(tv.locator('.fx-void')).toHaveCount(0);
});

test('the closed door inside Darkness shows only when its near side is revealed', async ({ page, request }) => {
  const project = await seed(request, 'PR7b closed door under Darkness', (board) => {
    setup(board, { effects: [area('darkness', { x: 5.5, y: 5.5 })] });
    board.doors = [cornerDoor()];
  });
  await openTv(page);
  await expect(page.locator('.spell-occluder-layer .fx-void')).toHaveCount(1);
  await expect(page.locator('.tv-door-layer .door-closed')).toHaveCount(0);
  await updateBoard(request, project, (board) => { board.tokens[0].devilsSight = true; });
  await expect(page.locator('.tv-door-layer g[mask$="-unrevealed)"] .door-closed')).toBeVisible();
  const points = [[5.96, 5.4], [5.98, 5.5], [6, 5.55]];
  const painted = await pixels(page, points);
  const bare = await pixels(page, points, '.tv-door-layer .door-closed { visibility: hidden !important; }');
  expect(painted.some((sample, i) => sample.some((channel, j) => Math.abs(channel - bare[i][j]) > 10))).toBe(true);
  await expect(page.locator('.lighting-wall')).toHaveCount(0);
});

test('opening a door at a wall corner lets Darkness reach the far-side floor', async ({ page, request }) => {
  const project = await seed(request, 'PR7b wall corner clips Darkness across the TV door', (board) => {
    setup(board, {
      tokens: [brom(), token('Far side', 9, 5, { controlledBy: 'Jo' })],
      effects: [area('darkness', { x: 4.5, y: 5.5 })],
      lighting: { walls: [wall('above', 6, 0, 6, 5), wall('below', 6, 6, 6, 14), wall('corner', 6, 6, 10, 6)] },
    });
    board.doors = [cornerDoor()];
  });
  await openTv(page);
  await expect(page.locator('.spell-occluder-layer .fx-void')).toHaveCount(1);
  const sample = [[6.8, 5.5]];
  const [closed] = await pixels(page, sample);
  await updateBoard(request, project, (board) => { board.doors[0].state = 'open'; });
  await expect.poll(async () => (await pixels(page, sample))[0][2]).toBeLessThan(closed[2] - 50);
});

test('a torch inside Darkness gives no TV glow and still gives a visible GM glow', async ({ page, context, request }) => {
  const project = await seed(request, 'PR7b TV and GM torch suppression pixels', (board) => {
    setup(board, { tokens: [brom(), gob()] });
    board.background.src = flatArt('#EEEEEE');
  });
  await openGm(page, project);
  await page.getByRole('button', { name: 'Fit board to viewport' }).click();
  const tv = await context.newPage();
  await openTv(tv);
  await expect(tv.locator('.spell-occluder-layer .fx-void')).toHaveCount(1);
  // This floor point is outside Darkness, inside the torch's radius and in
  // normal LOS. The Darkness fill alone could not hide a glow here.
  const sample = [[4.5, 6.5]];
  const [tvBefore] = await pixels(tv, sample);
  const [gmBefore] = await pixels(page, sample);
  await updateBoard(request, project, (board) => {
    board.lighting.lights = [{ id: 'torch', name: 'Torch', x: 8.5, y: 6.5, color: '#FF6000', radiusFeet: 40, brightFeet: 20 }];
  });
  await expect(page.locator('.lighting-preview .lighting-tint')).toHaveCount(1);
  await expect(tv.locator('.lighting-player .lighting-tint')).toHaveCount(0);
  nearColor((await pixels(tv, sample))[0], tvBefore);
  const [gmAfter] = await pixels(page, sample);
  expect(gmBefore[2] - gmAfter[2]).toBeGreaterThan(5);
  await expect(tvToken(tv, 'Gob')).toHaveCount(0);

  await updateBoard(request, project, (board) => {
    board.tokens[0].devilsSight = true;
    board.lighting.lights[0].x = 4.5;
  });
  await expect(reveal(tv)).toBeAttached();
  await expect(tv.locator('.lighting-player g[mask$="-light)"] .lighting-tint')).toHaveCount(1);
  const [[r, g, b]] = await pixels(tv, [floor]);
  expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThanOrEqual(3);
});

test('a saved Darkness + Daylight overlap opens quietly; a live overlap dispels with toast, Undo and Redo', async ({ page, request }) => {
  // Darkness one is saved already overlapping the Daylight; Darkness two starts beyond
  // Daylight's 60 ft bright + 60 ft dim reach.
  const project = await seed(request, 'PR8 saved overlap opens without a dispel', (board) => setup(board, {
    columns: 40, effects: [area(), area('daylight'), area('darkness', { id: 'far-darkness', x: 37.5 })],
  }));
  await openGm(page, project);
  const toast = page.locator('.spell-notice-region').getByText('Daylight dispelled Darkness', { exact: true });
  const ended = page.locator('.spell-effect-label').filter({ hasText: 'Darkness' }).getByText('Ended', { exact: true });
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await expect(page.locator('.spell-effect-label').filter({ hasText: 'Darkness' })).toHaveCount(2);
  // Give the dispel check a few sync ticks to (wrongly) fire before asserting it did not.
  await page.waitForTimeout(1500);
  await expect(toast).toHaveCount(0);
  await expect(ended).toHaveCount(0);
  await expect(undo).toBeDisabled();
  const saved = async () => {
    const { projects } = await (await request.get('/api/projects')).json();
    return projects.find(({ id }) => id === project.id).state.boards[0].effects;
  };
  expect((await saved()).find(({ id }) => id === 'darkness').roundsLeft).not.toBe(0);

  // Another client moves the far Darkness into the Daylight: only that new overlap dispels.
  await updateBoard(request, project, (board) => {
    board.effects.find(({ id }) => id === 'far-darkness').x = 9.5;
  });
  await expect(toast).toBeVisible();
  await expect(ended).toHaveCount(1);
  await expect.poll(async () => (await saved()).find(({ id }) => id === 'far-darkness').roundsLeft).toBe(0);
  expect((await saved()).find(({ id }) => id === 'darkness').roundsLeft).not.toBe(0);
  await expect(undo).toBeEnabled();

  await undo.click();
  await expect(toast).toHaveCount(0);
  await expect(ended).toHaveCount(0);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(toast).toBeVisible();
  await expect(ended).toHaveCount(1);
});

test('the inspector changes preset and range and restores them after reload', async ({ page, request }) => {
  const project = await seed(request, 'PR7b token senses inspector round trip', (board) => setup(board));
  const selectBrom = () => page.locator('.board-gm').getByRole('button', { name: 'Brom', exact: true }).click();
  await openGm(page, project);
  await selectBrom();
  const inspector = page.getByRole('region', { name: 'Selected token' });
  const mode = inspector.getByLabel('Sees through magical darkness');
  const range = inspector.getByLabel('Range (ft)', { exact: true });
  await expect(mode).toHaveValue('off');
  const presets = inspector.getByRole('group', { name: 'Magical darkness presets' });
  const chips = presets.getByRole('button');
  await expect(chips).toHaveText(['Off', "Devil's Sight · 120 ft", 'Truesight · 120 ft', 'Blindsight · 30 ft']);
  await expect(chips.filter({ hasText: /X ft/ })).toHaveCount(0);
  await presets.getByRole('button', { name: "Devil's Sight · 120 ft", exact: true }).click();
  await expect(mode).toHaveValue('devilsSight');
  await expect(range).toHaveValue('120');
  await expect(range).toBeDisabled();
  await mode.selectOption('blindsightFeet');
  await range.fill('35');
  await range.press('Tab');
  await expect.poll(async () => {
    const { projects } = await (await request.get('/api/projects')).json();
    return projects.find(({ id }) => id === project.id)?.state.boards[0].tokens.find(({ id }) => id === 'Brom')?.blindsightFeet;
  }).toBe(35);
  await openGm(page, project);
  await selectBrom();
  await expect(mode).toHaveValue('blindsightFeet');
  await expect(range).toHaveValue('35');
});
