import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { makeProject } from '../src/lib/board.js';
import { installFakeUpdates, pushUpdate } from './helpers/fakeUpdates.js';

const scrawlFixture = fileURLToPath(new URL('../test/fixtures/dungeon-scrawl-reference.ds', import.meta.url));
const unique = (name) => `${name} ${crypto.randomUUID().slice(0, 8)}`;

async function addProject(request, name, boards = 1) {
  const project = makeProject(unique(name));
  const first = project.state.boards[0];
  for (let index = 1; index < boards; index += 1) project.state.boards.push({ ...structuredClone(first), id: `${first.id}-${index}`, name: `Board ${index + 1}` });
  expect((await request.post('/api/projects', { data: project })).status()).toBe(201);
  return project;
}

async function openLauncher(page, colorScheme = 'light') {
  await page.emulateMedia({ colorScheme });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Open a project' })).toBeVisible();
}

const row = (page, name) => page.getByRole('listitem').filter({ has: page.getByRole('button', { name, exact: true }) });

// Names of the buttons inside scope whose fill is the theme's primary colour.
const primaryButtons = (scope) => scope.evaluate((element) => {
  const probe = document.createElement('span');
  probe.style.backgroundColor = 'var(--primary)';
  document.body.append(probe);
  const primary = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return [...element.querySelectorAll('button')]
    .filter((button) => getComputedStyle(button).backgroundColor === primary)
    .map((button) => button.textContent.trim());
});

// Destructive confirms use the solid danger fill: danger background, onprimary text.
async function expectSolidDanger(button) {
  const [danger, onprimary] = await button.evaluate(() => ['--danger', '--onprimary'].map((name) => {
    const probe = document.createElement('span');
    probe.style.color = 'var(' + name + ')';
    document.body.append(probe);
    const value = getComputedStyle(probe).color;
    probe.remove();
    return value;
  }));
  await expect(button).toHaveCSS('background-color', danger);
  await expect(button).toHaveCSS('border-top-color', danger);
  await expect(button).toHaveCSS('color', onprimary);
}

test('lists projects with board counts and one primary action, and opens a project', async ({ page, request }) => {
  const project = await addProject(request, 'Launcher list', 3);
  const single = await addProject(request, 'Launcher single');
  await openLauncher(page);
  await expect(row(page, project.name)).toContainText('3 boards');
  await expect(row(page, single.name)).toContainText('1 board');
  expect(await primaryButtons(page.locator('.project-launcher'))).toEqual(['Create project']);
  for (const name of ['Import Dungeon Scrawl (.ds)', 'Import Inkarnate (.ink)', 'Create from 5e.tools campaign']) {
    const box = await page.getByRole('button', { name, exact: true }).boundingBox();
    expect(box.height, name + ' stays on one line').toBeLessThan(44);
  }
  await expect(page.getByRole('link', { name: 'Open Tableforge on GitHub' })).toHaveAttribute('href', 'https://github.com/8AE/tableforge');
  await expect(page.getByText(/^v\d+\.\d+\.\d+ · /)).toBeVisible();
  await page.getByRole('button', { name: project.name, exact: true }).click();
  await expect(page.locator('.board')).toBeVisible();
});

