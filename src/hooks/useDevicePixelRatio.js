import { useEffect, useState } from 'react';

// Track window.devicePixelRatio so pixel-budget choices (token thumbnails)
// follow browser zoom and moves between displays with different densities.
export function useDevicePixelRatio() {
  const [ratio, setRatio] = useState(() => (typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1));
  useEffect(() => {
    let query;
    const update = () => {
      query?.removeEventListener('change', update);
      const next = window.devicePixelRatio || 1;
      setRatio(next);
      // A resolution query only fires when leaving its current value, so
      // re-arm it for the new ratio each time it changes.
      query = window.matchMedia?.(`(resolution: ${next}dppx)`);
      query?.addEventListener('change', update);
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
