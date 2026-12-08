# syncBeat room backend

This is the hosted relay behind syncBeat rooms. It runs on **Cloudflare Workers +
Durable Objects**, so a six-character room code resolves to the same room for
everyone on the internet — no port forwarding, no LAN-only relay, no VPN.

Audio never passes through this server. The desktop app streams YouTube audio
directly; the backend only synchronizes room state (track, play/pause position,
queue, members, PIN gate).

- **Production URL:** https://syncbeat-rooms.aadritchandravanci23.workers.dev
- **Transport:** WebSocket per room (`/ws?room=CODE`) backed by one Durable Object per room
- **Storage:** Durable Object SQLite, WebSocket hibernation enabled
- **Free plan compatible:** `new_sqlite_classes` migration in `wrangler.toml`

## API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Health/version probe |
| `POST` | `/api/rooms` | Allocate a globally unique room code (`{ clientId, name, pin? }`) |
| `GET` | `/ws?room=CODE` | WebSocket upgrade; routes to that room's Durable Object |
| `GET` | `/?room=CODE` | Small invite landing page for a room |

Room WebSocket messages are the same protocol the desktop app already spoke:
`join_room`, `leave_room`, `room_state`, `joined`, `play_track`,
`add_to_queue`, `play_from_queue`, `remove_from_queue`, `reorder_queue`,
`play`, `pause`, `seek`, `next_track`, `track_ended`, `track_ready`,
`sync_request`, `set_loop_mode`, `set_autoplay`, `set_host_only`, `ping`/`pong`.

## Deploy

```powershell
cd syncbeat/backend
npx wrangler login       # once per machine
npx wrangler deploy
```

Wrangler prints the deployed `https://<name>.<account>.workers.dev` URL. If it
differs from the production URL above, update `DEFAULT_ROOM_SERVER` in
`electron/config.js` and the placeholder in `src/views/settings.js`.

Deploy from the repository root instead:

```powershell
npm run backend:deploy
```

## Local development

```powershell
cd syncbeat/backend
npx wrangler dev
```

Then point the desktop app at `http://127.0.0.1:8787` in Preferences, or run:

```powershell
$env:SYNCBEAT_ROOM_SERVER = 'http://127.0.0.1:8787'
npm start
```

## Smoke test

With the backend deployed (or `wrangler dev` running):

```powershell
npm run backend:smoke
# or against another deployment:
node backend/scripts/smoke.mjs https://your-worker.workers.dev
```

The script creates a room, joins with a guest, verifies PIN rejection for a bad
PIN, starts a track, verifies both clients receive the same room state, and
checks the shared queue.

## Limits

- 50 members per room
- 100 tracks in the queue
- 20-track history
- 6-character codes from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (no `0/O` or `1/I`)
- Rooms are destroyed as soon as the last listener disconnects: room state, queue, history and PIN are deleted from Durable Object storage, and the code is freed for reuse. A newly allocated room that is never joined expires after 60 seconds.
- 45-second cleanup for dropped members while at least one listener remains
- 8-second prepare barrier before a multi-listener track starts
