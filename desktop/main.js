import { app, BrowserWindow, Menu, ipcMain, nativeImage, nativeTheme, shell } from 'electron';
import electronUpdater from 'electron-updater';
import { fork, execFile } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDockIconManager } from './dockIcon.js';
import {
  LAUNCH_CHECK_DELAY_MS,
  checkFromMenu,
  createUpdateController,
  detectUpdateSupport,
  isTrustedFrameUrl,
  parseFeedOverride,
  releasePageUrl,
} from './updater.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(__dirname, '..');
const defaultPort = Number(process.env.TABLEFORGE_DESKTOP_PORT || 3000);
const startupTimeoutMs = 30000;

let mainWindow;
let serverProcess;
let serverPort;
let isQuitting = false;
let updates;
let updatesReady = Promise.resolve();
let serverOrigin;

const UPDATE_STATE_CHANNEL = 'tableforge:updates:state';

function getPreloadPath() {
  return path.join(__dirname, 'preload.cjs');
}

function getServerEntry() {
  return path.join(appRoot, 'server.js');
}

function getServerCwd() {
  return app.isPackaged ? process.resourcesPath : appRoot;
}

function getDataDir() {
  return path.join(app.getPath('userData'), 'data');
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 1024,
    minHeight: 720,
    show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#212121' : '#FFFFFF',
    title: 'Tableforge',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: getPreloadPath(),
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://127.0.0.1:') || url.startsWith('http://localhost:')) {
      return { action: 'allow' };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  return mainWindow;
}

function loadSplash() {
  const html = encodeURIComponent(`
    <!doctype html>
    <html>
      <head>
        <meta charset="utf-8" />
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';" />
        <title>Starting Tableforge</title>
        <style>
          :root { color-scheme: light dark; font-family: Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
          body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #FFFFFF; color: #0D0D0D; }
          main { width: min(420px, calc(100vw - 48px)); }
          h1 { margin: 0 0 12px; font-size: 28px; }
          p { margin: 0; color: #5D5D5D; line-height: 1.5; }
          .bar { height: 4px; margin-top: 24px; overflow: hidden; border-radius: 999px; background: #E5E5E5; }
          @media (prefers-color-scheme: dark) {
            body { background: #212121; color: #ECECEC; }
            p { color: #B4B4B4; }
            .bar { background: #383838; }
          }
          .bar::before { content: ""; display: block; width: 45%; height: 100%; border-radius: inherit; background: #74b9ff; animation: load 1.2s ease-in-out infinite; }
          @keyframes load { 0% { transform: translateX(-120%); } 100% { transform: translateX(240%); } }
        </style>
      </head>
      <body>
        <main>
          <h1>Starting Tableforge</h1>
          <p>Launching the local server and preparing your desktop workspace.</p>
          <div class="bar" aria-hidden="true"></div>
        </main>
      </body>
    </html>
  `);
  mainWindow.loadURL(`data:text/html;charset=utf-8,${html}`);
}

function findFreePort(startPort) {
  return new Promise((resolve, reject) => {
    const tryPort = (port) => {
      const server = net.createServer();
      server.once('error', (error) => {
        if (error.code === 'EADDRINUSE' || error.code === 'EACCES') {
          tryPort(port + 1);
          return;
        }
        reject(error);
      });
      server.once('listening', () => {
        server.close(() => resolve(port));
      });
      server.listen(port, '127.0.0.1');
    };

    tryPort(startPort);
  });
}

function waitForHealth(port) {
  const startedAt = Date.now();

  return new Promise((resolve, reject) => {
    const check = () => {
      const request = http.get(
        {
          hostname: '127.0.0.1',
          port,
          path: '/api/health',
          timeout: 1000,
        },
        (response) => {
          response.resume();
          if (response.statusCode === 200) {
            resolve();
            return;
          }
          retry();
        },
      );

      request.on('timeout', () => {
        request.destroy();
        retry();
      });
      request.on('error', retry);
    };

    const retry = () => {
      if (Date.now() - startedAt > startupTimeoutMs) {
        reject(new Error('Timed out waiting for the Tableforge server to start.'));
        return;
      }
      setTimeout(check, 250);
    };

    check();
  });
}

