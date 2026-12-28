# syncBeat

Listen together, perfectly in sync. syncBeat turns a song into a room: one
person hosts, everyone else joins with a six-character code (or a link, or a QR),
and every player locks to the same second. The app runs on Windows, Mac and
Android.

This repository holds five things:

| Folder              | What it is                                                        |
| ------------------- | ----------------------------------------------------------------- |
| `syncbeat/`         | The Electron desktop app (renderer + main process)                |
| `syncbeat/mobile/`  | The Android app: Capacitor shell + Media3 playback service        |
| `syncbeat/webapp/`  | The web app build: desktop renderer + browser bridge              |
| `syncbeat/backend/` | The hosted room relay: Cloudflare Workers + Durable Objects       |
| `syncbeat/friends-backend/` | Optional Friends server: Node + Postgres, hosted on Render + Neon |
| `webapp-worker/`    | Cloudflare Worker that relays YouTube search and audio for the web app |
| `downloads-worker/` | Cloudflare Worker that accelerates installer downloads            |
| `website/`          | The marketing and download site (static HTML/CSS/JS, no build)    |

Audio never passes through the relay. The app streams YouTube audio locally and
the relay only keeps room state: current track, play/pause position, queue,
members, and the optional PIN gate. Songs can also be downloaded on Windows and
Android; saved audio plays from app-private storage with no connection. When the last listener leaves, the room is
deleted from the relay immediately and its code is released.

- **App downloads:** https://syncbeatt.vercel.app/#download
- **Web app (no install):** https://syncbeatt.vercel.app/app/
- **Android APK:** https://github.com/AadritIND/syncbeat/releases/download/v2.9.4/syncbeat-android-2.9.4.apk
- **GitHub:** https://github.com/AadritIND/syncbeat
- **Room relay:** https://syncbeat-rooms.aadritchandravanci23.workers.dev
- **Friends server:** https://syncbeat-friends.onrender.com
- **Web relay:** https://syncbeat-web.aadritchandravanci23.workers.dev
- **Download relay:** https://syncbeat-downloads.aadritchandravanci23.workers.dev

**Current builds: Windows, Mac and web 2.9.5, Android 2.9.4.**
Windows and Mac 2.9.5 add background playback, a system tray menu (menu bar on Mac) and system media controls for play, pause, next and previous. Windows and Android offer updates in the app. Mac users can download the DMG.

## Music discovery

Home builds a daily playlist on each device from plays, listening time, favorites and saved music. It mixes related songs with picks from the Apple Music most-played charts for India, the US and the UK. Use Rooms to create or join a room.

The public `website/api/discovery.mjs` endpoint accepts a GET without query parameters. It caches the shared chart for four hours. Groq can classify and sequence public chart entries. The listener's history and profile stay out of the model request. If the model is unavailable, local genre matching and chart ranking still work.

Run `./syncbeat/scripts/configure-discovery.ps1` on Windows with the authenticated Vercel CLI. It reads the Groq credential from an ignored `apikeys.txt` or `apikey.txt` in the project root, adds the sensitive production variable if absent, redeploys the current syncbeatt production build and checks for model picks. Alternatively, set `GROQ_API_KEY` in the Vercel project, redeploy and check `curated` at `/api/discovery`. Never add keys to a renderer, build artifact or tracked file.

Run `node --test syncbeat/tests/discovery.test.mjs` to verify matching, playlist generation and the chart service.

## Android playback startup

Android 2.9.4 adds the Recommended Playlist, chart picks and five optional daily music reminders. It keeps a solo queue playing when you switch apps or lock the phone.
The next queued song starts without the app on screen, and the player shows the
current song when you return. Android 2.9.1 reuses in-progress preloads and starts
a fallback request when the first response stalls. Open **Profile & preferences**
after playing a track to see the time from loading to the first audio output
progress reported by Media3. This measurement stays on the device.

Run `node --test syncbeat/tests/playback-start.test.mjs` for playback tests.
On Windows with JAVA_HOME set and Android dependencies cached, run
`syncbeat/tests/android-latency.ps1` for simulated first-byte timings.
These measurements exclude decoding and audio output.

## Appearance

