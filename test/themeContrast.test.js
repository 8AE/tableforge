import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const tokens = JSON.parse(readFileSync(new URL('../src/theme/tokens.json', import.meta.url), 'utf8'));

// All pairs from contrast.md. Translucent badge and feedback fills use the
// surface behind them in the reference, with the players tag on the page.
const pairs = [
  // Theme, foreground, background, target, published ratio, allowed below, backdrop
  ['light', 'ink', 'bg', 4.5, 19.44],
  ['light', 'ink', 'side', 4.5, 18.46],
  ['light', 'ink', 'selected', 4.5, 16.45],
  ['light', 'ink2', 'bg', 4.5, 6.58],
  ['light', 'ink2', 'surface', 4.5, 6.58],
  ['light', 'ink3', 'bg', 4.5, 4.99],
  ['light', 'ink3', 'side', 4.5, 4.74],
  ['light', 'ink3', 'surface', 4.5, 4.99],
  ['light', 'ink3', 'sunken', 4.5, 4.54],
  ['light', 'ink3-fill', 'hover', 4.5, 5.16],
  ['light', 'ink3-fill', 'selected', 4.5, 4.98],
  ['light', 'ink4', 'bg', 4.5, 3.22, true],
  ['light', 'players', 'side', 4.5, 5.70],
  ['light', 'players', 'selected', 4.5, 5.08],
  ['light', 'players-tag-ink', 'players-tag-bg', 6.0, 6.65],
  ['light', 'onprimary', 'primary', 4.5, 19.44],
  ['light', 'onprimary', 'primary-hover', 4.5, 14.16],
  ['light', 'onprimary', 'primary-pressed', 4.5, 8.86],
  ['light', 'onprimary-disabled', 'primary-disabled', 4.5, 2.28, true],
  ['light', 'layer-player', 'layer-player-soft', 4.5, 4.56],
  ['light', 'layer-dm', 'layer-dm-soft', 4.5, 4.98],
  ['light', 'success', 'accent-soft', 4.5, 5.38],
  ['light', 'warning', 'warning-soft', 4.5, 4.76],
  ['light', 'danger', 'danger-soft', 4.5, 4.92],
  ['light', 'danger', 'surface', 4.5, 5.62],
  ['light', 'focus', 'surface', 3.0, 5.17],
  ['light', 'border-control', 'surface', 3.0, 3.45],
  ['light', 'border-control', 'bg', 3.0, 3.45],
  ['light', 'ink', 'tint', 4.5, 16.45],
  ['light', 'light-ring', 'floor', 3.0, 4.04],
  ['light', 'vision', 'surface', 4.5, 5.36],
  ['light', 'door', 'surface', 3.0, 5.87],
  ['dark', 'ink', 'bg', 4.5, 13.63],
  ['dark', 'ink', 'side', 4.5, 15.18],
  ['dark', 'ink', 'selected', 4.5, 9.63],
  ['dark', 'ink2', 'bg', 4.5, 7.77],
  ['dark', 'ink2', 'surface', 4.5, 6.46],
  ['dark', 'ink3', 'bg', 4.5, 5.88],
  ['dark', 'ink3', 'side', 4.5, 6.54],
  ['dark', 'ink3', 'surface', 4.5, 4.89],
  ['dark', 'ink3', 'sunken', 4.5, 5.52],
  ['dark', 'ink3-fill', 'hover', 4.5, 5.12],
  ['dark', 'ink3-fill', 'selected', 4.5, 4.97],
  ['dark', 'ink4', 'bg', 4.5, 5.00],
  ['dark', 'players', 'side', 4.5, 9.33],
  ['dark', 'players', 'selected', 4.5, 5.92],
  ['dark', 'players-tag-ink', 'players-tag-bg', 6.0, 7.26],
  ['dark', 'onprimary', 'primary', 4.5, 19.44],
  ['dark', 'onprimary', 'primary-hover', 4.5, 15.43],
  ['dark', 'onprimary', 'primary-pressed', 4.5, 10.91],
  ['dark', 'onprimary-disabled', 'primary-disabled', 4.5, 3.54, true],
  ['dark', 'layer-player', 'layer-player-soft', 4.5, 4.75, false, 'surface'],
  ['dark', 'layer-dm', 'layer-dm-soft', 4.5, 4.85, false, 'surface'],
  ['dark', 'success', 'accent-soft', 4.5, 5.28, false, 'surface'],
  ['dark', 'warning', 'warning-soft', 4.5, 5.85, false, 'surface'],
  ['dark', 'danger', 'danger-soft', 4.5, 4.72, false, 'surface'],
  ['dark', 'danger', 'surface', 4.5, 5.80],
  ['dark', 'focus', 'surface', 3.0, 5.27],
  ['dark', 'border-control', 'surface', 3.0, 3.63],
  ['dark', 'border-control', 'bg', 3.0, 4.36],
  ['dark', 'ink', 'tint', 4.5, 9.63],
  ['dark', 'light-ring', 'floor', 3.0, 7.26],
  ['dark', 'vision', 'surface', 4.5, 7.41],
  ['dark', 'door', 'surface', 3.0, 5.89],
  // Token labels. Use the light palette for the fixed swatches shared with it.
  ['light', 'onprimary', '#2E7D46', 4.5, 5.07], // Goblin
  ['light', 'onprimary', '#B45A3C', 4.5, 4.70], // Cave Guard
  ['light', 'onprimary', '#62677A', 4.5, 5.61], // Wolf
  ['light', 'onprimary', 'layer-player', 4.5, 5.17], // Kara
  ['light', 'onprimary', 'layer-dm', 4.5, 5.70], // Ogre
  ['light', '#1F1A10', '#F2C14E', 4.5, 10.31], // Brom
];

function parseColor(value) {
  if (value.startsWith('#')) {
    return { rgb: value.slice(1).match(/../g).map((channel) => Number.parseInt(channel, 16)), alpha: 1 };
  }

  const [, red, green, blue, alpha] = /^rgba\(([^,]+),([^,]+),([^,]+),([^)]+)\)$/.exec(value);
  return { rgb: [Number(red), Number(green), Number(blue)], alpha: Number(alpha) };
}

function composite({ rgb, alpha }, backdrop) {
  return rgb.map((channel, index) => channel * alpha + backdrop[index] * (1 - alpha));
}

function luminance(rgb) {
  const [red, green, blue] = rgb.map((channel) => {
    const srgb = channel / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

for (const [theme, fg, bg, target, published, allowedBelow = false, backdrop = 'bg'] of pairs) {
  test(`${theme}: ${fg} on ${bg}`, () => {
    const palette = { ...tokens.shared, ...tokens[theme] };
    const base = composite(parseColor(palette[backdrop]), parseColor(palette.bg).rgb);
    const background = composite(parseColor(palette[bg] ?? bg), base);
    const foreground = composite(parseColor(palette[fg] ?? fg), background);
    const levels = [luminance(foreground), luminance(background)];
    const ratio = (Math.max(...levels) + 0.05) / (Math.min(...levels) + 0.05);

    if (!allowedBelow) assert.ok(ratio >= target, `${ratio} is below ${target}`);
    assert.ok(Math.abs(ratio - published) <= 0.02, `${ratio} differs from published ratio ${published}`);
  });
}
