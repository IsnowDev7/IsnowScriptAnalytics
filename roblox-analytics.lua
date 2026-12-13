local HttpService = game:GetService("HttpService")
local AnalyticsUrl = "https://isnowscript.onrender.com/api/heartbeat"
local Session = HttpService:GenerateGUID(false):gsub("-", "")
local Stopped = false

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
