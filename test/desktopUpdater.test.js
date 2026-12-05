import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import {
  checkFromMenu,
  createUpdateController,
  detectUpdateSupport,
  isTrustedFrameUrl,
  parseFeedOverride,
  releasePageUrl,
} from '../desktop/updater.js';

class FakeUpdater extends EventEmitter {
  constructor() {
    super();
    this.calls = [];
    this.checkResult = { updateInfo: {} };
  }

  async checkForUpdates() {
    this.calls.push('check');
    this.emit('checking-for-update');
    return this.checkResult;
  }

  async downloadUpdate() {
    this.calls.push('download');
  }

  quitAndInstall(silent, forceRunAfter) {
    this.calls.push(`install:${silent}:${forceRunAfter}`);
  }
}

function setup({ mode = 'auto', reason = '', ...options } = {}) {
  const updater = new FakeUpdater();
  const opened = [];
  const controller = createUpdateController({
    updater,
    currentVersion: '1.12.0',
    support: { mode, reason },
    openExternal: (url) => opened.push(url),
    ...options,
  });
  const seen = [];
  controller.onState((state) => seen.push(state.status));
  return { updater, controller, opened, seen };
}

const info = { version: '1.12.1' };

test('detectUpdateSupport: packaged installs that can replace themselves update automatically', () => {
  assert.equal(detectUpdateSupport({ platform: 'win32', isPackaged: true }).mode, 'auto');
  assert.equal(detectUpdateSupport({ platform: 'linux', isPackaged: true, env: { APPIMAGE: '/x.AppImage' } }).mode, 'auto');
  assert.equal(detectUpdateSupport({ platform: 'darwin', isPackaged: true, macSigned: true }).mode, 'auto');
});

test('detectUpdateSupport: builds that cannot replace themselves fall back to the release page', () => {
  const mac = detectUpdateSupport({ platform: 'darwin', isPackaged: true, macSigned: false });
  assert.equal(mac.mode, 'manual');
  assert.match(mac.reason, /not code signed/);
  assert.equal(detectUpdateSupport({ platform: 'win32', isPackaged: true, env: { PORTABLE_EXECUTABLE_FILE: 'C:/t.exe' } }).mode, 'manual');
  assert.equal(detectUpdateSupport({ platform: 'linux', isPackaged: true, env: {} }).mode, 'manual');
});

test('detectUpdateSupport: development builds and the opt-out switch disable updates', () => {
  assert.equal(detectUpdateSupport({ platform: 'linux', isPackaged: false }).mode, 'disabled');
  assert.equal(detectUpdateSupport({ platform: 'win32', isPackaged: true, env: { TABLEFORGE_DISABLE_UPDATES: '1' } }).mode, 'disabled');
  const withFeed = detectUpdateSupport({ platform: 'linux', isPackaged: false, env: { APPIMAGE: '/x' }, feedOverride: 'http://127.0.0.1:1/' });
  assert.equal(withFeed.mode, 'auto');
});

test('parseFeedOverride only accepts loopback http feeds', () => {
  assert.equal(parseFeedOverride('http://127.0.0.1:8099'), 'http://127.0.0.1:8099/');
  assert.equal(parseFeedOverride('http://localhost:8099/feed'), 'http://localhost:8099/feed/');
  assert.equal(parseFeedOverride('http://127.0.0.1:8099/feed?x=1'), 'http://127.0.0.1:8099/feed/?x=1');
  assert.equal(parseFeedOverride('http://127.0.0.1:8099/feed/'), 'http://127.0.0.1:8099/feed/');
  assert.equal(parseFeedOverride('http://user:pw@127.0.0.1:8099/'), null);
  assert.equal(parseFeedOverride('http://user@127.0.0.1:8099/'), null);
  assert.equal(parseFeedOverride('https://example.com/feed'), null);
  assert.equal(parseFeedOverride('http://example.com/feed'), null);
  assert.equal(parseFeedOverride('file:///etc/passwd'), null);
  assert.equal(parseFeedOverride('not a url'), null);
  assert.equal(parseFeedOverride(''), null);
});

test('releasePageUrl uses plain version tags', () => {
  assert.equal(releasePageUrl('1.12.1'), 'https://github.com/8AE/tableforge/releases/tag/1.12.1');
  assert.equal(releasePageUrl(null), 'https://github.com/8AE/tableforge/releases/latest');
});

