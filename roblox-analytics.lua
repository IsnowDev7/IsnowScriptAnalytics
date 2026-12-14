local HttpService = game:GetService("HttpService")
local Players = game:GetService("Players")
local TeleportService = game:GetService("TeleportService")
local AnalyticsUrl = "https://isnowscript.onrender.com/api/heartbeat"
local Session = HttpService:GenerateGUID(false):gsub("-", "")
local Stopped = false

-- Client-side shutdown action: never shuts down the Roblox server.
-- It only rejoins the current place for the local player.
local function Rejoin()
    local player = Players.LocalPlayer
    if not player then
        return false, "LocalPlayer is unavailable"
    end
    local ok, err = pcall(function()
        TeleportService:Teleport(game.PlaceId, player)
    end)
    return ok, ok and "Rejoining current place" or tostring(err)
end

-- Both names are provided for UI buttons. Shutdown intentionally means rejoin.
local Shutdown = Rejoin

local function Ping()
    pcall(function()
        game:HttpGet(AnalyticsUrl .. "?session=" .. HttpService:UrlEncode(Session))
    end)
end

Ping()
task.spawn(function()
    while not Stopped do
        task.wait(30)
        if not Stopped then
            Ping()
        end
    end
end)

-- Optional API for a UI library or loader.
return {
    Ping = Ping,
    Rejoin = Rejoin,
    Shutdown = Shutdown,
    Stop = function() Stopped = true end,
}
