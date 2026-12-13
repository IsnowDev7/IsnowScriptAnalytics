import express from "express"
import crypto from "node:crypto"

const app = express()
const port = process.env.PORT || 3000
const ttl = 90_000
const sessions = new Map()
const bannedUserIds = new Set()
const bannedUsernames = new Map()
const kickRequests = new Map()
const adminToken = String(process.env.ADMIN_TOKEN || "").trim()

app.use(express.json({ limit: "8kb" }))
app.use(express.static("public"))

function cleanup() {
  const cutoff = Date.now() - ttl
  for (const [id, player] of sessions) {
    if (player.lastSeen < cutoff) sessions.delete(id)
  }
  for (const [id, expiresAt] of kickRequests) {
    if (expiresAt < Date.now()) kickRequests.delete(id)
  }
}

function validSession(value) {
  return typeof value === "string" && /^[a-zA-Z0-9_-]{16,128}$/.test(value)
}

function validUserId(value) {
  return /^\d{1,20}$/.test(String(value || ""))
}

function cleanUsername(value) {
  const name = String(value || "").trim()
  return /^[A-Za-z0-9_]{3,20}$/.test(name) ? name : ""
}

function isBanned(userId, username) {
  return (userId && bannedUserIds.has(String(userId))) ||
    (username && bannedUsernames.has(username.toLowerCase()))
}

function adminOnly(req, res, next) {
  if (!adminToken) return res.status(503).json({ error: "ADMIN_TOKEN is not configured" })
  const header = String(req.get("authorization") || "")
  const token = header.startsWith("Bearer ") ? header.slice(7) : ""
  const supplied = Buffer.from(token)
  const expected = Buffer.from(adminToken)
  if (!token || supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) {
    return res.status(401).json({ error: "unauthorized" })
  }
  next()
}

async function headshotFor(userId) {
  if (!validUserId(userId)) return ""
  try {
    const response = await fetch(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${userId}&size=150x150&format=Png&isCircular=false`)
    if (!response.ok) return ""
    const data = await response.json()
    return String(data?.data?.[0]?.imageUrl || "")
  } catch {
    return ""
  }
}

app.get("/api/heartbeat", async (req, res) => {
  cleanup()
  const session = String(req.query.session || "")
  const script = String(req.query.script || "default")
  const userId = String(req.query.userId || "")
  const username = cleanUsername(req.query.username)
  if (!validSession(session)) return res.status(400).json({ error: "invalid session" })
  if (userId && !validUserId(userId)) return res.status(400).json({ error: "invalid userId" })

  const id = crypto.createHash("sha256").update(`${script}:${session}`).digest("hex")
  const player = sessions.get(id) || { id, script }
  player.userId = userId
  player.username = username
  player.lastSeen = Date.now()
  sessions.set(id, player)

  const banned = isBanned(userId, username)
  const kickRequested = kickRequests.has(id)
  if (kickRequested) kickRequests.delete(id)

  res.json({
    ok: true,
    active: sessions.size,
    banned,
    kick: kickRequested,
    reason: banned ? "Access revoked by administrator" : kickRequested ? "Removed by administrator" : "",
  })
})

app.get("/api/stats", (_req, res) => {
  cleanup()
  res.json({ active: sessions.size, updatedAt: new Date().toISOString() })
})

app.get("/api/admin/me", adminOnly, (_req, res) => {
  res.json({ ok: true })
})

app.get("/api/admin/players", adminOnly, async (_req, res) => {
  cleanup()
  const players = await Promise.all([...sessions.values()].map(async (player) => ({
    userId: player.userId || "",
    username: player.username || "Unknown",
    script: player.script,
    lastSeen: player.lastSeen,
    banned: isBanned(player.userId, player.username),
    headshot: await headshotFor(player.userId),
  })))
  res.json({ active: players.length, players })
})

app.get("/api/admin/bans", adminOnly, (_req, res) => {
  res.json({
    userIds: [...bannedUserIds],
    usernames: [...bannedUsernames.values()],
  })
})

app.post("/api/admin/ban", adminOnly, (req, res) => {
  const userId = String(req.body?.userId || "").trim()
  const username = cleanUsername(req.body?.username)
  if (!userId && !username) return res.status(400).json({ error: "userId or username is required" })
  if (userId && !validUserId(userId)) return res.status(400).json({ error: "invalid userId" })
  if (userId) bannedUserIds.add(userId)
  if (username) bannedUsernames.set(username.toLowerCase(), username)
  res.json({ ok: true })
})

app.post("/api/admin/unban", adminOnly, (req, res) => {
  const userId = String(req.body?.userId || "").trim()
  const username = cleanUsername(req.body?.username)
  if (userId) bannedUserIds.delete(userId)
  if (username) bannedUsernames.delete(username.toLowerCase())
  res.json({ ok: true })
})

app.post("/api/admin/kick", adminOnly, (req, res) => {
  const userId = String(req.body?.userId || "").trim()
  const username = cleanUsername(req.body?.username)
  const targets = [...sessions.values()].filter((player) =>
    (userId && player.userId === userId) ||
    (username && player.username.toLowerCase() === username.toLowerCase())
  )
  if (!targets.length) return res.status(404).json({ error: "player is not currently online" })
  for (const player of targets) kickRequests.set(player.id, Date.now() + 15_000)
  res.json({ ok: true, matched: targets.length })
})

app.listen(port, () => console.log(`analytics listening on ${port}`))