test('auto mode: launch check finds an update, downloads it, then waits for the user to restart', async () => {
  const { updater, controller, seen } = setup();
  const done = controller.checkOnLaunch();
  await done;
  updater.emit('update-available', info);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(updater.calls, ['check', 'download']);
  assert.equal(controller.getState().status, 'available');

  updater.emit('download-progress', { percent: 42.5, transferred: 42, total: 100, bytesPerSecond: 7 });
  assert.equal(controller.getState().status, 'downloading');
  assert.equal(controller.getState().percent, 42.5);

  updater.emit('update-downloaded', info);
  assert.equal(controller.getState().status, 'ready');
  assert.equal(controller.getState().version, '1.12.1');
  assert.equal(updater.autoInstallOnAppQuit, true);
  assert.equal(updater.autoDownload, false);
  // Nothing restarts without the user's click.
  assert.ok(!updater.calls.some((call) => call.startsWith('install')));
  assert.ok(!seen.includes('installing'));
});

test('install relaunches through quitAndInstall once the update is ready, and stops the server first', () => {
  const order = [];
  const { updater, controller } = setup({ beforeInstall: () => order.push('stop-server') });
  updater.quitAndInstall = (silent, forceRunAfter) => order.push(`install:${silent}:${forceRunAfter}`);
  assert.equal(controller.install(), false, 'cannot install before an update is downloaded');
  updater.emit('update-downloaded', info);
  assert.equal(controller.install(), true);
  assert.equal(controller.install(), false, 'second click is ignored');
  assert.deepEqual(order, ['stop-server', 'install:true:true']);
  assert.equal(controller.getState().status, 'installing');
});

test('install failure is reported with a release page link', () => {
  const { updater, controller, opened } = setup();
  updater.quitAndInstall = () => { throw new Error('disk is read-only'); };
  updater.emit('update-downloaded', info);
  assert.equal(controller.install(), false);
  const state = controller.getState();
  assert.equal(state.status, 'error');
  assert.match(state.message, /disk is read-only/);
  controller.openReleasePage();
  assert.deepEqual(opened, ['https://github.com/8AE/tableforge/releases/tag/1.12.1']);
});

test('launch check failures are silent (offline, rate limited)', async () => {
  const { updater, controller, seen } = setup();
  updater.checkForUpdates = async () => { throw new Error('net::ERR_INTERNET_DISCONNECTED'); };
  await controller.checkOnLaunch();
  assert.equal(controller.getState().status, 'idle');
  assert.ok(!seen.includes('error'));
});

test('a check the user asked for reports failure and an up-to-date result', async () => {
  const { updater, controller } = setup();
  updater.checkForUpdates = async () => { throw new Error('HttpError: 403 rate limit exceeded'); };
  await controller.checkNow();
  assert.equal(controller.getState().status, 'error');
  assert.match(controller.getState().message, /limiting requests/);

  updater.checkForUpdates = async () => {
    updater.emit('checking-for-update');
    updater.emit('update-not-available', { version: '1.12.0' });
    return {};
  };
  await controller.checkNow();
  assert.equal(controller.getState().status, 'up-to-date');
});

test('launch check that finds nothing stays invisible', async () => {
  const { updater, controller, seen } = setup();
  updater.checkForUpdates = async () => {
    updater.emit('checking-for-update');
    updater.emit('update-not-available', { version: '1.12.0' });
    return {};
  };
  await controller.checkOnLaunch();
  assert.deepEqual(seen, ['idle']);
});

test('a hung check times out instead of waiting forever', { timeout: 1000 }, async () => {
  const { updater, controller } = setup({ checkTimeoutMs: 20 });
  updater.checkForUpdates = () => new Promise(() => {});
  const keepAlive = setInterval(() => {}, 1000);
  try { await controller.checkNow(); } finally { clearInterval(keepAlive); }
  assert.equal(controller.getState().status, 'error');
  assert.match(controller.getState().message, /did not answer in time/);
});

test('concurrent checks share one request', async () => {
  const { updater, controller } = setup();
  await Promise.all([controller.checkOnLaunch(), controller.checkNow()]);
  assert.equal(updater.calls.filter((call) => call === 'check').length, 1);
});

test('download failure falls back to the release page', async () => {
  const { updater, controller } = setup();
  updater.downloadUpdate = async () => { throw new Error('sha512 checksum mismatch'); };
  updater.emit('update-available', info);
  await new Promise((resolve) => setImmediate(resolve));
  const state = controller.getState();
  assert.equal(state.status, 'error');
  assert.equal(state.version, '1.12.1');
  assert.equal(state.releaseUrl, 'https://github.com/8AE/tableforge/releases/tag/1.12.1');
  assert.match(state.message, /did not match its checksum/);
  assert.doesNotMatch(state.message, /sha512/);
});

