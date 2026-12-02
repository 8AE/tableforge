// In-app updates for the desktop app.
//
// This file has no Electron imports so it can be unit tested with `node --test`.
// desktop/main.js hands it the real `electron-updater` autoUpdater and wires the
// state to the window through IPC (see desktop/preload.cjs).
//
// Policy:
//   - Check once shortly after the window opens. Never blocks launch; a failed
//     launch check (offline, rate limited, no feed) is silent.
//   - "auto" builds download in the background and offer "Restart to install".
//     The update also installs when the user quits (autoInstallOnAppQuit).
//     We never restart without the user's click: a game may be in progress.
//   - "manual" builds (unsigned macOS, Windows portable, Linux .deb, or any
//     build that cannot replace itself) only tell the user a version exists and
//     link to its release page.
//   - If an automatic download or install fails, fall back to the release page.

import { EventEmitter } from 'node:events';

export const REPO_URL = 'https://github.com/8AE/tableforge';
export const LAUNCH_CHECK_DELAY_MS = 4000;
export const CHECK_TIMEOUT_MS = 30000;
// A download that sends nothing for this long is treated as failed.
export const DOWNLOAD_STALL_TIMEOUT_MS = 60000;

export function releasePageUrl(version) {
  return version ? `${REPO_URL}/releases/tag/${encodeURIComponent(version)}` : `${REPO_URL}/releases/latest`;
}

// Only a loopback feed may be substituted, so the variable can drive local tests
// and the demo but cannot point a real install at a remote server. Credentials in
// the URL are rejected. Note that the feed file itself (latest*.yml) is read from
// that local server and can name artifact URLs of its own; the feed is local and
// controlled by whoever sets the variable.
export function parseFeedOverride(value) {
  if (!value) return null;
  try {
    const url = new URL(value);
    const loopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '[::1]';
    if (url.protocol !== 'http:' || !loopback) return null;
    if (url.username || url.password) return null;
    if (!url.pathname.endsWith('/')) url.pathname += '/';
    return url.toString();
  } catch {
    return null;
  }
}

// True when a frame URL belongs to exactly the given origin (not just a string prefix).
export function isTrustedFrameUrl(frameUrl, origin) {
  if (!origin || !frameUrl) return false;
  try {
    return new URL(frameUrl).origin === origin;
  } catch {
    return false;
  }
}

// Decides whether this install can update itself.
// macSigned is only read on macOS: Squirrel.Mac refuses unsigned or ad-hoc builds.
export function detectUpdateSupport({ platform, env = {}, isPackaged, macSigned = false, feedOverride = null }) {
  if (env.TABLEFORGE_DISABLE_UPDATES === '1') {
    return { mode: 'disabled', reason: 'Updates are turned off by TABLEFORGE_DISABLE_UPDATES.' };
  }
  if (!isPackaged && !feedOverride) {
    return { mode: 'disabled', reason: 'Development build: update checks are off.' };
  }
  if (platform === 'win32' && env.PORTABLE_EXECUTABLE_FILE) {
    return { mode: 'manual', reason: 'The portable Windows build cannot replace itself.' };
  }
  if (platform === 'linux' && !env.APPIMAGE) {
    return { mode: 'manual', reason: 'Only the AppImage build can replace itself.' };
  }
  if (platform === 'darwin' && !macSigned) {
    return { mode: 'manual', reason: 'This macOS build is not code signed, and macOS only installs updates for signed apps.' };
  }
  return { mode: 'auto', reason: '' };
}

// Short, readable text for the update card. The raw error goes to the log.
export function describeError(error) {
  const text = String(error?.message || error || '').split('\n')[0].trim();
  if (/checksum|sha512|digest/i.test(text)) return 'The download did not match its checksum, so it was discarded.';
  if (/signature|code sign/i.test(text)) return 'macOS rejected it because this build is not code signed.';
  if (/rate limit|\b403\b|\b429\b/i.test(text)) return 'GitHub is limiting requests right now. Try again later.';
  if (/net::|ENOTFOUND|ECONN|ETIMEDOUT|EAI_AGAIN|disconnected|offline/i.test(text)) return 'Tableforge could not reach GitHub. Check your internet connection.';
  if (/timed out/i.test(text)) return 'GitHub did not answer in time.';
  return text.length > 140 ? `${text.slice(0, 137)}...` : text;
}

export function rawError(error) {
  return String(error?.message || error || '').split('\n')[0].trim();
}

