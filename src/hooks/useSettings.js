import { useCallback, useEffect, useRef, useState } from 'react';
import { defaultSettings, mergeSettings, normalizeSettings } from '../lib/settings';

const POLL_MS = 5000;

// An idle poll that finds nothing new must not re-render the table display.
const keepIfSame = (current, next) => (Object.keys(next).every((key) => current[key] === next[key]) ? current : next);

// The host's shared settings (TV text size, start in full screen). The table TV polls
// so a change made on the DM screen shows up there without a reload.
export function useSettings({ poll = false } = {}) {
  const [settings, setSettings] = useState(defaultSettings);
  const [error, setError] = useState('');
  const savingRef = useRef(0);
  const revisionRef = useRef(0);
  const saveQueue = useRef(Promise.resolve());
  const confirmedSettings = useRef(defaultSettings);

  const load = useCallback(async () => {
    if (savingRef.current) return;
    const revision = ++revisionRef.current;
    try {
      const response = await fetch('/api/settings', { signal: AbortSignal.timeout(5000) });
      if (!response.ok) return;
      const next = normalizeSettings(await response.json());
      // Ignore reads superseded by a save or a newer read.
      if (revision === revisionRef.current) {
        confirmedSettings.current = next;
        setSettings((current) => keepIfSame(current, next));
      }
    } catch {
      // The next poll tries again.
    }
  }, []);

  useEffect(() => {
    load();
    if (!poll) return undefined;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') load();
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [load, poll]);

  const update = useCallback((patch) => {
    setError('');
    setSettings((current) => mergeSettings(current, patch));
    revisionRef.current += 1;
    savingRef.current += 1;
    saveQueue.current = saveQueue.current.then(async () => {
      let failed = false;
      try {
        const response = await fetch('/api/settings', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
          signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) throw new Error('save failed');
        confirmedSettings.current = normalizeSettings(await response.json());
      } catch {
        failed = true;
        setError('That setting could not be saved. Check the connection to this computer and try again.');
      } finally {
        savingRef.current -= 1;
        if (!savingRef.current) {
          const confirmed = confirmedSettings.current;
          setSettings((current) => keepIfSame(current, confirmed));
          if (failed) load();
        }
      }
    });
    return saveQueue.current;
  }, [load]);

  return { settings, update, error };
}
