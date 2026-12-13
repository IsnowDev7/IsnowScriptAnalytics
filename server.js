import express from "express"
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"

const app = express()
const port = process.env.PORT || 3000
const ttl = 90_000
const users = new Map()
const bannedUserIds = new Set()
const bannedUsernames = new Map()
const kickRequests = new Set()
const headshotCache = new Map()
const scripts = new Map()
const projects = new Map()
const metrics = { lastCcu: 0, peakCcu: 0, lastCcuAt: 0 }
const deliveryHits = new Map()
const deliveryTickets = new Map()
const adminToken = String(process.env.ADMIN_TOKEN || "").trim()
const stateStore = String(process.env.STATE_STORE_PATH || "./data/state.json")
const maxSourceBytes = 1_500_000
const bootTime = Date.now()

app.set("trust proxy", 1)
app.use(express.json({ limit: "2mb" }))
app.use(express.static("public"))

function cleanup() {
  const cutoff = Date.now() - ttl
  for (const [key, user] of users) {
    user.online = user.lastSeen >= cutoff && user.lastSeen >= bootTime
    if (!user.userId && !user.username && user.lastSeen < cutoff) users.delete(key)
  }
  const oldHitCutoff = Date.now() - 60_000
  for (const [key, hit] of deliveryHits) if (hit.started < oldHitCutoff) deliveryHits.delete(key)
  const ticketCutoff = Date.now()
  for (const [key, ticket] of deliveryTickets) if (ticket.expiresAt <= ticketCutoff || ticket.used) deliveryTickets.delete(key)
}
function validSession(value) { return typeof value === "string" && /^[a-zA-Z0-9_-]{16,128}$/.test(value) }
function validUserId(value) { return /^\d{1,20}$/.test(String(value || "")) }
function cleanUsername(value) { const name = String(value || "").trim(); return /^[A-Za-z0-9_]{3,20}$/.test(name) ? name : "" }
function cleanPlaceId(value) { const id = String(value || "").trim(); return /^\d{1,20}$/.test(id) ? id : "" }
function cleanJobId(value) { const id = String(value || "").trim(); return /^[a-fA-F0-9-]{8,80}$/.test(id) ? id : "" }
function cleanScriptName(value) { return String(value || "").trim().replace(/[^A-Za-z0-9 _.-]/g, "").replace(/\s+/g, " ").slice(0, 80) }
function identityKey(userId, username, session) {
  if (userId) return `id:${userId}`
  if (username) return `name:${username.toLowerCase()}`
  return `session:${crypto.createHash("sha256").update(session).digest("hex")}`
}
function isBanned(userId, username) { return (userId && bannedUserIds.has(String(userId))) || (username && bannedUsernames.has(username.toLowerCase())) }
function adminOnly(req, res, next) {
  if (!adminToken) return res.status(503).json({ error: "ADMIN_TOKEN is not configured" })
  const header = String(req.get("authorization") || ""); const token = header.startsWith("Bearer ") ? header.slice(7) : ""
  const supplied = Buffer.from(token); const expected = Buffer.from(adminToken)
  if (!token || supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) return res.status(401).json({ error: "unauthorized" })
  next()
}
function hashKey(value) { return crypto.createHash("sha256").update(value).digest("hex") }
function sameKey(a, expectedHash) { const left = Buffer.from(hashKey(a)); const right = Buffer.from(expectedHash || ""); return right.length === left.length && crypto.timingSafeEqual(left, right) }
let persistTimer = null
function persistState() {
  try {
    fs.mkdirSync(path.dirname(stateStore), { recursive: true })
    const snapshot = {
      savedAt: Date.now(),
      users: [...users.values()].map(({ lastSession, ...user }) => ({ ...user, online: false })),
      bannedUserIds: [...bannedUserIds],
      bannedUsernames: [...bannedUsernames.entries()],
      scripts: [...scripts.values()],
      projects: [...projects.values()],
      metrics,
    }
    const temporary = `${stateStore}.tmp`
    fs.writeFileSync(temporary, JSON.stringify(snapshot), "utf8")
    fs.renameSync(temporary, stateStore)
  } catch (error) { console.error("state persistence failed:", error.message) }
}
function schedulePersist() {
  if (persistTimer) return
  persistTimer = setTimeout(() => { persistTimer = null; persistState() }, 1000)
}
function loadState() {
  try {
    const data = JSON.parse(fs.readFileSync(stateStore, "utf8"))
    if (Array.isArray(data.users)) for (const user of data.users) if (user?.key) users.set(user.key, { ...user, online: false })
    if (Array.isArray(data.bannedUserIds)) data.bannedUserIds.forEach((id) => bannedUserIds.add(String(id)))
    if (Array.isArray(data.bannedUsernames)) data.bannedUsernames.forEach(([key, value]) => bannedUsernames.set(key, value))
    if (Array.isArray(data.scripts)) for (const item of data.scripts) if (item?.id && item?.keyHash && item?.source) scripts.set(item.id, item)
    if (Array.isArray(data.projects)) for (const project of data.projects) if (project?.id && project?.name) projects.set(project.id, project)
    if (data.metrics) Object.assign(metrics, data.metrics)
  } catch {}
}
function cleanProjectName(value) { return String(value || "Default").trim().replace(/[^A-Za-z0-9 _.-]/g, "").replace(/\s+/g, " ").slice(0, 80) || "Default" }
function ensureProject(name) {
  const clean = cleanProjectName(name); let project = [...projects.values()].find((item) => item.name.toLowerCase() === clean.toLowerCase())
  if (!project) { project = { id: crypto.randomBytes(10).toString("hex"), name: clean, scriptIds: [], createdAt: Date.now(), updatedAt: Date.now() }; projects.set(project.id, project) }
  return project
}
function baseUrl(req) { return `${req.protocol}://${req.get("host")}` }
function deliveryAllowed(id, res) {
  const now = Date.now(); const hit = deliveryHits.get(id) || { started: now, count: 0 }
  if (now - hit.started > 60_000) { hit.started = now; hit.count = 0 }
  hit.count += 1; deliveryHits.set(id, hit)
  if (hit.count > 120) { res.status(429).type("text/plain").send("rate limit exceeded"); return false }
  return true
}
function loaderFor(ticketUrl, sourceBase, reloadUrl) {
  const t = JSON.stringify(ticketUrl)
  const s = JSON.stringify(sourceBase)
  const r = JSON.stringify(reloadUrl)
  return `-- Isnow protected bootstrap; source delivery requires a short-lived one-time ticket.
local TICKET_URL = ${t}
local SOURCE_BASE = ${s}
local RELOAD_URL = ${r}
local HttpService = game:GetService("HttpService")
local function queueTeleport()
    local q = rawget(getfenv and getfenv() or _G, "queue_on_teleport") or rawget(_G, "queueonteleport")
    if not q then local syn = rawget(_G, "syn"); q = syn and syn.queue_on_teleport end
    if type(q) == "function" then pcall(q, "loadstring(game:HttpGet(" .. string.format("%q", RELOAD_URL) .. "))()") end
end
local function denied() warn("Isnow loader: access denied or expired ticket") end
local function run()
    local nonce = HttpService:GenerateGUID(false)
    local okTicket, ticketBody = pcall(function()
        return game:HttpGet(TICKET_URL .. "&nonce=" .. HttpService:UrlEncode(nonce))
    end)
    if not okTicket then return denied() end
    local parsedOk, ticketData = pcall(function() return HttpService:JSONDecode(ticketBody) end)
    if not parsedOk or type(ticketData) ~= "table" or type(ticketData.ticket) ~= "string" then return denied() end
    local okSource, body = pcall(function()
        return game:HttpGet(SOURCE_BASE .. "?ticket=" .. HttpService:UrlEncode(ticketData.ticket))
    end)
    if not okSource then return denied() end
    local fn, compileError = loadstring(body)
    if not fn then error(compileError) end
    return fn()
end
queueTeleport()
pcall(function()
    local players = game:GetService("Players")
    local teleportService = game:GetService("TeleportService")
    if players.LocalPlayer then players.LocalPlayer.OnTeleport:Connect(queueTeleport) end
    teleportService.TeleportInitFailed:Connect(function() task.delay(5, queueTeleport) end)
end)
return run()
`
}
loadState()

