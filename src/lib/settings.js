// Settings shared by every window of one Tableforge host (the DM screen and the
// table TV), saved by the server. The theme is not here: it is per device.
export const tvTextSizes = ['small', 'medium', 'large'];

export const defaultSettings = { tvTextSize: 'medium', startFullScreen: false };

// Applies only the fields of `patch` that hold a valid value; everything else stays as it was.
export function mergeSettings(current, patch) {
  const next = normalizeSettings(current);
  if (tvTextSizes.includes(patch?.tvTextSize)) next.tvTextSize = patch.tvTextSize;
  if (typeof patch?.startFullScreen === 'boolean') next.startFullScreen = patch.startFullScreen;
  return next;
}

export function normalizeSettings(value) {
  const source = value && typeof value === 'object' ? value : {};
  return {
    tvTextSize: tvTextSizes.includes(source.tvTextSize) ? source.tvTextSize : defaultSettings.tvTextSize,
    startFullScreen: typeof source.startFullScreen === 'boolean' ? source.startFullScreen : defaultSettings.startFullScreen,
  };
}
