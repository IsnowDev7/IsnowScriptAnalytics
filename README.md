# IsnowScript

A small Node service that counts active script sessions and provides a protected moderation dashboard. The Roblox client sends the local player's Roblox UserId, username, a random session ID, script name, PlaceId, and JobId. It does not collect display names, keys, or message content.

## Run locally

```bash
npm install
ADMIN_TOKEN="replace-with-a-long-random-secret" npm start
```

Open `http://localhost:3000` and sign in with the same `ADMIN_TOKEN`.

## Render deployment

Create a Render Web Service from this repository, or use the included `render.yaml` blueprint:

- Runtime: `Node`
- Build command: `npm install`
- Start command: `npm start`
- Health check path: `/api/stats`
- Environment variable: `ADMIN_TOKEN` = a long random secret

Keep `ADMIN_TOKEN` private. Do not put it in a Roblox script, public repository, URL, or screenshot.

The service autosaves published scripts, projects, bans, known users, execution totals, last saved CCU, and peak CCU to `STATE_STORE_PATH` (default `./data/state.json`). The dashboard now has a prominent **Scripts / Publish** tab with project grouping. On startup, saved users are restored as known users but are not counted as currently online until a fresh heartbeat arrives; `/api/stats` also exposes `lastSavedCcu` and `peakCcu`.

For Render restarts to retain this data, `STATE_STORE_PATH` must point to a persistent disk or external database. The free Render filesystem is ephemeral and cannot guarantee recovery after a host restart. The included `render.yaml` sets the path, but a persistent Render disk must be attached in the Render service settings (or the app must be migrated to Postgres/Redis).

## Dashboard

Open the deployed service URL. The dashboard includes:

- Users currently online and a permanent-in-process known-user directory
- Roblox username, UserId, headshot, profile link, PlaceId, and current server status
- Roblox server join link when a valid PlaceId and JobId are available
- Ban, unban, and kick controls
- Live users panel and a floating live-user avatar rail
- Search by username or UserId
- **Publish Script** tab with a custom name, paste/upload source input, publish action, generated loader loadstring, clipboard copy, list, and delete controls

User records are deduplicated by Roblox UserId. Re-executing the loader updates the same record and increments its execution count instead of creating another user. The known-user list and bans are held in memory, so Render restarts or free-tier sleep clear them; use Redis or Postgres for that data if persistence is required.

## Script publishing and delivery

Publishing creates a random script ID and a separate high-entropy access key. Only a SHA-256 hash of the key is stored on the server. The dashboard receives an unlisted loader URL and a ready-to-copy Roblox loadstring. Delivery responses use `no-store`, `private`, and `X-Robots-Tag: noindex, nofollow, noarchive`; invalid keys return the same `404` response as missing scripts, and delivery is rate limited per script.

The generated loader is a permanent bootstrap, not the source itself. It requests a random short-lived ticket, uses that ticket once to download the source, and then queues the bootstrap with `queue_on_teleport` (including common `syn` and `queueonteleport` aliases). It also re-queues on Roblox teleport events. This covers server hops and normal rejoin flows when the executor supports teleport queuing. Replaying a used ticket returns the denial response. Roblox does not expose a universal client-side API that can guarantee recovery after every crash, forced disconnect, or executor restart, so no loader can truthfully promise 100% automatic recovery in those cases.

The system reduces casual discovery and scraping; it cannot make client-delivered Luau impossible to fetch, dump, trace, or deobfuscate. A determined executor must receive the source in order to execute it. Keep secrets, API keys, and privileged logic on a server-side API rather than in published client source.

## Endpoints

- `GET /api/stats` — public aggregate count only
- `GET /api/heartbeat` — client heartbeat and moderation response
- `GET /api/admin/players` — authenticated in-process user list with online status and join metadata
- `GET /api/admin/bans` — authenticated ban lists
- `POST /api/admin/ban` — authenticated ban by UserId and/or username
- `POST /api/admin/unban` — authenticated unban by UserId and/or username
- `POST /api/admin/kick` — authenticated kick request for an online player
- `GET /api/admin/scripts` — authenticated published-script metadata
- `POST /api/admin/scripts` — authenticated publish endpoint; accepts `{ "name": "...", "source": "..." }`
- `DELETE /api/admin/scripts/:id` — authenticated script deletion
- `GET /api/loader/:id?key=...` — permanent bootstrap loader; it does not contain the source
- `GET /api/ticket/:id?key=...&nonce=...` — short-lived ticket endpoint used by the bootstrap
- `GET /api/script/:id?ticket=...` — one-time source delivery endpoint

Kick and ban enforcement happens on the next heartbeat. The APL Premium auto-execute queue reloads the APL wrapper itself, so it cannot bypass the analytics and moderation check by going directly to the protected loader.

## Roblox integration

`roblox-analytics.lua` and the APL Premium loader send a heartbeat immediately and every 30 seconds. Sessions are considered offline after 90 seconds without a heartbeat. If the server returns `banned` or `kick`, the client calls `LocalPlayer:Kick()` and the protected script is not loaded for a ban response.
