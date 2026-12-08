import { ctx } from '../context.js';
import { store } from '../store.js';
import { clamp, esc, fmtTime, icon, initials, avatarGradient, plural } from '../util.js';
import { getTrack, rememberTracks, skeletonRows } from '../components.js';

let rootEl = null;
let activeTab = 'queue';
let lastRoomCode = null;
let addQuery = '';
let addData = null;
let addResultsHtml = '';
let addTimer = null;
let addSeq = 0;
let spectrumRaf = null;
let resizeHandler = null;
let dragIndex = null;
let lastStageTrackId = null;
let lastQueueSignature = '';
let lastPeopleSignature = '';
let lastPanelTab = '';

/* ================================================================
   Entry
   ================================================================ */

export function renderRoom(root) {
  rootEl = root;
  const snapshot = ctx.state.room;
  if (!snapshot?.room) {
    renderLobby(root);
    return;
  }
  if (snapshot.room.code !== lastRoomCode) {
    lastRoomCode = snapshot.room.code;
    activeTab = 'queue';
    addQuery = '';
    addData = null;
    addResultsHtml = '';
    lastStageTrackId = null;
    lastQueueSignature = '';
    lastPeopleSignature = '';
    lastPanelTab = '';
  }
  renderActive(root, snapshot);
}

export function updateRoom() {
  if (!rootEl || !document.body.contains(rootEl)) return;
  const snapshot = ctx.state.room;
  if (!snapshot?.room) {
    stopSpectrum();
    rootEl.innerHTML = '';
    renderLobby(rootEl);
    return;
  }
  if (!rootEl.querySelector('#room-stage')) {
    renderActive(rootEl, snapshot);
    return;
  }
  patchAll(snapshot);
}

export function destroyRoom() {
  stopSpectrum();
  clearTimeout(addTimer);
  addTimer = null;
  addSeq += 1;
  dragIndex = null;
  rootEl = null;
}

/* ================================================================
   Lobby
   ================================================================ */

function renderLobby(root) {
  stopSpectrum();
  const pending = ctx.state.pendingJoin;
  const status = ctx.state.roomStatus;
  const reconnecting = pending && ['connecting', 'reconnecting', 'online'].includes(status?.status);

  root.innerHTML = `
    <div class="page">
      <header class="lobby-head">
        <div>
          <span class="eyebrow"><span class="live-dot"></span> Rooms</span>
          <h1>Your room.<br><em>In sync.</em></h1>
        </div>
        <p>Start a room and share the code. Everyone hears the same track at the same moment — from any network, anywhere in the world.</p>
      </header>

      ${
        pending
          ? `<div class="notice-line">
              <span class="spinner"></span>
              <span>Connecting${pending.code ? ` to room <b>${esc(pending.code)}</b>` : ' and opening your room'}…</span>
              <button class="link-btn" id="cancel-connect" style="margin-left:auto">Cancel</button>
            </div>`
          : ''
      }

      <div class="lobby-grid">
        <article class="lobby-card">
          <div class="lobby-index">Host</div>
          <h2>Start a <em>room</em></h2>
          <p>You hold the needle. Friends anywhere in the world join with a code, an invite link, or a QR scan.</p>
          <button class="btn btn-primary" id="lobby-create" ${reconnecting ? 'disabled' : ''}>
            ${icon('plus')} Open a room
          </button>
        </article>

        <article class="lobby-card">
          <div class="lobby-index">Guest</div>
          <h2>Join with a <em>code</em></h2>
          <p>Got six characters or an invite link? Drop it in and take a seat.</p>
          <form class="lobby-form" id="lobby-join">
            <input id="lobby-code" placeholder="ABC123" maxlength="80" autocomplete="off" spellcheck="false" aria-label="Room code" />
            <button class="btn btn-ghost" type="submit">Join the room</button>
          </form>
        </article>
      </div>

      <div class="steps">
        <div class="step">
          <span class="step-num">01</span>
          <div><b>Open the room</b><span>Add a PIN if it should stay private.</span></div>
        </div>
        <div class="step">
          <span class="step-num">02</span>
          <div><b>Pass the code</b><span>One link or a QR scan.</span></div>
        </div>
        <div class="step">
          <span class="step-num">03</span>
          <div><b>Drop the needle</b><span>Everyone locks to the same second.</span></div>
        </div>
      </div>
    </div>
  `;

  root.querySelector('#lobby-create')?.addEventListener('click', () => ctx.openCreateRoom());
  root.querySelector('#cancel-connect')?.addEventListener('click', () => {
    ctx.api.room.leave();
    ctx.state.pendingJoin = null;
    updateRoom();
  });
  root.querySelector('#lobby-join')?.addEventListener('submit', (event) => {
    event.preventDefault();
    ctx.joinRoom(root.querySelector('#lobby-code').value);
  });
}

