import { ctx } from '../context.js';
import { store } from '../store.js';
import { esc, icon, isPrivateServerUrl } from '../util.js';
import { modalHead } from '../components.js';

const ACCENTS = [
  { id: 'ember', label: 'Coral' },
  { id: 'cobalt', label: 'Sky' },
  { id: 'moss', label: 'Teal' },
];

export function openSettings() {
  const version = esc(ctx.appInfo?.version || '2.0.0');
  const defaultServer = String(ctx.appInfo?.defaultServer || '').trim();

  const { el, close } = ctx.openModal(
    `
    ${modalHead('Preferences', 'The details, kept on this device.')}

    <div class="field">
      <label>Display name</label>
      <input class="input" id="set-name" maxlength="24" value="${esc(store.data.name)}" placeholder="Listener" autocomplete="off" />
      <div class="field-hint">This is what friends see when you join a room.</div>
    </div>

    <div class="field">
      <label>Accent</label>
      <div class="accent-row" id="accent-row">
        ${ACCENTS.map(
          (accent) => `
          <button
            class="accent-swatch accent-${accent.id} ${store.data.accent === accent.id ? 'active' : ''}"
            data-accent="${accent.id}"
            title="${esc(accent.label)}"
            aria-label="${esc(accent.label)}"
          ></button>`
        ).join('')}
      </div>
    </div>

    <div class="field">
      <label>Room server <span style="color:var(--muted);font-weight:400">· advanced</span></label>
      <input
        class="input"
        id="set-server"
        value="${esc(store.data.serverUrl)}"
        placeholder="${esc(defaultServer || 'https://syncbeat-rooms.aadritchandravanci23.workers.dev')}"
        spellcheck="false"
        autocomplete="off"
      />
      <div class="field-hint">Leave empty to use syncBeat Cloud. A room code then works on any Wi-Fi, anywhere in the world. Only set this if you run your own syncBeat room relay.</div>
    </div>

    <div class="field">
      <label>Shortcuts</label>
      <div class="kbd-list">
        <div class="kbd-row"><span>Play / pause</span><kbd>Space</kbd></div>
        <div class="kbd-row"><span>Jump to search</span><kbd>Ctrl K</kbd></div>
        <div class="kbd-row"><span>Next / previous track</span><kbd>Ctrl ← →</kbd></div>
        <div class="kbd-row"><span>Close a dialog</span><kbd>Esc</kbd></div>
        <div class="kbd-row"><span>Media keys</span><kbd>Play · Next · Prev</kbd></div>
      </div>
    </div>

    <div class="about-block">
      <img src="/assets/logo-mark.svg" alt="syncBeat logo" />
      <div>
        <div class="about-name">syncBeat <span class="about-version">v${version}</span></div>
        <div class="about-version">Listen together, perfectly in sync.</div>
      </div>
      <button class="link-btn update-check" id="check-updates" type="button">${icon('refresh')} Check for updates</button>
    </div>

    <div class="modal-actions">
      <button class="btn btn-ghost" data-close>Close</button>
      <button class="btn btn-primary" id="save-settings">Save changes</button>
    </div>
  `,
    { wide: true }
  );

  el.querySelector('#accent-row').addEventListener('click', (event) => {
    const swatch = event.target.closest('[data-accent]');
    if (!swatch) return;
    const accent = swatch.dataset.accent;
    document.documentElement.dataset.accent = accent;
    store.set({ accent });
    el.querySelectorAll('[data-accent]').forEach((button) => {
      button.classList.toggle('active', button.dataset.accent === accent);
    });
  });

  el.querySelector('#save-settings').addEventListener('click', async () => {
    const nameInput = el.querySelector('#set-name');
    const serverInput = el.querySelector('#set-server');
    const name = nameInput.value.trim() || 'Listener';
    let serverUrl = serverInput.value.trim();
    if (isPrivateServerUrl(serverUrl)) {
      serverUrl = '';
      serverInput.value = '';
      ctx.toast?.('Local addresses only work on one network — using syncBeat Cloud instead.');
    }
    store.set({ name, serverUrl });
    try {
      await ctx.api.room.setServer(serverUrl);
    } catch {
      /* non-fatal */
    }
    ctx.updateShell?.();
    close();
    ctx.toast('Settings saved');
  });

  const nameInput = el.querySelector('#set-name');
  nameInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') el.querySelector('#save-settings').click();
  });

  const checkButton = el.querySelector('#check-updates');
  checkButton?.addEventListener('click', async () => {
    if (!ctx.api.updates) {
      ctx.toast?.('Updates are not available in this build.');
      return;
    }
    const label = checkButton.innerHTML;
    checkButton.disabled = true;
    checkButton.textContent = 'Checking…';
    try {
      const result = await ctx.api.updates.check();
      if (result?.status === 'unsupported') ctx.toast?.('Mac builds install from a fresh download.');
      else if (!result?.enabled) ctx.toast?.('Update checks run in the installed build.');
      else if (result.status === 'available') {
        ctx.clearUpdateDismissal?.();
        ctx.toast?.(`syncBeat ${result.version} is available`);
      }
      else if (result.status === 'current') ctx.toast?.("You're on the latest version");
      else if (result.status === 'error') ctx.toast?.(result.error || 'Could not check for updates', 'error');
      else ctx.toast?.('Checking for updates…');
    } catch {
      ctx.toast?.('Could not check for updates', 'error');
    } finally {
      checkButton.disabled = false;
      checkButton.innerHTML = label;
    }
  });
}
