-- IsnowScriptAnalytics: direct Roblox private-server joiner
-- Resolves the Roblox share code and teleports into the target server.

local HttpService = game:GetService("HttpService")
local Players = game:GetService("Players")
local TeleportService = game:GetService("TeleportService")
local CoreGui = game:GetService("CoreGui")

local SHARE_CODE = "bd2c4adc9904a649837f7d1e197abff7"
local RESOLVE_URL = "https://apis.roblox.com/sharelinks/v1/resolve-link"

local function notify(message)
    pcall(function()
        local old = CoreGui:FindFirstChild("IsnowServerShareNotice")
        if old then
            old:Destroy()
        end

        local gui = Instance.new("ScreenGui")
        gui.Name = "IsnowServerShareNotice"
        gui.ResetOnSpawn = false
        gui.IgnoreGuiInset = true
        gui.Parent = CoreGui

        local frame = Instance.new("Frame")
        frame.AnchorPoint = Vector2.new(0.5, 0)
        frame.Position = UDim2.new(0.5, 0, 0, 24)
        frame.Size = UDim2.fromOffset(380, 70)
        frame.BackgroundColor3 = Color3.fromRGB(24, 24, 28)
        frame.BackgroundTransparency = 0.08
        frame.BorderSizePixel = 0
        frame.Parent = gui

        local corner = Instance.new("UICorner")
        corner.CornerRadius = UDim.new(0, 12)
        corner.Parent = frame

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

        task.delay(6, function()
            if gui and gui.Parent then
                gui:Destroy()
            end
        end)
    end)
end

local function getRequest()
    if type(request) == "function" then
        return request
    end
    if type(http_request) == "function" then
        return http_request
    end
    if type(syn) == "table" and type(syn.request) == "function" then
        return syn.request
    end
    if type(fluxus) == "table" and type(fluxus.request) == "function" then
        return fluxus.request
    end
    return nil
end

local function resolveShareCode()
    local sendRequest = getRequest()
    if not sendRequest then
        return nil, "This executor does not provide an HTTP request function."
    end

    local encodedBody = HttpService:JSONEncode({
        linkId = SHARE_CODE,
        linkType = "Server",
    })

    local ok, response = pcall(sendRequest, {
        Url = RESOLVE_URL,
        Method = "POST",
        Headers = {
            ["Content-Type"] = "application/json",
            ["Accept"] = "application/json",
        },
        Body = encodedBody,
    })

    if not ok or type(response) ~= "table" then
        return nil, "Roblox share-link resolution failed."
    end

    local statusCode = tonumber(response.StatusCode or response.Status)
    if statusCode and (statusCode < 200 or statusCode >= 300) then
        return nil, "Roblox rejected the share-link request (HTTP " .. tostring(statusCode) .. ")."
    end

    local rawBody = response.Body or response.body
    if type(rawBody) ~= "string" or rawBody == "" then
        return nil, "Roblox returned an empty share-link response."
    end

    local decodedOk, decoded = pcall(HttpService.JSONDecode, HttpService, rawBody)
    if not decodedOk or type(decoded) ~= "table" then
        return nil, "Roblox returned an invalid share-link response."
    end

    local invite = decoded.privateServerInviteData
    if type(invite) ~= "table" then
        return nil, "The share link did not resolve to a private server."
    end

    local placeId = tonumber(invite.placeId)
    local privateServerId = invite.privateServerId or invite.instanceId
    if not placeId or type(privateServerId) ~= "string" or privateServerId == "" then
        return nil, "Roblox did not return a usable place or private-server ID."
    end

    return {
        placeId = placeId,
        privateServerId = privateServerId,
        linkCode = invite.linkCode,
    }
end

local function joinServer()
    local player = Players.LocalPlayer
    if not player then
        notify("Unable to join: LocalPlayer is unavailable.")
        return false
    end

    notify("Resolving the Roblox private server...")

    local target, errorMessage = resolveShareCode()
    if not target then
        notify(errorMessage)
        warn("[IsnowServerJoin] " .. tostring(errorMessage))
        return false
    end

    notify("Joining the Roblox private server...")

    local ok, teleportError = pcall(function()
        TeleportService:TeleportToPlaceInstance(
            target.placeId,
            target.privateServerId,
            player
        )
    end)

    if not ok then
        notify("Teleport failed: " .. tostring(teleportError))
        warn("[IsnowServerJoin] Teleport failed: " .. tostring(teleportError))
        return false
    end

    return true
end

task.spawn(joinServer)

return {
    ShareCode = SHARE_CODE,
    Join = joinServer,
}