/* ================================================================
   Active room shell
   ================================================================ */

function renderActive(root, snapshot) {
  stopSpectrum();
  const room = snapshot.room;

  root.innerHTML = `
    <div class="page">
      <div class="room-head">
        <div>
          <div class="eyebrow"><span class="live-dot"></span> On air · Global relay</div>
          <h1>
            <span class="room-hash">Room</span>
            <span class="room-code" id="room-code">${esc(room.code)}</span>
            <button class="icon-btn" id="room-copy" title="Copy room code">${icon('copy')}</button>
          </h1>
          <div class="room-sub" id="room-sub"></div>
        </div>
        <div class="room-head-actions">
          <button class="btn btn-ghost btn-sm" id="room-invite">${icon('qr')} Invite</button>
          <button class="btn btn-danger btn-sm" id="room-leave">${icon('logout')} Leave</button>
        </div>
      </div>

      <div class="room-grid">
        <section class="stage" id="room-stage">
          <div class="stage-backdrop" id="stage-backdrop"></div>
          <div class="stage-glow"></div>
          <div class="stage-body">
            <div class="stage-vinyl" id="stage-vinyl">
              <div class="vinyl-empty">${icon('music')}</div>
              <span class="hole"></span>
            </div>
            <div class="stage-info">
              <div class="eyebrow" id="stage-eyebrow">Waiting for a track</div>
              <h2 id="stage-title">Nothing playing yet</h2>
              <div class="artist" id="stage-artist">Add a track and the whole room moves together.</div>
              <div class="badge-row" id="stage-badges"></div>
            </div>
          </div>

          <div class="spectrum-wrap"><canvas id="spectrum"></canvas></div>

          <div class="seek">
            <span id="stage-pos">0:00</span>
            <input type="range" id="stage-seek" min="0" max="1000" value="0" style="--fill:0%" aria-label="Seek" />
            <span class="time-right" id="stage-dur">0:00</span>
          </div>

          <div class="transport">
            <button class="t-btn" id="stage-loop" title="Loop">${icon('repeat')}</button>
            <button class="t-btn" id="stage-sync" title="Re-sync playback">${icon('refresh')}</button>
            <button class="play-big" id="stage-play" title="Play / pause">${icon('play')}</button>
            <button class="t-btn" id="stage-next" title="Next track">${icon('next')}</button>
            <button class="t-btn" id="stage-autoplay" title="Autoplay">${icon('bolt')}</button>
          </div>

          <div class="stage-foot">
            <div class="host-tools" id="host-tools"></div>
            <div class="volume-group">
              ${icon('volume')}
              <input type="range" class="volume" id="stage-volume" min="0" max="100" value="${Math.round(
                store.data.volume * 100
              )}" style="--fill:${Math.round(store.data.volume * 100)}%" aria-label="Volume" />
            </div>
          </div>
        </section>

        <aside class="side">
          <div class="tabs" id="room-tabs">
            <button class="tab ${activeTab === 'queue' ? 'active' : ''}" data-tab="queue">Queue</button>
            <button class="tab ${activeTab === 'people' ? 'active' : ''}" data-tab="people">People</button>
            <button class="tab ${activeTab === 'add' ? 'active' : ''}" data-tab="add">Add songs</button>
          </div>
          <div class="panel" id="room-panel"></div>
        </aside>
      </div>
    </div>
  `;

  const stage = root.querySelector('#room-stage');
  const panel = root.querySelector('#room-panel');
  const seek = root.querySelector('#stage-seek');

  root.querySelector('#room-copy').addEventListener('click', () => copyCode(room.code));
  root.querySelector('#room-invite').addEventListener('click', () => ctx.invite());
  root.querySelector('#room-leave').addEventListener('click', () => ctx.leaveRoom());

  root.querySelector('#stage-play').addEventListener('click', () => ctx.playPause());
  root.querySelector('#stage-next').addEventListener('click', () => ctx.nextTrack());
  root.querySelector('#stage-sync').addEventListener('click', () => {
    ctx.roomAction({ type: 'sync_request' });
    ctx.toast('Re-syncing with the room');
  });

  root.querySelector('#stage-loop').addEventListener('click', () => {
    const current = ctx.room()?.loopMode || 'off';
    const next = current === 'off' ? 'queue' : current === 'queue' ? 'track' : 'off';
    if (!ctx.canControl()) return ctx.toast('The host locked playback controls.', 'error');
    ctx.roomAction({ type: 'set_loop_mode', mode: next });
  });

  root.querySelector('#stage-autoplay').addEventListener('click', () => {
    const room = ctx.room();
    if (!room) return;
    if (!ctx.canControl()) return ctx.toast('The host locked playback controls.', 'error');
    ctx.roomAction({ type: 'set_autoplay', enabled: !room.autoplay });
  });

  const volume = root.querySelector('#stage-volume');
  volume.addEventListener('input', () => {
    const value = Number(volume.value) / 100;
    ctx.player.setVolume(value, { muted: store.data.muted });
    store.set({ volume: value, muted: false });
    volume.style.setProperty('--fill', `${volume.value}%`);
  });

  seek.addEventListener('input', () => {
    const room = ctx.room();
    const duration = Number(room?.currentTrack?.durationSec) || ctx.player.getDuration() || 0;
    const position = duration ? (Number(seek.value) / 1000) * duration : 0;
    seek.style.setProperty('--fill', `${(Number(seek.value) / 10).toFixed(2)}%`);
    const label = root.querySelector('#stage-pos');
    if (label) label.textContent = fmtTime(position);
    ctx.state.seekPreview = { position, duration, until: Date.now() + 1000 };
  });

  seek.addEventListener('change', () => {
    const room = ctx.room();
    const duration = Number(room?.currentTrack?.durationSec) || ctx.player.getDuration() || 0;
    if (!duration) return;
    const position = (Number(seek.value) / 1000) * duration;
    ctx.state.seekPreview = null;
    ctx.seekTo(position);
  });

  root.querySelectorAll('[data-tab]').forEach((button) => {
    button.addEventListener('click', () => {
      activeTab = button.dataset.tab;
      lastPanelTab = '';
      root.querySelectorAll('[data-tab]').forEach((tab) => {
        tab.classList.toggle('active', tab.dataset.tab === activeTab);
      });
      renderPanel(true);
      if (activeTab === 'add') {
        setTimeout(() => panel.querySelector('#add-input')?.focus(), 40);
      }
    });
  });

  bindPanel(panel);
  stage.addEventListener('click', (event) => {
    if (event.target.closest('[data-panel-add]')) {
      activeTab = 'add';
      lastPanelTab = '';
      root.querySelectorAll('[data-tab]').forEach((tab) => {
        tab.classList.toggle('active', tab.dataset.tab === activeTab);
      });
      renderPanel(true);
      setTimeout(() => panel.querySelector('#add-input')?.focus(), 40);
    }
    if (event.target.closest('[data-invite-mini]')) ctx.invite();
  });

  patchAll(snapshot);
  startSpectrum();
}

