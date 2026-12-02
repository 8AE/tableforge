import { useCallback, useEffect, useState } from 'react';

// Bridge to the Electron updater (desktop/preload.cjs). In a browser, or in a
// desktop build with updates disabled, `supported` is false and nothing renders.
export function useDesktopUpdates() {
  const bridge = typeof window !== 'undefined' ? window.tableforgeDesktop?.updates : undefined;
  const [state, setState] = useState(null);

  useEffect(() => {
    if (!bridge) return undefined;
    let active = true;
    bridge.getState().then((initial) => {
      if (active && initial) setState(initial);
    }).catch(() => {});
    const stop = bridge.onState((next) => {
      if (active) setState(next);
    });
    return () => {
      active = false;
      stop();
    };
  }, [bridge]);

  const supported = Boolean(bridge) && Boolean(state) && state.mode !== 'disabled';

  return {
    supported,
    state,
    check: useCallback(() => bridge?.check(), [bridge]),
    install: useCallback(() => bridge?.install(), [bridge]),
    dismiss: useCallback(() => bridge?.dismiss(), [bridge]),
    openReleasePage: useCallback(() => bridge?.openReleasePage(), [bridge]),
  };
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
