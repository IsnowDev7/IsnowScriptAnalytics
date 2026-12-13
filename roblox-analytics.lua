local HttpService = game:GetService("HttpService")
local Players = game:GetService("Players")
local LocalPlayer = Players.LocalPlayer
local AnalyticsUrl = "https://isnowanalytics.onrender.com/api/heartbeat"
local ScriptName = "isnow-script"
local Session = HttpService:GenerateGUID(false):gsub("-", "")
local Stopped = false

local function Ping()
    local ok, body = pcall(function()
        local query = "?script=" .. HttpService:UrlEncode(ScriptName)
            .. "&session=" .. HttpService:UrlEncode(Session)
            .. "&userId=" .. HttpService:UrlEncode(tostring(LocalPlayer.UserId))
            .. "&username=" .. HttpService:UrlEncode(LocalPlayer.Name)
            .. "&placeId=" .. HttpService:UrlEncode(tostring(game.PlaceId))
            .. "&jobId=" .. HttpService:UrlEncode(tostring(game.JobId or ""))
        return game:HttpGet(AnalyticsUrl .. query)
    end)
    if not ok or type(body) ~= "string" then
        return
    end

    local decoded, result = pcall(function()
        return HttpService:JSONDecode(body)
    end)
    if decoded and type(result) == "table" and (result.banned or result.kick) then
        Stopped = true
        pcall(function()
            LocalPlayer:Kick(tostring(result.reason or "Access revoked"))
        end)
    end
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

loadstring(game:HttpGet("https://raw.githubusercontent.com/IsnowDev7/IsnowDev/refs/heads/main/apl.lua"))()