/* ================================================================
   Patching
   ================================================================ */

function patchAll(snapshot) {
  if (!rootEl) return;
  const room = snapshot.room;
  if (!room) return;

  const members = room.members.filter((member) => member.connected);
  const host = room.members.find((member) => member.isHost);
  const hostName = host?.name || 'Host';
  const latency = Number(snapshot.latency) || 0;
  const codeEl = rootEl.querySelector('#room-code');
  if (codeEl) codeEl.textContent = room.code;

  const sub = rootEl.querySelector('#room-sub');
  if (sub) {
    sub.innerHTML = `
      <span>Hosted by <b>${esc(hostName)}</b></span>
      <span class="dot-sep"></span>
      <span>${plural(members.length, 'listener')}</span>
      <span class="dot-sep"></span>
      <span class="sync-quality ${latency > 420 ? 'warn' : ''}">
        ${icon(snapshot.connected ? 'wifi' : 'wifi-off')}
        ${snapshot.connected ? (latency > 420 ? 'synced · high latency' : `synced · ±${Math.max(1, Math.round(latency / 2))} ms`) : 'reconnecting…'}
      </span>
    `;
  }

  patchStage(room, members);
  patchTransport(room, members);
  renderPanel();
}

function patchStage(room, members) {
  const vinyl = rootEl?.querySelector('#stage-vinyl');
  const title = rootEl?.querySelector('#stage-title');
  const artist = rootEl?.querySelector('#stage-artist');
  const eyebrow = rootEl?.querySelector('#stage-eyebrow');
  const badges = rootEl?.querySelector('#stage-badges');
  const duration = rootEl?.querySelector('#stage-dur');
  const play = rootEl?.querySelector('#stage-play');
  if (!vinyl || !title || !artist || !eyebrow || !badges) return;

  const track = room.currentTrack;

  if (track) {
    if (lastStageTrackId !== track.id) {
      lastStageTrackId = track.id;
      const image = track.thumbnail
        ? `<img src="${esc(track.thumbnail)}" alt="" />`
        : `<div class="vinyl-empty">${icon('music')}</div>`;
      vinyl.innerHTML = `${image}<span class="hole"></span>`;
      const backdrop = rootEl?.querySelector('#stage-backdrop');
      if (backdrop) {
        backdrop.style.backgroundImage = track.thumbnail ? `url("${track.thumbnail}")` : '';
      }
      title.textContent = track.title;
      artist.innerHTML = `<b>${esc(track.author || 'YouTube')}</b> · ${fmtTime(track.durationSec)}`;
      eyebrow.textContent = 'Now playing';
    }
    vinyl.classList.toggle('spinning', Boolean(room.isPlaying));

    badges.innerHTML = `
      <span class="badge live">${icon('users')} ${members.length} ${members.length === 1 ? 'listener' : 'listeners'}</span>
      <span class="badge">${icon('wifi')} ${room.isPlaying ? 'in sync' : 'paused'}</span>
      ${room.loopMode !== 'off' ? `<span class="badge">${icon(room.loopMode === 'track' ? 'repeat-one' : 'repeat')} loop ${esc(room.loopMode)}</span>` : ''}
      ${room.autoplay ? `<span class="badge">${icon('bolt')} autoplay</span>` : ''}
      ${room.hostOnlyControls ? `<span class="badge locked">${icon('lock')} host controls</span>` : ''}
    `;
    if (play) {
      play.disabled = false;
      play.innerHTML = icon(room.isPlaying ? 'pause' : 'play');
    }
  } else {
    lastStageTrackId = null;
    vinyl.innerHTML = `<div class="vinyl-empty">${icon('music')}</div><span class="hole"></span>`;
    vinyl.classList.remove('spinning');
    const backdrop = rootEl?.querySelector('#stage-backdrop');
    if (backdrop) backdrop.style.backgroundImage = '';
    title.textContent = 'Nothing playing yet';
    artist.textContent = 'Add a track and the whole room moves together.';
    eyebrow.textContent = 'The room is waiting';
    badges.innerHTML = `
      <span class="badge live">${icon('users')} ${members.length} ${members.length === 1 ? 'listener' : 'listeners'}</span>
      <button class="btn btn-primary btn-sm" data-panel-add style="height:28px;padding:0 12px">${icon('plus')} Find something</button>
    `;
    if (play) {
      play.disabled = true;
      play.innerHTML = icon('play');
    }
  }

  if (duration) {
    const total = Number(track?.durationSec) || ctx.player.getDuration() || 0;
    duration.textContent = total ? fmtTime(total) : '0:00';
  }
}

