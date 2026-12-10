import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

// The theme choice (Settings > Appearance) as the desktop app keeps it. The server
// origin can change between launches, so the browser's localStorage cannot hold it.
export const themePreferences = ['system', 'light', 'dark'];

export function normalizeThemePreference(value) {
  return themePreferences.includes(value) ? value : 'system';
}

export function loadThemePreference(file, readText = (target) => readFileSync(target, 'utf8')) {
  try {
    return normalizeThemePreference(JSON.parse(readText(file))?.preference);
  } catch {
    return 'system';
  }
}

export function saveThemePreference(file, preference, {
  makeDirectory = (target) => mkdirSync(target, { recursive: true }),
  writeText = (target, text) => writeFileSync(target, text),
} = {}) {
  makeDirectory(path.dirname(file));
  writeText(file, JSON.stringify({ preference: normalizeThemePreference(preference) }));
}
