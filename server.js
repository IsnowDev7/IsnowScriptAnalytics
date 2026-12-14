import express from "express"
import fs from "node:fs"
import path from "node:path"

const app = express()
const port = process.env.PORT || 3000
const ttl = 90_000
const sessions = new Map()
const users = new Map()
const bannedUsers = new Set()
const pendingActions = new Map()
const stateStore = String(process.env.STATE_STORE_PATH || "./data/ccu.json")
const metrics = { peakCcu: 0, lastSavedCcu: 0, totalHeartbeats: 0, updatedAt: 0 }
const commands = { rejoinVersion: 0, rejoinMessage: "APL Premium rejoining you shortly.", updatedAt: 0 }
let saveTimer = null

app.set("trust proxy", 1)
app.use(express.json({ limit: "32kb" }))
app.use(express.static("public"))

function validSession(value) { return typeof value === "string" && /^[A-Za-z0-9_-]{16,128}$/.test(value) }
function clean(value, max = 80) { return String(value ?? "").replace(/[<>]/g, "").slice(0, max) }
function cleanup() {
  const cutoff = Date.now() - ttl
  for (const [session, item] of sessions) {
    if (item.lastSeen < cutoff) {
      sessions.delete(session)
      const user = users.get(item.key)
      if (user) { user.status = "offline"; user.lastSeen = item.lastSeen }
    }
  }
}
function currentCcu() { cleanup(); return sessions.size }
function saveState() {
  try {
    fs.mkdirSync(path.dirname(stateStore), { recursive: true })
    const temp = `${stateStore}.tmp`
    fs.writeFileSync(temp, JSON.stringify({ metrics, users: [...users.values()], bannedUsers: [...bannedUsers], commands, savedAt: Date.now() }), "utf8")
    fs.renameSync(temp, stateStore)
  } catch (error) { console.error("CCU save failed:", error.message) }
}
function scheduleSave() {
  if (saveTimer) return
  saveTimer = setTimeout(() => { saveTimer = null; saveState() }, 1000)
}
function loadState() {
  try {
    const saved = JSON.parse(fs.readFileSync(stateStore, "utf8"))
    metrics.peakCcu = Number(saved.metrics?.peakCcu ?? saved.peakCcu) || 0
    metrics.lastSavedCcu = Number(saved.metrics?.lastSavedCcu ?? saved.lastSavedCcu) || 0
    metrics.totalHeartbeats = Number(saved.metrics?.totalHeartbeats ?? saved.totalHeartbeats) || 0
    metrics.updatedAt = Number(saved.metrics?.updatedAt ?? saved.updatedAt) || 0
    for (const user of Array.isArray(saved.users) ? saved.users : []) if (user.key) users.set(user.key, user)
    for (const id of Array.isArray(saved.bannedUsers) ? saved.bannedUsers : []) bannedUsers.add(String(id))
    if (saved.commands) Object.assign(commands, saved.commands)
  } catch {}
}
function executorCounts() {
  const counts = {}
  for (const user of users.values()) { const name = user.executor || "Unknown"; counts[name] = (counts[name] || 0) + 1 }
  return Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([executor, count]) => ({ executor, count }))
}
function requireAdmin(req, res, next) {
  const expected = process.env.ADMIN_TOKEN
  if (!expected) return res.status(503).json({ error: "ADMIN_TOKEN is not configured" })
  if (req.get("x-admin-token") !== expected) return res.status(401).json({ error: "invalid admin token" })
  next()
}

loadState()

app.get("/api/heartbeat", (req, res) => {
  const session = String(req.query.session || "")
  if (!validSession(session)) return res.status(400).json({ error: "invalid session" })
  const userId = clean(req.query.userId, 32) || "unknown"
  const username = clean(req.query.username, 40) || "Unknown User"
  const executor = clean(req.query.executor, 40) || "Unknown"
  const status = ["online", "offline", "permanent"].includes(req.query.status) ? req.query.status : "online"
  const key = userId !== "unknown" ? `id:${userId}` : `session:${session}`
  const item = { session, lastSeen: Date.now(), userId, username, executor, status }
  sessions.set(session, item)
  users.set(key, { key, userId, username, executor, status: "online", permanent: status === "permanent", lastSeen: item.lastSeen })
  const action = pendingActions.get(userId)
  if (action && action.expiresAt > Date.now()) pendingActions.delete(userId)
  const banned = bannedUsers.has(userId)
  const active = currentCcu()
  metrics.lastSavedCcu = active; metrics.peakCcu = Math.max(metrics.peakCcu, active); metrics.totalHeartbeats += 1; metrics.updatedAt = Date.now(); scheduleSave()
  res.json({ ok: true, ccu: active, command: commands.rejoinVersion, message: commands.rejoinMessage, banned, action: action && action.expiresAt > Date.now() ? action.type : null })
})

app.get("/api/stats", (_req, res) => {
  const ccu = currentCcu()
  res.json({ ccu, currentCcu: ccu, lastSavedCcu: metrics.lastSavedCcu, peakCcu: metrics.peakCcu, totalHeartbeats: metrics.totalHeartbeats, updatedAt: metrics.updatedAt || Date.now() })
})
app.get("/api/users", (_req, res) => {
  cleanup(); res.json({ users: [...users.values()].sort((a, b) => String(a.username).localeCompare(String(b.username))), executors: executorCounts() })
})
app.get("/api/avatar/:userId", async (req, res) => {
  const userId = String(req.params.userId || "")
  if (!/^\d{1,20}$/.test(userId)) return res.status(400).json({ error: "invalid user id" })
  try {
    const response = await fetch(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${userId}&size=150x150&format=Png&isCircular=false`)
    const data = await response.json()
    const imageUrl = data?.data?.[0]?.imageUrl
    if (!imageUrl) return res.status(404).json({ error: "avatar unavailable" })
    res.redirect(imageUrl)
  } catch { res.status(502).json({ error: "avatar lookup failed" }) }
})
app.post("/api/rejoin", requireAdmin, (_req, res) => {
  commands.rejoinVersion += 1; commands.updatedAt = Date.now(); commands.rejoinMessage = "APL Premium rejoining you shortly."; scheduleSave()
  res.json({ ok: true, command: commands.rejoinVersion, message: commands.rejoinMessage })
})
app.post("/api/action", requireAdmin, (req, res) => {
  const userId = clean(req.body?.userId, 32)
  const type = req.body?.type === "ban" ? "ban" : req.body?.type === "kick" ? "kick" : ""
  if (!userId || !type) return res.status(400).json({ error: "userId and action type are required" })
  if (type === "ban") { bannedUsers.add(userId); const user = users.get(`id:${userId}`); if (user) user.status = "banned" }
  else pendingActions.set(userId, { type: "kick", expiresAt: Date.now() + 120_000 })
  scheduleSave()
  res.json({ ok: true, userId, action: type })
})

app.listen(port, () => console.log(`CCU service listening on ${port}`))