function patchTransport(room, members) {
  if (!rootEl) return;
  const loop = rootEl.querySelector('#stage-loop');
  const autoplay = rootEl.querySelector('#stage-autoplay');
  const play = rootEl.querySelector('#stage-play');
  const next = rootEl.querySelector('#stage-next');
  const tools = rootEl.querySelector('#host-tools');

  if (loop) {
    loop.classList.toggle('active', room.loopMode !== 'off');
    loop.title = `Loop: ${room.loopMode}`;
    loop.innerHTML = icon(room.loopMode === 'track' ? 'repeat-one' : 'repeat');
  }
  if (autoplay) {
    autoplay.classList.toggle('active', Boolean(room.autoplay));
    autoplay.title = `Autoplay: ${room.autoplay ? 'on' : 'off'}`;
  }
  if (play) play.innerHTML = icon(room.isPlaying ? 'pause' : 'play');
  if (next) next.disabled = !room.currentTrack && !room.queue.length;

  if (tools) {
    if (ctx.isHost()) {
      tools.innerHTML = `
        <button class="chip ${room.hostOnlyControls ? 'on' : ''}" id="host-lock" title="Only the host can control playback">
          ${icon(room.hostOnlyControls ? 'lock' : 'unlock')}
          ${room.hostOnlyControls ? 'Host controls only' : 'Anyone can DJ'}
        </button>
      `;
      tools.querySelector('#host-lock')?.addEventListener('click', () => {
        ctx.roomAction({ type: 'set_host_only', enabled: !room.hostOnlyControls });
      });
    } else if (room.hostOnlyControls) {
      tools.innerHTML = `<span class="badge locked">${icon('lock')} Controls locked by host</span>`;
    } else {
      tools.innerHTML = `<span class="badge">${icon('users')} Anyone can DJ</span>`;
    }
  }
}

