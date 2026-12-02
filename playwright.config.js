import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.TABLEFORGE_TEST_PORT || 5184);
const viewport = { width: 1440, height: 1000 };
// Every spec runs in Chromium (the desktop app's engine). The lighting specs,
// which compare rendered pixels with the rules engine, also run in Firefox
// and WebKit (Safari's engine). Each browser gets its own server and
// throwaway campaign store, so campaign names don't collide between them.
const lightingSpecs = /lighting-.*\.spec\.js/;
const browsers = [
  { name: 'chromium', device: 'Desktop Chrome', port, extra: { channel: process.env.PLAYWRIGHT_CHANNEL } },
  { name: 'firefox', device: 'Desktop Firefox', port: port + 1, testMatch: lightingSpecs },
  { name: 'webkit', device: 'Desktop Safari', port: port + 2, testMatch: lightingSpecs },
];
const selected = (name) => !process.argv.some((arg) => arg.startsWith('--project')) || process.argv.some((arg, index, args) => arg === `--project=${name}` || (arg === '--project' && args[index + 1] === name));
export default defineConfig({
  testDir: './e2e',
  timeout: 45000,
  workers: 1,
  use: { screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  projects: browsers.map((browser) => ({
    name: browser.name,
    ...(browser.testMatch ? { testMatch: browser.testMatch } : {}),
    // Pixel checks read screenshots 1:1 with CSS pixels, so every browser
    // renders at device scale 1 (Desktop Safari defaults to 2).
    use: { ...devices[browser.device], viewport, deviceScaleFactor: 1, baseURL: `http://127.0.0.1:${browser.port}`, ...browser.extra },
  })),
  // The first selected browser's server builds the app; the others serve the same dist/.
  webServer: browsers.filter((browser) => selected(browser.name)).map((browser, index) => ({
    command: `${index === 0 ? 'npm run build && ' : ''}node e2e/serve.mjs`,
    env: { TABLEFORGE_TEST_PORT: String(browser.port) },
    url: `http://127.0.0.1:${browser.port}/api/health`,
    reuseExistingServer: false,
    timeout: 60000,
  })),
});
