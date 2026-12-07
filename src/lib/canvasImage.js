import { fitImageSize } from './imageSize.js';

export function createImageCanvas(width, height, maxEdge) {
  const size = fitImageSize(width, height, maxEdge);
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser could not render the image.');
  return context;
}

function hasTransparentPixels(context) {
  const { width, height } = context.canvas;
  // Keep readback buffers small and inspect every pixel, including isolated holes.
  for (let y = 0; y < height; y += 64) {
    const { data } = context.getImageData(0, y, width, Math.min(64, height - y));
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] !== 255) return true;
    }
  }
  return false;
}

export function pngHasAlpha(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes[25] === 4 || bytes[25] === 6) return true;
  for (let offset = 8; offset + 8 <= bytes.length;) {
    const type = view.getUint32(offset + 4);
    if (type === 0x74524e53) return true; // tRNS
    if (type === 0x49444154) return false; // IDAT
    offset += 12 + view.getUint32(offset);
  }
  return true;
}

function webpFormat(buffer) {
  const view = new DataView(buffer);
  let alpha = false;
  for (let offset = 12; offset + 8 < view.byteLength;) {
    const type = view.getUint32(offset);
    if (type === 0x56503858) alpha = Boolean(view.getUint8(offset + 8) & 0x10); // VP8X
    if (type === 0x56503820) return { lossy: true, alpha }; // VP8
    if (type === 0x5650384c && offset + 12 < view.byteLength) { // VP8L
      return { lossless: true, lossy: false, alpha: alpha || Boolean(view.getUint8(offset + 12) & 0x10) };
    }
    const size = view.getUint32(offset + 4, true);
    offset += 8 + size + (size % 2);
  }
  return { lossy: false, alpha: true };
}

// Encode once per format choice. Opaque lossless images try WebP at quality 1
// (lossless in Chromium); browsers without a WebP encoder hand back PNG from
// the same toBlob call. Only a browser that answers with lossy WebP pays for a
// second (PNG) encode, so the result stays lossless.
export async function encodeCanvasImage(context, name, { lossy, alpha }, original = null) {
  const encode = (type, quality) => new Promise((resolve) => context.canvas.toBlob(resolve, type, quality));
  let blob;
  if (alpha ?? hasTransparentPixels(context)) {
    blob = await encode('image/png');
  } else if (lossy) {
    // Lossy sources stay lossy: WebP where the browser can encode it, else
    // JPEG. Safari has no WebP encoder and must not inflate photos into PNG.
    blob = await encode('image/webp', 0.9);
    if (blob?.type !== 'image/webp') blob = await encode('image/jpeg', 0.9);
  } else {
    blob = await encode('image/webp', 1);
    if (blob?.type === 'image/webp' && !webpFormat(await blob.arrayBuffer()).lossless) blob = await encode('image/png');
  }
  if (!blob) throw new Error('This browser could not encode the image.');
  // A same-size re-encode only replaces the source when it saves bytes.
  if (original && original.size <= blob.size) return original;
  const extension = { 'image/webp': 'webp', 'image/jpeg': 'jpg' }[blob.type] || 'png';
  return new File([blob], `${name}.${extension}`, { type: blob.type });
}

export async function prepareUploadedImage(file, maxEdge, { keepOriginal = false } = {}) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const { naturalWidth: width, naturalHeight: height } = image;
    const size = fitImageSize(width, height, maxEdge);
    if (keepOriginal && width === size.width && height === size.height) return file;
    let format = { lossy: false, alpha: true };
    if (file.type === 'image/jpeg') format = { lossy: true, alpha: false };
    if (file.type === 'image/png') format.alpha = pngHasAlpha(new Uint8Array(await file.arrayBuffer()));
    if (file.type === 'image/webp') format = webpFormat(await file.arrayBuffer());
    const context = createImageCanvas(width, height, maxEdge);
    context.drawImage(image, 0, 0, context.canvas.width, context.canvas.height);
    const sameSize = width === size.width && height === size.height;
    return await encodeCanvasImage(context, file.name.replace(/\.[^.]+$/, ''), format, sameSize ? file : null);
  } finally {
    URL.revokeObjectURL(url);
  }
}
