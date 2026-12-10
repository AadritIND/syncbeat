/* ================================================================
   syncBeat — shared behaviour
   Loader, navigation, cursor, reveals, counters, copy buttons.
   Everything degrades gracefully when motion is reduced.
   ================================================================ */

(() => {
  'use strict';

  const html = document.documentElement;
  const body = document.body;
  html.classList.add('js');

  const $ = (sel, scope = document) => scope.querySelector(sel);
  const $$ = (sel, scope = document) => Array.from(scope.querySelectorAll(sel));
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = window.matchMedia('(pointer: fine)').matches;

  /* -------------------------------------------------------------
     Loader
     ------------------------------------------------------------- */

  const loader = $('#loader');
  const loaderCount = $('#loader-count');
  const loaderBar = $('#loader-bar');

  let ready = false;

  function openCurtain() {
    if (ready) return;
    ready = true;

    html.classList.add('is-ready');
    body.classList.remove('is-locked');

    if (loader) {
      loader.classList.add('done');
      window.setTimeout(() => loader.remove(), 900);
    }
  }

  if (loader && !reduce) {
    body.classList.add('is-locked');

    const start = performance.now();
    const duration = 880;

    const tick = (now) => {
      const t = clamp((now - start) / duration, 0, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      const value = Math.round(eased * 100);

      if (loaderCount) loaderCount.textContent = `${value}%`;
      if (loaderBar) loaderBar.style.width = `${eased * 100}%`;

      const label = $('#loader-label');
      if (label) label.textContent = value > 92 ? 'Ready' : value > 55 ? 'Warming up' : 'Starting up';

      if (t < 1) requestAnimationFrame(tick);
      else window.setTimeout(openCurtain, 160);
    };

    requestAnimationFrame(tick);
    window.setTimeout(openCurtain, 2600);
  } else {
    openCurtain();
  }

  /* -------------------------------------------------------------
     Reveal on scroll
     ------------------------------------------------------------- */

  const revealEls = $$('[data-reveal]');
  let revealsStarted = false;

  function startReveals() {
    if (revealsStarted) return;
    revealsStarted = true;

    if (!('IntersectionObserver' in window) || reduce) {
      revealEls.forEach((el) => el.classList.add('in'));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add('in');
          observer.unobserve(entry.target);
        });
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.05 }
    );

    revealEls.forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.top < window.innerHeight * 0.95 && rect.bottom > 0) el.classList.add('in');
      else observer.observe(el);
    });

    // Background tabs can skip observer callbacks entirely.
    window.setTimeout(() => revealEls.forEach((el) => el.classList.add('in')), 6000);
  }

  window.setTimeout(startReveals, reduce ? 0 : 1050);
  startReveals();

  /* -------------------------------------------------------------
     Navigation
     ------------------------------------------------------------- */

  const nav = $('#nav');
  const menu = $('#menu');
  const menuToggle = $('#nav-toggle');
  const sections = $$('[data-section]');
  const navLinks = $$('.nav-links a');
  const progressFill = $('#progress-fill');

  let lastY = window.scrollY;

  function setMenu(open) {
    body.classList.toggle('menu-open', open);
    if (menu) menu.setAttribute('aria-hidden', open ? 'false' : 'true');
    if (menuToggle) menuToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) body.classList.add('is-locked');
    else body.classList.remove('is-locked');
  }

  if (menuToggle) {
    menuToggle.addEventListener('click', () => {
      const open = !body.classList.contains('menu-open');
      setMenu(open);
      menuToggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    });
  }

  $$('#menu a').forEach((link) => link.addEventListener('click', () => setMenu(false)));

  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') setMenu(false);
  });

  function updateChrome() {
    const y = window.scrollY;
    const max = document.documentElement.scrollHeight - window.innerHeight;

    if (nav) {
      nav.classList.toggle('is-solid', y > 30);

      if (body.classList.contains('menu-open')) {
        nav.classList.remove('is-hidden');
      } else if (y > 720 && y > lastY + 4) {
        nav.classList.add('is-hidden');
      } else if (y < lastY - 4 || y < 200) {
        nav.classList.remove('is-hidden');
      }
    }

    lastY = y;

    if (progressFill) progressFill.style.width = `${max > 0 ? (y / max) * 100 : 0}%`;
  }

  if ('IntersectionObserver' in window && sections.length) {
    const sectionObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          const id = entry.target.id;
          const index = sections.indexOf(entry.target);

          navLinks.forEach((link) => {
            link.classList.toggle('is-active', link.getAttribute('href') === `#${id}`);
          });
        });
      },
      { rootMargin: '-42% 0px -52% 0px', threshold: 0 }
    );

    sections.forEach((section) => sectionObserver.observe(section));
  }

  /* -------------------------------------------------------------
     Cursor
     ------------------------------------------------------------- */

  const cursor = $('.cursor');
  const dot = $('#cursor-dot');
  const ring = $('#cursor-ring');
  const label = $('#cursor-label');

  if (cursor && fine && !reduce) {
    html.classList.add('has-cursor');

    let mx = window.innerWidth / 2;
    let my = window.innerHeight / 2;
    let rx = mx;
    let ry = my;
    let seen = false;

    const show = () => cursor.classList.remove('is-out');

    const move = (event) => {
      mx = event.clientX;
      my = event.clientY;

      if (!seen) {
        seen = true;
        rx = mx;
        ry = my;
      }

      // The pointer can leave and re-enter the window many times. Clearing
      // `is-out` on every move keeps the custom cursor from staying hidden
      // while the native cursor is still suppressed.
      show();

      if (dot) dot.style.transform = `translate3d(${mx}px, ${my}px, 0)`;
    };

    window.addEventListener('pointermove', move, { passive: true });
    document.addEventListener('pointerenter', show);

    const loop = () => {
      rx += (mx - rx) * 0.19;
      ry += (my - ry) * 0.19;

      const value = `translate3d(${rx.toFixed(2)}px, ${ry.toFixed(2)}px, 0)`;
      if (ring) ring.style.transform = value;
      if (label) label.style.transform = value;

      requestAnimationFrame(loop);
    };

    requestAnimationFrame(loop);

    document.addEventListener('pointerover', (event) => {
      const hot = event.target.closest('[data-cursor]');
      const interactive = event.target.closest('a, button, summary, input, [role="tab"]');

      cursor.classList.toggle('is-hot', Boolean(hot || interactive));
      if (label) label.textContent = hot ? hot.getAttribute('data-cursor') : '';
    });

    document.addEventListener('pointerleave', () => cursor.classList.add('is-out'));
    window.addEventListener('blur', () => cursor.classList.add('is-out'));
  }

  /* -------------------------------------------------------------
     Magnetic buttons
     ------------------------------------------------------------- */

  if (fine && !reduce) {
    $$('.magnetic').forEach((el) => {
      el.addEventListener('pointermove', (event) => {
        const rect = el.getBoundingClientRect();
        const x = (event.clientX - rect.left - rect.width / 2) * 0.14;
        const y = (event.clientY - rect.top - rect.height / 2) * 0.2;
        el.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`;
      });

      el.addEventListener('pointerleave', () => {
        el.style.transform = '';
      });
    });
  }

  /* -------------------------------------------------------------
     Counters
     ------------------------------------------------------------- */

  const counters = $$('[data-count]');

  function countUp(el) {
    const target = Number(el.dataset.count);

    if (!Number.isFinite(target) || target <= 0 || reduce) {
      el.textContent = String(Number.isFinite(target) ? target : 0);
      return;
    }

    const start = performance.now();
    const step = (now) => {
      const t = clamp((now - start) / 1400, 0, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = String(Math.round(target * eased));
      if (t < 1) requestAnimationFrame(step);
    };

    requestAnimationFrame(step);
  }

  if (counters.length) {
    if (!('IntersectionObserver' in window)) {
      counters.forEach((el) => countUp(el));
    } else {
      const observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            countUp(entry.target);
            observer.unobserve(entry.target);
          });
        },
        { threshold: 0.5 }
      );

      counters.forEach((el) => observer.observe(el));
    }
  }

  /* -------------------------------------------------------------
     Copy to clipboard
     ------------------------------------------------------------- */

  $$('[data-copy]').forEach((button) => {
    button.addEventListener('click', async () => {
      const text = button.getAttribute('data-copy') || '';
      const original = button.textContent;

      try {
        await navigator.clipboard.writeText(text);
      } catch {
        const field = document.createElement('textarea');
        field.value = text;
        field.setAttribute('readonly', '');
        field.style.position = 'fixed';
        field.style.opacity = '0';
        document.body.appendChild(field);
        field.select();
        try {
          document.execCommand('copy');
        } catch {
          /* clipboard unavailable */
        }
        field.remove();
      }

      button.textContent = 'Copied';
      window.setTimeout(() => {
        button.textContent = original;
      }, 1600);
    });
  });

  /* -------------------------------------------------------------
     Legal table of contents
     ------------------------------------------------------------- */

  const tocLinks = $$('.legal-toc a');

  if (tocLinks.length && 'IntersectionObserver' in window) {
    const targets = tocLinks
      .map((link) => document.querySelector(link.getAttribute('href')))
      .filter(Boolean);

    const tocObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          tocLinks.forEach((link) => {
            link.classList.toggle('is-active', link.getAttribute('href') === `#${entry.target.id}`);
          });
        });
      },
      { rootMargin: '-18% 0px -70% 0px', threshold: 0 }
    );

    targets.forEach((target) => tocObserver.observe(target));
  }

  /* -------------------------------------------------------------
     FAQ — one at a time
     ------------------------------------------------------------- */

  const faqItems = $$('.faq-list details');

  faqItems.forEach((item) => {
    item.addEventListener('toggle', () => {
      if (!item.open) return;
      faqItems.forEach((other) => {
        if (other !== item) other.open = false;
      });
    });
  });

  /* -------------------------------------------------------------
     Scroll loop
     ------------------------------------------------------------- */

  let queued = false;

  window.addEventListener(
    'scroll',
    () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        updateChrome();
      });
    },
    { passive: true }
  );

  updateChrome();
})();
