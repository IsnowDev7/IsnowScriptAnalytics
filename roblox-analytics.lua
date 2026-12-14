local HttpService = game:GetService("HttpService")
local Players = game:GetService("Players")
local TeleportService = game:GetService("TeleportService")
local CoreGui = game:GetService("CoreGui")
local AnalyticsUrl = "https://isnowscript.onrender.com/api/heartbeat"
local Session = HttpService:GenerateGUID(false):gsub("-", "")
local Stopped = false
local LastCommand = 0
local Permanent = false

local function ExecutorName()
    local env = (type(getgenv) == "function" and getgenv()) or _G
    local candidates = {
        env and env.identifyexecutor,
        env and env.getexecutorname,
        type(identifyexecutor) == "function" and identifyexecutor or nil,
        type(getexecutorname) == "function" and getexecutorname or nil,
        syn and syn.getexecutorname,
    }
    for _, detector in ipairs(candidates) do
        if type(detector) == "function" then
            local ok, a, b = pcall(detector)
            local value = ok and (a or b)
            if value and tostring(value) ~= "" then return tostring(value) end
        end
    end
    return "Unknown"
end

local function Notify(message)
    pcall(function()
        local old = CoreGui:FindFirstChild("APLRejoinNotice")
        if old then old:Destroy() end
        local gui = Instance.new("ScreenGui")
        gui.Name = "APLRejoinNotice"
        gui.ResetOnSpawn = false
        gui.IgnoreGuiInset = true
        gui.Parent = CoreGui
        local frame = Instance.new("Frame")
        frame.Size = UDim2.fromOffset(330, 64)
        frame.Position = UDim2.new(0.5, -165, 0, 24)
        frame.BackgroundColor3 = Color3.fromRGB(0, 0, 0)
        frame.BackgroundTransparency = 0.08
        frame.BorderSizePixel = 0
        frame.Parent = gui
        Instance.new("UICorner", frame).CornerRadius = UDim.new(0, 12)
        local label = Instance.new("TextLabel")
        label.BackgroundTransparency = 1
        label.Size = UDim2.fromScale(1, 1)
        label.Font = Enum.Font.GothamMedium
        label.TextColor3 = Color3.fromRGB(255, 255, 255)
        label.TextSize = 14
        label.TextWrapped = true
        label.Text = message or "APL Premium rejoining you shortly."
        label.Parent = frame
    end)
end

local function Rejoin()
    local player = Players.LocalPlayer
    if not player then return false, "LocalPlayer is unavailable" end
    local ok, err = pcall(function() TeleportService:Teleport(game.PlaceId, player) end)
    return ok, ok and "Rejoining current place" or tostring(err)
end

local function Ping()
    local player = Players.LocalPlayer
    local params = {
        session = Session,
        userId = player and player.UserId or "unknown",
        username = player and player.Name or "Unknown User",
        executor = ExecutorName(),
        status = Permanent and "permanent" or "online",
    }
    local query = "?" .. HttpService:UrlEncode("session") .. "=" .. HttpService:UrlEncode(params.session)
    for key, value in pairs(params) do
        if key ~= "session" then query = query .. "&" .. HttpService:UrlEncode(key) .. "=" .. HttpService:UrlEncode(tostring(value)) end
    end
    local ok, body = pcall(function() return game:HttpGet(AnalyticsUrl .. query) end)
    if ok then
        local decodedOk, data = pcall(function() return HttpService:JSONDecode(body) end)
        if decodedOk then
            if data.banned or data.action == "kick" then
                Notify(data.banned and "You are banned from APL Premium." or "You were kicked from APL Premium.")
                task.delay(1, function()
                    pcall(function() Players.LocalPlayer:Kick(data.banned and "Banned from APL Premium." or "Kicked from APL Premium.") end)
                end)
                return
            end
            if tonumber(data.command) and tonumber(data.command) > LastCommand then
                LastCommand = tonumber(data.command)
                Notify(data.message or "APL Premium rejoining you shortly.")
                task.delay(2, Rejoin)
            end
        end
    end
end

Ping()
task.spawn(function()
    while not Stopped do
        task.wait(30)
        if not Stopped then Ping() end
    end
end)

return {
    Ping = Ping,
    Rejoin = Rejoin,
    Shutdown = Rejoin,
    SetPermanent = function(value) Permanent = value == true end,
    Stop = function() Stopped = true end,
}
