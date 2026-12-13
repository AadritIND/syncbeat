# syncBeat web app

syncBeat in a browser tab, for people who do not want to install anything. It is
the same renderer as the desktop app, with a browser bridge in place of
Electron.

- **URL:** https://syncbeatt.vercel.app/app/
- **Source of truth:** `syncbeat/src/` (renderer) and `syncbeat/electron/youtube.js`
- **Build output:** `website/app/` (generated, served by the site)
- **Relay:** `webapp-worker/` (Cloudflare Worker)

## What stays on the device

Favorites, playlists, history, listening stats, searches, volume and the display
name live in `localStorage` under `syncbeat:v2`. Nothing is sent to a server.
There is no account and no sync between devices. Clearing site data removes the
library.

The web app also remembers the last room for 30 minutes, so a reload rejoins it.

## What needs the network

- YouTube search, suggestions, related tracks and audio go through the syncBeat
  web relay. The browser cannot call YouTube's InnerTube API directly (CORS),
  and a googlevideo URL only works for the IP that asked for it, so the relay
  resolves the stream and forwards the bytes.
- Rooms use the public room relay, exactly like the desktop app. Audio never
  passes through it.

## Build

```bash
npm run web:build
```

The script copies `syncbeat/src/` to `website/app/`, adds the browser bridge
(`web/native/`), ports `electron/youtube.js` to the relay, points the audio
element at the relay stream URL, and fixes asset paths for the `/app/` prefix.

Run the site to try it:

```bash
node website/server.mjs          # http://127.0.0.1:4173/app/
```

## Relay

```bash
npm run web:dev      # local worker
npm run web:deploy   # production worker
```

Production: `https://syncbeat-web.aadritchandravanci23.workers.dev`

| Method | Path                 | Purpose                                          |
| ------ | -------------------- | ------------------------------------------------ |
| `GET`  | `/health`            | Health probe                                     |
| `POST` | `/api/relay`         | Pass one youtubei request through (search/next/player) |
| `GET`  | `/api/suggest?q=`    | YouTube search suggestions                       |
| `GET`  | `/api/stream/<id>`   | Resolve and stream the audio, Range supported    |

Allowed browser origins: `https://syncbeat*.vercel.app` and localhost. Stream
requests from other origins are refused with 403. If the site moves to a custom
domain, add it to `allowOrigin()` in `webapp-worker/src/index.js`.

## Limits

- Downloads for offline listening need the desktop or Android app. The web app
  plays online only.
- The invite dialog has no QR image in the browser; the code and link work.
- Background playback stops when the tab is closed. Browsers may pause audio in
  a hidden tab on battery saver.