const withTimeout = (promise, ms) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('Timed out checking for updates.')), ms);
  timer.unref?.();
  promise.then(
    (value) => { clearTimeout(timer); resolve(value); },
    (error) => { clearTimeout(timer); reject(error); },
  );
});

export function createUpdateController({
  updater,
  currentVersion,
  support,
  openExternal = () => {},
  beforeInstall = () => {},
  onInstallFailed = () => {},
  createCancellationToken = () => null,
  log = () => {},
  checkTimeoutMs = CHECK_TIMEOUT_MS,
  stallTimeoutMs = DOWNLOAD_STALL_TIMEOUT_MS,
}) {
  const events = new EventEmitter();
  let checking = null;
  let userInitiated = false;
  let installing = false;
  let stallTimer = null;
  let cancelToken = null;
  let state = baseState('idle');

  function baseState(status, extra = {}) {
    return {
      status,
      currentVersion,
      mode: support.mode,
      version: null,
      percent: 0,
      transferred: 0,
      total: 0,
      bytesPerSecond: 0,
      message: '',
      releaseUrl: releasePageUrl(null),
      dismissed: false,
      userInitiated,
      ...extra,
    };
  }

  function setState(status, extra = {}) {
    state = baseState(status, extra);
    events.emit('state', state);
  }

  function patch(extra) {
    state = { ...state, ...extra };
    events.emit('state', state);
  }

  function clearStallTimer() {
    if (stallTimer) clearTimeout(stallTimer);
    stallTimer = null;
  }

  // Restarted on every progress event. If nothing arrives for stallTimeoutMs the
  // download is cancelled and the user gets the release page instead of a
  // card that says "Starting the download" forever.
  function armStallTimer() {
    clearStallTimer();
    stallTimer = setTimeout(() => {
      stallTimer = null;
      if (state.status !== 'available' && state.status !== 'downloading') return;
      log('update download stalled');
      try {
        cancelToken?.cancel();
      } catch {
        // ignore: the token may already be finished
      }
      setState('error', {
        version: state.version,
        releaseUrl: releasePageUrl(state.version),
        message: "Tableforge couldn't download the update. The download stalled.",
      });
    }, stallTimeoutMs);
    stallTimer.unref?.();
  }

  function failInstall(error, message) {
    installing = false;
    log(`install failed: ${rawError(error)}`);
    setState('error', {
      version: state.version,
      releaseUrl: releasePageUrl(state.version),
      message: `${message} ${describeError(error)}`,
    });
    try {
      onInstallFailed();
    } catch (hookError) {
      log(`install recovery failed: ${rawError(hookError)}`);
    }
  }

  // Launch checks stay silent when nothing is wrong or the network is down.
  // A check the user asked for always reports its outcome, and keeps the version
  // and release link if an update had already been found.
  function reportCheckFailure(error) {
    log(`update check failed: ${rawError(error)}`);
    if (userInitiated) {
      const version = state.version;
      setState('error', {
        version,
        releaseUrl: releasePageUrl(version),
        message: `Couldn't check for updates. ${describeError(error)}`,
      });
    } else if (state.status === 'checking') {
      setState('idle');
    }
  }

  if (support.mode !== 'disabled') {
    updater.autoDownload = false;
    updater.autoInstallOnAppQuit = support.mode === 'auto';
    updater.allowDowngrade = false;

    updater.on('checking-for-update', () => {
      if (userInitiated) setState('checking');
    });

    updater.on('update-available', (info) => {
      const version = info?.version ?? null;
      setState('available', {
        version,
        releaseUrl: releasePageUrl(version),
        message: support.mode === 'manual' ? support.reason : '',
      });
      if (support.mode === 'auto') {
        startDownload();
      }
    });

    updater.on('update-not-available', () => {
      if (userInitiated) setState('up-to-date');
      else setState('idle');
    });

    updater.on('download-progress', (progress) => {
      armStallTimer();
      patch({
        status: 'downloading',
        percent: Math.max(0, Math.min(100, Number(progress?.percent) || 0)),
        transferred: Number(progress?.transferred) || 0,
        total: Number(progress?.total) || 0,
        bytesPerSecond: Number(progress?.bytesPerSecond) || 0,
      });
    });

    updater.on('update-downloaded', (info) => {
      clearStallTimer();
      setState('ready', {
        version: info?.version ?? state.version,
        percent: 100,
        releaseUrl: releasePageUrl(info?.version ?? state.version),
      });
    });

    // electron-updater emits 'error' for failures during check, download and
    // install. Checks are also reported through their rejected promise, so only
    // download and install failures are handled here.
    updater.on('error', (error) => {
      log(`updater error: ${rawError(error)}`);
      clearStallTimer();
      if (installing) {
        failInstall(error, "Tableforge couldn't install the update by itself.");
      } else if (state.status === 'downloading' || state.status === 'available' || state.status === 'ready') {
        setState('error', {
          version: state.version,
          releaseUrl: releasePageUrl(state.version),
          message: `Tableforge couldn't install the update by itself. ${describeError(error)}`,
        });
      }
    });
  }

  function startDownload() {
    cancelToken = createCancellationToken();
    armStallTimer();
    Promise.resolve()
      .then(() => (cancelToken ? updater.downloadUpdate(cancelToken) : updater.downloadUpdate()))
      .catch((error) => {
        clearStallTimer();
        log(`update download failed: ${rawError(error)}`);
        if (state.status === 'available' || state.status === 'downloading') {
          setState('error', {
            version: state.version,
            releaseUrl: releasePageUrl(state.version),
            message: `Tableforge couldn't download the update. ${describeError(error)}`,
          });
        }
      });
  }

  function check({ manual }) {
    if (support.mode === 'disabled') {
      if (manual) setState('error', { message: support.reason });
      return Promise.resolve(state);
    }
    if (checking) {
      // The user asked while the launch check was still running: report its result too.
      if (manual && !userInitiated) {
        userInitiated = true;
        if (state.status === 'idle') setState('checking');
      }
      return checking;
    }
    // A download in progress or finished keeps its card. In auto mode an update
    // that was just found is also on its way to downloading: a second check
    // would start a second download.
    if (state.status === 'ready' || state.status === 'downloading' || (support.mode === 'auto' && state.status === 'available')) {
      if (manual) patch({ dismissed: false });
      return Promise.resolve(state);
    }
    userInitiated = manual;
    checking = withTimeout(Promise.resolve().then(() => updater.checkForUpdates()), checkTimeoutMs)
      .then((result) => {
        // No app-update.yml (for example an unpackaged run): nothing to report.
        if (result == null && state.status === 'checking') setState('idle');
        return state;
      })
      .catch((error) => {
        reportCheckFailure(error);
        return state;
      })
      .finally(() => {
        checking = null;
        userInitiated = false;
      });
    return checking;
  }

  return {
    mode: support.mode,
    getState: () => state,
    onState(listener) {
      events.on('state', listener);
      return () => events.off('state', listener);
    },
    checkOnLaunch: () => check({ manual: false }),
    checkNow: () => check({ manual: true }),
    dismiss() {
      if (state.status === 'up-to-date' || (state.status === 'error' && !state.version)) {
        setState('idle');
      } else {
        patch({ dismissed: true });
      }
    },
    openReleasePage() {
      openExternal(state.releaseUrl);
    },
    install() {
      if (state.status !== 'ready' || installing) return false;
      installing = true;
      patch({ status: 'installing' });
      try {
        beforeInstall();
        // Silent: no installer wizard on Windows, matching install-on-quit.
        // forceRunAfter=true relaunches the app when the install is done.
        updater.quitAndInstall(true, true);
      } catch (error) {
        failInstall(error, "Tableforge couldn't restart to install the update.");
        return false;
      }
      return true;
    },
  };
}

// Help > Check for Updates. Waits for updater setup to finish first, so the user
// never sees "not available" while setup is merely still running (the macOS
// signature probe can take a few seconds). `getUpdates` is read after the wait.
export async function checkFromMenu({ ready, getUpdates, notify, currentVersion, log = () => {} }) {
  const pending = Promise.resolve(ready).then(() => true, () => false);
  const settled = await Promise.race([pending, Promise.resolve(false).then(() => null)]);
  if (settled === null) {
    // Setup is still running: show that a check is under way.
    notify({ status: 'checking', mode: 'auto', version: null, currentVersion, message: '', dismissed: false });
    await pending;
  }
  const updates = getUpdates();
  if (!updates) {
    notify({
      status: 'error',
      mode: 'disabled',
      version: null,
      currentVersion,
      message: 'Updates are not available in this build.',
      dismissed: false,
    });
    return null;
  }
  notify({ ...updates.getState(), dismissed: false });
  try {
    return await updates.checkNow();
  } catch (error) {
    log(`manual check failed: ${rawError(error)}`);
    return null;
  }
}
