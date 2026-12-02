// macOS Dock icon that follows the system appearance.
//
// The decision logic is pure so it can be unit tested on any OS. main.js passes in
// Electron's real `app.dock`, `nativeTheme` and `nativeImage`.
//
// This only changes the Dock tile of the running app. Finder, Launchpad and the
// installed .app still show the icon from the bundle (icon.icns).
import fs from 'node:fs';
import path from 'node:path';

export const DOCK_LIGHT_FILE = 'dock-light.png';
export const DOCK_DARK_FILE = 'dock-dark.png';

export function dockIconFileName(useDark) {
  return useDark ? DOCK_DARK_FILE : DOCK_LIGHT_FILE;
}

// Returns the absolute path of the Dock PNG to use, or null when nothing should
// change (not macOS, or the file is missing).
export function resolveDockIconPath({ platform, useDark, assetsDir, exists = fs.existsSync }) {
  if (platform !== 'darwin' || !assetsDir) return null;
  const file = path.join(assetsDir, dockIconFileName(Boolean(useDark)));
  try {
    return exists(file) ? file : null;
  } catch {
    return null;
  }
}

// `start()` sets the icon once and again whenever the system appearance changes.
// Every failure is swallowed (and logged): a Dock icon must never break launch.
export function createDockIconManager({
  platform,
  dock,
  theme,
  nativeImage,
  assetsDir,
  exists = fs.existsSync,
  readFile = fs.readFileSync,
  log = () => {},
}) {
  let lastApplied = null;

  function apply() {
    try {
      if (platform !== 'darwin' || !dock || typeof dock.setIcon !== 'function') return false;
      const useDark = Boolean(theme?.shouldUseDarkColors);
      const file = resolveDockIconPath({ platform, useDark, assetsDir, exists });
      if (!file) return false;
      if (file === lastApplied) return true;
      // Read through fs (which understands app.asar) rather than handing nativeImage an
      // asar path, so the packaged app resolves the file the same way as a dev run.
      const image = nativeImage.createFromBuffer(readFile(file));
      if (!image || (typeof image.isEmpty === 'function' && image.isEmpty())) {
        log(`dock icon could not be loaded from ${file}`);
        return false;
      }
      dock.setIcon(image);
      lastApplied = file;
      return true;
    } catch (error) {
      log(`dock icon update failed: ${error?.message || error}`);
      return false;
    }
  }

  function start() {
    if (platform !== 'darwin') return false;
    const applied = apply();
    theme?.on?.('updated', apply);
    return applied;
  }

  return { apply, start };
}
