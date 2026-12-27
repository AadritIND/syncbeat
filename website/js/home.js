/* ================================================================
   syncBeat — home behaviour
   Pinned app walkthrough, room-clock demo, feature switches,
   typo search demo, screen rail, scenario tabs, download detect.
   ================================================================ */

(() => {
  'use strict';

  const $ = (sel, scope = document) => scope.querySelector(sel);
  const $$ = (sel, scope = document) => Array.from(scope.querySelectorAll(sel));
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = window.matchMedia('(pointer: fine)').matches;

  /* -------------------------------------------------------------
     Hero tilt
     ------------------------------------------------------------- */

  const tilt = $('[data-tilt]');
  const tiltTarget = tilt ? $('.app-window', tilt) : null;

  if (tilt && tiltTarget && fine && !reduce) {
    tilt.addEventListener('pointermove', (event) => {
      const rect = tilt.getBoundingClientRect();
      const x = (event.clientX - rect.left) / rect.width - 0.5;
      const y = (event.clientY - rect.top) / rect.height - 0.5;

      tiltTarget.style.transform = `rotateX(${(-y * 3).toFixed(2)}deg) rotateY(${(x * 5).toFixed(2)}deg)`;
    });

    tilt.addEventListener('pointerleave', () => {
      tiltTarget.style.transform = '';
    });
  }

  /* -------------------------------------------------------------
     Pinned app walkthrough
     ------------------------------------------------------------- */

  const showcase = $('#how-it-works');
  const steps = $$('[data-step]');
  const shots = $$('.show-shot');
  const showTitle = $('#showcase-title');
  const showDesc = $('#showcase-desc');
  const showPeople = $('#showcase-people');

  const STEP_COPY = [
    {
      title: 'syncBeat — Lobby',
      desc: 'Name yourself, choose a PIN if the room should stay private, and syncBeat gives you a six-character code.',
      people: 2,
    },
    {
      title: 'syncBeat — Invite',
      desc: 'Share the code, a link, or a QR scan. Anyone on any network can join — no account, no friend request.',
      people: 4,
    },
    {
      title: 'syncBeat — Queue',
      desc: 'Everyone adds what they want. The host keeps the order, and every change lands for the whole room.',
      people: 7,
    },
    {
      title: 'syncBeat — Room',
      desc: 'The host presses play once. Guests measure the latency and trim playback until both clocks agree.',
      people: 7,
    },
  ];

  let currentStep = -1;

  function setStep(index, scroll = false) {
    const step = clamp(index, 0, STEP_COPY.length - 1);
    if (step === currentStep && !scroll) return;
    currentStep = step;

    steps.forEach((el, i) => el.classList.toggle('is-active', i === step));
    shots.forEach((el, i) => el.classList.toggle('is-on', i === step));

    const copy = STEP_COPY[step];
    if (showTitle) showTitle.textContent = copy.title;
    if (showDesc) showDesc.textContent = copy.desc;
    if (showPeople) showPeople.textContent = String(copy.people);

    if (!scroll || !showcase) return;

    const rect = showcase.getBoundingClientRect();
    const top = rect.top + window.scrollY;
    const range = Math.max(1, showcase.offsetHeight - window.innerHeight);
    const target = top + ((step + 0.5) / STEP_COPY.length) * range;

    window.scrollTo({ top: target, behavior: reduce ? 'auto' : 'smooth' });
  }

  steps.forEach((el) => {
    el.addEventListener('click', () => setStep(Number(el.dataset.step), true));
  });

  if (showcase && steps.length) {
    const update = () => {
      if (window.innerWidth <= 980 || reduce) return;

      const rect = showcase.getBoundingClientRect();
      const range = Math.max(1, showcase.offsetHeight - window.innerHeight);
      const p = clamp(-rect.top / range, 0, 0.999);
      setStep(Math.floor(p * STEP_COPY.length));
    };

    let queued = false;
    window.addEventListener(
      'scroll',
      () => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(() => {
          queued = false;
          update();
        });
      },
      { passive: true }
    );

    update();
  }

  /* -------------------------------------------------------------
     Room clock demo
     ------------------------------------------------------------- */

  const lab = $('[data-lab]');

  if (lab) {
    const offsetEl = $('#lab-offset');
    const guestState = $('#lab-guest-state');
    const verdict = $('#lab-verdict');
    const delayInput = $('#lab-delay');
    const delayVal = $('#lab-delay-val');
    const resyncBtn = $('#lab-resync');
    const hostBar = $('[data-bar="host"]');
    const guestBar = $('[data-bar="guest"]');
    const hostTime = $('[data-time="host"]');
    const guestTime = $('[data-time="guest"]');

    const DURATION = 243;
    const LOCKED = 3;

    const state = {
      pos: 71,
      delay: 128,
      locked: true,
      offset: reduce ? LOCKED : 128,
      active: true,
    };

    const format = (seconds) => {
      const safe = Math.max(0, Math.min(DURATION, seconds));
      return `${Math.floor(safe / 60)}:${String(Math.floor(safe % 60)).padStart(2, '0')}`;
    };

    function paint() {
      const settled = state.offset < 6;
      const mode = state.locked ? (settled ? 'LOCKED' : 'SYNCING') : 'CORRECTING';
      const guestPos = Math.max(0, state.pos - state.offset / 1000);

      if (hostBar) hostBar.style.width = `${(state.pos / DURATION) * 100}%`;
      if (guestBar) guestBar.style.width = `${(guestPos / DURATION) * 100}%`;
      if (hostTime) hostTime.textContent = format(state.pos);
      if (guestTime) guestTime.textContent = format(guestPos);
      if (offsetEl) offsetEl.textContent = String(Math.round(state.offset));
      if (guestState) guestState.textContent = mode;
      if (verdict) {
        verdict.innerHTML = `<span class="live-dot"></span> Offset ${Math.round(state.offset)} ms · ${mode.toLowerCase()}`;
      }

      lab.classList.toggle('is-locked', state.locked && settled);
    }

    let last = performance.now();

    function frame(now) {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;

      if (state.active) {
        state.pos += dt;
        if (state.pos >= DURATION) state.pos = 0;

        const goal = state.locked ? LOCKED : state.delay / 2;
        state.offset += (goal - state.offset) * Math.min(1, dt * 3.4);
        if (Math.abs(goal - state.offset) < 0.35) state.offset = goal;

        paint();
      }

      requestAnimationFrame(frame);
    }

    if (delayInput) {
      delayInput.addEventListener('input', () => {
        state.delay = Number(delayInput.value);
        state.locked = false;
        if (delayVal) delayVal.textContent = String(state.delay);
      });
    }

    if (resyncBtn) {
      resyncBtn.addEventListener('click', () => {
        state.locked = true;
      });
    }

    if ('IntersectionObserver' in window) {
      const observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            state.active = entry.isIntersecting;
            if (entry.isIntersecting) last = performance.now();
          });
        },
        { rootMargin: '140px' }
      );

      observer.observe(lab);
    }

    paint();
    requestAnimationFrame(frame);
  }

  /* -------------------------------------------------------------
     Switches
     ------------------------------------------------------------- */

  $$('[data-switch]').forEach((button) => {
    button.addEventListener('click', () => {
      const on = !button.classList.contains('is-on');
      button.classList.toggle('is-on', on);
      button.setAttribute('aria-pressed', on ? 'true' : 'false');

      const pin = button.closest('#pin-demo');
      if (pin) {
        pin.classList.toggle('is-locked', on);
        const state = $('#pin-state', pin);
        if (state) state.textContent = on ? 'Room locked' : 'Open to anyone with the code';
      }
    });
  });

  /* -------------------------------------------------------------
     Typo search demo
     ------------------------------------------------------------- */

  const fuzzy = $('#fuzzy-input');
  const fuzzyOut = $('#fuzzy-out');

  if (fuzzy && fuzzyOut) {
    const heard = $('.search-heard', fuzzyOut);
    const hitTitle = $('.search-meta b', fuzzyOut);

    const run = () => {
      const value = fuzzy.value.trim();
      fuzzyOut.classList.toggle('is-empty', value.length < 2);
      if (heard) heard.textContent = value ? `Heard “${value}”` : 'Start typing a song name';
      if (hitTitle) hitTitle.textContent = /sun|post/i.test(value) ? 'Sunflower' : 'Blinding Lights';
    };

    fuzzy.addEventListener('input', run);
    run();
  }

  /* -------------------------------------------------------------
     Screen rail
     ------------------------------------------------------------- */

  const reel = $('#screens');
  const track = $('#reel-track');
  const fill = $('#reel-fill');
  const nowEl = $('#reel-now');
  const ticks = $$('[data-tick]');

  if (reel && track) {
    let top = 0;
    let range = 1;
    let shift = 0;
    const count = track.children.length;

    const measure = () => {
      const rect = reel.getBoundingClientRect();
      top = rect.top + window.scrollY;
      range = Math.max(1, reel.offsetHeight - window.innerHeight);
      shift = Math.max(0, track.scrollWidth - window.innerWidth);

      if (window.innerWidth <= 980 || reduce) {
        track.style.transform = '';
        shift = 0;
      }
    };

    const update = () => {
      if (!shift) return;

      const p = clamp((window.scrollY - top) / range, 0, 1);
      track.style.transform = `translate3d(${-p * shift}px, 0, 0)`;
      if (fill) fill.style.width = `${p * 100}%`;

      const index = Math.min(count - 1, Math.round(p * (count - 1)));
      if (nowEl) nowEl.textContent = String(index + 1).padStart(2, '0');
      ticks.forEach((tick, i) => tick.classList.toggle('is-active', i === index));
    };

    ticks.forEach((tick) => {
      tick.addEventListener('click', () => {
        const index = Number(tick.dataset.tick);
        window.scrollTo({
          top: top + (index / Math.max(1, count - 1)) * range,
          behavior: reduce ? 'auto' : 'smooth',
        });
      });
    });

    let queued = false;
    window.addEventListener(
      'scroll',
      () => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(() => {
          queued = false;
          update();
        });
      },
      { passive: true }
    );

    window.addEventListener('resize', () => {
      measure();
      update();
    });

    window.addEventListener('load', () => {
      measure();
      update();
    });

    measure();
    update();
  }

  /* -------------------------------------------------------------
     Rename playlist demo
     ------------------------------------------------------------- */

  const renameInput = $('[data-rename-input]');

  if (renameInput) {
    const saved = $('[data-rename-saved]');
    let timer = 0;

    const settle = () => {
      if (!saved) return;
      saved.textContent = renameInput.value.trim() ? 'Saved' : 'Name needed';
      saved.classList.remove('is-saving');
    };

    renameInput.addEventListener('input', () => {
      if (!saved) return;
      const hasName = Boolean(renameInput.value.trim());
      saved.textContent = hasName ? 'Saving…' : 'Name needed';
      saved.classList.toggle('is-saving', hasName);
      window.clearTimeout(timer);
      timer = window.setTimeout(settle, 550);
    });
  }

  /* -------------------------------------------------------------
     Scenario tabs
     ------------------------------------------------------------- */

  const sceneTabs = $$('[data-scene]');
  const panels = $$('[data-panel]');

  sceneTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const index = Number(tab.dataset.scene);

      sceneTabs.forEach((other, i) => {
        other.classList.toggle('is-active', i === index);
        other.setAttribute('aria-selected', i === index ? 'true' : 'false');
      });

      panels.forEach((panel, i) => {
        const on = i === index;
        panel.hidden = !on;
        panel.classList.toggle('is-on', on);
      });
    });
  });

  /* -------------------------------------------------------------
     Download detection
     ------------------------------------------------------------- */

  const detect = $('#dl-detect');

  if (detect) {
    const ua = navigator.userAgent;
    let text = 'Windows 10/11 · x64 detected';

    if (/Android/i.test(ua)) {
      text = 'Android detected · APK below';
    } else if (/iPhone|iPad/i.test(ua)) {
      text = 'iOS not packaged · Android APK below';
    } else if (/Macintosh|Mac OS X/i.test(ua)) {
      text = 'macOS detected · DMG below';
    }

    detect.textContent = text;
  }

  /* -------------------------------------------------------------
     Download tiles
     ------------------------------------------------------------- */

  $$('[data-dl]').forEach((tile) => {
    const size = $('.dl-tile-size', tile);
    if (!size) return;

    const label = size.textContent;
    let busy = 0;
    let clear = 0;

    tile.addEventListener('click', () => {
      window.clearTimeout(busy);
      window.clearTimeout(clear);

      tile.classList.add('is-busy');
      tile.classList.remove('is-done');
      size.textContent = 'Starting download…';

      busy = window.setTimeout(() => {
        tile.classList.remove('is-busy');
        tile.classList.add('is-done');
        size.textContent = 'Download started';
      }, 1200);

      clear = window.setTimeout(() => {
        tile.classList.remove('is-done');
        size.textContent = label;
      }, 3800);
    });
  });
})();


// Preview either appearance without changing the listener's saved preferences.
const winterPreview = document.getElementById('winter-preview');
if (winterPreview) {
  const choices = document.querySelectorAll('.release-themes [data-preview]');
  for (const choice of choices) {
    choice.addEventListener('click', () => {
      const mode = choice.dataset.preview;
      winterPreview.src = 'assets/shots/winter-' + mode + '.png';
      winterPreview.alt = 'Recommended Playlist with sample tracks in ' + mode + ' mode';
      for (const button of choices) {
        button.setAttribute('aria-pressed', String(button === choice));
        button.querySelector('span').classList.toggle('is-on', button === choice);
      }
    });
  }
}
