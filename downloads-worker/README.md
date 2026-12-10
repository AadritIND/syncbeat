# syncBeat download relay

Cloudflare Worker in front of the GitHub Release assets. It streams versioned
files from GitHub, supports resumable Range requests, and serves the
`latest.yml` update feed.

- **Production URL:** https://syncbeat-downloads.aadritchandravanci23.workers.dev
- **Source:** https://github.com/AadritIND/syncbeat
- **Release assets:** `syncBeat-Setup-<version>.exe`, `syncBeat-<version>-portable.exe`,
  the Setup `.blockmap`, and `latest.yml`

## Routes

| Path | Purpose |
| --- | --- |
| `/health` | JSON health probe |
| `/latest.yml` | Update feed, always from the latest GitHub release |
| `/<asset>` | Release asset; the version in the filename selects the tag |
| `/downloads/<asset>` | Alias for older links |
| `/v<version>/<asset>` | Explicit release tag |

## Deploy

```bash
# from the repository root
npm run downloads:deploy
```

The worker is a pure GitHub proxy, so no R2 bucket or other binding is needed.
It does not write large files to the Cloudflare Cache API: teeing a 100 MB
installer through `cache.put` throttled downloads badly. The worker forwards
Range requests for legacy asset links, and rewrites `latest.yml` so updaters
download the installer and blockmap from GitHub directly. That keeps the feed
URL stable while the big download uses GitHub's bandwidth.
