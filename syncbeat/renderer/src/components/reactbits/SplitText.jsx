import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { useReducedMotion } from '../../lib/hooks.js';

/**
 * Adapted from React Bits "Split Text" (https://reactbits.dev/text-animations/split-text).
 * Uses Motion instead of GSAP so the app keeps one animation library.
 */
export default function SplitText({
  text = '',
  className = '',
  delay = 0.035,
  duration = 0.55,
  tag = 'h1',
  accentFrom = null,
  ...rest
}) {
  const reduced = useReducedMotion();
  const Tag = tag;
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    const start = () => active && setReady(true);
    if (document.fonts?.ready) {
      document.fonts.ready.then(start);
    } else {
      const id = requestAnimationFrame(start);
      return () => {
        active = false;
        cancelAnimationFrame(id);
      };
    }
    return () => {
      active = false;
    };
  }, []);

  // Split into words so the line still wraps responsibly, then animate each word.
  const words = String(text).split(/(\s+)/);
  let wordNumber = -1;

  return (
    <Tag className={className} aria-label={text} {...rest}>
      {words.map((word, tokenIndex) => {
        if (!word.trim()) return ' ';
        wordNumber += 1;
        const currentWord = wordNumber;
        const children = [];
        const accent = accentFrom != null && currentWord >= accentFrom;
        for (let index = 0; index < word.length; index += 1) {
          children.push(
            <motion.span
              key={`${currentWord}-${index}`}
              aria-hidden="true"
              className={accent ? 'split-char accent' : 'split-char'}
              initial={reduced ? false : { y: '0.55em', opacity: 0 }}
              animate={ready ? { y: 0, opacity: 1 } : undefined}
              transition={{
                duration,
                delay: reduced ? 0 : currentWord * delay * 2.2 + index * delay * 0.4,
                ease: [0.22, 1, 0.36, 1],
              }}
            >
              {word[index]}
            </motion.span>
          );
        }
        return (
          <span className="split-word" key={`word-${tokenIndex}`} aria-hidden="true">
            {children}
          </span>
        );
      })}
    </Tag>
  );
}