Use the moon or sun to switch between light and dark mode. The snowflake controls
the winter theme independently. In 2.9.3, brush snow off the player, tap the snowman, switch the cabin lights on or off and launch fireworks from the header. The theme follows you through all screens. Preferences stay on this device. Reduced motion keeps the snow still.

## Requirements

- **Node.js 20 or newer** and npm (Electron 38 and electron-builder 26; developed on Node 24).
- **Windows 10 or 11 x64** to run the packaged builds. Development works on any
  platform Electron supports, but the release packages Windows x64 and universal macOS builds.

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

- `syncBeat-Setup-2.9.5.exe` - NSIS installer, start menu entry, desktop
  shortcut, uninstaller.
- `syncBeat-2.9.5-portable.exe` - a single executable, no installation.

The desktop source lives in `electron/` (main process, preload bridge, room
WebSocket client, YouTube resolution helpers, config) and `src/` (renderer:
`app.js`, views, player, store, components, styles). `scripts/` holds the icon
generator.

### Mac app

The latest release includes a universal Mac DMG and ZIP alongside the Windows and Android downloads.
For a Mac-only pre-release, use
`.github/workflows/mac-build.yml`. Run that workflow with a version to publish a
pre-release tagged `mac-v<version>` with
`syncBeat-<version>-mac-universal.dmg`. To build on a Mac:

```bash
cd syncbeat
npm ci
npm run dist:mac
```

The Mac build is unsigned, so users drag it to Applications, right-click the app
and choose Open once. If macOS reports the app as damaged, clear the quarantine
flag: `xattr -dr com.apple.quarantine /Applications/syncBeat.app`. Mac builds do
not use the Windows update feed; a new DMG is the update.

An iPhone build is not included. It needs a Mac with Xcode, a native AVPlayer
bridge and an Apple Developer account to sign and install.

### Tray and background playback

On Windows and macOS, syncBeat keeps playing when you close its window.
The app stays in the system tray (the menu bar on macOS). Its menu shows the
current track and has Play/Pause, Next track, Previous track, Open/Hide and
Quit syncBeat. Left-click the Windows tray icon to show or hide the window.
The keyboard media keys also work while another app has focus. Use **Quit
syncBeat** in the tray menu (or Cmd+Q on macOS) to fully exit.

### System media controls

While a track plays, syncBeat shows in the Windows media overlay (the panel that
opens from the media keys, the taskbar and the lock screen) and in the macOS
Now Playing panel (Control Center). The panel shows the track title, artist and
artwork. Play/pause, next and previous work from the panel, the lock screen and
the keyboard media keys, even when syncBeat is hidden to the tray and another
app has focus.

Windows uses Chromium's built-in Media Session (`navigator.mediaSession`), so
the app does not register the hardware media keys itself there. On macOS a
small native helper (`native/NowPlayingBridge.app`) owns the Now Playing
session. Build it with `npm run mac:helper` before `npm run dist:mac`; the Mac
build workflow runs this step automatically. Without the helper, macOS falls
back to the global media key shortcuts. The helper is based on
`@kud/macos-nowplaying-bridge` (MIT, see `native/LICENSE-nowplaying-bridge.txt`).

### Desktop updates

Packaged builds check a static feed eight seconds after launch and every hour
after that:
`https://syncbeat-downloads.aadritchandravanci23.workers.dev/latest.yml`.
When the feed announces a newer `version` than the running app, a large,
centred popup shows the version and its notes. **Download update** fetches the
installer in the background and then offers **Restart & update** (installs
silently, keeping preferences). Portable builds cannot replace themselves, so
their popup opens the download page instead.

The feed address lives in `package.json` under `build.publish`. It can be
overridden at runtime with `SYNCBEAT_UPDATE_URL` (handy for testing against a
local server), and `SYNCBEAT_FAKE_UPDATE=2.9.1` shows the popup without
publishing anything.

The download Worker serves `latest.yml` and rewrites its installer and blockmap
links to the matching GitHub Release, so the app downloads the large file
directly from GitHub.

The Windows builds are **not code-signed**, so Windows SmartScreen shows an
unknown-publisher warning. Verify the SHA-256 published on the download page
before running if you want to be sure of the file's integrity.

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
publishable copy is `syncbeat/mobile/dist/syncbeat-android-2.9.4.apk`.

### Android updates

