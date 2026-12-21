-- IsnowScriptAnalytics: Roblox server-share launcher
-- Opens the configured Roblox share link when this script is executed.

local GuiService = game:GetService("GuiService")
local CoreGui = game:GetService("CoreGui")

local SERVER_LINK = "https://www.roblox.com/share?code=bd2c4adc9904a649837f7d1e197abff7&type=Server"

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
        frame.Size = UDim2.fromOffset(360, 64)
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
        label.Text = message
        label.Parent = frame

        task.delay(5, function()
            if gui and gui.Parent then
                gui:Destroy()
            end
        end)
    end)
end

local opened = false

-- A share-code URL cannot be converted into a TeleportService private-server ID
-- inside the client. Opening the Roblox share URL lets Roblox resolve the code.
pcall(function()
    if typeof(GuiService.OpenBrowserWindow) == "function" then
        GuiService:OpenBrowserWindow(SERVER_LINK)
        opened = true
    end
end)

if not opened then
    pcall(function()
        if typeof(setclipboard) == "function" then
            setclipboard(SERVER_LINK)
        elseif typeof(toclipboard) == "function" then
            toclipboard(SERVER_LINK)
        end
    end)
    notify("The Roblox server link was copied. Paste it into your browser to join.")
else
    notify("Opening the Roblox server share link...")
end

return {
    Link = SERVER_LINK,
    Opened = opened,
}
