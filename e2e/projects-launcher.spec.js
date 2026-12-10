import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { makeProject } from '../src/lib/board.js';

const scrawlFixture = fileURLToPath(new URL('../test/fixtures/dungeon-scrawl-reference.ds', import.meta.url));
const unique = (name) => `${name} ${crypto.randomUUID().slice(0, 8)}`;

async function addProject(request, name, boards = 1) {
  const project = makeProject(unique(name));
  const first = project.state.boards[0];
  for (let index = 1; index < boards; index += 1) project.state.boards.push({ ...structuredClone(first), id: `${first.id}-${index}`, name: `Board ${index + 1}` });
  expect((await request.post('/api/projects', { data: project })).status()).toBe(201);
  return project;
}

async function openLauncher(page) {
  await page.emulateMedia({ colorScheme: 'light' });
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

  await page.getByRole('button', { name: `Actions for ${renamed}` }).click();
  await page.mouse.click(5, 5);
  await expect(page.getByRole('menu')).toHaveCount(0);

  await page.getByRole('button', { name: `Actions for ${renamed}` }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete campaign' });
  await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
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
  await expect(confirm.getByRole('button', { name: 'Delete Board' })).toBeFocused();
  await confirm.getByRole('button', { name: 'Delete Board' }).click();
  await expect(confirm).toHaveCount(0);
  await expect(boards.getByRole('button', { name: 'Board 2', exact: true })).toHaveCount(0);
});
