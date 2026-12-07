import { createImageCanvas, encodeCanvasImage, pngHasAlpha } from './canvasImage.js';

export async function renderInkarnateImage(map) {
  const image = new Image();
  image.src = map.image;
  try { await image.decode(); } catch { throw new Error('The embedded Inkarnate image could not be decoded. Save a new offline backup.'); }
  if (image.naturalWidth !== map.imageWidth || image.naturalHeight !== map.imageHeight) throw new Error('The embedded image does not match its saved dimensions.');
  const rect = map.imageRect;
  const scale = map.imageWidth / rect.width;
  const decoded = atob(map.image.slice('data:image/png;base64,'.length));
  const bytes = new Uint8Array(decoded.length);
  for (let i = 0; i < decoded.length; i += 1) bytes[i] = decoded.charCodeAt(i);
  const alpha = pngHasAlpha(bytes);
  const name = map.name.replace(/[^a-z0-9_-]/gi, '-').slice(0, 80) || 'Inkarnate';
  const fillsBoard = rect.x === 0 && rect.y === 0
    && Math.abs(rect.width - map.columns) < 1e-8 && Math.abs(rect.height - map.rows) < 1e-8;
  if (alpha && fillsBoard && Math.max(image.naturalWidth, image.naturalHeight) <= 8192
    && image.naturalWidth * image.naturalHeight <= 16_000_000 && bytes.length <= 25 * 1024 * 1024) {
    return new File([bytes], `${name}.png`, { type: 'image/png' });
  }
  const context = createImageCanvas(map.columns * scale, map.rows * scale);
  const xScale = context.canvas.width / map.columns;
  const yScale = context.canvas.height / map.rows;
  context.drawImage(image, rect.x * xScale, rect.y * yScale, rect.width * xScale, rect.height * yScale);
  const sameSize = fillsBoard && context.canvas.width === image.naturalWidth && context.canvas.height === image.naturalHeight;
  const original = sameSize ? new File([bytes], `${name}.png`, { type: 'image/png' }) : null;
  const file = await encodeCanvasImage(context, name, { lossy: false, alpha: alpha || !fillsBoard }, original);
  if (file.size > 25 * 1024 * 1024) throw new Error('The prepared map exceeds 25 MB. Save a smaller offline backup in Inkarnate.');
  return file;
}