async function startServer() {
  serverPort = await findFreePort(defaultPort);
  isQuitting = false;
  serverProcess = fork(getServerEntry(), {
    cwd: getServerCwd(),
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(serverPort),
      TABLEFORGE_DATA_DIR: getDataDir(),
      ELECTRON_RUN_AS_NODE: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });

  serverProcess.stdout?.on('data', (chunk) => console.log(`[server] ${chunk.toString().trim()}`));
  serverProcess.stderr?.on('data', (chunk) => console.error(`[server] ${chunk.toString().trim()}`));
  serverProcess.once('exit', (code, signal) => {
    if (!isQuitting) {
      console.error(`Tableforge server exited unexpectedly: code=${code} signal=${signal}`);
    }
    serverProcess = null;
  });

  await waitForHealth(serverPort);
  return `http://127.0.0.1:${serverPort}`;
}

function stopServer() {
  if (!serverProcess?.pid) return;

  isQuitting = true;
  if (process.platform === 'win32') {
    execFile('taskkill', ['/pid', String(serverProcess.pid), '/T', '/F'], () => {});
  } else {
    serverProcess.kill('SIGTERM');
  }
  serverProcess = null;
}

// A macOS app can only install updates if it carries a real (non ad-hoc) signature.
function isMacAppSigned() {
  if (process.platform !== 'darwin' || !app.isPackaged) return Promise.resolve(false);
  const bundle = path.resolve(process.execPath, '..', '..', '..');
  return new Promise((resolve) => {
    // A timeout kills the child and reports an error, which counts as "not signed":
    // the app falls back to the release page instead of waiting.
    execFile('codesign', ['-dv', '--verbose=2', bundle], { timeout: 5000 }, (error, _stdout, stderr) => {
      resolve(!error && /Authority=/.test(stderr) && !/Signature=adhoc/.test(stderr));
    });
  });
}

async function recoverAfterFailedInstall() {
  if (serverProcess) return;
  try {
    const serverUrl = await startServer();
    serverOrigin = new URL(serverUrl).origin;
    if (mainWindow && !mainWindow.isDestroyed()) await mainWindow.loadURL(serverUrl);
  } catch (error) {
    console.error('[updater] could not restart the local server after a failed install', error);
  }
}

async function setupUpdates() {
  const feedOverride = parseFeedOverride(process.env.TABLEFORGE_UPDATE_FEED_URL);
  const support = detectUpdateSupport({
    platform: process.platform,
    env: process.env,
    isPackaged: app.isPackaged,
    macSigned: await isMacAppSigned(),
    feedOverride,
  });

  const { autoUpdater } = electronUpdater;
  autoUpdater.logger = {
    info: (message) => console.log(`[updater] ${message}`),
    warn: (message) => console.warn(`[updater] ${message}`),
    error: (message) => console.error(`[updater] ${message}`),
    debug: () => {},
  };
  if (feedOverride) {
    // Local testing only: loopback feeds are the only override accepted.
    autoUpdater.forceDevUpdateConfig = true;
    autoUpdater.setFeedURL({ provider: 'generic', url: feedOverride });
    console.log(`[updater] using local feed ${feedOverride}`);
  }

  updates = createUpdateController({
    updater: autoUpdater,
    currentVersion: app.getVersion(),
    support,
    log: (message) => console.log(`[updater] ${message}`),
    openExternal: (url) => {
      if (/^https:\/\/github\.com\/8AE\/tableforge\//.test(url)) shell.openExternal(url);
    },
    createCancellationToken: () => new electronUpdater.CancellationToken(),
    // The local server is stopped before the installer runs so Windows (NSIS) does
    // not hit a file lock on the app folder. That Windows path can only be tested
    // on Windows; it was not run for this change.
    beforeInstall: () => stopServer(),
    // If the install fails, quitAndInstall throws, or an async error arrives while
    // installing, the app keeps running, so bring its server and window back.
    onInstallFailed: () => { recoverAfterFailedInstall(); },
  });
  console.log(`[updater] mode=${support.mode} ${support.reason}`.trim());

  updates.onState((state) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(UPDATE_STATE_CHANNEL, state);
    }
  });
}

