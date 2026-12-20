# syncBeat friends backend

Separate backend for the Friends feature. The room backend on Cloudflare stays
as it is. This server owns profiles, friend requests, presence, direct
messages, groups, now playing and listening stats.

## Recommended free setup

- **Render** (free web service) runs this Node server. Free services stay awake
  while WebSocket messages arrive, so the app sends a ping every 20 seconds
  while someone is connected.
- **Neon** (free Postgres) stores the data. One project gives 1 GB storage and
  never pauses; compute wakes in a few hundred milliseconds.

Limits to know: Render free services sleep after 15 minutes with no traffic and
the first connection after sleep takes about a minute. Neon free allows 100
compute-hours and 5 GB traffic per month.

## Run locally (SQLite, no account needed)

```bash
cd syncbeat/friends-backend
npm install
npm start
```

The server listens on `http://127.0.0.1:8788` and stores data in
`syncbeat/friends-backend/data/friends.sqlite`. Health check:
`http://127.0.0.1:8788/api/health`. (Use `FRIENDS_PORT` to change the local
port. On Render, `PORT` is used automatically.)

In dev, reset local data by deleting `data/friends.sqlite*`.

Smoke test (server must be running):

```bash
npm run smoke
```

## Deploy to Render + Neon

1. Create a Neon project at https://console.neon.tech and copy the connection
   string (it looks like `postgresql://user:pass@host/db?sslmode=require`).
2. Create a Render Web Service at https://dashboard.render.com from this
   repository.
   - Root directory: `syncbeat/friends-backend`
   - Build command: `npm install`
   - Start command: `npm start`
   - Instance type: Free
3. Add environment variables on Render:
   - `DATABASE_URL` = the Neon connection string
   - `NODE_VERSION` = `22` (or newer)
4. Deploy. The server creates its tables on first boot. Check
   `https://<your-service>.onrender.com/api/health`; `storage` should be
   `postgres`.
5. Put the Render URL in the app config (already set to
   `https://syncbeat-friends.onrender.com` for release):
   - Desktop: `syncbeat/electron/config.js` → `DEFAULT_FRIENDS_SERVER`
   - Desktop renderer dev fallback: `syncbeat/renderer/src/lib/friends.js` → `DEFAULT_FRIENDS_SERVER`
   - Android: `syncbeat/mobile/web/native/shim.js` → `FRIENDS_SERVER`
   - Web: `syncbeat/webapp/web/native/shim.js` → `FRIENDS_SERVER`

Run the smoke test against the live server: `node scripts/smoke.mjs https://syncbeat-friends.onrender.com`.

## Endpoints

- `POST /api/register` — `{ username, name, avatar }` → `{ token, user }`
- `GET /api/social` — friends, requests, groups, presence, stats, now playing
- `POST /api/profile` — update name, avatar, username
- `POST /api/friends/add` — `{ username }`
- `POST /api/friends/respond` — `{ requestId, accept }`
- `POST /api/friends/remove` — `{ userId }`
- `GET /api/messages?scope=dm&targetId=...` or `?scope=group&targetId=...`
- `POST /api/messages` — `{ scope, targetId, text, track }`
- `POST /api/groups` — `{ name, memberIds }`
- `POST /api/groups/update` — `{ groupId, name, addIds }` (owner only)
- `POST /api/groups/leave` — `{ groupId }`
- `POST /api/stats` — `{ stats }`
- `POST /api/now-playing` — `{ track, playing }`
- `WS /ws?token=...` — realtime `ready`, `presence`, `message`, `typing`,
  `now_playing`, `friend_request`, `social_changed`, `profile_changed`

Auth is a per-device token stored locally by the app. It is a prototype-level
identity: usernames are unique, but there is no password or email recovery yet.