test('creates, renames, exports and deletes a project from the row menu', async ({ page, request }) => {
  await openLauncher(page);
  const name = unique('Launcher created');
  await page.getByLabel('New project').fill(name);
  await page.getByRole('button', { name: 'Create project', exact: true }).click();
  await expect(page.locator('.board')).toBeVisible();

  await openLauncher(page);
  const trigger = page.getByRole('button', { name: `Actions for ${name}` });
  await trigger.click();
  const menu = page.getByRole('menu', { name: `Actions for ${name}` });
  await expect(menu.getByRole('menuitem')).toHaveText(['Rename', 'Export.zip', 'Delete']);
  await expect(menu.getByRole('menuitem', { name: 'Rename' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitem', { name: /Export/ })).toBeFocused();
  const { projects } = await (await request.get('/api/projects')).json();
  const id = projects.find((project) => project.name === name).id;
  await expect(menu.getByRole('menuitem', { name: /Export/ })).toHaveAttribute('href', `/api/projects/${id}/export`);
  await expect(menu.getByRole('menuitem', { name: /Export/ })).toHaveAttribute('download', `${name}.zip`);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(trigger).toBeFocused();

  await trigger.click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  const renamed = unique('Launcher renamed');
  await page.getByLabel(`Rename ${name}`).fill(renamed);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: renamed, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: `Actions for ${renamed}` })).toBeFocused();

  // A blank name keeps the old one; Escape cancels and focus returns to the row's menu button.
  await page.getByRole('button', { name: `Actions for ${renamed}` }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.getByLabel(`Rename ${renamed}`).fill('   ');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: renamed, exact: true })).toBeVisible();
  await page.getByRole('button', { name: `Actions for ${renamed}` }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.getByLabel(`Rename ${renamed}`).fill('Not saved');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: renamed, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: `Actions for ${renamed}` })).toBeFocused();
  expect((await (await request.get('/api/projects')).json()).projects.some((project) => project.name === 'Not saved')).toBe(false);

  await page.getByRole('button', { name: `Actions for ${renamed}` }).click();
  await page.mouse.click(5, 5);
  await expect(page.getByRole('menu')).toHaveCount(0);

  await page.getByRole('button', { name: `Actions for ${renamed}` }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete campaign' });
  await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await expectSolidDanger(confirm.getByRole('button', { name: 'Delete Campaign' }));
  expect(await primaryButtons(confirm)).toEqual([]);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(confirm).toHaveCount(0);
  await expect(page.getByRole('button', { name: `Actions for ${renamed}` })).toBeFocused();
  await page.getByRole('button', { name: `Actions for ${renamed}` }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await confirm.getByRole('button', { name: 'Delete Campaign' }).click();
  await expect(page.getByRole('button', { name: renamed, exact: true })).toHaveCount(0);
});

