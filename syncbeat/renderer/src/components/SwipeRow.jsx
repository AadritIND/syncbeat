import { useEffect, useRef, useState } from 'react';

/**
 * Touch swipe wrapper for Android.
 *
 * Swipe right to run onSwipeRight (for example, like a song). Swipe left to
 * run onSwipeLeft (for example, remove a song from the queue). Vertical motion
 * stays with the page, so normal scrolling and taps keep working.
 */
export default function SwipeRow({
  children,
  className = '',
  onSwipeRight,
  onSwipeLeft,
  rightLabel = 'Like',
  leftLabel = 'Remove',
  rightIcon = null,
  leftIcon = null,
  rightDisabled = false,
  leftDisabled = false,
  threshold = 72,
  ...rest
}) {
  const [dx, setDx] = useState(0);
  const [swiping, setSwiping] = useState(false);
  const nodeRef = useRef(null);
  const suppressClickRef = useRef(false);
  const suppressTimerRef = useRef(null);
  const gestureRef = useRef({
    pointerId: null,
    startX: 0,
    startY: 0,
    axis: null,
    dx: 0,
    width: 0,
  });

  const canRight = Boolean(onSwipeRight) && !rightDisabled;
  const canLeft = Boolean(onSwipeLeft) && !leftDisabled;

  useEffect(
    () => () => {
      clearTimeout(suppressTimerRef.current);
    },
    []
  );

  const releaseCapture = (pointerId) => {
    if (pointerId == null) return;
    try {
      if (nodeRef.current?.hasPointerCapture?.(pointerId)) {
        nodeRef.current.releasePointerCapture(pointerId);
      }
    } catch {
      /* capture may already be gone */
    }
  };

  const resetGesture = () => {
    gestureRef.current = {
      pointerId: null,
      startX: 0,
      startY: 0,
      axis: null,
      dx: 0,
      width: 0,
    };
  };

  const onPointerDown = (event) => {
    if (event.pointerType !== 'touch' || event.isPrimary === false) return;
    if (event.target?.closest?.('[data-swipe-ignore]')) return;
    if (gestureRef.current.pointerId != null) return;
    const rect = nodeRef.current?.getBoundingClientRect();
    gestureRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      axis: null,
      dx: 0,
      width: rect?.width || 0,
    };
    setSwiping(false);
    setDx(0);
  };

  const onPointerMove = (event) => {
    const gesture = gestureRef.current;
    if (gesture.pointerId !== event.pointerId || gesture.axis === 'y') return;

    const rawX = event.clientX - gesture.startX;
    const rawY = event.clientY - gesture.startY;

    if (gesture.axis == null) {
      if (Math.abs(rawX) < 8 && Math.abs(rawY) < 8) return;
      if (Math.abs(rawY) >= Math.abs(rawX)) {
        gesture.axis = 'y';
        return;
      }
      gesture.axis = 'x';
      setSwiping(true);
      try {
        nodeRef.current?.setPointerCapture?.(event.pointerId);
      } catch {
        /* pointer capture is optional */
      }
    }
    if (gesture.axis !== 'x') return;

    if (event.cancelable) event.preventDefault();

    let next = rawX;
    if ((rawX > 0 && !canRight) || (rawX < 0 && !canLeft)) {
      next = rawX * 0.14;
    }
    const max = Math.max(96, (gesture.width || 360) * 0.42);
    next = Math.max(-max, Math.min(max, next));
    gesture.dx = next;
    setDx(next);
  };

  const finishGesture = (event) => {
    const gesture = gestureRef.current;
    if (gesture.pointerId !== event.pointerId) return;

    const wasHorizontal = gesture.axis === 'x';
    const finalDx = gesture.dx;
    const pointerId = gesture.pointerId;

    resetGesture();
    releaseCapture(pointerId);
    setSwiping(false);
    setDx(0);

    if (!wasHorizontal) return;

    suppressClickRef.current = true;
    clearTimeout(suppressTimerRef.current);
    suppressTimerRef.current = setTimeout(() => {
      suppressClickRef.current = false;
    }, 450);

    if (finalDx >= threshold && canRight) {
      try {
        navigator.vibrate?.(12);
      } catch {
        /* vibration is optional */
      }
      onSwipeRight?.();
    } else if (finalDx <= -threshold && canLeft) {
      try {
        navigator.vibrate?.(12);
      } catch {
        /* vibration is optional */
      }
      onSwipeLeft?.();
    }
  };

  const cancelGesture = (event) => {
    const gesture = gestureRef.current;
    if (gesture.pointerId !== event.pointerId) return;
    const pointerId = gesture.pointerId;
    resetGesture();
    releaseCapture(pointerId);
    setSwiping(false);
    setDx(0);
  };

  const onClickCapture = (event) => {
    if (!suppressClickRef.current) return;
    event.preventDefault();
    event.stopPropagation();
    suppressClickRef.current = false;
  };

  return (
    <div
      ref={nodeRef}
      className={`swipe-row ${swiping ? 'is-swiping' : ''} ${className}`.trim()}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finishGesture}
      onPointerCancel={cancelGesture}
      onClickCapture={onClickCapture}
      {...rest}
    >
      <div className="swipe-row-actions" aria-hidden="true">
        {onSwipeRight ? (
          <span className={`swipe-row-action swipe-action-right ${canRight ? '' : 'is-disabled'}`.trim()}>
            {rightIcon}
            <span>{rightLabel}</span>
          </span>
        ) : (
          <span className="swipe-row-action-spacer" />
        )}
        {onSwipeLeft ? (
          <span className={`swipe-row-action swipe-action-left ${canLeft ? '' : 'is-disabled'}`.trim()}>
            {leftIcon}
            <span>{leftLabel}</span>
          </span>
        ) : (
          <span className="swipe-row-action-spacer" />
        )}
      </div>
      <div className="swipe-row-inner" style={{ transform: `translate3d(${dx}px, 0, 0)` }}>
        {children}
      </div>
    </div>
  );
}
