import {publicUrlForAnimatedHeroKey} from './animated-hero.storage.js';

export type StaticPngValidationResult = {
  size: number;
  contentType?: string;
  width: number;
  height: number;
};

export function isAnimatedPngBytes(bytes: Uint8Array): boolean {
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (!signature.every((value, index) => bytes[index] === value)) return false;

  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const length = readUint32(bytes, offset);
    const type = String.fromCharCode(
      bytes[offset + 4],
      bytes[offset + 5],
      bytes[offset + 6],
      bytes[offset + 7],
    );
    if (offset + 12 + length > bytes.length) return false;
    if (type === 'acTL') return true;
    offset += 12 + length;
    if (type === 'IEND') break;
  }
  return false;
}

function readUint32(bytes: Uint8Array, offset: number): number {
  return (
    bytes[offset] * 0x1000000 +
    bytes[offset + 1] * 0x10000 +
    bytes[offset + 2] * 0x100 +
    bytes[offset + 3]
  );
}

export async function assertStaticPngAnimatedHeroAsset(
  assetKey: string,
  maxBytes: number,
): Promise<StaticPngValidationResult> {
  const response = await fetch(publicUrlForAnimatedHeroKey(assetKey), {
    method: 'GET',
    cache: 'no-store',
  });

  if (!response.ok) {
    throw new Error(`Uploaded PNG asset could not be read (HTTP ${response.status})`);
  }

  const contentType = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
  if (contentType && contentType !== 'image/png') {
    throw new Error('Uploaded PNG asset has an unsupported content type');
  }

  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length < 33) throw new Error('Uploaded PNG is too small or corrupt');
  if (bytes.length > maxBytes) throw new Error('Uploaded PNG asset is too large');

  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (!signature.every((value, index) => bytes[index] === value)) {
    throw new Error('Uploaded asset is not a valid PNG');
  }

  if (isAnimatedPngBytes(bytes)) {
    throw new Error('Animated PNG (APNG) is not supported. Upload a static PNG.');
  }

  let width = 0;
  let height = 0;
  let offset = 8;

  while (offset + 12 <= bytes.length) {
    const length = readUint32(bytes, offset);
    const type = String.fromCharCode(
      bytes[offset + 4],
      bytes[offset + 5],
      bytes[offset + 6],
      bytes[offset + 7],
    );

    if (offset + 12 + length > bytes.length) {
      throw new Error('Uploaded PNG has invalid chunk data');
    }

    if (type === 'IHDR' && length >= 8) {
      width = readUint32(bytes, offset + 8);
      height = readUint32(bytes, offset + 12);
    }

    offset += 12 + length;
    if (type === 'IEND') break;
  }

  if (!width || !height) {
    throw new Error('Uploaded PNG dimensions could not be validated');
  }

  return {size: bytes.length, contentType, width, height};
}

export function isStaticWebpBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 16) return false;
  const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  const webp = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  if (riff !== 'RIFF' || webp !== 'WEBP') return false;

  let offset = 12;
  let hasImageChunk = false;
  while (offset + 8 <= bytes.length) {
    const type = String.fromCharCode(
      bytes[offset],
      bytes[offset + 1],
      bytes[offset + 2],
      bytes[offset + 3],
    );
    const size =
      bytes[offset + 4] +
      bytes[offset + 5] * 0x100 +
      bytes[offset + 6] * 0x10000 +
      bytes[offset + 7] * 0x1000000;
    if (offset + 8 + size > bytes.length) return false;

    if (type === 'ANIM' || type === 'ANMF') return false;
    if (type === 'VP8 ' || type === 'VP8L' || type === 'VP8X') hasImageChunk = true;
    if (type === 'VP8X' && size > 0) {
      const features = bytes[offset + 8];
      if ((features & 0x02) !== 0) return false;
    }

    offset += 8 + size + (size % 2);
  }
  return hasImageChunk;
}

export type StaticWebpValidationResult = {
  size: number;
  contentType?: string;
};

export async function assertStaticWebpAnimatedHeroAsset(
  assetKey: string,
  maxBytes: number,
): Promise<StaticWebpValidationResult> {
  const response = await fetch(publicUrlForAnimatedHeroKey(assetKey), {method: 'GET'});
  if (!response.ok) {
    throw new Error(`Uploaded WebP background could not be read (HTTP ${response.status})`);
  }

  const contentType = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
  if (contentType && contentType !== 'image/webp') {
    throw new Error('Uploaded WebP background has an unsupported content type');
  }

  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > maxBytes) throw new Error('Uploaded WebP background is too large');
  if (!isStaticWebpBytes(bytes)) {
    throw new Error('Uploaded background is not a valid static WebP image');
  }

  return {size: bytes.length, contentType};
}
