export function initializeTheme(browser = window) {
  const storageKey = 'tableforge.theme';
  const systemTheme = browser.matchMedia('(prefers-color-scheme: dark)');
  const { body, documentElement } = browser.document;

  function applyTheme(storageEvent) {
    let preference;
    try {
      const storage = browser.localStorage;
      if (storageEvent && storageEvent.storageArea !== storage) return;
      preference = storage.getItem(storageKey);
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

  applyTheme();
  systemTheme.addEventListener('change', () => applyTheme());
  browser.addEventListener('storage', (event) => {
    // A null key indicates that localStorage was cleared.
    if (event.key === storageKey || event.key === null) {
      applyTheme(event);
    }
  });
}
