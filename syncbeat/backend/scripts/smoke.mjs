import WebSocket from 'ws';

const base = process.argv[2] || 'https://syncbeat-rooms.aadritchandravanci23.workers.dev';
const httpBase = base.replace(/\/$/, '');
const wsBase = httpBase.replace(/^http/, 'ws');

function clientId(suffix) {
  return `s_smoketest${String(suffix).padStart(4, '0')}`;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function probeGone(code) {
  return new Promise((resolve) => {
    const ws = new WebSocket(`${wsBase}/ws?room=${code}`, {
      headers: { 'User-Agent': 'syncBeat/2.1 (smoke test)' },
    });
    let settled = false;
    const timer = setTimeout(() => done(false), 4000);
    function done(gone) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws.terminate();
      } catch {
        /* ignore */
      }
      resolve(gone);
    }
    ws.on('open', () => done(false));
    ws.on('unexpected-response', (_request, response) => {
      response.resume();
      done(response.statusCode === 404 || response.statusCode === 410);
    });
    ws.on('error', (error) => {
      done(/404|not found|Unexpected server response/i.test(error.message));
    });
    ws.on('close', () => done(false));
  });
}

async function waitForRoomGone(code) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (await probeGone(code)) return true;
    await delay(300);
  }
  return false;
}

function connect(code, { name, pin, id }) {
  const ws = new WebSocket(`${wsBase}/ws?room=${code}`, {
    headers: { 'User-Agent': 'syncBeat/2.1 (smoke test)' },
  });
  const messages = [];
  const waiters = [];
  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    messages.push(msg);
    for (const waiter of [...waiters]) {
      if (waiter.match(msg)) {
        waiters.splice(waiters.indexOf(waiter), 1);
        waiter.resolve(msg);
      }
    }
  });
  const waitFor = (match, timeout = 12000) =>
    new Promise((resolve, reject) => {
      const found = messages.find(match);
      if (found) return resolve(found);
      const timer = setTimeout(() => {
        reject(new Error(`Timed out waiting for ${name}`));
      }, timeout);
      waiters.push({
        match,
        resolve: (msg) => {
          clearTimeout(timer);
          resolve(msg);
        },
      });
    });
  ws.on('open', () => {
    ws.send(
      JSON.stringify({
        type: 'join_room',
        clientId: id,
        name,
        code,
        ...(pin ? { pin } : {}),
      })
    );
  });
  return { ws, messages, waitFor };
}

const created = await fetch(`${httpBase}/api/rooms`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ clientId: clientId(1), name: 'Host', pin: '4321' }),
});
const room = await created.json();
if (!created.ok) throw new Error(`create failed: ${JSON.stringify(room)}`);
console.log('created room', room.code);

const host = connect(room.code, { name: 'Host', pin: '4321', id: clientId(1) });
const hostJoined = await host.waitFor((m) => m.type === 'joined');
console.log('host joined', hostJoined.selfId, hostJoined.state.members.length);

const guest = connect(room.code, { name: 'Guest', pin: '4321', id: clientId(2) });
const guestJoined = await guest.waitFor((m) => m.type === 'joined');
console.log('guest joined', guestJoined.selfId, guestJoined.state.members.length);

const badPin = connect(room.code, { name: 'Nope', pin: '0000', id: clientId(3) });
const bad = await badPin.waitFor((m) => m.type === 'error');
console.log('bad pin error', bad.code, bad.message);
badPin.ws.close();

host.ws.send(
  JSON.stringify({
    type: 'play_track',
    track: {
      id: '4NRXx6U8ABQ',
      title: 'Blinding Lights',
      author: 'The Weeknd',
      durationSec: 200,
      thumbnail: 'https://i.ytimg.com/vi/4NRXx6U8ABQ/hqdefault.jpg',
    },
  })
);
const hostState = await host.waitFor(
  (m) => m.type === 'room_state' && m.state.currentTrack?.id === '4NRXx6U8ABQ'
);
const guestState = await guest.waitFor(
  (m) => m.type === 'room_state' && m.state.currentTrack?.id === '4NRXx6U8ABQ'
);
console.log(
  'play synced',
  hostState.state.isPlaying,
  guestState.state.currentTrack.title,
  'members',
  guestState.state.members.length,
  'host',
  hostState.state.hostClientId === hostJoined.selfId
);

host.ws.send(JSON.stringify({ type: 'add_to_queue', track: { id: 'fHI8X4OXluQ', title: 'Queued', author: 'T', durationSec: 100 } }));
const queued = await guest.waitFor(
  (m) => m.type === 'room_state' && m.state.queue.some((t) => t.id === 'fHI8X4OXluQ')
);
console.log('queue synced', queued.state.queue.length);

guest.ws.close();
await delay(900);

const guest2 = connect(room.code, { name: 'Guest 2', pin: '4321', id: clientId(4) });
const guest2Joined = await guest2.waitFor((m) => m.type === 'joined');
console.log('room survives while host present', guest2Joined.state.members.length >= 2);

host.ws.close();
await delay(900);
guest2.ws.send(JSON.stringify({ type: 'sync_request' }));
await guest2.waitFor((m) => m.type === 'room_state');
console.log('room survives with one listener', true);

guest2.ws.close();
const gone = await waitForRoomGone(room.code);
console.log('empty room deleted', gone);
if (!gone) throw new Error('Room still exists after the last listener left');
console.log('OK');