/* ================================================================
   Side panel
   ================================================================ */

function queueSignature(room) {
  return room.queue.map((track) => track.id).join(',');
}

function peopleSignature(room) {
  return room.members.map((member) => `${member.clientId}:${member.name}:${member.connected}:${member.isHost}`).join('|');
}

function renderPanel(force = false) {
  const panel = rootEl?.querySelector('#room-panel');
  const room = ctx.room();
  if (!panel || !room) return;

  if (!force && lastPanelTab === activeTab) {
    if (activeTab === 'queue' && lastQueueSignature === queueSignature(room)) return;
    if (activeTab === 'people' && lastPeopleSignature === peopleSignature(room)) return;
    if (activeTab === 'add') return;
  }

  lastPanelTab = activeTab;
  lastQueueSignature = queueSignature(room);
  lastPeopleSignature = peopleSignature(room);

  if (activeTab === 'queue') {
    const queue = room.queue;
    panel.innerHTML = `
      <div class="panel-head">
        <span class="panel-title">Up next${queue.length ? ` · ${queue.length}` : ''}</span>
        <button class="link-btn" data-panel-add>${icon('plus')} Add songs</button>
      </div>
      ${
        queue.length
          ? `<div id="queue-list">${queue.map((track, index) => queueRow(track, index)).join('')}</div>`
          : `<div class="panel-empty">${icon('queue')}<b>The queue is empty</b><span>Add a few tracks so the room never goes quiet.</span></div>`
      }
    `;
  }

  if (activeTab === 'people') {
    const members = room.members;
    panel.innerHTML = `
      <div class="panel-head">
        <span class="panel-title">${plural(members.length, 'person', 'people')} in the room</span>
        <button class="link-btn" data-invite-mini>${icon('qr')} Invite</button>
      </div>
      ${members
        .map((member) => {
          const you = member.clientId === ctx.state.room?.selfId;
          return `
          <div class="person">
            <span class="avatar" style="background:${avatarGradient(member.name)}">${initials(member.name)}</span>
            <div class="person-meta">
              <div class="person-name">
                ${esc(member.name)}
                ${you ? '<span class="you">YOU</span>' : ''}
                ${member.isHost ? `<span class="crown">${icon('crown')}</span>` : ''}
              </div>
              <div class="person-sub">
                <span class="dot ${member.connected ? '' : 'off'}"></span>
                ${member.connected ? 'Listening' : 'Reconnecting'}
              </div>
            </div>
          </div>`;
        })
        .join('')}
      <div class="panel-empty" style="padding-top:22px">
        <span>Everyone's audio is aligned to the room clock, within a few milliseconds.</span>
      </div>
    `;
  }

  if (activeTab === 'add') {
    panel.innerHTML = `
      <div class="panel-head">
        <span class="panel-title">Add to the shared queue</span>
      </div>
      <div class="add-search">
        ${icon('search')}
        <input id="add-input" placeholder="Search songs…" value="${esc(addQuery)}" autocomplete="off" spellcheck="false" />
      </div>
      <div id="add-results">${addResultsHtml || addIdleHtml()}</div>
    `;
    if (addQuery.trim().length >= 2) triggerAddSearch(addQuery);
  }
}

