# syncBeat download relay

Cloudflare Worker in front of the GitHub Release assets. It keeps installer
downloads on Cloudflare's edge, caches versioned files, supports resumable
Range requests, and serves the `latest.yml` update feed.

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
The first download of a version warms the edge cache; later downloads come from
the nearest Cloudflare colo.