The app checks the latest GitHub Release on launch, every hour, and when it
returns to the foreground. When the release holds a newer
`syncbeat-android-<version>.apk`, a full-screen popup shows the version and its
notes. **Download update** fetches the APK into the app cache; **Install
update** opens the Android installer through `FileProvider`. Android asks once
to allow installs from syncBeat, then the installer opens by itself when the
user returns. No manual APK download is needed.

An update needs a release asset named `syncbeat-android-<version>.apk`. An
Android-only release must also carry the current `latest.yml`, or the Windows
update feed stops resolving.

Release signing reads `syncbeat/mobile/android/keystore.properties` and
`syncbeat/mobile/android/keystore/syncbeat-release.p12`. Both are git-ignored.
Keep a backup: Android will not install an update signed with a different key.

Requirements for the Android build: JDK 21, Android SDK platform 37 and
build-tools 37, with `JAVA_HOME` and `ANDROID_HOME` set. Full notes are in
[`syncbeat/mobile/README.md`](syncbeat/mobile/README.md).

## Web app

The same renderer runs in a browser at **https://syncbeatt.vercel.app/app/**, for
people who do not want to install anything. The site hero has one **Open web
app** button that opens it.

```bash
npm run web:build     # syncbeat/src + bridge -> website/app/
npm run web:deploy    # production web relay (Cloudflare Worker)
npm run web:dev       # local web relay
```

```bash
node website/server.mjs   # http://127.0.0.1:4173/app/
```

Every personal thing — favorites, playlists, history, listening stats, name,
volume — is stored in `localStorage` on that device only. Rooms need no
account. If you choose to use Friends, your Friends profile and messages go to
the separate Friends server; everything else stays on the device. Search,
suggestions and audio go through
`webapp-worker/`, because a browser cannot call YouTube's InnerTube API directly
and a stream URL is tied to the IP that resolved it. Rooms use the same public
room relay as the desktop app. Offline downloads need the desktop or Android
app.

## Rooms backend

Rooms live in syncBeat Cloud, so a code works between any two internet
connections — no LAN server to start, no port to forward.

```bash
cd syncbeat/backend
npx wrangler dev       # local relay
npx wrangler deploy    # production (requires wrangler login)
```

The production endpoint is
`https://syncbeat-rooms.aadritchandravanci23.workers.dev`. The app uses this
endpoint for every room. Full API reference, WebSocket message protocol and
deployment notes are in
[`syncbeat/backend/README.md`](syncbeat/backend/README.md).

## Friends backend

The optional Friends feature uses a separate Node server with WebSocket support,
hosted on Render with a Neon Postgres database:

- Production: `https://syncbeat-friends.onrender.com`
- Source, API and local run: [`syncbeat/friends-backend/README.md`](syncbeat/friends-backend/README.md)

Locally it uses Node's built-in SQLite, so no database setup is needed. Set
`DATABASE_URL` to a Postgres connection string to use Postgres. The desktop app
reads the URL from `DEFAULT_FRIENDS_SERVER` in `syncbeat/electron/config.js`;
Android and the web app read `FRIENDS_SERVER` in their `native/shim.js` files.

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
   `syncBeat-Setup-<version>.exe.blockmap` and `latest.yml`. For a desktop
   release that keeps the Mac build in the same release, also attach
   `syncBeat-<version>-mac-universal.dmg`, the `.dmg.blockmap`, the `.zip`, the
   `.zip.blockmap` and `latest-mac.yml` from the `mac-build.yml` run (that
   workflow builds the Now Playing helper first). Keep the current
   `syncbeat-android-<android-version>.apk` and its `.sha256` in the release so
   the download check and Android updates keep working.
3. Windows and Android can ship different versions. For an Android-only
   release, bump `syncbeat/mobile/package.json`, the Gradle `versionCode` and
   `versionName`, then tag the release with the Android version. Attach the APK
   **and the current `latest.yml`**: the Worker reads that file from the latest
   release, so without it the Windows feed returns nothing.
4. The download Worker maps `syncBeat-…-<version>.exe` to that tag
   automatically, so no Worker redeploy is needed for a normal release. The
   Android app reads the same release: attach `syncbeat-android-<version>.apk`
   and every installed copy offers the update by itself.
5. Update the version labels, sizes and SHA-256 values on
   `website/index.html` (Windows and Android separately), then deploy the site:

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