function queueRow(track, index) {
  return `
    <div class="queue-row" draggable="true" data-queue-index="${index}" title="Drag to reorder">
      <span class="grip">${icon('grip')}</span>
      <div class="q-art">${track.thumbnail ? `<img src="${esc(track.thumbnail)}" alt="" style="width:100%;height:100%;object-fit:cover" />` : ''}</div>
      <div class="q-meta">
        <div class="q-title">${esc(track.title)}</div>
        <div class="q-sub">${esc(track.author || 'YouTube')}</div>
      </div>
      <div style="display:flex;align-items:center">
        <button class="icon-btn" data-queue-play="${index}" title="Play now">${icon('play')}</button>
        <button class="icon-btn" data-queue-remove="${index}" title="Remove from queue">${icon('close')}</button>
      </div>
    </div>
  `;
}

function addIdleHtml() {
  return `<div class="panel-empty">${icon('search')}<b>Search for a track</b><span>Anything you add lands in the room queue, in sync for everyone.</span></div>`;
}

function bindPanel(panel) {
  panel.addEventListener('click', (event) => {
    if (event.target.closest('[data-panel-add]')) {
      activeTab = 'add';
      lastPanelTab = '';
      rootEl?.querySelectorAll('[data-tab]').forEach((tab) => {
        tab.classList.toggle('active', tab.dataset.tab === activeTab);
      });
      renderPanel(true);
      setTimeout(() => panel.querySelector('#add-input')?.focus(), 40);
      return;
    }
    if (event.target.closest('[data-invite-mini]')) {
      ctx.invite();
      return;
    }

    const play = event.target.closest('[data-queue-play]');
    if (play) {
      if (!ctx.canControl()) return ctx.toast('The host locked playback controls.', 'error');
      ctx.roomAction({ type: 'play_from_queue', index: Number(play.dataset.queuePlay) });
      return;
    }

    const remove = event.target.closest('[data-queue-remove]');
    if (remove) {
      if (!ctx.canControl()) return ctx.toast('The host locked playback controls.', 'error');
      ctx.roomAction({ type: 'remove_from_queue', index: Number(remove.dataset.queueRemove) });
      return;
    }

    const add = event.target.closest('[data-add-track]');
    if (add) {
      const track = getTrack(add.dataset.addTrack);
      if (!track) return;
      if (!ctx.canControl()) return ctx.toast('The host locked playback controls.', 'error');
      ctx.roomAction({ type: 'add_to_queue', track });
      ctx.toast('Added to the room queue');
      return;
    }
  });

  panel.addEventListener('input', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement) || target.id !== 'add-input') return;
    addQuery = target.value;
    clearTimeout(addTimer);
    if (addQuery.trim().length < 2) {
      addData = null;
      addResultsHtml = '';
      const results = panel.querySelector('#add-results');
      if (results) results.innerHTML = addIdleHtml();
      return;
    }
    addTimer = setTimeout(() => triggerAddSearch(addQuery), 250);
  });

  panel.addEventListener('dragstart', (event) => {
    const row = event.target.closest('[data-queue-index]');
    if (!row) return;
    dragIndex = Number(row.dataset.queueIndex);
    row.classList.add('dragging');
    try {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', String(dragIndex));
    } catch {
      /* ignore */
    }
  });

  panel.addEventListener('dragover', (event) => {
    const row = event.target.closest('[data-queue-index]');
    if (!row || dragIndex === null) return;
    event.preventDefault();
    panel.querySelectorAll('.drag-over').forEach((element) => element.classList.remove('drag-over'));
    row.classList.add('drag-over');
  });

  panel.addEventListener('dragleave', (event) => {
    const row = event.target.closest('[data-queue-index]');
    if (row) row.classList.remove('drag-over');
  });

  panel.addEventListener('drop', (event) => {
    const row = event.target.closest('[data-queue-index]');
    if (!row || dragIndex === null) return;
    event.preventDefault();
    const target = Number(row.dataset.queueIndex);
    const from = dragIndex;
    dragIndex = null;
    panel.querySelectorAll('.dragging, .drag-over').forEach((element) => {
      element.classList.remove('dragging', 'drag-over');
    });
    if (from === target) return;
    if (!ctx.canControl()) return ctx.toast('The host locked playback controls.', 'error');
    ctx.roomAction({ type: 'reorder_queue', oldIndex: from, newIndex: target });
  });

  panel.addEventListener('dragend', () => {
    dragIndex = null;
    panel.querySelectorAll('.dragging, .drag-over').forEach((element) => {
      element.classList.remove('dragging', 'drag-over');
    });
  });
}