test('macOS unsigned signature rejection during install falls back to the release page', () => {
  const { updater, controller } = setup();
  updater.emit('update-downloaded', info);
  updater.emit('error', new Error('Code signature at URL file:///Tableforge.app did not pass validation'));
  assert.equal(controller.getState().status, 'error');
  assert.match(controller.getState().message, /not code signed/);
});

test('manual mode reports the version but never downloads', async () => {
  const { updater, controller } = setup({ mode: 'manual', reason: 'This macOS build is not code signed.' });
  await controller.checkOnLaunch();
  updater.emit('update-available', info);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(controller.getState().status, 'available');
  assert.equal(controller.getState().mode, 'manual');
  assert.ok(!updater.calls.includes('download'));
  assert.equal(updater.autoInstallOnAppQuit, false);
});

test('disabled mode never touches the updater, and reports why when asked', async () => {
  const { updater, controller } = setup({ mode: 'disabled', reason: 'Development build: update checks are off.' });
  await controller.checkOnLaunch();
  assert.deepEqual(updater.calls, []);
  assert.equal(controller.getState().status, 'idle');
  await controller.checkNow();
  assert.equal(controller.getState().status, 'error');
  assert.deepEqual(updater.calls, []);
});

test('a finished download keeps its restart prompt when the user checks again', async () => {
  const { updater, controller } = setup();
  updater.emit('update-downloaded', info);
  controller.dismiss();
  assert.equal(controller.getState().dismissed, true);
  await controller.checkNow();
  assert.equal(controller.getState().status, 'ready');
  assert.equal(controller.getState().dismissed, false);
  assert.ok(!updater.calls.includes('check'));
});

test('a manual check during the launch check shows that check\'s result', async () => {
  const { updater, controller } = setup();
  let release;
  updater.checkForUpdates = () => new Promise((resolve) => {
    release = () => {
      updater.emit('update-not-available', { version: '1.12.0' });
      resolve({});
    };
  });
  const launch = controller.checkOnLaunch();
  assert.equal(controller.getState().status, 'idle');
  const manual = controller.checkNow();
  assert.equal(controller.getState().status, 'checking');
  await new Promise((resolve) => setImmediate(resolve));
  release();
  await Promise.all([launch, manual]);
  assert.equal(controller.getState().status, 'up-to-date');
});

test('an offline manual check explains the problem in plain words', async () => {
  const { updater, controller } = setup();
  updater.checkForUpdates = async () => { throw new Error('net::ERR_INTERNET_DISCONNECTED'); };
  await controller.checkNow();
  assert.match(controller.getState().message, /could not reach GitHub/);
});

test('isTrustedFrameUrl compares origins, not string prefixes', () => {
  const origin = 'http://127.0.0.1:3000';
  assert.equal(isTrustedFrameUrl('http://127.0.0.1:3000/', origin), true);
  assert.equal(isTrustedFrameUrl('http://127.0.0.1:3000/?view=player', origin), true);
  assert.equal(isTrustedFrameUrl('http://127.0.0.1:30001/', origin), false);
  assert.equal(isTrustedFrameUrl('http://127.0.0.1:3000.evil.example/', origin), false);
  assert.equal(isTrustedFrameUrl('http://127.0.0.1:3000@evil.example/', origin), false);
  assert.equal(isTrustedFrameUrl('https://127.0.0.1:3000/', origin), false);
  assert.equal(isTrustedFrameUrl('data:text/html,hi', origin), false);
  assert.equal(isTrustedFrameUrl('not a url', origin), false);
  assert.equal(isTrustedFrameUrl('', origin), false);
  assert.equal(isTrustedFrameUrl('http://127.0.0.1:3000/', undefined), false);
});

test('auto mode: a check while an update is available does not start a second download', async () => {
  const { updater, controller } = setup();
  updater.emit('update-available', info);
  await new Promise((resolve) => setImmediate(resolve));
  await controller.checkNow();
  await controller.checkOnLaunch();
  assert.deepEqual(updater.calls, ['download']);
  assert.equal(controller.getState().status, 'available');
});

test('manual mode: a re-check is allowed while an update is shown', async () => {
  const { updater, controller } = setup({ mode: 'manual', reason: 'not signed' });
  updater.emit('update-available', info);
  await controller.checkNow();
  assert.deepEqual(updater.calls, ['check']);
});

test('a manual re-check that fails after an update was found keeps the version and release link', async () => {
  const { updater, controller } = setup({ mode: 'manual', reason: 'not signed' });
  updater.emit('update-available', info);
  updater.checkForUpdates = async () => { throw new Error('net::ERR_INTERNET_DISCONNECTED'); };
  await controller.checkNow();
  const state = controller.getState();
  assert.equal(state.status, 'error');
  assert.equal(state.version, '1.12.1');
  assert.equal(state.releaseUrl, 'https://github.com/8AE/tableforge/releases/tag/1.12.1');
});

