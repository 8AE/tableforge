import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import test from 'node:test';
import {
  DOCK_DARK_FILE,
  DOCK_LIGHT_FILE,
  createDockIconManager,
  dockIconFileName,
  resolveDockIconPath,
} from '../desktop/dockIcon.js';

const assetsDir = path.join('/app', 'desktop', 'assets');

function rig({ platform = 'darwin', dark = false, files = [DOCK_LIGHT_FILE, DOCK_DARK_FILE], empty = false } = {}) {
  const theme = Object.assign(new EventEmitter(), { shouldUseDarkColors: dark });
  const set = [];
  const dock = { setIcon: (image) => set.push(image.path) };
  const readFile = (p) => p;
  const nativeImage = { createFromBuffer: (p) => ({ path: p, isEmpty: () => empty }) };
  const exists = (p) => files.some((f) => p === path.join(assetsDir, f));
  const logs = [];
  const manager = createDockIconManager({ platform, dock, theme, nativeImage, assetsDir, exists, readFile, log: (m) => logs.push(m) });
  return { theme, set, manager, logs };
}

test('file names map light and dark', () => {
  assert.equal(dockIconFileName(false), DOCK_LIGHT_FILE);
  assert.equal(dockIconFileName(true), DOCK_DARK_FILE);
});

test('resolveDockIconPath picks the matching file on macOS only', () => {
  const exists = () => true;
  assert.equal(resolveDockIconPath({ platform: 'darwin', useDark: false, assetsDir, exists }), path.join(assetsDir, DOCK_LIGHT_FILE));
  assert.equal(resolveDockIconPath({ platform: 'darwin', useDark: true, assetsDir, exists }), path.join(assetsDir, DOCK_DARK_FILE));
  for (const platform of ['win32', 'linux']) {
    assert.equal(resolveDockIconPath({ platform, useDark: true, assetsDir, exists }), null);
  }
});

test('resolveDockIconPath is null when the file is missing or the check throws', () => {
  assert.equal(resolveDockIconPath({ platform: 'darwin', useDark: true, assetsDir, exists: () => false }), null);
  assert.equal(resolveDockIconPath({ platform: 'darwin', useDark: true, assetsDir, exists: () => { throw new Error('boom'); } }), null);
  assert.equal(resolveDockIconPath({ platform: 'darwin', useDark: true, assetsDir: '', exists: () => true }), null);
});

test('start sets the icon for the current appearance, then follows nativeTheme updates', () => {
  const { theme, set, manager } = rig({ dark: false });
  assert.equal(manager.start(), true);
  assert.deepEqual(set, [path.join(assetsDir, DOCK_LIGHT_FILE)]);
  theme.shouldUseDarkColors = true;
  theme.emit('updated');
  theme.shouldUseDarkColors = false;
  theme.emit('updated');
  assert.deepEqual(set.map((p) => path.basename(p)), [DOCK_LIGHT_FILE, DOCK_DARK_FILE, DOCK_LIGHT_FILE]);
});

test('starts dark when the system is already dark', () => {
  const { set, manager } = rig({ dark: true });
  manager.start();
  assert.deepEqual(set.map((p) => path.basename(p)), [DOCK_DARK_FILE]);
});

test('an update that does not change the appearance does not set the icon again', () => {
  const { theme, set, manager } = rig();
  manager.start();
  theme.emit('updated');
  theme.emit('updated');
  assert.equal(set.length, 1);
});

test('Windows and Linux never touch the dock and do not subscribe to the theme', () => {
  for (const platform of ['win32', 'linux']) {
    const { theme, set, manager } = rig({ platform, dark: true });
    assert.equal(manager.start(), false);
    theme.emit('updated');
    assert.equal(set.length, 0);
    assert.equal(theme.listenerCount('updated'), 0);
  }
});

test('missing files are a silent no-op, and a dark file alone still lets light fall back to nothing', () => {
  const none = rig({ files: [] });
  assert.equal(none.manager.start(), false);
  none.theme.shouldUseDarkColors = true;
  none.theme.emit('updated');
  assert.deepEqual(none.set, []);
  assert.deepEqual(none.logs, []);
  const darkOnly = rig({ files: [DOCK_DARK_FILE] });
  assert.equal(darkOnly.manager.start(), false);
  darkOnly.theme.shouldUseDarkColors = true;
  darkOnly.theme.emit('updated');
  assert.deepEqual(darkOnly.set.map((p) => path.basename(p)), [DOCK_DARK_FILE]);
});

test('an unreadable image is logged and ignored; a throwing dock does not escape', () => {
  const unreadable = rig({ empty: true });
  assert.equal(unreadable.manager.start(), false);
  assert.equal(unreadable.set.length, 0);
  assert.match(unreadable.logs[0], /could not be loaded/);
  const theme = new EventEmitter();
  const logs = [];
  const manager = createDockIconManager({
    platform: 'darwin',
    dock: { setIcon() { throw new Error('dock gone'); } },
    theme,
    nativeImage: { createFromBuffer: () => ({ isEmpty: () => false }) },
    assetsDir,
    exists: () => true,
    readFile: () => Buffer.alloc(0),
    log: (m) => logs.push(m),
  });
  assert.doesNotThrow(() => manager.start());
  assert.match(logs[0], /dock gone/);
});

test('a missing dock (no app.dock) is a no-op', () => {
  const manager = createDockIconManager({ platform: 'darwin', dock: undefined, theme: new EventEmitter(), nativeImage: {}, assetsDir, exists: () => true });
  assert.equal(manager.start(), false);
});
