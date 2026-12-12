# syncBeat

Listen together, perfectly in sync. syncBeat turns a song into a room: one
person hosts, everyone else joins with a six-character code (or a link, or a QR),
and every player locks to the same second. The app runs on Windows desktop and
Android.

This repository holds five things:

| Folder              | What it is                                                        |
| ------------------- | ----------------------------------------------------------------- |
| `syncbeat/`         | The Electron desktop app (renderer + main process)                |
| `syncbeat/mobile/`  | The Android app: Capacitor shell + Media3 playback service        |
| `syncbeat/backend/` | The hosted room relay: Cloudflare Workers + Durable Objects       |
| `downloads-worker/` | Cloudflare Worker that accelerates installer downloads            |
| `website/`          | The marketing and download site (static HTML/CSS/JS, no build)    |

Audio never passes through the relay. The app streams YouTube audio locally and
the relay only keeps room state: current track, play/pause position, queue,
members, and the optional PIN gate. Songs can also be downloaded on Windows and
Android; saved audio plays from app-private storage with no connection. When the last listener leaves, the room is
deleted from the relay immediately and its code is released.

- **App downloads:** https://syncbeatt.vercel.app/#download
- **Android APK:** https://github.com/AadritIND/syncbeat/releases/download/v2.2.1/syncbeat-android-2.2.1.apk
- **GitHub:** https://github.com/AadritIND/syncbeat
- **Room relay:** https://syncbeat-rooms.aadritchandravanci23.workers.dev
- **Download relay:** https://syncbeat-downloads.aadritchandravanci23.workers.dev

## Requirements

- **Node.js 20 or newer** and npm (Electron 38 and electron-builder 26; developed on Node 24).
- **Windows 10 or 11 x64** to run the packaged builds. Development works on any
  platform Electron supports, but only Windows x64 is packaged and tested.

## Desktop app

```bash
cd syncbeat
npm install
npm start          # run from source
```

Build the installers (output goes to `syncbeat/dist/`):

```bash
npm run dist            # portable + NSIS installer
npm run dist:portable   # portable only
npm run icons           # regenerate assets/icon.ico from the source mark
```

The artifacts are:

- `syncBeat-Setup-2.2.0.exe` — NSIS installer, start menu entry, desktop
  shortcut, uninstaller.
- `syncBeat-2.2.0-portable.exe` — a single executable, no installation.

## Android app

`syncbeat/mobile/` is a Capacitor shell around the same renderer. ExoPlayer runs
inside a foreground `MediaSessionService`, so audio keeps playing with lock-screen
and notification controls. Search and stream resolution use native OkHttp.

```bash
cd syncbeat/mobile
npm install
npm run build:web        # renderer + native bridge -> www/
npx cap sync android
cd android && ./gradlew.bat assembleRelease
```

The signed APK is written to
`syncbeat/mobile/android/app/build/outputs/apk/release/app-release.apk`. The
publishable copy is `syncbeat/mobile/dist/syncbeat-android-2.2.1.apk`.

Android updates itself from inside the app. On launch and every hour it reads
the latest GitHub Release, and when a newer APK is there it shows a full-screen
popup. The download runs in the app; Android asks once to allow syncBeat to
install apps, then the installer opens by itself. No manual APK download is
needed.

Release signing reads `syncbeat/mobile/android/keystore.properties` and
`syncbeat/mobile/android/keystore/syncbeat-release.p12`. Both are git-ignored.
Keep a backup: Android will not install an update signed with a different key.

Requirements for the Android build: JDK 21, Android SDK platform 37 and
build-tools 37, with `JAVA_HOME` and `ANDROID_HOME` set. Full notes are in
[`syncbeat/mobile/README.md`](syncbeat/mobile/README.md).

### Updates

Packaged builds check a static feed eight seconds after launch and every six
hours after that: `https://syncbeat-downloads.aadritchandravanci23.workers.dev/latest.yml`.
When the feed announces a newer `version` than the running app, a popup appears
with the release version. **Download update** fetches the installer in the
background and then offers **Restart & update** (installs silently, keeping
preferences). Portable builds cannot replace themselves, so their popup opens
the download page instead.

The feed address lives in `package.json` under `build.publish`. It can be
overridden at runtime with `SYNCBEAT_UPDATE_URL` (handy for testing against a
local server), and `SYNCBEAT_FAKE_UPDATE=2.2.0` shows the popup without
publishing anything.

The download Worker serves `latest.yml` and rewrites its installer and blockmap
links to the matching GitHub Release, so the app downloads the large file
directly from GitHub.

App source layout:

- `electron/` — main process, preload bridge, room WebSocket client, YouTube
  resolution helpers, config.