async function triggerAddSearch(query) {
  const panel = rootEl?.querySelector('#room-panel');
  if (!panel) return;
  const results = panel.querySelector('#add-results');
  const token = ++addSeq;
  if (results && !results.querySelector('.add-row')) results.innerHTML = skeletonRows(4);

  let response;
  try {
    response = await ctx.api.search(query);
  } catch {
    response = { ok: false };
  }
  if (token !== addSeq || !rootEl) return;
  if (!response?.ok) {
    addResultsHtml = `<div class="panel-empty">${icon('wifi-off')}<b>Search failed</b><span>Check your connection and try again.</span></div>`;
  } else {
    addData = response.results || [];
    rememberTracks(addData);
    addResultsHtml = addData.length
      ? addData
          .map(
            (track) => `
        <div class="add-row">
          <div class="q-art">${track.thumbnail ? `<img src="${esc(track.thumbnail)}" alt="" style="width:100%;height:100%;object-fit:cover" />` : ''}</div>
          <div class="q-meta">
            <div class="q-title">${esc(track.title)}</div>
            <div class="q-sub">${esc(track.author || 'YouTube')} · ${fmtTime(track.durationSec)}</div>
          </div>
          <button class="icon-btn" data-add-track="${esc(track.id)}" title="Add to queue">${icon('plus')}</button>
        </div>`
          )
          .join('')
      : `<div class="panel-empty">${icon('search')}<b>No matches</b><span>Try a different spelling — we will still find the closest track.</span></div>`;
  }

  const container = rootEl?.querySelector('#add-results');
  if (container) container.innerHTML = addResultsHtml;
}

