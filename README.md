# Isnow Script Analytics

A small deployable service that counts active script sessions using anonymous random session IDs. It does not collect Roblox usernames, UserIds, display names, or key values.

## Run locally

```bash
npm install
npm start
```

Open `http://localhost:3000` for the dashboard.

## Roblox integration

Edit `roblox-analytics.lua` and replace `YOUR-DEPLOYMENT-DOMAIN` with the deployed service URL. The script sends a heartbeat every 30 seconds; sessions expire after 90 seconds without a heartbeat.

Deploy the project to any Node-compatible host. The service uses in-memory storage, so use a shared database such as Redis if running multiple instances.

## Deploy on Render

Create a new **Web Service** from this repository, or use the included `render.yaml` blueprint.

- Runtime: `Node`
- Build command: `npm install`
- Start command: `npm start`
- Health check path: `/api/stats`

After deployment, copy the Render URL, for example `https://isnow-script-analytics.onrender.com`, into `roblox-analytics.lua`:

```lua
local AnalyticsUrl = "https://YOUR-RENDER-URL.onrender.com/api/heartbeat"
```

Use the dashboard URL to view only the active count:

```text
https://YOUR-RENDER-URL.onrender.com
```

The free Render service may sleep when unused, so the first request can take a few seconds. This version stores active sessions in memory; restarting or sleeping the service resets the current count.
