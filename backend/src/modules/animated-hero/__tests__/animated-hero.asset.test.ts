import assert from 'node:assert/strict';
import {describe, it} from 'node:test';

import {isAnimatedPngBytes} from '../animated-hero.asset';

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
