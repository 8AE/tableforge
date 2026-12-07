export function fitImageSize(width, height, maxEdge = 8192) {
  const maxPixels = 16_000_000;
  const scale = Math.min(1, maxEdge / Math.max(width, height), Math.sqrt(maxPixels / (width * height)));
  let fittedWidth = Math.max(1, Math.round(width * scale));
  let fittedHeight = Math.max(1, Math.round(height * scale));
  if (fittedWidth * fittedHeight > maxPixels) {
    if (fittedWidth >= fittedHeight) fittedWidth = Math.floor(maxPixels / fittedHeight);
    else fittedHeight = Math.floor(maxPixels / fittedWidth);
  }
  return { width: fittedWidth, height: fittedHeight };
}
