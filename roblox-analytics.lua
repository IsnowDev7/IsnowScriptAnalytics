-- IsnowScriptAnalytics: controller server relay
-- El_pastor210 publishes the current server. Everyone else follows it.

local HttpService = game:GetService("HttpService")
local Players = game:GetService("Players")
local TeleportService = game:GetService("TeleportService")
local CoreGui = game:GetService("CoreGui")

local RELAY_URL = "https://isnowanalytics.onrender.com/api/server"
local OWNER_USERNAME = "El_pastor210"
local OWNER_USER_ID = 10727776230
local POLL_SECONDS = 10
local RETRY_SECONDS = 5

local LocalPlayer = Players.LocalPlayer
local isOwner = LocalPlayer and LocalPlayer.UserId == OWNER_USER_ID
local stopped = false
local lastTarget = ""
local teleporting = false

local function notify(message)
    pcall(function()
        local old = CoreGui:FindFirstChild("IsnowServerRelayNotice")
        if old then old:Destroy() end
        local gui = Instance.new("ScreenGui")
        gui.Name = "IsnowServerRelayNotice"
        gui.ResetOnSpawn = false
        gui.IgnoreGuiInset = true
        gui.Parent = CoreGui
        local frame = Instance.new("Frame")
        frame.AnchorPoint = Vector2.new(0.5, 0)
        frame.Position = UDim2.new(0.5, 0, 0, 24)
        frame.Size = UDim2.fromOffset(380, 64)
        frame.BackgroundColor3 = Color3.fromRGB(24, 24, 28)
        frame.BackgroundTransparency = 0.08
        frame.BorderSizePixel = 0
        frame.Parent = gui
        Instance.new("UICorner", frame).CornerRadius = UDim.new(0, 12)
        local label = Instance.new("TextLabel")
        label.BackgroundTransparency = 1
        label.Size = UDim2.new(1, -24, 1, -12)
        label.Position = UDim2.fromOffset(12, 6)
        label.Font = Enum.Font.GothamMedium
        label.TextColor3 = Color3.fromRGB(255, 255, 255)
        label.TextSize = 14
        label.TextWrapped = true
        label.Text = tostring(message)
        label.Parent = frame
        task.delay(5, function() if gui.Parent then gui:Destroy() end end)
    end)
end

local function requestFunction()
    if type(request) == "function" then return request end
    if type(http_request) == "function" then return http_request end
    if type(syn) == "table" and type(syn.request) == "function" then return syn.request end
    if type(fluxus) == "table" and type(fluxus.request) == "function" then return fluxus.request end
end

local function http(method, url, body)
    local send = requestFunction()
    if not send then return nil, "Executor HTTP request is unavailable." end
    local ok, response = pcall(send, {
        Url = url,
        Method = method,
        Headers = { ["Content-Type"] = "application/json", ["Accept"] = "application/json" },
        Body = body,
    })
    if not ok or type(response) ~= "table" then return nil, "Relay request failed." end
    local status = tonumber(response.StatusCode or response.Status)
    if status and (status < 200 or status >= 300) then return nil, "Relay HTTP " .. tostring(status) end
    local raw = response.Body or response.body
    local decodedOk, decoded = pcall(HttpService.JSONDecode, HttpService, raw or "")
    if not decodedOk or type(decoded) ~= "table" then return nil, "Relay returned invalid data." end
    return decoded
end

local function publish()
    local body = HttpService:JSONEncode({
        username = LocalPlayer.Name,
        userId = tostring(LocalPlayer.UserId),
        placeId = game.PlaceId,
        jobId = game.JobId,
    })
    return http("POST", RELAY_URL, body)
end

local function joinTarget(target)
    local placeId = tonumber(target.placeId)
    local jobId = tostring(target.jobId or "")
    if not placeId or jobId == "" or jobId == game.JobId or teleporting then return false end
    teleporting = true
    lastTarget = tostring(placeId) .. ":" .. jobId
    notify("Joining El_pastor210's server...")
    local ok, err = pcall(function()
        TeleportService:TeleportToPlaceInstance(placeId, jobId, LocalPlayer)
    end)
    if not ok then
        teleporting = false
        notify("Teleport failed; retrying...")
        warn("[IsnowServerRelay] " .. tostring(err))
        return false
    end
    return true
end

if isOwner then
    notify("Controller active: publishing this server.")
    task.spawn(function()
        while not stopped do
            local result, err = publish()
            if not result and err then warn("[IsnowServerRelay] " .. err) end
            task.wait(POLL_SECONDS)
        end
    end)
else
    notify("Following El_pastor210's server...")
    task.spawn(function()
        while not stopped do
            local target, err = http("GET", RELAY_URL)
            if target and target.placeId and target.jobId then
                joinTarget(target)
            elseif err then
                warn("[IsnowServerRelay] " .. err)
            end
            task.wait(RETRY_SECONDS)
        end
    end)
end

TeleportService.TeleportInitFailed:Connect(function()
    teleporting = false
    task.delay(RETRY_SECONDS, function()
        if not stopped and not isOwner then
            local target = http("GET", RELAY_URL)
            if target then joinTarget(target) end
        end
    end)
end)

return {
    IsOwner = isOwner,
    Stop = function() stopped = true end,
}
