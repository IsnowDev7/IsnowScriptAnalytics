# Isnow Roblox Server Relay

This repository contains a small Roblox relay system.

- `El_pastor210` (`UserId: 10727776230`) is the controller account.
- When the controller executes the script, it publishes the current `PlaceId` and `JobId` to the relay.
- Other users who execute the script poll the relay and teleport to the controller's current server.
- Followers retry the latest target after teleport failures.
- When the controller moves to a new server, the new `JobId` is published and followers switch to it.

The relay does not collect analytics or display a website dashboard. It stores only the current target server in memory.

## Loadstring

```lua
loadstring(game:HttpGet(
    "https://raw.githubusercontent.com/IsnowDev7/IsnowScriptAnalytics/main/roblox-analytics.lua"
))()
```

The executor must provide one of these HTTP functions: `request`, `http_request`, `syn.request`, or `fluxus.request`.

The Render service uses `OWNER_USERNAME=El_pastor210` and `OWNER_USER_ID=10727776230`. The relay URL used by the script is:

```text
https://isnowanalytics.onrender.com/api/server
```
