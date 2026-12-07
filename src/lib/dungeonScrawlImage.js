import { createImageCanvas, encodeCanvasImage } from './canvasImage.js';

// Persist a raster image in the campaign's existing asset store. The SVG is generated
// locally from validated geometry and embedded raster images; no remote loads.
export async function renderDungeonScrawlImage(map) {
  const svg = new DOMParser().parseFromString(map.svg, 'image/svg+xml');
  // Decoding the outer SVG can succeed even when a nested image is broken.
  // Check each asset first so an incomplete map cannot be silently saved.
  for (const source of new Set([...svg.querySelectorAll('image')].map((node) => node.getAttribute('href')))) {
    const embedded = new Image();
    embedded.src = source;
    try { await embedded.decode(); } catch { throw new Error('An embedded image could not be decoded. Replace it in Dungeon Scrawl and save the .ds file again.'); }
  }
  const url = URL.createObjectURL(new Blob([map.svg], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(64, Math.sqrt(16_000_000 / (map.columns * map.rows)));
    const context = createImageCanvas(map.columns * scale, map.rows * scale, 4096);
    context.drawImage(image, 0, 0, context.canvas.width, context.canvas.height);
    return await encodeCanvasImage(context, map.name.replace(/[^a-z0-9_-]/gi, '-').slice(0, 80) || 'Dungeon');
  } finally {
    URL.revokeObjectURL(url);
  }
}
