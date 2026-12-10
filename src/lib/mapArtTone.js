const linearChannel = Array.from({ length: 256 }, (_, value) => {
  const channel = value / 255;
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
});

export function medianMapArtTone(rgba) {
  const luminances = [];
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (!rgba[i + 3]) continue;
    luminances.push(0.2126 * linearChannel[rgba[i]] + 0.7152 * linearChannel[rgba[i + 1]] + 0.0722 * linearChannel[rgba[i + 2]]);
  }
  if (!luminances.length) return null;
  luminances.sort((a, b) => a - b);
  const mid = Math.floor(luminances.length / 2);
  const median = luminances.length % 2 ? luminances[mid] : (luminances[mid - 1] + luminances[mid]) / 2;
  return median < 0.45 ? 'dark' : 'light';
}

const artTones = new Map();

export function mapArtToneForSource(src) {
  if (!artTones.has(src)) {
    const tone = (async () => {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.src = src;
      await image.decode();
      await new Promise((resolve) => {
        if (typeof requestIdleCallback === 'function') requestIdleCallback(resolve, { timeout: 500 });
        else setTimeout(resolve, 0);
      });
      const canvas = document.createElement('canvas');
      canvas.width = 32;
      canvas.height = 32;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0, 32, 32);
      return medianMapArtTone(ctx.getImageData(0, 0, 32, 32).data);
    })().catch(() => null);
    artTones.set(src, tone);
  }
  return artTones.get(src);
}
