/* ================================================================
   syncBeat — extra motion
   Small scroll-driven touches: parallax stickers, a record that
   turns with the page, and a pointer trail on the big headings.
   All of it is skipped for reduced motion and touch screens.
   ================================================================ */

(() => {
  'use strict';

  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = window.matchMedia('(pointer: fine)').matches;

  if (reduce || !fine) return;

  const $$ = (sel) => Array.from(document.querySelectorAll(sel));
  const parallax = $$('[data-parallax]');
  const turners = $$('[data-scroll-rotate]');

  let queued = false;

  function paint() {
    queued = false;
    const y = window.scrollY;

    parallax.forEach((el) => {
      const speed = Number(el.dataset.parallax) || 0;
      el.style.translate = `0 ${(y * speed).toFixed(2)}px`;
    });

    turners.forEach((el) => {
      const speed = Number(el.dataset.scrollRotate) || 0;
      el.style.rotate = `${(y * speed).toFixed(2)}deg`;
    });
  }

  function requestPaint() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(paint);
  }

  window.addEventListener('scroll', requestPaint, { passive: true });
  paint();

  /* A little lean on the headline when the pointer moves. */
  const stage = document.querySelector('.hero-stage');

  if (stage) {
    const targets = ['[data-parallax]', '.sticker-round'].map((sel) => ({
      sel,
      nodes: $$(sel).filter((node) => stage.contains(node)),
      depth: 1,
    }));

    stage.addEventListener('pointermove', (event) => {
      const rect = stage.getBoundingClientRect();
      const x = (event.clientX - rect.left) / rect.width - 0.5;
      const y = (event.clientY - rect.top) / rect.height - 0.5;

      targets.forEach((group) => {
        group.nodes.forEach((node) => {
          node.style.setProperty('--lean-x', `${(x * 8 * group.depth).toFixed(2)}px`);
          node.style.setProperty('--lean-y', `${(y * 8 * group.depth).toFixed(2)}px`);
        });
      });

      stage.style.setProperty('--lean-x', `${(x * 6).toFixed(2)}px`);
      stage.style.setProperty('--lean-y', `${(y * 6).toFixed(2)}px`);
    });

    stage.addEventListener('pointerleave', () => {
      targets.forEach((group) => {
        group.nodes.forEach((node) => {
          node.style.removeProperty('--lean-x');
          node.style.removeProperty('--lean-y');
        });
      });
      stage.style.removeProperty('--lean-x');
      stage.style.removeProperty('--lean-y');
    });
  }
})();
