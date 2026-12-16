import { motion } from 'motion/react';
import { useReducedMotion } from '../../lib/hooks.js';

/**
 * Adapted from React Bits "Animated Content" (https://reactbits.dev/animations/animated-content).
 * A scroll-reveal wrapper powered by Motion.
 */
export default function AnimatedContent({
  children,
  className = '',
  delay = 0,
  duration = 0.55,
  distance = 18,
  once = true,
  ...rest
}) {
  const reduced = useReducedMotion();
  const initial = reduced ? false : { opacity: 0, y: distance };
  return (
    <motion.div
      className={className}
      initial={initial}
      whileInView={reduced ? undefined : { opacity: 1, y: 0 }}
      viewport={{ once, margin: '-40px' }}
      transition={{ duration, delay, ease: [0.22, 1, 0.36, 1] }}
      {...rest}
    >
      {children}
    </motion.div>
  );
}