test('imports a campaign zip and asks before overwriting an existing one', async ({ page, request }, testInfo) => {
  const project = await addProject(request, 'Launcher import');
  const archive = testInfo.outputPath('campaign.zip');
  fs.writeFileSync(archive, await (await request.get(`/api/projects/${project.id}/export`)).body());
  await openLauncher(page);
  await page.getByLabel('Import Campaign (.zip)').setInputFiles(archive);
  const conflict = page.getByRole('dialog', { name: 'Project import conflict' });
  await expect(conflict).toContainText(project.name);
  await conflict.getByRole('button', { name: 'Cancel' }).click();
  await expect(conflict).toHaveCount(0);
  await page.getByLabel('Import Campaign (.zip)').setInputFiles(archive);
  await expect(conflict.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await expectSolidDanger(conflict.getByRole('button', { name: 'Overwrite and Replace' }));
  expect(await primaryButtons(conflict)).toEqual([]);
  await conflict.getByRole('button', { name: 'Overwrite and Replace' }).click();
  await expect(page.locator('.board')).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Project navigation' })).toContainText(project.name);
});

test('map import dialogs share the dialog frame and show progress, errors and the preview', async ({ page }) => {
  await openLauncher(page);
  await page.getByRole('button', { name: 'Import Dungeon Scrawl (.ds)' }).click();
  const scrawl = page.getByRole('dialog', { name: 'Import from Dungeon Scrawl' });
  await expect(scrawl).toHaveClass(/\bdialog\b/);
  await expect(scrawl.getByLabel('Choose a .ds file or drop it here')).toBeFocused();
  await scrawl.getByLabel('Choose a .ds file or drop it here').setInputFiles({ name: 'broken.ds', mimeType: 'application/octet-stream', buffer: Buffer.from('not a map') });
  await expect(scrawl.getByRole('alert')).toBeVisible();
  await expect(scrawl.getByText('broken.ds', { exact: true })).toBeVisible();
  await expect(scrawl.getByLabel('Choose a .ds file or drop it here')).toHaveAttribute('aria-invalid', 'true');
  await scrawl.getByLabel('Choose a .ds file or drop it here').setInputFiles(scrawlFixture);
  await expect(scrawl.getByRole('status')).toHaveText('Map ready to import.');
  await expect(scrawl.getByText('dungeon-scrawl-reference.ds', { exact: true })).toBeVisible();
  await expect(scrawl.getByText('21 × 10 cells · 16 walls · 0 doors · 0 lights · 0 embedded images')).toBeVisible();
  await expect(scrawl.getByRole('img', { name: /Preview of/ })).toBeVisible();
  await expect(scrawl.getByText('Import notes')).toBeVisible();
  expect(await primaryButtons(scrawl)).toEqual(['Create campaign with this map']);
  await scrawl.getByLabel('Board name').focus();
  await page.keyboard.press('Escape');
  await expect(scrawl).toHaveCount(0);

  await page.getByRole('button', { name: 'Import Inkarnate (.ink)' }).click();
  const inkarnate = page.getByRole('dialog', { name: 'Import from Inkarnate' });
  await expect(inkarnate).toHaveClass(/\bdialog\b/);
  await inkarnate.getByRole('button', { name: 'Close Inkarnate import' }).click();
  await expect(inkarnate).toHaveCount(0);

  await page.getByRole('button', { name: 'Create from 5e.tools campaign' }).click();
  const book = page.getByRole('dialog', { name: 'Create campaign from 5e.tools' });
  await expect(book.getByLabel('Campaign name')).toHaveAttribute('placeholder', 'Defaults to the selected book title');
  await book.getByRole('button', { name: 'Close campaign import' }).click();
  await expect(book).toHaveCount(0);
});

test('board dialogs inside a project use the shared dialog frame', async ({ page, request }) => {
  const project = await addProject(request, 'Launcher board dialogs', 2);
  await openLauncher(page);
  await page.getByRole('button', { name: project.name, exact: true }).click();
  await expect(page.locator('.board')).toBeVisible();

  await page.getByLabel('Add new board', { exact: true }).click();
  await page.getByRole('button', { name: 'Import from 5e.tools', exact: true }).click();
  const fiveETools = page.getByRole('dialog', { name: 'Import from 5e.tools' });
  await expect(fiveETools).toHaveClass(/\bdialog\b/);
  await fiveETools.getByRole('button', { name: 'Close map import' }).click();
  await expect(fiveETools).toHaveCount(0);

  const boards = page.getByRole('navigation', { name: 'Boards' });
  await page.getByLabel('Actions for Board 2', { exact: true }).click();
  await page.getByRole('button', { name: 'Delete board', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete board' });
  await expect(confirm).toHaveClass(/\bdialog\b/);
  await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await expectSolidDanger(confirm.getByRole('button', { name: 'Delete Board' }));
  expect(await primaryButtons(confirm)).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(confirm).toHaveCount(0);
  await page.getByLabel('Actions for Board 2', { exact: true }).click();
  await page.getByRole('button', { name: 'Delete board', exact: true }).click();
  await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await confirm.getByRole('button', { name: 'Delete Board' }).click();
  await expect(confirm).toHaveCount(0);
  await expect(boards.getByRole('button', { name: 'Board 2', exact: true })).toHaveCount(0);
});

test('a junk zip shows one friendly error', async ({ page }) => {
  await openLauncher(page);
  await page.getByLabel('Import Campaign (.zip)').setInputFiles({ name: 'junk.zip', mimeType: 'application/zip', buffer: Buffer.from('PK not really a zip') });
  const message = page.getByText('That file isn’t a Tableforge campaign export. Choose a .zip that Tableforge exported.');
  await expect(message).toHaveCount(1);
  await expect(page.getByText(/FILE_ENDED|central directory/)).toHaveCount(0);
});

test('an empty New project field creates New Campaign through the usual naming', async ({ page, request }) => {
  await openLauncher(page);
  const field = page.getByLabel('New project');
  await expect(field).toHaveValue('');
  await expect(field).toHaveAttribute('placeholder', 'New Campaign');
  const [placeholder, ink3] = await field.evaluate((input) => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--ink3)';
    document.body.append(probe);
    const value = getComputedStyle(probe).color;
    probe.remove();
    return [getComputedStyle(input, '::placeholder').color, value];
  });
  expect(placeholder).toBe(ink3);
  await page.getByRole('button', { name: 'Create project', exact: true }).click();
  await expect(page.locator('.board')).toBeVisible();
  const { projects } = await (await request.get('/api/projects')).json();
  const created = projects.filter((project) => project.name === 'New Campaign');
  expect(created).toHaveLength(1);
  // The name is taken now, so the same empty submit gets the usual duplicate-name answer.
  await openLauncher(page);
  await page.getByLabel('New project').press('Enter');
  await expect(page.getByText('A project with that name already exists.')).toBeVisible();
  expect((await (await request.get('/api/projects')).json()).projects.filter((project) => project.name === 'New Campaign')).toHaveLength(1);
  await request.delete(`/api/projects/${created[0].id}`);
});

test('a wrong-extension file after a good map clears the ready message', async ({ page }) => {
  await openLauncher(page);
  await page.getByRole('button', { name: 'Import Dungeon Scrawl (.ds)' }).click();
  const scrawl = page.getByRole('dialog', { name: 'Import from Dungeon Scrawl' });
  const input = scrawl.getByLabel('Choose a .ds file or drop it here');
  await input.setInputFiles(scrawlFixture);
  await expect(scrawl.getByRole('status')).toHaveText('Map ready to import.');
  await input.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
  await expect(scrawl.getByRole('alert')).toBeVisible();
  // An empty status is display:none, so look at the live region itself.
  await expect(scrawl.locator('.map-import-status')).toHaveText('');
});

test('picking a second .ds file after a good one replaces the preview without a blank screen', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openLauncher(page);
  await page.getByRole('button', { name: 'Import Dungeon Scrawl (.ds)' }).click();
  const scrawl = page.getByRole('dialog', { name: 'Import from Dungeon Scrawl' });
  const input = scrawl.getByLabel('Choose a .ds file or drop it here');
  await input.setInputFiles(scrawlFixture);
  await expect(scrawl.getByRole('img', { name: /Preview of/ })).toBeVisible();
  await input.setInputFiles(scrawlFixture);
  await expect(scrawl.getByRole('status')).toHaveText('Map ready to import.');
  await expect(scrawl.getByRole('img', { name: /Preview of/ })).toBeVisible();
  await input.setInputFiles({ name: 'broken.ds', mimeType: 'application/octet-stream', buffer: Buffer.from('not a map') });
  await expect(scrawl.getByRole('alert')).toBeVisible();
  await expect(scrawl.getByRole('img', { name: /Preview of/ })).toHaveCount(0);
  await expect(scrawl).toBeVisible();
  expect(errors).toEqual([]);
});

