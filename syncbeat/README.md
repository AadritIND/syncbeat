# syncBeat

Listen together, perfectly in sync. The desktop app streams audio locally and
uses a small hosted relay to keep every listener on the same second.

## Run

```powershell
npm install
npm start
```

## Rooms

Rooms are hosted in **syncBeat Cloud** (Cloudflare Workers + Durable Objects),
so a code works between any two internet connections. There is no LAN server to
start and no port to forward.

- Start a room → share the six-character code or invite link.
- Join a room → paste the code, invite link, or scan the QR.
- Optional room PIN for private listening.
- The room is deleted from the relay the moment the last listener leaves, and
  its code is released.
- Preferences → Room server can point at a self-hosted public relay. Loopback
  and private-network addresses are ignored because they cannot be reached from
  another network.

Backend source, API reference, and deployment steps live in
[`backend/README.md`](backend/README.md). The production endpoint is
`https://syncbeat-rooms.aadritchandravanci23.workers.dev`.

## Build

```powershell
npm run dist            # Windows portable + NSIS installer
npm run dist:portable   # portable only
```
