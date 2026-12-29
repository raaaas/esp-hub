import {useEffect, useRef} from 'react';

interface PreviewCanvasProps {
  src: string;
  alt: string;
  className?: string;
  opacityClassName?: string;
}

/**
 * Draws the decorative hardware photo onto a canvas (cover-fit) once it loads.
 * Using a canvas keeps the image off the critical LCP path while preserving the
 * exact same visual preview; text content paints first.
 */
export function PreviewCanvas({src, alt, className = '', opacityClassName = 'opacity-80'}: PreviewCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    const image = new Image();
    image.decoding = 'async';
    const draw = () => {
      if (cancelled) return;
      const ctx = canvas.getContext('2d');
      if (!ctx || !image.naturalWidth) return;
      const cssWidth = canvas.clientWidth || 320;
      const cssHeight = canvas.clientHeight || 160;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetWidth = Math.max(1, Math.round(cssWidth * dpr));
      const targetHeight = Math.max(1, Math.round(cssHeight * dpr));
      if (canvas.width !== targetWidth) canvas.width = targetWidth;
      if (canvas.height !== targetHeight) canvas.height = targetHeight;
      const imgRatio = image.naturalWidth / image.naturalHeight;
      const boxRatio = cssWidth / cssHeight;
      let sw = image.naturalWidth;
      let sh = image.naturalHeight;
      let sx = 0;
      let sy = 0;
      if (imgRatio > boxRatio) {
        sw = image.naturalHeight * boxRatio;
        sx = (image.naturalWidth - sw) / 2;
      } else {
        sh = image.naturalWidth / boxRatio;
        sy = (image.naturalHeight - sh) / 2;
      }
      ctx.drawImage(image, sx, sy, sw, sh, 0, 0, targetWidth, targetHeight);
    };
    image.onload = draw;
    image.src = src;
    if (image.complete && image.naturalWidth > 0) draw();

    let resizeTimer = 0;
    const onResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(draw, 150);
    };
    window.addEventListener('resize', onResize);
    return () => {
      cancelled = true;
      image.onload = null;
      window.removeEventListener('resize', onResize);
      window.clearTimeout(resizeTimer);
    };
  }, [src]);

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={alt}
      className={`${className} ${opacityClassName} block h-full w-full`}
    />
  );
}
