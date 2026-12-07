import { useEffect, useState } from 'react';

// Track window.devicePixelRatio so pixel-budget choices (token thumbnails)
// follow browser zoom and moves between displays with different densities.
export function useDevicePixelRatio() {
  const [ratio, setRatio] = useState(() => (typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1));
  useEffect(() => {
    let query;
    let subscribed = null;
    const subscribe = (next) => {
      if (subscribed === next) return;
      query?.removeEventListener('change', update);
      subscribed = next;
      // A resolution query only fires when leaving its current value, so
      // re-arm it only when the ratio actually changes.
      query = window.matchMedia?.(`(resolution: ${next}dppx)`);
      query?.addEventListener('change', update);
    };
    const update = () => {
      const next = window.devicePixelRatio || 1;
      setRatio(next);
      subscribe(next);
    };
    update();
    // Browser zoom also resizes the layout viewport.
    window.addEventListener('resize', update);
    return () => {
      query?.removeEventListener('change', update);
      window.removeEventListener('resize', update);
    };
  }, []);
  return ratio;
}
