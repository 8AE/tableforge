import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeCanvasImage } from '../src/lib/canvasImage.js';

// A RIFF/WEBP container whose first chunk is VP8L (lossless) or VP8 (lossy).
function webpBytes(chunk) {
  const bytes = new Uint8Array(32);
  bytes.set([...'RIFF'].map((c) => c.charCodeAt(0)), 0);
  bytes.set([...'WEBP'].map((c) => c.charCodeAt(0)), 8);
  bytes.set([...chunk].map((c) => c.charCodeAt(0)), 12);
  new DataView(bytes.buffer).setUint32(16, 8, true);
  return bytes;
}

// A canvas stand-in for browsers with different encoders. `supports` maps a
// MIME type to the blob that browser returns; anything else falls back to PNG.
function fakeContext(supports, { size = 100 } = {}) {
  const calls = [];
  const canvas = {
    width: 4, height: 4,
    toBlob(callback, type, quality) {
      calls.push([type, quality]);
      const make = supports[type];
      callback(make ? make(size) : new Blob([new Uint8Array(size)], { type: 'image/png' }));
    },
  };
  return { canvas, calls };
}
const blob = (type, bytes) => (size) => new Blob([bytes || new Uint8Array(size)], { type });

test('JPEG sources stay lossy when the browser has no WebP encoder (Safari)', async () => {
  const context = fakeContext({ 'image/jpeg': blob('image/jpeg') });
  const file = await encodeCanvasImage(context, 'photo', { lossy: true, alpha: false });
  assert.equal(file.type, 'image/jpeg');
  assert.equal(file.name, 'photo.jpg');
  assert.deepEqual(context.calls, [['image/webp', 0.9], ['image/jpeg', 0.9]]);
});

test('JPEG sources become lossy WebP where the browser can encode it', async () => {
  const context = fakeContext({ 'image/webp': blob('image/webp', webpBytes('VP8 ')) });
  const file = await encodeCanvasImage(context, 'photo', { lossy: true, alpha: false });
  assert.equal(file.type, 'image/webp');
  assert.deepEqual(context.calls, [['image/webp', 0.9]]);
});

test('opaque lossless images are encoded once when WebP is lossless', async () => {
  const context = fakeContext({ 'image/webp': blob('image/webp', webpBytes('VP8L')) });
  const file = await encodeCanvasImage(context, 'map', { lossy: false, alpha: false });
  assert.equal(file.type, 'image/webp');
  assert.deepEqual(context.calls, [['image/webp', 1]]);
});

test('opaque lossless images fall back to PNG from the same call without a WebP encoder', async () => {
  const context = fakeContext({});
  const file = await encodeCanvasImage(context, 'map', { lossy: false, alpha: false });
  assert.equal(file.type, 'image/png');
  assert.deepEqual(context.calls, [['image/webp', 1]]);
});

test('a browser that only writes lossy WebP still gets a lossless PNG', async () => {
  const context = fakeContext({ 'image/webp': blob('image/webp', webpBytes('VP8 ')) });
  const file = await encodeCanvasImage(context, 'map', { lossy: false, alpha: false });
  assert.equal(file.type, 'image/png');
  assert.deepEqual(context.calls, [['image/webp', 1], ['image/png', undefined]]);
});

test('transparent images are PNG and a same-size source is kept unless the encode is smaller', async () => {
  const original = new File([new Uint8Array(50)], 'source.png', { type: 'image/png' });
  const larger = fakeContext({}, { size: 80 });
  assert.equal(await encodeCanvasImage(larger, 'map', { lossy: false, alpha: true }, original), original);
  assert.deepEqual(larger.calls, [['image/png', undefined]]);
  const smaller = fakeContext({}, { size: 20 });
  const file = await encodeCanvasImage(smaller, 'map', { lossy: false, alpha: true }, original);
  assert.notEqual(file, original);
  assert.equal(file.size, 20);
});
