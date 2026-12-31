import { useEffect } from 'react';

const [W, H] = [24, 12];

/**
 * A picture with a fixed shape leaves strips free on a long phone. They glow in its colours: now and then the picture
 * (the canvas marked data-glow) is copied very small into this canvas, which the browser stretches over the screen.
 */
export function useGlow(canvasRef, on) {
  useEffect(() => {
    if (!on) return undefined;
    const wide = window.matchMedia('(orientation: landscape) and (max-height: 560px)');
    const canvas = canvasRef.current;
    const g = canvas.getContext('2d');
    canvas.width = W;
    canvas.height = H;
    let first = true;
    const copy = () => {
      const picture = wide.matches && !document.hidden && canvas.parentElement.querySelector('canvas[data-glow]');
      if (!picture?.width) return;
      g.globalAlpha = first ? 1 : 0.35; // Slowly, or every explosion would make the whole screen blink
      g.drawImage(picture, 0, 0, W, H);
      first = false;
    };
    const timer = setInterval(copy, 500);
    return () => clearInterval(timer);
  }, [canvasRef, on]);
}
