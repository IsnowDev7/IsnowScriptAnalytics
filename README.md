# Isnow Roblox Server Share Launcher

This repository now contains only a Roblox Lua launcher. It no longer includes the analytics website, Node server, telemetry endpoints, dashboard, or deployment configuration.

When executed, `roblox-analytics.lua` opens this Roblox server-share link:

```text
https://www.roblox.com/share?code=bd2c4adc9904a649837f7d1e197abff7&type=Server
```

If the executor does not allow Roblox to open a browser window, the script copies the link to the clipboard instead.

## Loadstring

```lua
loadstring(game:HttpGet(
    "https://raw.githubusercontent.com/IsnowDev7/IsnowScriptAnalytics/main/roblox-analytics.lua"
))()
```

A Roblox share URL contains a share code rather than a directly usable `TeleportService:TeleportToPrivateServer` instance ID, so the launcher opens the official Roblox share URL and lets Roblox resolve and join the server.