test('a download that never sends data ends in an error with the release page and is cancelled', async () => {
  let cancelled = false;
  const token = { cancel: () => { cancelled = true; } };
  const { updater, controller } = setup({ stallTimeoutMs: 30, createCancellationToken: () => token });
  let receivedToken;
  updater.downloadUpdate = async (given) => { receivedToken = given; return new Promise(() => {}); };
  updater.emit('update-available', info);
  await new Promise((resolve) => setTimeout(resolve, 80));
  const state = controller.getState();
  assert.equal(receivedToken, token);
  assert.equal(cancelled, true);
  assert.equal(state.status, 'error');
  assert.equal(state.version, '1.12.1');
  assert.match(state.message, /stalled/);
  assert.equal(state.releaseUrl, 'https://github.com/8AE/tableforge/releases/tag/1.12.1');
});

test('download progress keeps the stall watchdog quiet, and a finished download clears it', async () => {
  const { updater, controller } = setup({ stallTimeoutMs: 40 });
  updater.downloadUpdate = () => new Promise(() => {});
  updater.emit('update-available', info);
  for (let i = 0; i < 5; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 20));
    updater.emit('download-progress', { percent: i * 10, transferred: i, total: 100, bytesPerSecond: 1 });
  }
  assert.equal(controller.getState().status, 'downloading');
  updater.emit('update-downloaded', info);
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(controller.getState().status, 'ready');
});

test('a failed install runs the recovery hook so the app can bring its server back', () => {
  let recovered = 0;
  const { updater, controller } = setup({ onInstallFailed: () => { recovered += 1; } });
  updater.quitAndInstall = () => { throw new Error('installer could not start'); };
  updater.emit('update-downloaded', info);
  controller.install();
  assert.equal(recovered, 1);
  assert.equal(controller.getState().status, 'error');
});

test('an async error while installing also runs the recovery hook, once', () => {
  let recovered = 0;
  const { updater, controller } = setup({ onInstallFailed: () => { recovered += 1; } });
  updater.emit('update-downloaded', info);
  assert.equal(controller.install(), true);
  updater.emit('error', new Error('EACCES: permission denied'));
  assert.equal(recovered, 1);
  assert.equal(controller.getState().status, 'error');
  assert.equal(controller.getState().version, '1.12.1');
  // After a failed install the user can try again.
  updater.emit('update-downloaded', info);
  assert.equal(controller.install(), true);
});

test('a recovery hook that throws does not break the error state', () => {
  const { updater, controller } = setup({ onInstallFailed: () => { throw new Error('boom'); } });
  updater.quitAndInstall = () => { throw new Error('nope'); };
  updater.emit('update-downloaded', info);
  assert.equal(controller.install(), false);
  assert.equal(controller.getState().status, 'error');
});

test('Help > Check for Updates waits for setup before deciding updates are unavailable', async () => {
  const sent = [];
  let controller = null;
  let finishSetup;
  const ready = new Promise((resolve) => { finishSetup = resolve; });
  const running = checkFromMenu({ ready, getUpdates: () => controller, notify: (s) => sent.push(s), currentVersion: '1.12.1' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(sent.map((s) => s.status), ['checking'], 'shows a check under way, not "not available"');
  const { updater, controller: real } = setup();
  controller = real;
  finishSetup();
  await running;
  assert.deepEqual(updater.calls, ['check']);
  assert.ok(sent.every((s) => !/not available/.test(s.message || '')));
});

test('Help > Check for Updates reports "not available" only once setup has finished without a controller', async () => {
  const sent = [];
  await checkFromMenu({ ready: Promise.resolve(), getUpdates: () => null, notify: (s) => sent.push(s), currentVersion: '1.12.1' });
  assert.equal(sent.at(-1).status, 'error');
  assert.match(sent.at(-1).message, /not available in this build/);
  const failed = [];
  await checkFromMenu({ ready: Promise.reject(new Error('setup failed')), getUpdates: () => null, notify: (s) => failed.push(s), currentVersion: '1.12.1' });
  assert.match(failed.at(-1).message, /not available in this build/);
});

test('Help > Check for Updates with a ready controller goes straight to the check', async () => {
  const sent = [];
  const { updater, controller } = setup();
  await checkFromMenu({ ready: Promise.resolve(), getUpdates: () => controller, notify: (s) => sent.push(s), currentVersion: '1.12.0' });
  assert.deepEqual(updater.calls, ['check']);
  assert.ok(!sent.some((s) => /not available/.test(s.message || '')));
});