- `src/` — renderer: `app.js`, views, player, store, components, styles.
- `scripts/` — icon generation.

The current builds are **not code-signed**, so Windows SmartScreen shows an
unknown-publisher warning. Verify the SHA-256 published on the download page
before running if you want to be sure of the file's integrity.

## Rooms backend

Rooms live in syncBeat Cloud, so a code works between any two internet
connections — no LAN server to start, no port to forward.

```bash
cd syncbeat/backend
npx wrangler dev       # local relay
npx wrangler deploy    # production (requires wrangler login)
```

The production endpoint is
`https://syncbeat-rooms.aadritchandravanci23.workers.dev`. The app's Preferences
let a user point at a different public relay. Full API reference, WebSocket
message protocol and deployment notes are in
[`syncbeat/backend/README.md`](syncbeat/backend/README.md).

## Download Worker

`downloads-worker/` keeps a stable update-feed URL in front of the GitHub
Release assets. It streams legacy asset links, supports resumable byte-range
downloads, and rewrites `latest.yml` so updaters download the installer and
blockmap straight from GitHub. No R2 bucket or other binding is required.

```bash
npm run downloads:dev      # local worker
npm run downloads:deploy   # production Worker
```

The Worker is deployed at
`https://syncbeat-downloads.aadritchandravanci23.workers.dev`. Installer links on
the site point straight at the GitHub Release assets.

## Website

`website/` is plain HTML, CSS and JavaScript with no framework and no build
step. Fonts and images are served locally from `website/assets/`. It is deployed
to Vercel at **https://syncbeatt.vercel.app/**.

```bash
node website/server.mjs           # http://127.0.0.1:4173
PORT=8080 node website/server.mjs # different port
```

`website/server.mjs` is a small static file server with byte-range support, so
large local downloads resume and stream correctly.

Site structure:

- `index.html` — landing page: hero, feature sections, app screenshots, specs,
  download, FAQ.
- `song-player.html`, `room-sync-song-player.html`,
  `listen-to-music-together.html` — long-form guides targeting song player,
  room sync and listen-together searches.
- `terms.html`, `privacy.html` — legal pages, styled by `css/legal.css`.
- `css/core.css` — design tokens, layout primitives, nav, footer.
- `css/home.css` — section-by-section landing page styles.
- `css/legal.css`, `css/guide.css` — legal and guide page styles.
- `js/main.js` — loader, navigation, scroll progress, reveal on scroll, counters,
  copy-to-clipboard, FAQ, legal table of contents.
- `js/home.js` — hero interaction, showcase steps, live demos, download states.
- `assets/shots/` — real screenshots captured from the running app.
- `robots.txt`, `sitemap.xml` — crawl rules and the search-engine index list.
- `site.webmanifest`, `assets/og-image.png` — install and social metadata.

SEO notes: every page carries a unique title, description, canonical URL, Open
Graph and Twitter tags, plus JSON-LD (`SoftwareApplication`, `WebSite`,
`Organization`, `Article`, `FAQPage`, `BreadcrumbList`). The canonical host is
`https://syncbeatt.vercel.app/`. Submit `sitemap.xml` in Google Search Console
and Bing Webmaster Tools after a domain or URL change.

### Publishing a new build

1. Bump `version` in `syncbeat/package.json` (and `syncbeat/package-lock.json`),
   then build the desktop app with `npm run dist`. Bump
   `syncbeat/mobile/package.json` only when the Android build changes, and
   rebuild the APK as shown above.
2. Create a GitHub Release tagged `v<version>` at
   https://github.com/AadritIND/syncbeat/releases and attach:
   `syncBeat-Setup-<version>.exe`, `syncBeat-<version>-portable.exe`,
   `syncBeat-Setup-<version>.exe.blockmap` and `latest.yml`. Attach
   `syncbeat-android-<android-version>.apk` when the phone build changes.
3. The download Worker maps `syncBeat-…-<version>.exe` to that tag
   automatically, so no Worker redeploy is needed for a normal release. The
   Android app reads the same release: attach `syncbeat-android-<version>.apk`
   and every installed copy offers the update by itself.
4. Update the version labels, sizes and all three SHA-256 values on
   `website/index.html`, then deploy the site:

   ```bash
   cd website
   vercel --prod
   vercel alias set <deployment-url> syncbeatt.vercel.app
   ```

`website/.vercelignore` excludes the large `.exe` files from the Vercel upload;
the site links to the GitHub Release assets instead. `latest.yml` is served by
the Worker, not Vercel.

Before using the site as a public storefront, replace the placeholder legal
contact (`hello@syncbeat.app` in `terms.html` and `privacy.html`) with a real
address.

## License

MIT.
