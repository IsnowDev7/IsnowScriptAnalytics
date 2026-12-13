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
