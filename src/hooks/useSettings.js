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

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/settings', { signal: AbortSignal.timeout(5000) });
      if (!response.ok) return;
      // A save in flight owns the screen; its reply is newer than this read.
      const next = normalizeSettings(await response.json());
      if (!savingRef.current) setSettings((current) => keepIfSame(current, next));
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

  const update = useCallback(async (patch) => {
    setError('');
    setSettings((current) => mergeSettings(current, patch));
    savingRef.current += 1;
    try {
      const response = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) throw new Error('save failed');
      const saved = normalizeSettings(await response.json());
      setSettings((current) => keepIfSame(current, saved));
    } catch {
      setError('That setting could not be saved. Check the connection to this computer and try again.');
      savingRef.current -= 1;
      await load();
      return;
    }
    savingRef.current -= 1;
  }, [load]);

  return { settings, update, error };
}
