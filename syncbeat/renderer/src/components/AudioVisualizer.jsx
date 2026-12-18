import { useEffect, useRef } from 'react';
import { useApp } from '../lib/AppContext.jsx';
import { useReducedMotion } from '../lib/hooks.js';

/**
 * Real audio spectrum visualizer.
 * Draws live analyser data only while audio is actually playing. When no
 * analyser data is available it shows a quiet baseline, never fake motion.
 */
export default function AudioVisualizer({
  className = '',
  bars = 32,
  height = 48,
  active,
  color,
  showIdle = true,
}) {
  const app = useApp();
  const reduced = useReducedMotion();
  const canvasRef = useRef(null);
  const playing = active === undefined ? Boolean(app.playerState.playing) : Boolean(active);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    let raf = 0;
    let disposed = false;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const draw = () => {
      if (disposed) return;
      const rect = canvas.getBoundingClientRect();
      const width = rect.width;
      const h = rect.height;
      if (!width || !h) return;
      ctx.clearRect(0, 0, width, h);

      const spectrum = playing ? app.player.spectrum() : null;
      const styles = window.getComputedStyle(canvas);
      const fill = color || styles.getPropertyValue('--viz-color').trim() || 'rgb(197, 232, 108)';
      const count = Math.max(4, Math.floor(bars));
      const gap = Math.max(1, (width / count) * 0.3);
      const barWidth = Math.max(1, (width - gap * (count - 1)) / count);
      const usable = spectrum && spectrum.length ? Math.floor(spectrum.length * 0.74) : 0;

      for (let index = 0; index < count; index += 1) {
        let value = 0;
        if (spectrum && usable > 0) {
          const start = Math.floor((index / count) * usable);
          const end = Math.max(start + 1, Math.floor(((index + 1) / count) * usable));
          let sum = 0;
          for (let bin = start; bin < end && bin < spectrum.length; bin += 1) sum += spectrum[bin];
          value = sum / (end - start) / 255;
        }
        const minHeight = showIdle ? 2 : 0;
        const barHeight = Math.max(minHeight, value * h);
        const x = index * (barWidth + gap);
        const y = h - barHeight;
        ctx.globalAlpha = spectrum ? 0.38 + value * 0.62 : 0.24;
        ctx.fillStyle = fill;
        if (typeof ctx.roundRect === 'function') {
          ctx.beginPath();
          ctx.roundRect(x, y, barWidth, barHeight, Math.min(barWidth / 2, 2));
          ctx.fill();
        } else {
          ctx.fillRect(x, y, barWidth, barHeight);
        }
      }
      ctx.globalAlpha = 1;

      if (playing && !reduced) raf = window.requestAnimationFrame(draw);
    };

    resize();
    draw();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => {
      resize();
      draw();
    }) : null;
    observer?.observe(canvas);
    if (playing && !reduced) raf = window.requestAnimationFrame(draw);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(raf);
      observer?.disconnect();
    };
  }, [app.player, playing, bars, reduced, showIdle, color]);

  return (
    <canvas
      ref={canvasRef}
      className={`audio-viz ${className}`.trim()}
      style={{ height: `${height}px` }}
      aria-hidden="true"
      data-live={playing ? 'true' : 'false'}
    />
  );
}
