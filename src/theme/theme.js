const storageKey = 'tableforge.theme';

export const themePreferences = ['system', 'light', 'dark'];

// Set by initializeTheme so a change made in this window applies at once (the
// browser only fires 'storage' events in other windows).
let applyCurrent = () => {};

// The desktop app keeps the choice itself (its server origin can change between launches).
const desktopTheme = (browser) => browser.tableforgeDesktop?.theme;

export function initializeTheme(browser = window) {
  const systemTheme = browser.matchMedia('(prefers-color-scheme: dark)');
  const { body, documentElement } = browser.document;

  function applyTheme(storageEvent) {
    let preference;
    try {
      const storage = browser.localStorage;
      if (storageEvent && storageEvent.storageArea !== storage) return;
      if (!desktopTheme(browser)) preference = storage.getItem(storageKey);
    } catch {
      // Storage access can be denied. Follow the system in that case.
    }
    const theme = preference === 'light' || preference === 'dark'
      ? preference
      : systemTheme.matches ? 'dark' : 'light';
    for (const element of [documentElement, body]) {
      element.classList.toggle('light', theme === 'light');
      element.classList.toggle('dark', theme === 'dark');
    }
    documentElement.style.colorScheme = theme;
  }

  applyCurrent = () => applyTheme();
  applyTheme();
  systemTheme.addEventListener('change', () => applyTheme());
  browser.addEventListener('storage', (event) => {
    // A null key indicates that localStorage was cleared.
    if (event.key === storageKey || event.key === null) {
      applyTheme(event);
    }
  });
}

export function readThemePreference(browser = window) {
  try {
    const stored = browser.localStorage.getItem(storageKey);
    return stored === 'light' || stored === 'dark' ? stored : 'system';
  } catch {
    return 'system';
  }
}

// In the desktop app the saved choice lives in the main process, and the window's
// prefers-color-scheme already follows it; ask it so the picker shows the real choice.
export async function loadThemePreference(browser = window) {
  const saved = await desktopTheme(browser)?.get().catch(() => null);
  return themePreferences.includes(saved) ? saved : readThemePreference(browser);
}

export function setThemePreference(preference, browser = window) {
  if (!themePreferences.includes(preference)) return;
  const desktop = desktopTheme(browser);
  if (desktop) {
    return desktop.set(preference).then((saved) => {
      if (saved !== preference) throw new Error('Theme was not saved');
    });
  }
  try {
    if (preference === 'system') browser.localStorage.removeItem(storageKey);
    else browser.localStorage.setItem(storageKey, preference);
  } catch {
    throw new Error('Theme storage is unavailable');
  }
  applyCurrent();
}
