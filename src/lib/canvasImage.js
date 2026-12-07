import { fitImageSize } from './imageSize.js';

export function createImageCanvas(width, height, maxEdge) {
  const size = fitImageSize(width, height, maxEdge);
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('This browser could not render the image.');
  return context;
}

export async function encodeCanvasImage(context, name) {
  const { canvas } = context;
  const encode = (type) => new Promise((resolve) => canvas.toBlob(resolve, type, 0.9));
  // Scan at full resolution so isolated transparent pixels are preserved.
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  let transparent = false;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] !== 255) {
      transparent = true;
      break;
    }
  }
  let blob = await encode(transparent ? 'image/png' : 'image/webp');
  if (!transparent && blob?.type !== 'image/webp') blob = await encode('image/jpeg');
  if (!blob) throw new Error('This browser could not encode the image.');
  const extension = blob.type === 'image/webp' ? 'webp' : blob.type === 'image/jpeg' ? 'jpg' : 'png';
  return new File([blob], `${name}.${extension}`, { type: blob.type });
}

export async function prepareUploadedImage(file, maxEdge, { keepOriginal = false } = {}) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (keepOriginal && Math.max(image.naturalWidth, image.naturalHeight) <= maxEdge) return file;
    const context = createImageCanvas(image.naturalWidth, image.naturalHeight, maxEdge);
    context.drawImage(image, 0, 0, context.canvas.width, context.canvas.height);
    return await encodeCanvasImage(context, file.name.replace(/\.[^.]+$/, ''));
  } finally {
    URL.revokeObjectURL(url);
  }
}
