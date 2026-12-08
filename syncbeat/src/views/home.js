import { ctx } from '../context.js';
import { store } from '../store.js';
import { esc, greeting, icon } from '../util.js';
import { moodTiles, rememberList, trackCard } from '../components.js';

export function renderHome(root) {
  const history = store.data.history.slice(0, 8);
  const favorites = store.data.favorites.slice(0, 8);
  const room = ctx.room();
  const listeners = room ? room.members.filter((member) => member.connected).length : 0;
  rememberList('home-history', history);
  rememberList('home-favorites', favorites);

  const heroTitle = room
    ? `The room is<br><em>live.</em>`
    : `One room.<br>One record.<br><em>No drift.</em>`;

  const heroCopy = room
    ? `Room <b>${esc(room.code)}</b> is open for ${listeners} ${
        listeners === 1 ? 'listener' : 'listeners'
      }. Pick up where the room left off, or pass the code on.`
    : 'A listening room for the internet. Open one, pass the code, and every device lands on the same second — no countdowns, no guessing.';

  const actions = room
    ? `<div class="hero-actions">
         <button class="btn btn-primary" id="home-back-room">${icon('arrow-right')} Back to the room</button>
         <button class="btn btn-ghost" id="home-invite">${icon('qr')} Invite someone</button>
       </div>`
    : `<div class="hero-actions">
         <button class="btn btn-primary" id="home-create">${icon('plus')} Start a room</button>
         <form class="join-inline" id="home-join-form">
           <span class="prefix">CODE</span>
           <input id="home-code" maxlength="80" placeholder="ABC123" autocomplete="off" spellcheck="false" aria-label="Room code" />
           <button class="btn" type="submit">Join</button>
         </form>
       </div>`;

  root.innerHTML = `
    <div class="page">
      <section class="hero home-hero">
        <div class="hero-copy">
          <div class="eyebrow"><span class="live-dot"></span> ${
            room ? `Room ${esc(room.code)} · Live` : 'Side A · Synchronized listening'
          }</div>
          <h1>${heroTitle}</h1>
          <p>${heroCopy}</p>
          ${actions}
          <div class="hero-meta">
            <span>${icon('wifi')} Anywhere on earth</span>
            <span class="dot-sep"></span>
            <span>${icon('lock')} Optional PIN</span>
            <span class="dot-sep"></span>
            <span>${icon('users')} Up to 50 listeners</span>
          </div>
        </div>

        <div class="hero-art">
          <div class="sleeve">
            <div class="sleeve-top"><span>SyncBeat / 001</span><span>${room ? 'On air' : 'Side A'}</span></div>
            <div class="vinyl ${ctx.player.playing && !room ? 'spinning' : ''}"><span class="hole"></span></div>
            <div class="sleeve-bottom"><span>33⅓ RPM</span><span>Stereo</span></div>
            <span class="sleeve-stamp">${room ? 'Live' : 'Ready'}</span>
          </div>
        </div>
      </section>

      ${
        history.length
          ? `<section class="section">
              <div class="section-head">
                <div>
                  <span class="tiny-label">On rotation</span>
                  <h2>Back on the <em>table</em></h2>
                  <p class="sub">${greeting()} — the last few records</p>
                </div>
                <button class="link-btn" data-go="library">Open library ${icon('arrow-right')}</button>
              </div>
              <div class="card-grid">
                ${history.map((track) => trackCard(track, { listId: 'home-history' })).join('')}
              </div>
            </section>`
          : ''
      }

      <section class="section">
        <div class="section-head">
          <div>
            <span class="tiny-label">Stations</span>
            <h2>Pick a <em>frequency</em></h2>
            <p class="sub">Six ways in. One tap starts a search.</p>
          </div>
        </div>
        <div class="mood-grid">${moodTiles()}</div>
      </section>

      ${
        favorites.length
          ? `<section class="section">
              <div class="section-head">
                <div>
                  <span class="tiny-label">Saved</span>
                  <h2>Kept for <em>later</em></h2>
                  <p class="sub">${favorites.length} ${favorites.length === 1 ? 'favorite' : 'favorites'} on this device</p>
                </div>
                <button class="link-btn" data-go="library">Open favorites ${icon('arrow-right')}</button>
              </div>
              <div class="card-grid">
                ${favorites.map((track) => trackCard(track, { listId: 'home-favorites' })).join('')}
              </div>
            </section>`
          : ''
      }

      <section class="section">
        <div class="section-head">
          <div>
            <span class="tiny-label">The ritual</span>
            <h2>How a room <em>works</em></h2>
          </div>
        </div>
        <div class="steps">
          <div class="step">
            <span class="step-num">01</span>
            <div><b>Open the room</b><span>Name yourself. Add a PIN if it should stay private.</span></div>
          </div>
          <div class="step">
            <span class="step-num">02</span>
            <div><b>Pass the code</b><span>One link or a QR scan, and they are in the room.</span></div>
          </div>
          <div class="step">
            <span class="step-num">03</span>
            <div><b>Drop the needle</b><span>Everyone locks to the same second of the same track.</span></div>
          </div>
        </div>
      </section>
    </div>
  `;

  root.querySelector('#home-create')?.addEventListener('click', () => ctx.openCreateRoom());
  root.querySelector('#home-back-room')?.addEventListener('click', () => ctx.navigate('room'));
  root.querySelector('#home-invite')?.addEventListener('click', () => ctx.invite());
  root.querySelector('#home-join-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const value = root.querySelector('#home-code').value;
    ctx.joinRoom(value);
  });
  root.querySelectorAll('[data-go]').forEach((button) => {
    button.addEventListener('click', () => ctx.navigate(button.dataset.go));
  });
}