// Only the main window, showing our own local server, may drive the updater.
function isTrustedSender(event) {
  if (!mainWindow || event.sender !== mainWindow.webContents) return false;
  return isTrustedFrameUrl(event.senderFrame?.url, serverOrigin);
}

function registerUpdateIpc() {
  const guard = (handler) => (event, ...args) => {
    if (!isTrustedSender(event)) return null;
    return handler(...args);
  };
  ipcMain.handle('tableforge:updates:get', guard(() => updates?.getState() ?? null));
  ipcMain.handle('tableforge:updates:check', guard(async () => (updates ? updates.checkNow() : null)));
  ipcMain.handle('tableforge:updates:install', guard(() => updates?.install() ?? false));
  ipcMain.handle('tableforge:updates:dismiss', guard(() => { updates?.dismiss(); return true; }));
  ipcMain.handle('tableforge:updates:open-release', guard(() => { updates?.openReleasePage(); return true; }));
}

function checkForUpdatesFromMenu() {
  checkFromMenu({
    ready: updatesReady,
    getUpdates: () => updates,
    notify: (state) => mainWindow?.webContents.send(UPDATE_STATE_CHANNEL, state),
    currentVersion: app.getVersion(),
    log: (message) => console.error(`[updater] ${message}`),
  });
}

function installMenu() {
  const template = [
    ...(process.platform === 'darwin'
      ? [{
          label: app.name,
          submenu: [
            { role: 'about' },
            { label: 'Check for Updates…', click: checkForUpdatesFromMenu },
            { type: 'separator' },
            { role: 'services' },
            { type: 'separator' },
            { role: 'hide' },
            { role: 'hideOthers' },
            { role: 'unhide' },
            { type: 'separator' },
            { role: 'quit' },
          ],
        }]
      : []),
    {
      label: 'File',
      submenu: [
        process.platform === 'darwin' ? { role: 'close' } : { role: 'quit' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Help',
      submenu: [
        { label: `Tableforge ${app.getVersion()}`, enabled: false },
        ...(process.platform === 'darwin' ? [] : [{ label: 'Check for Updates…', click: checkForUpdatesFromMenu }]),
        { label: 'Release Notes', click: () => shell.openExternal(releasePageUrl(app.getVersion())) },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function boot() {
  createWindow();
  loadSplash();
  installMenu();

  try {
    const serverUrl = await startServer();
    serverOrigin = new URL(serverUrl).origin;
    await mainWindow.loadURL(serverUrl);
    // Never delays or blocks the launch: the check runs after the app is on screen.
    setTimeout(() => {
      updatesReady.then(() => updates?.checkOnLaunch()).catch(() => {});
    }, LAUNCH_CHECK_DELAY_MS);
  } catch (error) {
    console.error(error);
    await mainWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';" />
          <title>Tableforge failed to start</title>
          <style>
            body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #101418; color: #f5f7fb; font-family: system-ui, sans-serif; }
            main { width: min(560px, calc(100vw - 48px)); }
            pre { white-space: pre-wrap; color: #ffb4b4; }
          </style>
        </head>
        <body>
          <main>
            <h1>Tableforge failed to start</h1>
            <p>The local server did not become available.</p>
            <pre>${String(error.stack || error.message || error).replace(/[<>&]/g, (char) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[char])}</pre>
          </main>
        </body>
      </html>
    `)}`);
  }
}

app.whenReady().then(async () => {
  // macOS only: light or dark Dock icon matching the system appearance. A no-op elsewhere.
  createDockIconManager({
    platform: process.platform,
    dock: app.dock,
    theme: nativeTheme,
    nativeImage,
    assetsDir: path.join(__dirname, 'assets'),
    log: (message) => console.error(`[dock] ${message}`),
  }).start();
  registerUpdateIpc();
  // Updates are optional: setup runs beside the launch and a failure (or a slow
  // macOS signature probe) must never delay or stop the app from opening.
  updatesReady = setupUpdates().catch((error) => {
    console.error('[updater] setup failed', error);
  });
  await boot();
});

app.on('before-quit', () => {
  stopServer();
});

app.on('window-all-closed', () => {
  stopServer();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    boot();
  }
});
