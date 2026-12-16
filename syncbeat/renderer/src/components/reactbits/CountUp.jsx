import { useEffect, useRef, useState } from 'react';
import { useInView } from 'motion/react';
import { useReducedMotion } from '../../lib/hooks.js';

/**
 * Adapted from React Bits "Count Up" (https://reactbits.dev/text-animations/count-up).
 * Lightweight Motion-driven counter that starts when it enters the viewport.
 */
export default function CountUp({
  to = 0,
  from = 0,
  duration = 1.4,
  delay = 0,
  separator = '',
  suffix = '',
  prefix = '',
  className = '',
  decimals = 0,
}) {
  const reduced = useReducedMotion();
  const ref = useRef(null);
  const inView = useInView(ref, { once: true, margin: '0px' });
  const [value, setValue] = useState(reduced ? to : from);

  useEffect(() => {
    if (!inView) return undefined;
    if (reduced) {
      setValue(to);
      return undefined;
    }
    let raf = 0;
    let startTime = 0;
    const startDelay = delay * 1000;
    const total = Math.max(1, duration * 1000);
    const tick = (now) => {
      if (!startTime) startTime = now;
      const elapsed = now - startTime - startDelay;
      if (elapsed < 0) {
        raf = requestAnimationFrame(tick);
        return;
      }
      const progress = Math.min(1, elapsed / total);
      const eased = 1 - (1 - progress) ** 3;
      setValue(from + (to - from) * eased);
      if (progress < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [inView, reduced, from, to, duration, delay]);

  const formatted = () => {
    const fixed = Number(value).toFixed(decimals);
    const [whole, fraction] = fixed.split('.');
    const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, separator);
    return `${prefix}${grouped}${fraction ? `.${fraction}` : ''}${suffix}`;
  };

  return (
    <span ref={ref} className={className}>
      {formatted()}
    </span>
  );
}
