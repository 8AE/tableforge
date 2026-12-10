export function wallSignature(walls) {
  return JSON.stringify(walls.map(({ start, end, freeform }) => [
    start?.x, start?.y, end?.x, end?.y, Boolean(freeform),
  ]));
}

// Two independently mixed 32-bit hashes keep the wall portion at 16 hex digits.
export function wallHash(signature) {
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (let i = 0; i < signature.length; i++) {
    const code = signature.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x85ebca6b);
    b ^= b >>> 13;
  }
  return [a, b].map((hash) => (hash >>> 0).toString(16).padStart(8, '0')).join('');
}
