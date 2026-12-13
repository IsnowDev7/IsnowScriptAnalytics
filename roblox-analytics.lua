local HttpService = game:GetService("HttpService")
local AnalyticsUrl = "https://isnowanalytics.onrender.com/api/heartbeat"
local ScriptName = "isnow-script"
local Session = HttpService:GenerateGUID(false):gsub("-", "")

local function Ping()
    pcall(function()
        game:HttpGet(AnalyticsUrl .. "?script=" .. ScriptName .. "&session=" .. Session)
    end)
end

Ping()
task.spawn(function()
    while task.wait(30) do
        Ping()
    end
end)

loadstring(game:HttpGet("https://raw.githubusercontent.com/IsnowDev7/IsnowDev/refs/heads/main/apl.lua"))()
