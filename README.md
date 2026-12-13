# Isnow Script Analytics

A small Node service that counts active script sessions and provides a protected moderation dashboard. The Roblox client sends only the local player's Roblox UserId, username, a random session ID, and script name. It does not collect display names, keys, or message content.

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

Open the deployed service URL. The protected dashboard shows:

- Total users currently sending heartbeats
- Roblox username and UserId
- Roblox avatar headshot when available
- Ban and unban controls by UserId and username
- Kick control for currently connected sessions

Kick and ban enforcement happens on the client at the next heartbeat. A ban persists only for the life of the service process unless a persistent database is added; Render restarts and free-tier sleep clear the in-memory player and ban lists.

## Roblox integration

`roblox-analytics.lua` and the APL Premium loader send a heartbeat immediately and every 30 seconds. Sessions expire after 90 seconds without a heartbeat. If the server returns `banned` or `kick`, the client calls `LocalPlayer:Kick()` and does not load the protected script for a ban response.

The service currently stores data in memory. For multiple instances or bans that survive restarts, use a persistent database such as Redis or Postgres.

## Endpoints

- `GET /api/stats` — public aggregate count only
- `GET /api/heartbeat` — client heartbeat and moderation response
- `GET /api/admin/players` — authenticated live player list
- `GET /api/admin/bans` — authenticated ban lists
- `POST /api/admin/ban` — authenticated ban by UserId and/or username
- `POST /api/admin/unban` — authenticated unban by UserId and/or username
- `POST /api/admin/kick` — authenticated kick request for an online player
