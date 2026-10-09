import assert from 'node:assert/strict';
import {describe, it} from 'node:test';

import {isAnimatedPngBytes, isStaticWebpBytes} from '../animated-hero.asset';

const pngSignature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

function chunk(type: string, payload: number[] = []): number[] {
  const bytes = new TextEncoder().encode(type);
  const length = payload.length;
  return [
    (length >>> 24) & 0xff,
    (length >>> 16) & 0xff,
    (length >>> 8) & 0xff,
    length & 0xff,
    ...bytes,
    ...payload,
    0, 0, 0, 0,
  ];
}

const webpHeader = (chunkType = 'VP8 ', payloadSize = 0) => {
  const bytes = [
    0x52, 0x49, 0x46, 0x46,
    0, 0, 0, 0,
    0x57, 0x45, 0x42, 0x50,
    ...new TextEncoder().encode(chunkType),
    payloadSize & 0xff,
    (payloadSize >>> 8) & 0xff,
    (payloadSize >>> 16) & 0xff,
    (payloadSize >>> 24) & 0xff,
    ...new Array(payloadSize).fill(0),
  ];
  if (payloadSize % 2) bytes.push(0);
  return new Uint8Array(bytes);
};

describe('animated hero PNG media contract', () => {
  it('accepts a static PNG signature without APNG animation control', () => {
    const bytes = new Uint8Array([
      ...pngSignature,
      ...chunk('IHDR', new Array(13).fill(0)),
      ...chunk('IEND'),
    ]);

    assert.equal(isAnimatedPngBytes(bytes), false);
  });

  it('detects APNG files through the acTL chunk', () => {
    const bytes = new Uint8Array([
      ...pngSignature,
      ...chunk('IHDR', new Array(13).fill(0)),
      ...chunk('acTL', [0, 0, 0, 1, 0, 0, 0, 0]),
      ...chunk('IEND'),
    ]);

    assert.equal(isAnimatedPngBytes(bytes), true);
  });
});

describe('animated hero WebP background media contract', () => {
  it('accepts a static RIFF/WEBP asset', () => {
    assert.equal(isStaticWebpBytes(webpHeader()), true);
  });

  it('rejects animated WebP chunks', () => {
    assert.equal(isStaticWebpBytes(webpHeader('ANIM', 0)), false);
    assert.equal(isStaticWebpBytes(webpHeader('ANMF', 0)), false);
  });
});
