import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

/**
 * Horizontal music rail with arrows, drag-to-scroll and trackpad / Shift-wheel support.
 * Vertical wheel scrolling is left alone so the page never gets trapped.
 */
export default function Carousel({ children, className = '', ariaLabel = 'Music carousel' }) {
  const trackRef = useRef(null);
  const dragRef = useRef({ active: false, moved: false, startX: 0, startScroll: 0 });
  const suppressClickRef = useRef(false);
  const [edges, setEdges] = useState({ left: false, right: false });
  const [dragging, setDragging] = useState(false);

  const updateEdges = useCallback(() => {
    const node = trackRef.current;
    if (!node) return;
    const max = Math.max(0, node.scrollWidth - node.clientWidth);
    setEdges({
      left: node.scrollLeft > 4,
      right: node.scrollLeft < max - 4,
    });
  }, []);

  useEffect(() => {
    const node = trackRef.current;
    if (!node) return undefined;
    updateEdges();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateEdges) : null;
    observer?.observe(node);
    if (node.firstElementChild) observer?.observe(node.firstElementChild);

    const onWheel = (event) => {
      if (node.scrollWidth <= node.clientWidth + 2) return;
      const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY);
      if (!horizontal && !event.shiftKey) return;
      const delta = horizontal ? event.deltaX : event.deltaY;
      if (!delta) return;
      event.preventDefault();
      node.scrollLeft += delta;
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      observer?.disconnect();
      node.removeEventListener('wheel', onWheel);
    };
  }, [updateEdges]);

  const scrollByPage = (direction) => {
    const node = trackRef.current;
    if (!node) return;
    const amount = Math.max(240, node.clientWidth * 0.72) * direction;
    node.scrollBy({ left: amount, behavior: 'smooth' });
  };

  const onPointerDown = (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const node = trackRef.current;
    if (!node || node.scrollWidth <= node.clientWidth + 2) return;
    dragRef.current = {
      active: true,
      moved: false,
      startX: event.clientX,
      startScroll: node.scrollLeft,
    };
  };

  const onPointerMove = (event) => {
    const drag = dragRef.current;
    const node = trackRef.current;
    if (!drag.active || !node) return;
    const dx = event.clientX - drag.startX;
    if (!drag.moved && Math.abs(dx) > 5) {
      drag.moved = true;
      setDragging(true);
      try {
        node.setPointerCapture(event.pointerId);
      } catch {
        /* pointer capture unavailable */
      }
    }
    if (drag.moved) {
      node.scrollLeft = drag.startScroll - dx;
    }
  };

  const endDrag = (event) => {
    const drag = dragRef.current;
    const node = trackRef.current;
    if (!drag.active) return;
    if (drag.moved) {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 80);
      try {
        node?.releasePointerCapture?.(event.pointerId);
      } catch {
        /* pointer capture unavailable */
      }
    }
    drag.active = false;
    drag.moved = false;
    setDragging(false);
  };

  return (
    <div className={`carousel ${className}`.trim()} data-dragging={dragging ? 'true' : 'false'}>
      <button
        type="button"
        className="carousel-arrow carousel-arrow-left"
        aria-label="Scroll left"
        disabled={!edges.left}
        onClick={() => scrollByPage(-1)}
      >
        <ChevronLeft size={18} />
      </button>
      <div
        ref={trackRef}
        className="carousel-track"
        role="region"
        aria-label={ariaLabel}
        tabIndex={0}
        onScroll={updateEdges}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onPointerLeave={(event) => {
          if (dragRef.current.active) endDrag(event);
        }}
        onClickCapture={(event) => {
          if (!suppressClickRef.current) return;
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        {children}
      </div>
      <button
        type="button"
        className="carousel-arrow carousel-arrow-right"
        aria-label="Scroll right"
        disabled={!edges.right}
        onClick={() => scrollByPage(1)}
      >
        <ChevronRight size={18} />
      </button>
    </div>
  );
}
