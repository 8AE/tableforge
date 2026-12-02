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

export function releasePageUrl(version) {
  return version ? `${REPO_URL}/releases/tag/${encodeURIComponent(version)}` : `${REPO_URL}/releases/latest`;
}

// Only a loopback feed may be substituted, so the variable can drive local tests
// and the demo but cannot point a real install at a remote server.
export function parseFeedOverride(value) {
  if (!value) return null;
  try {
    const url = new URL(value);
    const loopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '[::1]';
    if (url.protocol !== 'http:' || !loopback) return null;
    return url.toString().replace(/\/?$/, '/');
  } catch {
    return null;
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
  log = () => {},
  checkTimeoutMs = CHECK_TIMEOUT_MS,
}) {
  const events = new EventEmitter();
  let checking = null;
  let userInitiated = false;
  let installing = false;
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

  // Launch checks stay silent when nothing is wrong or the network is down.
  // A check the user asked for always reports its outcome.
  function reportCheckFailure(error) {
    log(`update check failed: ${rawError(error)}`);
    if (userInitiated) {
      setState('error', {
        message: `Couldn't check for updates. ${describeError(error)}`,
        releaseUrl: releasePageUrl(null),
      });
    } else {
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
      patch({
        status: 'downloading',
        percent: Math.max(0, Math.min(100, Number(progress?.percent) || 0)),
        transferred: Number(progress?.transferred) || 0,
        total: Number(progress?.total) || 0,
        bytesPerSecond: Number(progress?.bytesPerSecond) || 0,
      });
    });

    updater.on('update-downloaded', (info) => {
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
      if (state.status === 'downloading' || state.status === 'available' || state.status === 'ready' || installing) {
        installing = false;
        setState('error', {
          version: state.version,
          releaseUrl: releasePageUrl(state.version),
          message: `Tableforge couldn't install the update by itself. ${describeError(error)}`,
        });
      }
    });
  }

  function startDownload() {
    Promise.resolve()
      .then(() => updater.downloadUpdate())
      .catch((error) => {
        log(`update download failed: ${rawError(error)}`);
        if (state.status !== 'error') {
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
    // A finished download keeps its "Restart to install" prompt.
    if (state.status === 'ready' || state.status === 'downloading') {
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
        // isSilent=false shows the installer UI on Windows; forceRunAfter=true relaunches.
        updater.quitAndInstall(false, true);
      } catch (error) {
        installing = false;
        log(`quitAndInstall failed: ${rawError(error)}`);
        setState('error', {
          version: state.version,
          releaseUrl: releasePageUrl(state.version),
          message: `Tableforge couldn't restart to install the update. ${describeError(error)}`,
        });
        return false;
      }
      return true;
    },
  };
}
