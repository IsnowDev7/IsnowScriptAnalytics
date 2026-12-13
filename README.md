# IsnowScript CCU

A small CCU-only Node service for a Roblox experience. The website shows only current concurrent users, peak CCU, last saved CCU, and heartbeat count. It does not publish scripts, store script source, manage projects, moderate users, show player directories, or deliver loaders.

## Run locally

```bash
npm install
ADMIN_TOKEN="replace-with-a-long-random-secret" npm start
```

Open `http://localhost:3000` and sign in with the same `ADMIN_TOKEN`.

## Roblox heartbeat client

Use `roblox-analytics.lua` as a small client heartbeat. It creates an anonymous session ID, sends one heartbeat immediately, and sends another every 30 seconds. A session is counted as active for 90 seconds after its latest heartbeat.

```lua
loadstring(game:HttpGet("https://raw.githubusercontent.com/IsnowDev7/IsnowScriptAnalytics/main/roblox-analytics.lua"))()
```

The client sends only the random session ID. No username, UserId, script source, key, or loader is sent.

## API

- `GET /api/heartbeat?session=...` records one anonymous heartbeat and returns the current CCU.
- `GET /api/stats` returns public aggregate CCU data.
- `GET /api/admin/me` validates the dashboard token.
- `GET /api/admin/ccu` returns the dashboard CCU metrics with `ADMIN_TOKEN`.

The service autosaves the aggregate metrics to `STATE_STORE_PATH`, which defaults to `./data/ccu.json`. To retain the last saved CCU and peak CCU across Render restarts, point that variable at a persistent disk or external database. The free Render filesystem is ephemeral, so it cannot guarantee file recovery after a host restart.

## Render

The service is configured by `render.yaml` with the `isnowscript` service name, `ADMIN_TOKEN`, and `STATE_STORE_PATH`. Keep the admin token private.
