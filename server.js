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
const deliveryHits = new Map()
const adminToken = String(process.env.ADMIN_TOKEN || "").trim()
const scriptStore = String(process.env.SCRIPT_STORE_PATH || "./data/scripts.json")
const maxSourceBytes = 1_500_000

app.set("trust proxy", 1)
app.use(express.json({ limit: "2mb" }))
app.use(express.static("public"))

function cleanup() {
  const cutoff = Date.now() - ttl
  for (const [key, user] of users) {
    user.online = user.lastSeen >= cutoff
    if (!user.userId && !user.username && user.lastSeen < cutoff) users.delete(key)
  }
  const oldHitCutoff = Date.now() - 60_000
  for (const [key, hit] of deliveryHits) if (hit.started < oldHitCutoff) deliveryHits.delete(key)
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
function persistScripts() {
  try { fs.mkdirSync(path.dirname(scriptStore), { recursive: true }); fs.writeFileSync(scriptStore, JSON.stringify([...scripts.values()], null, 2), "utf8") }
  catch (error) { console.error("script persistence failed:", error.message) }
}
function loadScripts() {
  try { const data = JSON.parse(fs.readFileSync(scriptStore, "utf8")); if (Array.isArray(data)) for (const item of data) if (item?.id && item?.keyHash && item?.source) scripts.set(item.id, item) }
  catch {}
}
function baseUrl(req) { return `${req.protocol}://${req.get("host")}` }
function deliveryAllowed(id, res) {
  const now = Date.now(); const hit = deliveryHits.get(id) || { started: now, count: 0 }
  if (now - hit.started > 60_000) { hit.started = now; hit.count = 0 }
  hit.count += 1; deliveryHits.set(id, hit)
  if (hit.count > 120) { res.status(429).type("text/plain").send("rate limit exceeded"); return false }
  return true
}
function loaderFor(url) {
  const safeUrl = JSON.stringify(url)
  return `-- Isnow protected loader; the access key is scoped to this published script.\nlocal SOURCE_URL = ${safeUrl}\nlocal function queueTeleport()\n    local q = rawget(getfenv and getfenv() or _G, "queue_on_teleport") or rawget(_G, "queueonteleport")\n    if not q then\n        local syn = rawget(_G, "syn")\n        q = syn and syn.queue_on_teleport\n    end\n    if type(q) == "function" then\n        pcall(q, "loadstring(game:HttpGet(" .. string.format(\"%q\", SOURCE_URL) .. "))()")\n    end\nend\nqueueTeleport()\npcall(function()\n    local players = game:GetService("Players")\n    local teleportService = game:GetService("TeleportService")\n    if players.LocalPlayer then\n        players.LocalPlayer.OnTeleport:Connect(queueTeleport)\n    end\n    teleportService.TeleportInitFailed:Connect(function()\n        task.delay(5, queueTeleport)\n    end)\nend)\nlocal ok, body = pcall(function() return game:HttpGet(SOURCE_URL) end)\nif not ok then warn("Isnow loader could not fetch the published script") return end\nlocal run, compileError = loadstring(body)\nif not run then error(compileError) end\nreturn run()\n`
}
loadScripts()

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
  user.userId = userId || user.userId || ""; user.username = username || user.username || "Unknown"; user.placeId = placeId || user.placeId || ""; user.jobId = jobId || user.jobId || ""; user.script = script; user.lastSeen = Date.now(); user.lastSession = session; user.totalExecutions += 1; user.online = true; users.set(key, user)
  const banned = isBanned(user.userId, user.username); const kick = kickRequests.has(key); if (kick) kickRequests.delete(key)
  res.json({ ok: true, active: [...users.values()].filter((item) => item.online).length, banned, kick, reason: banned ? "Access revoked by administrator" : kick ? "Removed by administrator" : "" })
})
app.get("/api/stats", (_req, res) => { cleanup(); res.json({ active: [...users.values()].filter((user) => user.online).length, updatedAt: new Date().toISOString() }) })
app.get("/api/admin/me", adminOnly, (_req, res) => res.json({ ok: true }))
app.get("/api/admin/scripts", adminOnly, (_req, res) => res.json({ scripts: [...scripts.values()].sort((a, b) => b.createdAt - a.createdAt).map((item) => ({ id: item.id, name: item.name, version: item.version, bytes: item.bytes, createdAt: item.createdAt })) }))
app.post("/api/admin/scripts", adminOnly, (req, res) => {
  const name = cleanScriptName(req.body?.name); const source = String(req.body?.source || "")
  if (!name) return res.status(400).json({ error: "a script name is required" }); if (!source.trim()) return res.status(400).json({ error: "script source is required" }); if (Buffer.byteLength(source, "utf8") > maxSourceBytes) return res.status(413).json({ error: `source exceeds ${maxSourceBytes} bytes` })
  const id = crypto.randomBytes(16).toString("hex"); const accessKey = crypto.randomBytes(32).toString("base64url"); const item = { id, name, version: 1, source, bytes: Buffer.byteLength(source, "utf8"), keyHash: hashKey(accessKey), createdAt: Date.now() }
  scripts.set(id, item); persistScripts(); const sourceUrl = `${baseUrl(req)}/api/script/${id}?key=${encodeURIComponent(accessKey)}`; const loaderUrl = `${baseUrl(req)}/api/loader/${id}?key=${encodeURIComponent(accessKey)}`
  res.status(201).json({ ok: true, id, name, version: item.version, createdAt: item.createdAt, loaderUrl, sourceUrl, loadstring: `loadstring(game:HttpGet(${JSON.stringify(loaderUrl)}))()` })
})
app.delete("/api/admin/scripts/:id", adminOnly, (req, res) => { if (!scripts.delete(String(req.params.id))) return res.status(404).json({ error: "script not found" }); persistScripts(); res.json({ ok: true }) })
function scriptAccess(req, res, next) { const item = scripts.get(String(req.params.id)); const key = String(req.query.key || ""); if (!item || !key || !sameKey(key, item.keyHash)) return res.status(404).type("text/plain").send("not found"); if (!deliveryAllowed(item.id, res)) return; req.scriptItem = item; next() }
function isNormalBrowser(req) { return /mozilla\/|chrome\/|safari\/|firefox\/|edg\//i.test(String(req.get("user-agent") || "")) && (req.get("sec-fetch-dest") === "document" || req.accepts("html")) }
function browserDenied(res) { return res.status(404).set({ "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow, noarchive" }).type("text/plain").send('console.error("access denied")') }
app.get("/api/script/:id", scriptAccess, (req, res) => { if (isNormalBrowser(req)) return browserDenied(res); res.set({ "Cache-Control": "no-store, private", "X-Robots-Tag": "noindex, nofollow, noarchive", "Content-Type": "text/plain; charset=utf-8" }); res.send(req.scriptItem.source) })
app.get("/api/loader/:id", scriptAccess, (req, res) => { if (isNormalBrowser(req)) return browserDenied(res); const key = String(req.query.key); const sourceUrl = `${baseUrl(req)}/api/script/${req.scriptItem.id}?key=${encodeURIComponent(key)}`; res.set({ "Cache-Control": "no-store, private", "X-Robots-Tag": "noindex, nofollow, noarchive", "Content-Type": "text/plain; charset=utf-8" }); res.send(loaderFor(sourceUrl)) })

app.get("/api/admin/players", adminOnly, async (_req, res) => {
  cleanup(); const list = [...users.values()].sort((a, b) => b.lastSeen - a.lastSeen); const players = await Promise.all(list.map(async (user) => ({ userId: user.userId || "", username: user.username || "Unknown", script: user.script || "default", firstSeen: user.firstSeen, lastSeen: user.lastSeen, totalExecutions: user.totalExecutions, online: Boolean(user.online), banned: isBanned(user.userId, user.username), headshot: await headshotFor(user.userId), profileUrl: user.userId ? `https://www.roblox.com/users/${user.userId}/profile` : "", joinUrl: user.online && user.placeId && user.jobId ? `https://www.roblox.com/games/start?placeId=${user.placeId}&gameInstanceId=${encodeURIComponent(user.jobId)}` : "", placeId: user.placeId || "" })))
  res.json({ active: players.filter((player) => player.online).length, total: players.length, players })
})
app.get("/api/admin/bans", adminOnly, (_req, res) => res.json({ userIds: [...bannedUserIds], usernames: [...bannedUsernames.values()] }))
app.post("/api/admin/ban", adminOnly, (req, res) => { const userId = String(req.body?.userId || "").trim(); const username = cleanUsername(req.body?.username); if (!userId && !username) return res.status(400).json({ error: "userId or username is required" }); if (userId && !validUserId(userId)) return res.status(400).json({ error: "invalid userId" }); if (userId) bannedUserIds.add(userId); if (username) bannedUsernames.set(username.toLowerCase(), username); res.json({ ok: true }) })
app.post("/api/admin/unban", adminOnly, (req, res) => { const userId = String(req.body?.userId || "").trim(); const username = cleanUsername(req.body?.username); if (userId) bannedUserIds.delete(userId); if (username) bannedUsernames.delete(username.toLowerCase()); res.json({ ok: true }) })
app.post("/api/admin/kick", adminOnly, (req, res) => { const userId = String(req.body?.userId || "").trim(); const username = cleanUsername(req.body?.username); const targets = [...users.values()].filter((user) => user.online && ((userId && user.userId === userId) || (username && user.username.toLowerCase() === username.toLowerCase()))); if (!targets.length) return res.status(404).json({ error: "player is not currently online" }); targets.forEach((user) => kickRequests.add(user.key)); res.json({ ok: true, matched: targets.length }) })
app.listen(port, () => console.log(`analytics listening on ${port}`))