test('with many projects the launcher scrolls to New project and the footer at 1440 × 900', async ({ page, request }) => {
  const added = [];
  for (let index = 0; index < 10; index += 1) added.push(await addProject(request, 'Launcher scroll ' + index));
  await page.setViewportSize({ width: 1440, height: 900 });
  await openLauncher(page);
  const launcher = page.locator('.project-launcher');
  await expect(page.getByRole('button', { name: added[9].name, exact: true })).toBeAttached();
  await expect.poll(() => launcher.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
  const field = page.getByLabel('New project');
  await field.scrollIntoViewIfNeeded();
  await expect(field).toBeInViewport();
  await page.getByRole('button', { name: 'Create project', exact: true }).scrollIntoViewIfNeeded();
  await expect(page.getByRole('button', { name: 'Create project', exact: true })).toBeInViewport();
  const footer = page.getByText(/^v\d+\.\d+\.\d+ · /);
  await footer.scrollIntoViewIfNeeded();
  await expect(footer).toBeInViewport();
  const fieldBox = await field.boundingBox();
  const footerBox = await footer.boundingBox();
  expect(footerBox.y).toBeGreaterThan(fieldBox.y + fieldBox.height);
  for (const project of added) await request.delete(`/api/projects/${project.id}`);
});

test('the update toast leaves the New project field clear at 1440 × 900', async ({ page }) => {
  await installFakeUpdates(page, { status: 'downloading', version: '9.9.9', percent: 40, transferred: 40, total: 100, bytesPerSecond: 10 });
  await page.setViewportSize({ width: 1440, height: 900 });
  await openLauncher(page);
  const toast = page.locator('.update-notice');
  await expect(toast).toBeVisible();
  const field = page.getByLabel('New project');
  const overlaps = async () => {
    const [a, b] = [await toast.boundingBox(), await field.boundingBox()];
    return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  };
  // However many projects the list holds, scrolled to the end the field clears the card.
  await page.locator('.project-launcher').evaluate((node) => { node.scrollTop = node.scrollHeight; });
  await expect(field).toBeInViewport();
  await expect.poll(overlaps).toBe(false);
});

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 1024, height: 720 },
  { width: 800, height: 600 },
]) {
  test(`ready and failed update toasts clear the create controls at ${viewport.width} × ${viewport.height}`, async ({ page, request }) => {
    const added = [];
    try {
      for (let index = 0; index < 12; index += 1) added.push(await addProject(request, 'Launcher toast scroll ' + index));
      await page.setViewportSize(viewport);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await installFakeUpdates(page);
      await openLauncher(page);
      await expect(row(page, added[11].name)).toBeAttached();
      await expect(page.getByRole('button', { name: 'Check for updates' })).toBeVisible();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));

      const launcher = page.locator('.project-launcher');
      const footer = launcher.locator('.project-build-info');
      const version = footer.getByText(/^v\d+\.\d+\.\d+ · /);
      const footerRects = () => Promise.all([footer.boundingBox(), version.boundingBox()]);
      const scrollToEnd = () => launcher.evaluate((node) => {
        node.scrollTop = node.scrollHeight;
        return node.scrollTop;
      });
      const toast = page.locator('.update-notice');
      const controls = [
        page.getByLabel('New project'),
        page.getByRole('button', { name: 'Create project', exact: true }),
        page.getByRole('button', { name: 'Create from 5e.tools campaign' }),
      ];
      await expect(toast).toHaveCount(0);
      expect(await scrollToEnd()).toBeGreaterThan(0);
      const idleRects = await footerRects();

      for (const [state, title] of [
        [{ status: 'ready', version: '9.9.9' }, 'Tableforge 9.9.9 is ready to install'],
        [{ status: 'error' }, 'Update check failed'],
      ]) {
        await test.step(title, async () => {
          await pushUpdate(page, state);
          await expect(toast.locator('.update-title')).toHaveText(title);
          await scrollToEnd();
          await expect(toast).toBeInViewport();
          const a = await toast.boundingBox();
          for (const control of controls) {
            await expect(control).toBeInViewport({ ratio: 1 });
            const b = await control.boundingBox();
            expect(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height, `${control} overlaps the toast`).toBe(false);
          }
          expect(await footerRects()).toEqual(idleRects);
        });
      }
    } finally {
      for (const project of added) await request.delete(`/api/projects/${project.id}`);
    }
  });
}

