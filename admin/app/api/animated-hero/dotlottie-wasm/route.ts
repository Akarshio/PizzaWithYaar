import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {NextResponse} from 'next/server';

export const runtime = 'nodejs';

export async function GET() {
  try {
    const wasmPath = join(
      process.cwd(),
      'node_modules',
      '@lottiefiles',
      'dotlottie-web',
      'dist',
      'dotlottie-player.wasm',
    );
    const data = await readFile(wasmPath);
    return new NextResponse(data as unknown as BodyInit, {
      headers: {
        'Content-Type': 'application/wasm',
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    });
  } catch {
    return NextResponse.json(
      {success: false, message: 'dotLottie WASM runtime is unavailable'},
      {status: 503},
    );
  }
}
