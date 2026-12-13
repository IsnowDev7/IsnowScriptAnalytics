# Isnow Script Analytics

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

## Dashboard

Open the deployed service URL. The dashboard is a restrained glass/acrylic admin console with:

- Users currently online and a permanent-in-process known-user directory
- Roblox username, UserId, headshot, profile link, PlaceId, and current server status
- Roblox server join link when a valid PlaceId and JobId are available
- Ban, unban, and kick controls
- Live users panel and a floating live-user avatar rail
- Search by username or UserId

User records are deduplicated by Roblox UserId. Re-executing the loader updates the same record and increments its execution count instead of creating another user. The known-user list and bans are held in memory, so Render restarts or free-tier sleep clear them; use Redis or Postgres for persistence across restarts.

Kick and ban enforcement happens on the next heartbeat. The APL Premium auto-execute queue reloads the APL wrapper itself, so it cannot bypass the analytics and moderation check by going directly to the protected loader.

## Roblox integration

`roblox-analytics.lua` and the APL Premium loader send a heartbeat immediately and every 30 seconds. Sessions are considered offline after 90 seconds without a heartbeat. If the server returns `banned` or `kick`, the client calls `LocalPlayer:Kick()` and the protected script is not loaded for a ban response.

## Endpoints

- `GET /api/stats` — public aggregate count only
- `GET /api/heartbeat` — client heartbeat and moderation response
- `GET /api/admin/players` — authenticated permanent-in-process user list with online status and join metadata
- `GET /api/admin/bans` — authenticated ban lists
- `POST /api/admin/ban` — authenticated ban by UserId and/or username
- `POST /api/admin/unban` — authenticated unban by UserId and/or username
- `POST /api/admin/kick` — authenticated kick request for an online player
