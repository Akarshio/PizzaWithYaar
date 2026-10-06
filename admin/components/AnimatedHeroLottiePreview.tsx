'use client';

import {useEffect, useRef, useState} from 'react';

export default function AnimatedHeroLottiePreview({
  url,
}: {
  url: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playerRef = useRef<{destroy?: () => void} | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);

    const init = async () => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      try {
        const {DotLottie} = await import('@lottiefiles/dotlottie-web');
        DotLottie.setWasmUrl('/api/animated-hero/dotlottie-wasm');

        if (!alive || !canvasRef.current) return;

        playerRef.current?.destroy?.();
        playerRef.current = null;

        const player = new DotLottie({
          canvas: canvasRef.current,
          src: url,
          autoplay: true,
          loop: true,
          layout: {fit: 'contain', align: [0.5, 0.5]},
          renderConfig: {autoResize: true},
        });

        playerRef.current = player;

        player.addEventListener('load', () => {
          if (alive) setLoading(false);
        });
        player.addEventListener('loadError', () => {
          if (alive) {
            setLoading(false);
            setError('Lottie media could not be rendered.');
          }
        });
      } catch (reason: unknown) {
        if (!alive) return;
        setLoading(false);
        setError(
          reason instanceof Error
            ? reason.message
            : 'Lottie preview failed to initialize',
        );
      }
    };

    void init();

    return () => {
      alive = false;
      playerRef.current?.destroy?.();
      playerRef.current = null;
    };
  }, [url]);

  return (
    <div className="relative h-full w-full overflow-hidden">
      <canvas
        ref={canvasRef}
        aria-label="Animated hero Lottie preview"
        className="absolute inset-0 h-full w-full"
      />
      {(loading || error) ? (
        <div className="absolute inset-0 flex items-center justify-center bg-black/5 px-5 text-center text-xs font-bold text-zinc-500">
          {error ?? 'Loading Lottie preview…'}
        </div>
      ) : null}
    </div>
  );
}
