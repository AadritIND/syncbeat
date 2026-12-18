import { useRef } from 'react';

/**
 * Adapted from React Bits "Spotlight Card" (https://reactbits.dev/components/spotlight-card).
 * Tracks the pointer with CSS variables so a soft highlight follows the cursor.
 */
export default function SpotlightCard({ children, className = '', as: Tag = 'div', ...rest }) {
  const ref = useRef(null);

  const onPointerMove = (event) => {
    const node = ref.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    node.style.setProperty('--mx', `${(((event.clientX - rect.left) / rect.width) * 100).toFixed(1)}%`);
    node.style.setProperty('--my', `${(((event.clientY - rect.top) / rect.height) * 100).toFixed(1)}%`);
  };

  return (
    <Tag ref={ref} className={`spotlight-card ${className}`.trim()} onPointerMove={onPointerMove} {...rest}>
      {children}
    </Tag>
  );
}