async function headshotFor(userId) {
  if (!validUserId(userId)) return ""
  if (headshotCache.has(userId)) return headshotCache.get(userId)
  try { const response = await fetch(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${userId}&size=150x150&format=Png&isCircular=false`); if (!response.ok) return ""; const data = await response.json(); const imageUrl = String(data?.data?.[0]?.imageUrl || ""); if (imageUrl) headshotCache.set(userId, imageUrl); return imageUrl }
  catch { return "" }
}

app.get("/api/heartbeat", (req, res) => {
  cleanup(); const session = String(req.query.session || ""); const script = String(req.query.script || "default"); const userId = String(req.query.userId || ""); const username = cleanUsername(req.query.username); const placeId = cleanPlaceId(req.query.placeId); const jobId = cleanJobId(req.query.jobId)
  if (!validSession(session)) return res.status(400).json({ error: "invalid session" }); if (userId && !validUserId(userId)) return res.status(400).json({ error: "invalid userId" })
  const key = identityKey(userId, username, session); const previous = users.get(key); const user = previous || { key, firstSeen: Date.now(), totalExecutions: 0 }
  user.userId = userId || user.userId || ""; user.username = username || user.username || "Unknown"; user.placeId = placeId || user.placeId || ""; user.jobId = jobId || user.jobId || ""; user.script = script; user.lastSeen = Date.now(); user.lastSession = session; user.totalExecutions += 1; user.online = true; users.set(key, user); const currentCcu = [...users.values()].filter((item) => item.online).length; metrics.lastCcu = currentCcu; metrics.peakCcu = Math.max(metrics.peakCcu, currentCcu); metrics.lastCcuAt = Date.now(); schedulePersist()
  const banned = isBanned(user.userId, user.username); const kick = kickRequests.has(key); if (kick) kickRequests.delete(key)
  res.json({ ok: true, active: [...users.values()].filter((item) => item.online).length, banned, kick, reason: banned ? "Access revoked by administrator" : kick ? "Removed by administrator" : "" })
})
app.get("/api/stats", (_req, res) => { cleanup(); const active = [...users.values()].filter((user) => user.online).length; res.json({ active, currentCcu: active, lastSavedCcu: metrics.lastCcu, peakCcu: metrics.peakCcu, lastSavedAt: metrics.lastCcuAt, knownUsers: users.size, updatedAt: new Date().toISOString() }) })
app.get("/api/admin/me", adminOnly, (_req, res) => res.json({ ok: true }))
app.get("/api/admin/scripts", adminOnly, (_req, res) => res.json({ scripts: [...scripts.values()].sort((a, b) => b.createdAt - a.createdAt).map((item) => ({ id: item.id, name: item.name, project: item.projectName || "Default", version: item.version, bytes: item.bytes, createdAt: item.createdAt })) }))
app.get("/api/admin/projects", adminOnly, (_req, res) => res.json({ projects: [...projects.values()].sort((a, b) => b.updatedAt - a.updatedAt).map(({ scriptIds, ...project }) => ({ ...project, scripts: scriptIds.length })) }))
app.post("/api/admin/scripts", adminOnly, (req, res) => {
  const name = cleanScriptName(req.body?.name); const project = ensureProject(req.body?.project); const source = String(req.body?.source || "")
  if (!name) return res.status(400).json({ error: "a script name is required" }); if (!source.trim()) return res.status(400).json({ error: "script source is required" }); if (Buffer.byteLength(source, "utf8") > maxSourceBytes) return res.status(413).json({ error: `source exceeds ${maxSourceBytes} bytes` })
  const id = crypto.randomBytes(16).toString("hex"); const accessKey = crypto.randomBytes(32).toString("base64url"); const item = { id, name, projectId: project.id, projectName: project.name, version: 1, source, bytes: Buffer.byteLength(source, "utf8"), keyHash: hashKey(accessKey), createdAt: Date.now() }
  scripts.set(id, item); project.scriptIds.push(id); project.updatedAt = Date.now(); schedulePersist(); const loaderUrl = `${baseUrl(req)}/api/loader/${id}?key=${encodeURIComponent(accessKey)}`
  res.status(201).json({ ok: true, id, name, project: project.name, version: item.version, createdAt: item.createdAt, loaderUrl, loadstring: `loadstring(game:HttpGet(${JSON.stringify(loaderUrl)}))()` })
})
app.delete("/api/admin/scripts/:id", adminOnly, (req, res) => { const id = String(req.params.id); const item = scripts.get(id); if (!item) return res.status(404).json({ error: "script not found" }); scripts.delete(id); const project = projects.get(item.projectId); if (project) { project.scriptIds = project.scriptIds.filter((scriptId) => scriptId !== id); project.updatedAt = Date.now() }; schedulePersist(); res.json({ ok: true }) })
function keyAccess(req, res, next) {
  const item = scripts.get(String(req.params.id)); const key = String(req.query.key || "")
  if (!item || !key || !sameKey(key, item.keyHash)) return res.status(404).type("text/plain").send("not found")
  if (!deliveryAllowed(item.id, res)) return
  req.scriptItem = item; req.accessKey = key; next()
}
function isNormalBrowser(req) { return /mozilla\/|chrome\/|safari\/|firefox\/|edg\//i.test(String(req.get("user-agent") || "")) && (req.get("sec-fetch-dest") === "document" || req.accepts("html")) }
function browserDenied(res) { return res.status(404).set({ "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow, noarchive" }).type("text/plain").send('console.error("access denied")') }
app.get("/api/ticket/:id", keyAccess, (req, res) => {
  if (isNormalBrowser(req)) return browserDenied(res)
  const nonce = String(req.query.nonce || "")
  if (!/^[a-f0-9-]{20,80}$/i.test(nonce)) return browserDenied(res)
  const ticket = crypto.randomBytes(32).toString("base64url")
  deliveryTickets.set(ticket, { scriptId: req.scriptItem.id, tokenHash: hashKey(ticket), nonce, expiresAt: Date.now() + 8_000, used: false })
  res.set({ "Cache-Control": "no-store, private", "X-Robots-Tag": "noindex, nofollow, noarchive" }).json({ ticket })
})
app.get("/api/script/:id", (req, res) => {
  if (isNormalBrowser(req)) return browserDenied(res)
  const item = scripts.get(String(req.params.id)); const token = String(req.query.ticket || ""); const ticket = deliveryTickets.get(token)
  if (!item || !ticket || ticket.scriptId !== item.id || ticket.expiresAt < Date.now() || ticket.used || !sameKey(token, ticket.tokenHash)) return browserDenied(res)
  ticket.used = true; deliveryTickets.delete(token)
  res.set({ "Cache-Control": "no-store, private", "X-Robots-Tag": "noindex, nofollow, noarchive", "Content-Type": "text/plain; charset=utf-8" }); res.send(item.source)
})
app.get("/api/loader/:id", keyAccess, (req, res) => {
  if (isNormalBrowser(req)) return browserDenied(res)
  const root = baseUrl(req); const id = req.scriptItem.id; const ticketUrl = `${root}/api/ticket/${id}?key=${encodeURIComponent(req.accessKey)}`; const sourceBase = `${root}/api/script/${id}`; const reloadUrl = `${root}/api/loader/${id}?key=${encodeURIComponent(req.accessKey)}`
  res.set({ "Cache-Control": "no-store, private", "X-Robots-Tag": "noindex, nofollow, noarchive", "Content-Type": "text/plain; charset=utf-8" }); res.send(loaderFor(ticketUrl, sourceBase, reloadUrl))
})

app.get("/api/admin/players", adminOnly, async (_req, res) => {
  cleanup(); const list = [...users.values()].sort((a, b) => b.lastSeen - a.lastSeen); const players = await Promise.all(list.map(async (user) => ({ userId: user.userId || "", username: user.username || "Unknown", script: user.script || "default", firstSeen: user.firstSeen, lastSeen: user.lastSeen, totalExecutions: user.totalExecutions, online: Boolean(user.online), banned: isBanned(user.userId, user.username), headshot: await headshotFor(user.userId), profileUrl: user.userId ? `https://www.roblox.com/users/${user.userId}/profile` : "", joinUrl: user.online && user.placeId && user.jobId ? `https://www.roblox.com/games/start?placeId=${user.placeId}&gameInstanceId=${encodeURIComponent(user.jobId)}` : "", placeId: user.placeId || "" })))
  res.json({ active: players.filter((player) => player.online).length, total: players.length, players })
})
app.get("/api/admin/bans", adminOnly, (_req, res) => res.json({ userIds: [...bannedUserIds], usernames: [...bannedUsernames.values()] }))
app.post("/api/admin/ban", adminOnly, (req, res) => { const userId = String(req.body?.userId || "").trim(); const username = cleanUsername(req.body?.username); if (!userId && !username) return res.status(400).json({ error: "userId or username is required" }); if (userId && !validUserId(userId)) return res.status(400).json({ error: "invalid userId" }); if (userId) bannedUserIds.add(userId); if (username) bannedUsernames.set(username.toLowerCase(), username); schedulePersist(); res.json({ ok: true }) })
app.post("/api/admin/unban", adminOnly, (req, res) => { const userId = String(req.body?.userId || "").trim(); const username = cleanUsername(req.body?.username); if (userId) bannedUserIds.delete(userId); if (username) bannedUsernames.delete(username.toLowerCase()); schedulePersist(); res.json({ ok: true }) })
app.post("/api/admin/kick", adminOnly, (req, res) => { const userId = String(req.body?.userId || "").trim(); const username = cleanUsername(req.body?.username); const targets = [...users.values()].filter((user) => user.online && ((userId && user.userId === userId) || (username && user.username.toLowerCase() === username.toLowerCase()))); if (!targets.length) return res.status(404).json({ error: "player is not currently online" }); targets.forEach((user) => kickRequests.add(user.key)); res.json({ ok: true, matched: targets.length }) })
app.listen(port, () => console.log(`analytics listening on ${port}`))
