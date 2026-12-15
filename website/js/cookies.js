/* ================================================================
   syncBeat — cookie consent
   Shows a small notice, stores the choice in one cookie, and loads
   Vercel Web Analytics only after the visitor accepts.
   ================================================================ */

(() => {
  'use strict';

  const NAME = 'sb_consent';
  const MAX_AGE = 60 * 60 * 24 * 365;
  const ANALYTICS = '/_vercel/insights/script.js';

  const readChoice = () => {
    const hit = document.cookie.split('; ').find((row) => row.startsWith(`${NAME}=`));
    return hit ? decodeURIComponent(hit.slice(NAME.length + 1)) : '';
  };

  const saveChoice = (value) => {
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${NAME}=${value}; Max-Age=${MAX_AGE}; Path=/; SameSite=Lax${secure}`;
  };

  function loadAnalytics() {
    if (window.__sbAnalytics) return;
    window.__sbAnalytics = true;

    window.va = window.va || function () {
      (window.vaq = window.vaq || []).push(arguments);
    };

    const tag = document.createElement('script');
    tag.defer = true;
    tag.src = ANALYTICS;
    tag.setAttribute('data-sb-analytics', '');
    document.head.appendChild(tag);
  }

  function removeAnalytics() {
    const tag = document.querySelector('script[data-sb-analytics]');
    if (tag) tag.remove();
    window.__sbAnalytics = false;
  }

  const banner = document.createElement('div');
  banner.className = 'cookie';
  banner.hidden = true;
  banner.innerHTML = `
    <div class="cookie-card" role="dialog" aria-modal="false" aria-label="Cookie choice">
      <div class="cookie-copy">
        <span class="cookie-kicker"><i></i> COOKIES</span>
        <b>One cookie remembers this choice.</b>
        <p>
          syncBeat sets no advertising cookies. Page counts are aggregate and cookieless, and they
          load only if you accept. Read the <a href="privacy.html#cookies">cookie policy</a>.
        </p>
      </div>
      <div class="cookie-actions">
        <button class="btn btn-brand btn-sm" type="button" data-cookie="all">Accept all</button>
        <button class="btn btn-soft btn-sm" type="button" data-cookie="essential">Necessary only</button>
      </div>
    </div>
  `;

  function show() {
    banner.hidden = false;
    requestAnimationFrame(() => banner.classList.add('is-on'));
  }

  function hide() {
    banner.classList.remove('is-on');
    window.setTimeout(() => {
      banner.hidden = true;
    }, 420);
  }

  function choose(value) {
    saveChoice(value);
    hide();
    if (value === 'all') loadAnalytics();
    else removeAnalytics();
  }

  banner.addEventListener('click', (event) => {
    const pick = event.target.closest('[data-cookie]');
    if (!pick) return;
    choose(pick.getAttribute('data-cookie'));
  });

  window.sbCookies = { open: show, choose, choice: readChoice };

  function addFooterLink() {
    const foot =
      document.querySelector('.legal-foot-links') || document.querySelector('.foot-bottom');
    if (!foot || foot.querySelector('[data-cookie-settings]')) return;

    const link = document.createElement('a');
    link.href = '#';
    link.setAttribute('data-cookie-settings', '');
    link.textContent = 'Cookie settings';
    foot.appendChild(link);
  }

  function boot() {
    document.body.appendChild(banner);
    addFooterLink();

    const choice = readChoice();
    if (choice === 'all') loadAnalytics();
    else if (!choice) show();
    else removeAnalytics();

    document.addEventListener('click', (event) => {
      const trigger = event.target.closest('[data-cookie-settings]');
      if (!trigger) return;
      event.preventDefault();
      show();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
