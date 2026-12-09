export function initializeTheme(browser = window) {
  let preference;
  try {
    preference = browser.localStorage.getItem('tableforge.theme');
  } catch {
    // Storage access can be denied. Follow the system in that case.
  }

  const { body, documentElement } = browser.document;
  function applyTheme(theme) {
    body.classList.toggle('light', theme === 'light');
    body.classList.toggle('dark', theme === 'dark');
    documentElement.style.colorScheme = theme;
  }

  if (preference === 'light' || preference === 'dark') {
    applyTheme(preference);
    return;
  }

  const systemTheme = browser.matchMedia('(prefers-color-scheme: dark)');
  applyTheme(systemTheme.matches ? 'dark' : 'light');
  systemTheme.addEventListener('change', ({ matches }) => {
    applyTheme(matches ? 'dark' : 'light');
  });
}
