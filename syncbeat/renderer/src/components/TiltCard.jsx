import { useRef } from 'react';
import { motion, useMotionValue, useSpring } from 'motion/react';
import { useReducedMotion } from '../lib/hooks.js';

/**
 * Adapted from React Bits "Tilted Card" (https://reactbits.dev/components/tilted-card).
 * Pointer-driven 3D tilt with a soft spotlight. Disabled for reduced motion.
 */
export default function TiltCard({
  children,
  className = '',
  maxTilt = 8,
  hoverScale = 1.01,
  glare = true,
  style,
  ...rest
}) {
  const reduced = useReducedMotion();
  const ref = useRef(null);
  const rotateX = useMotionValue(0);
  const rotateY = useMotionValue(0);
  const springX = useSpring(rotateX, { stiffness: 220, damping: 24, mass: 0.6 });
  const springY = useSpring(rotateY, { stiffness: 220, damping: 24, mass: 0.6 });

  const onPointerMove = (event) => {
    if (reduced || !ref.current) return;
    if (event.target?.closest?.('[data-no-tilt]')) {
      rotateX.set(0);
      rotateY.set(0);
      return;
    }
    const rect = ref.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const px = (event.clientX - rect.left) / rect.width;
    const py = (event.clientY - rect.top) / rect.height;
    rotateY.set((px - 0.5) * maxTilt * 2);
    rotateX.set((0.5 - py) * maxTilt * 2);
    ref.current.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
    ref.current.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
  };

  const onPointerLeave = () => {
    rotateX.set(0);
    rotateY.set(0);
  };

  return (
    <motion.div
      ref={ref}
      className={`tilt-card ${className}`.trim()}
      style={{
        rotateX: reduced ? 0 : springX,
        rotateY: reduced ? 0 : springY,
        transformPerspective: 1000,
        transformStyle: 'preserve-3d',
        ...style,
      }}
      whileHover={reduced ? undefined : { scale: hoverScale }}
      transition={{ type: 'spring', stiffness: 260, damping: 24 }}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
      {...rest}
    >
      {children}
      {glare ? <span className="tilt-glare" aria-hidden="true" /> : null}
    </motion.div>
  );
}
