import { createImageCanvas, encodeCanvasImage } from './canvasImage.js';

export async function renderInkarnateImage(map) {
  const image = new Image();
  image.src = map.image;
  try { await image.decode(); } catch { throw new Error('The embedded Inkarnate image could not be decoded. Save a new offline backup.'); }
  if (image.naturalWidth !== map.imageWidth || image.naturalHeight !== map.imageHeight) throw new Error('The embedded image does not match its saved dimensions.');
  const rect = map.imageRect;
  const scale = Math.min(map.imageWidth / rect.width, Math.sqrt(16_000_000 / (map.columns * map.rows)));
  const context = createImageCanvas(map.columns * scale, map.rows * scale, 4096);
  const xScale = context.canvas.width / map.columns;
  const yScale = context.canvas.height / map.rows;
  context.drawImage(image, rect.x * xScale, rect.y * yScale, rect.width * xScale, rect.height * yScale);
  const file = await encodeCanvasImage(context, map.name.replace(/[^a-z0-9_-]/gi, '-').slice(0, 80) || 'Inkarnate');
  if (file.size > 25 * 1024 * 1024) throw new Error('The prepared map exceeds 25 MB. Save a smaller offline backup in Inkarnate.');
  return file;
}
