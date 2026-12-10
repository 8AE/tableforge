import { readFileSync } from 'node:fs';

// The splash and failure pages are plain data: URLs, so they cannot load the app's
// stylesheets. They take their colours from the same tokens file the app is built from.
const tokens = JSON.parse(readFileSync(new URL('../src/theme/tokens.json', import.meta.url), 'utf8'));

const palette = (dark) => tokens[dark ? 'dark' : 'light'];

export function windowBackground(dark) {
  return palette(dark).bg;
}

function page({ title, body, css }, dark) {
  const colors = palette(dark);
  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';" />
    <title>${title}</title>
    <style>
      :root { color-scheme: ${dark ? 'dark' : 'light'}; font-family: ${tokens.shared.font}; }
      body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: ${colors.bg}; color: ${colors.ink}; }
      main { width: min(420px, calc(100vw - 48px)); }
      h1 { margin: 0 0 12px; font-size: 28px; }
      p { margin: 0; color: ${colors['ink2']}; line-height: 1.5; }
      ${css(colors)}
    </style>
  </head>
  <body>
    <main>
      ${body}
    </main>
  </body>
</html>`;
}

export function splashPage(dark) {
  return page({
    title: 'Starting Tableforge',
    css: (colors) => `.bar { height: 4px; margin-top: 24px; overflow: hidden; border-radius: ${tokens.shared['r-pill']}; background: ${colors.selected}; }
      .bar::before { content: ""; display: block; width: 45%; height: 100%; border-radius: inherit; background: ${colors.accent}; animation: load 1.2s ease-in-out infinite; }
      @keyframes load { 0% { transform: translateX(-120%); } 100% { transform: translateX(240%); } }`,
    body: `<h1>Starting Tableforge</h1>
      <p>Launching the local server and preparing your desktop workspace.</p>
      <div class="bar" aria-hidden="true"></div>`,
  }, dark);
}

const escapeHtml = (text) => text.replace(/[<>&]/g, (char) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[char]);

export function failurePage(error, dark) {
  return page({
    title: 'Tableforge failed to start',
    css: (colors) => `main { width: min(560px, calc(100vw - 48px)); }
      pre { white-space: pre-wrap; color: ${colors.danger}; }`,
    body: `<h1>Tableforge failed to start</h1>
      <p>The local server did not become available.</p>
      <pre>${escapeHtml(String(error.stack || error.message || error))}</pre>`,
  }, dark);
}
