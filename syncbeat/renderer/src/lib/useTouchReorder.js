import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Touch reorder for lists on Android.
 *
 * Call start(event, index) from a drag handle on pointerdown. Rows need
 * data-reorder-index and the list container needs containerRef. Mouse drag
 * keeps using the existing HTML5 drag handlers.
 */
export default function useTouchReorder({ onReorder, rowSelector, disabled = false }) {
  const containerRef = useRef(null);
  const gestureRef = useRef(null);
  const cleanupRef = useRef(null);
  const onReorderRef = useRef(onReorder);
  const [dragState, setDragState] = useState(null);

  onReorderRef.current = onReorder;

  const cleanup = useCallback(() => {
    cleanupRef.current?.();
    cleanupRef.current = null;
  }, []);

  useEffect(() => cleanup, [cleanup]);

  const start = useCallback(
    (event, index) => {
      if (disabled) return;
      if (event.pointerType !== 'touch' || event.isPrimary === false) return;
      if (gestureRef.current) return;
      event.stopPropagation();

      const container = containerRef.current;
      if (!container) return;
      const rows = [...container.querySelectorAll(rowSelector)];
      const dragged = rows.find((row) => Number(row.dataset.reorderIndex) === index) || rows[index];
      if (!dragged) return;
      const slots = rows
        .map((row) => {
          const rect = row.getBoundingClientRect();
          return { index: Number(row.dataset.reorderIndex), mid: rect.top + rect.height / 2 };
        })
        .filter((slot) => Number.isInteger(slot.index));

      if (event.cancelable) event.preventDefault();
      try {
        event.currentTarget.setPointerCapture?.(event.pointerId);
      } catch {
        /* pointer capture is optional */
      }

      const gesture = {
        pointerId: event.pointerId,
        from: index,
        over: index,
        startY: event.clientY,
        slots,
      };
      gestureRef.current = gesture;
      setDragState({ from: index, over: index, deltaY: 0 });
      try {
        navigator.vibrate?.(8);
      } catch {
        /* vibration is optional */
      }

      const finish = (commit) => {
        const current = gestureRef.current;
        if (!current) return;
        cleanup();
        gestureRef.current = null;
        setDragState(null);
        if (commit && current.over !== current.from) {
          onReorderRef.current?.(current.from, current.over);
        }
      };

      const onPointerMove = (moveEvent) => {
        const current = gestureRef.current;
        if (!current || moveEvent.pointerId !== current.pointerId) return;
        if (moveEvent.cancelable) moveEvent.preventDefault();

        let over = current.from;
        let best = Infinity;
        for (const slot of current.slots) {
          const distance = Math.abs(moveEvent.clientY - slot.mid);
          if (distance < best) {
            best = distance;
            over = slot.index;
          }
        }

        const maxMove = Math.max(80, container.scrollHeight || 400);
        const deltaY = Math.max(-maxMove, Math.min(maxMove, moveEvent.clientY - current.startY));
        current.over = over;
        setDragState((previous) => {
          if (previous && previous.from === current.from && previous.over === over && previous.deltaY === deltaY) {
            return previous;
          }
          return { from: current.from, over, deltaY };
        });
      };

      const onPointerEnd = (endEvent) => {
        const current = gestureRef.current;
        if (!current || endEvent.pointerId !== current.pointerId) return;
        finish(endEvent.type === 'pointerup');
      };

      const removeListeners = () => {
        window.removeEventListener('pointermove', onPointerMove, true);
        window.removeEventListener('pointerup', onPointerEnd, true);
        window.removeEventListener('pointercancel', onPointerEnd, true);
      };
      cleanupRef.current = removeListeners;

      window.addEventListener('pointermove', onPointerMove, { capture: true, passive: false });
      window.addEventListener('pointerup', onPointerEnd, true);
      window.addEventListener('pointercancel', onPointerEnd, true);
    },
    [cleanup, disabled, rowSelector]
  );

  return { containerRef, dragState, start };
}