for (const theme of ['light', 'dark']) {
  test(`update states keep the launcher footer and version in place in ${theme} mode`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installFakeUpdates(page);
    await openLauncher(page, theme);
    await expect(page.locator('body')).toHaveClass(new RegExp(`\\b${theme}\\b`));
    await expect(page.getByText('Loading projects...')).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));

    const footer = page.locator('.project-build-info');
    const version = footer.getByText(/^v\d+\.\d+\.\d+ · /);
    const check = footer.getByRole('button', { name: 'Check for updates', exact: true });
    const checking = footer.getByRole('button', { name: 'Checking…', exact: true });
    await expect(check).toBeVisible();
    await footer.scrollIntoViewIfNeeded();
    const idleFooter = await footer.boundingBox();
    const idleVersion = await version.boundingBox();
    const idleLink = await check.boundingBox();
    expect(idleFooter.height).toBe(56);

    const toastTitle = page.locator('.update-notice .update-title');
    for (const [status, title, extra] of [
      ['idle', null],
      ['checking', 'Checking for updates…'],
      ['up-to-date', 'Tableforge is up to date'],
      ['available', 'Tableforge 9.9.9 is available', { mode: 'manual', version: '9.9.9' }],
      ['error', 'Update check failed'],
    ]) {
      await test.step(status, async () => {
        await pushUpdate(page, { status, ...extra });
        if (title) await expect(toastTitle).toHaveText(title);
        else await expect(toastTitle).toHaveCount(0);
        const footerBox = await footer.boundingBox();
        expect(footerBox.y).toBeCloseTo(idleFooter.y, 0);
        expect(footerBox.height).toBe(56);
        expect(await version.boundingBox()).toEqual(idleVersion);
      });
    }

    await pushUpdate(page, { status: 'idle' });
    await expect(toastTitle).toHaveCount(0);
    await check.click();
    await expect(checking).toBeVisible();
    await expect(checking).toHaveAttribute('aria-disabled', 'true');
    await expect(checking).toBeFocused();
    const busyLink = await checking.boundingBox();
    expect(busyLink).toEqual(idleLink);
    expect(await page.evaluate(() => window.__updateCalls)).toEqual(['check']);
    await page.mouse.click(busyLink.x + busyLink.width / 2, busyLink.y + busyLink.height / 2);
    expect(await page.evaluate(() => window.__updateCalls)).toEqual(['check']);
  });

  test(`the update toast leaves launcher content in place in ${theme} mode`, async ({ page, request }) => {
    const project = await addProject(request, 'Launcher toast layout');
    try {
      await page.setViewportSize({ width: 1440, height: 900 });
      await installFakeUpdates(page);
      await openLauncher(page, theme);
      await expect(row(page, project.name)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Check for updates' })).toBeVisible();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const launcher = page.locator('.project-launcher');
      const content = [
        launcher.getByRole('textbox', { name: 'New project' }),
        launcher.getByRole('list', { name: 'Projects' }),
        launcher.locator('.project-build-info'),
      ];
      const boxes = () => Promise.all(content.map((locator) => locator.boundingBox()));
      await expect(page.locator('.update-notice')).toHaveCount(0);
      const before = await boxes();
      for (const box of before) expect(box).not.toBeNull();

      await pushUpdate(page, { status: 'downloading', version: '9.9.9', percent: 42 });
      await expect(page.locator('.update-notice')).toBeVisible();
      expect(await boxes()).toEqual(before);
    } finally {
      await request.delete(`/api/projects/${project.id}`);
    }
  });
}

test('the empty launcher offers one black primary that creates a campaign', async ({ page, request }) => {
  const real = await (await request.get('/api/projects')).json();
  let empty = true;
  await page.route('**/api/projects', async (route) => {
    if (route.request().method() !== 'GET' || !empty) return route.fallback();
    await route.fulfill({ json: { ...real, projects: [] } });
  });
  await openLauncher(page);
  const emptyState = page.locator('.launcher-empty');
  await expect(emptyState).toContainText('No projects yet');
  await expect(emptyState.locator('.launcher-empty-icon')).toHaveCSS('border-radius', '50%');
  expect(await primaryButtons(page.locator('.project-launcher'))).toEqual(['New campaign']);
  const name = unique('Empty state campaign');
  await page.getByLabel('New project').fill(name);
  empty = false;
  await emptyState.getByRole('button', { name: 'New campaign' }).click();
  await expect(page.locator('.board')).toBeVisible();
  const { projects } = await (await request.get('/api/projects')).json();
  const created = projects.find((project) => project.name === name);
  expect(created).toBeTruthy();
  await request.delete(`/api/projects/${created.id}`);
});
