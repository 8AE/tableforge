/* global window */
export async function installFakeUpdates(page, initial = {}) {
  await page.addInitScript((initial) => {
    const defaults = {
      status: 'idle',
      mode: 'auto',
      version: null,
      currentVersion: '1.0.0',
      percent: 0,
      transferred: 0,
      total: 0,
      bytesPerSecond: 0,
      message: '',
      dismissed: false,
    };
    let state = { ...defaults, ...initial };
    const listeners = new Set();
    window.__updateCalls = [];
    window.__setUpdate = (next) => {
      state = { ...defaults, mode: state.mode, ...next };
      for (const listener of listeners) listener(state);
    };
    window.tableforgeDesktop = {
      updates: {
        getState: async () => state,
        onState(listener) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        check() {
          window.__updateCalls.push('check');
          window.__setUpdate({ status: 'checking' });
        },
        install() {
          window.__updateCalls.push('install');
          window.__setUpdate({ status: 'installing', version: state.version });
        },
        dismiss() {
          window.__updateCalls.push('dismiss');
          window.__setUpdate({ status: 'idle', dismissed: true });
        },
        openReleasePage() {
          window.__updateCalls.push('openReleasePage');
        },
      },
    };
  }, initial);
}

export function pushUpdate(page, state) {
  return page.evaluate((next) => window.__setUpdate(next), state);
}
