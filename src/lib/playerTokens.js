export function tokenInitials(label = '') {
  const [first = '', second] = String(label).trim().split(/\s+/);
  const letters = Array.from(first);
  if (second) return (letters[0] + Array.from(second)[0]).toUpperCase();
  return letters.slice(0, 2).join('');
}

export function tokenInitialsTone(color) {
  // Token color pickers store opaque sRGB hex. Use the dark tone for invalid colors.
  const hex = typeof color === 'string' && color.trim().match(/^#([\da-f]{3}|[\da-f]{6})$/i)?.[1];
  if (!hex) return 'dark';

  const pairs = hex.length === 3 ? Array.from(hex, (digit) => digit + digit) : hex.match(/../g);
  const [r, g, b] = pairs.map((pair) => {
    const channel = parseInt(pair, 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const whiteContrast = 1.05 / (luminance + 0.05);
  const blackContrast = (luminance + 0.05) / 0.05;
  return whiteContrast > blackContrast ? 'light' : 'dark';
}