/* ================================================================
   Live spectrum + progress
   ================================================================ */

function startSpectrum() {
  stopSpectrum();
  const canvas = rootEl?.querySelector('#spectrum');
  if (!canvas) return;
  const context = canvas.getContext('2d');
  if (!context) return;

  const resize = () => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
  };
  resize();
  resizeHandler = resize;
  window.addEventListener('resize', resize);

  const draw = () => {
    spectrumRaf = requestAnimationFrame(draw);
    if (!canvas.isConnected) return;
    if (!canvas.width || !canvas.height) resize();
    const width = canvas.width;
    const height = canvas.height;
    if (!width || !height) return;

    const data = ctx.player.spectrum();
    let peak = 0;
    if (data) {
      for (let index = 0; index < data.length; index += 1) {
        if (data[index] > peak) peak = data[index];
      }
    }
    const hasSignal = Boolean(data) && peak > 8;
    const playing = ctx.room()?.isPlaying || ctx.player.playing;
    context.clearRect(0, 0, width, height);

    const bars = 56;
    const gap = 2.5 * (height / 86 || 1);
    const barWidth = Math.max(1, (width - gap * (bars - 1)) / bars);
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#ff5a45';

    for (let index = 0; index < bars; index += 1) {
      let value;
      if (hasSignal && data) {
        const from = Math.floor((index / bars) * data.length * 0.72);
        value = data[from] / 255;
      } else {
        // Muted output or no analyser: keep the stage alive with a soft
        // synthetic wave instead of collapsing to a flat line.
        const t = performance.now() / 600;
        value = 0.2 + 0.16 * Math.sin(index * 0.52 + t) + 0.08 * Math.sin(index * 0.17 - t * 1.4);
      }
      if (!playing) value *= 0.24;
      const barHeight = Math.max(2, value * height * 0.94);
      const x = index * (barWidth + gap);
      const y = height - barHeight;

      context.globalAlpha = 0.35 + Math.min(0.65, value);
      context.fillStyle = accent;
      context.fillRect(x, y, barWidth, barHeight);
    }
  };
  draw();
}

function stopSpectrum() {
  if (spectrumRaf) cancelAnimationFrame(spectrumRaf);
  spectrumRaf = null;
  if (resizeHandler) window.removeEventListener('resize', resizeHandler);
  resizeHandler = null;
}

export function updateStageProgress() {
  if (!rootEl || ctx.state.view !== 'room') return;
  const room = ctx.room();
  if (!room) return;
  const seek = rootEl.querySelector('#stage-seek');
  if (!seek) return;

  const track = room.currentTrack;
  const duration = Number(track?.durationSec) || ctx.player.getDuration() || 0;
  let position = track ? ctx.expectedRoomPosition() : 0;

  const preview = ctx.state.seekPreview;
  if (preview && preview.until > Date.now()) {
    position = preview.position;
  } else if (preview && preview.until <= Date.now()) {
    ctx.state.seekPreview = null;
  }

  const ratio = duration > 0 ? clamp(position / duration, 0, 1) : 0;
  if (document.activeElement !== seek) {
    seek.value = String(Math.round(ratio * 1000));
    seek.style.setProperty('--fill', `${(ratio * 100).toFixed(2)}%`);
  }
  const pos = rootEl.querySelector('#stage-pos');
  if (pos) pos.textContent = fmtTime(position);
  const dur = rootEl.querySelector('#stage-dur');
  if (dur && duration > 0) dur.textContent = fmtTime(duration);

  const vinyl = rootEl.querySelector('#stage-vinyl');
  if (vinyl) vinyl.classList.toggle('spinning', Boolean(room.isPlaying));
}

async function copyCode(code) {
  try {
    await navigator.clipboard.writeText(code);
    ctx.toast(`Room code ${code} copied`);
  } catch {
    ctx.toast('Could not copy the code.', 'error');
  }
}
