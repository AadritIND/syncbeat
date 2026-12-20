/**
 * End-to-end smoke test for the friends backend.
 * Usage: node scripts/smoke.mjs [http://127.0.0.1:8787]
 */

import WebSocket from 'ws';

const base = (process.argv[2] || process.env.FRIENDS_SERVER || 'http://127.0.0.1:8788').replace(/\/+$/, '');
const wsBase = base.replace(/^http/, 'ws');
const stamp = Date.now().toString(36).slice(-6);
const results = [];

function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) throw new Error(`Smoke test failed: ${name} ${detail}`);
}

async function api(path, { method = 'GET', token, body } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  return { status: response.status, data };
}

function openSocket(token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${wsBase}/ws?token=${encodeURIComponent(token)}`);
    const inbox = [];
    const waiters = [];
    ws.on('message', (raw) => {
      const msg = JSON.parse(String(raw));
      const waiter = waiters.find((item) => item.match(msg));
      if (waiter) {
        waiters.splice(waiters.indexOf(waiter), 1);
        waiter.resolve(msg);
      } else {
        inbox.push(msg);
      }
    });
    ws.on('open', () => {
      resolve({
        ws,
        inbox,
        send: (payload) => ws.send(JSON.stringify(payload)),
        waitFor: (match, timeout = 20000) => {
          const found = inbox.findIndex(match);
          if (found >= 0) return Promise.resolve(inbox.splice(found, 1)[0]);
          return new Promise((resolveWait, rejectWait) => {
            const waiter = {
              match,
              resolve: (msg) => {
                clearTimeout(timer);
                resolveWait(msg);
              },
            };
            const timer = setTimeout(() => {
              waiters.splice(waiters.indexOf(waiter), 1);
              rejectWait(new Error('Timed out waiting for socket message'));
            }, timeout);
            waiters.push(waiter);
          });
        },
        close: () => ws.close(),
      });
    });
    ws.on('error', reject);
  });
}

const health = await api('/api/health');
check('health', health.status === 200 && health.data?.ok, `${health.data?.storage}`);

const userA = { username: `alice_${stamp}`, name: 'Alice', avatar: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==' };
const userB = { username: `bob_${stamp}`, name: 'Bob', avatar: '' };

const regA = await api('/api/register', { method: 'POST', body: userA });
const regB = await api('/api/register', { method: 'POST', body: userB });
check('register A', regA.status === 201 && Boolean(regA.data?.token), regA.data?.error || '');
check('register B', regB.status === 201 && Boolean(regB.data?.token), regB.data?.error || '');
const tokenA = regA.data.token;
const tokenB = regB.data.token;
const idA = regA.data.user.id;
const idB = regB.data.user.id;

const dup = await api('/api/register', { method: 'POST', body: { ...userA, username: userA.username.toUpperCase() } });
check('duplicate username rejected', dup.status === 409, dup.data?.code || '');

const sockA = await openSocket(tokenA);
const readyA = await sockA.waitFor((msg) => msg.type === 'ready');
check('socket A ready', readyA.userId === idA);
let sockB = await openSocket(tokenB);
const readyB = await sockB.waitFor((msg) => msg.type === 'ready');
check('socket B ready', readyB.userId === idB);

const add = await api('/api/friends/add', { method: 'POST', token: tokenA, body: { username: userB.username } });
check('friend request sent', add.status === 200 && add.data?.status === 'pending', add.data?.error || '');
const reqEvent = await sockB.waitFor((msg) => msg.type === 'friend_request');
check('friend request event', reqEvent.from?.id === idA);

const socialB = await api('/api/social', { token: tokenB });
const incoming = socialB.data?.incoming || [];
check('incoming request listed', incoming.length === 1 && incoming[0].requestId, '');
const accept = await api('/api/friends/respond', {
  method: 'POST',
  token: tokenB,
  body: { requestId: incoming[0].requestId, accept: true },
});
check('friend request accepted', accept.data?.ok === true, accept.data?.error || '');

const socialA = await api('/api/social', { token: tokenA });
check('friend list populated', socialA.data?.friends?.length === 1 && socialA.data.friends[0].online === true, '');

sockB.close();
const offline = await sockA.waitFor((msg) => msg.type === 'presence' && msg.userId === idB && msg.online === false);
check('offline presence broadcast to friend', offline.online === false);
sockB = await openSocket(tokenB);
await sockB.waitFor((msg) => msg.type === 'ready');
const online = await sockA.waitFor((msg) => msg.type === 'presence' && msg.userId === idB && msg.online === true);
check('online presence broadcast to friend', online.online === true);

const dm = await api('/api/messages', {
  method: 'POST',
  token: tokenA,
  body: { scope: 'dm', targetId: idB, text: 'hello from test' },
});
check('DM send', dm.status === 201 && dm.data?.message?.text === 'hello from test', dm.data?.error || '');
const dmEvent = await sockB.waitFor((msg) => msg.type === 'message' && msg.message?.scope === 'dm');
check('DM realtime event', dmEvent.message.text === 'hello from test');

const track = { id: 'dQw4w9WgXcQ', title: 'Test Song', author: 'Tester', durationSec: 200, thumbnail: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg' };
const share = await api('/api/messages', {
  method: 'POST',
  token: tokenB,
  body: { scope: 'dm', targetId: idA, track },
});
check('song share', share.data?.message?.kind === 'track' && share.data?.message?.track?.id === track.id);

const list = await api('/api/messages?scope=dm&targetId=' + encodeURIComponent(idB), { token: tokenA });
check('DM history', list.data?.messages?.length === 2, `count=${list.data?.messages?.length}`);

const group = await api('/api/groups', {
  method: 'POST',
  token: tokenA,
  body: { name: 'Test Crew', memberIds: [idB] },
});
check('group create', group.status === 201 && Boolean(group.data?.groupId), group.data?.error || '');
const groupId = group.data.groupId;
const groupMsg = await api('/api/messages', {
  method: 'POST',
  token: tokenB,
  body: { scope: 'group', targetId: groupId, text: 'hi group' },
});
check('group message', groupMsg.status === 201, groupMsg.data?.error || '');
const groupEvent = await sockA.waitFor((msg) => msg.type === 'message' && msg.message?.scope === 'group' && msg.message?.text === 'hi group');
check('group realtime event', Boolean(groupEvent.message.id));

sockA.send({ type: 'now_playing', track, playing: true });
const np = await sockB.waitFor((msg) => msg.type === 'now_playing' && msg.userId === idA);
check('now playing broadcast', np.nowPlaying?.track?.id === track.id && np.nowPlaying.playing === true);

const stats = {
  scope: 'week',
  totalMs: 3600000,
  plays: 20,
  uniqueSongs: 12,
  uniqueArtists: 5,
  streak: 3,
  topArtists: [{ name: 'Tester', ms: 1800000, plays: 10 }],
  topSongs: [{ ...track, artist: 'Tester', ms: 900000, plays: 5 }],
};
sockA.send({ type: 'stats', stats });
const changed = await sockB.waitFor((msg) => msg.type === 'profile_changed' && msg.userId === idA);
check('stats profile event', Boolean(changed));
const socialB2 = await api('/api/social', { token: tokenB });
const friendA = socialB2.data.friends.find((item) => item.id === idA);
check('friend now playing + stats visible', friendA?.nowPlaying?.track?.id === track.id && friendA?.stats?.totalMs === 3600000);

sockB.send({ type: 'typing', scope: 'dm', targetId: idA, typing: true });
const typing = await sockA.waitFor((msg) => msg.type === 'typing');
check('typing event', typing.typing === true && typing.userId === idB);

const leave = await api('/api/groups/leave', { method: 'POST', token: tokenB, body: { groupId } });
check('group leave', leave.data?.ok === true);

const remove = await api('/api/friends/remove', { method: 'POST', token: tokenA, body: { userId: idB } });
check('friend remove', remove.data?.ok === true);
const socialA2 = await api('/api/social', { token: tokenA });
check('friend list empty after remove', socialA2.data.friends.length === 0);

sockA.close();
sockB.close();

console.log(`\nAll ${results.length} checks passed.`);
process.exit(0);
