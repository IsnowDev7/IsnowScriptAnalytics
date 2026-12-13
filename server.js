import express from "express"
import crypto from "node:crypto"

const app = express()
const port = process.env.PORT || 3000
const ttl = 90_000
const users = new Map()
const bannedUserIds = new Set()
const bannedUsernames = new Map()
const kickRequests = new Set()
const headshotCache = new Map()
const adminToken = String(process.env.ADMIN_TOKEN || "").trim()

app.use(express.json({ limit: "8kb" }))
app.use(express.static("public"))

function cleanup() {
  const cutoff = Date.now() - ttl
  for (const [key, user] of users) {
    user.online = user.lastSeen >= cutoff
    if (!user.userId && !user.username && user.lastSeen < cutoff) users.delete(key)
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

function cleanPlaceId(value) {
  const id = String(value || "").trim()
  return /^\d{1,20}$/.test(id) ? id : ""
}

function cleanJobId(value) {
  const id = String(value || "").trim()
  return /^[a-fA-F0-9-]{8,80}$/.test(id) ? id : ""
}

function identityKey(userId, username, session) {
  if (userId) return `id:${userId}`
  if (username) return `name:${username.toLowerCase()}`
  return `session:${crypto.createHash("sha256").update(session).digest("hex")}`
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
  if (headshotCache.has(userId)) return headshotCache.get(userId)
  try {
    const response = await fetch(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${userId}&size=150x150&format=Png&isCircular=false`)
    if (!response.ok) return ""
    const data = await response.json()
    const imageUrl = String(data?.data?.[0]?.imageUrl || "")
    if (imageUrl) headshotCache.set(userId, imageUrl)
    return imageUrl
  } catch {
    return ""
  }
}

app.get("/api/heartbeat", (req, res) => {
  cleanup()
  const session = String(req.query.session || "")
  const script = String(req.query.script || "default")
  const userId = String(req.query.userId || "")
  const username = cleanUsername(req.query.username)
  const placeId = cleanPlaceId(req.query.placeId)
  const jobId = cleanJobId(req.query.jobId)
  if (!validSession(session)) return res.status(400).json({ error: "invalid session" })
  if (userId && !validUserId(userId)) return res.status(400).json({ error: "invalid userId" })

  const key = identityKey(userId, username, session)
  const previous = users.get(key)
  const user = previous || {
    key,
    firstSeen: Date.now(),
    totalExecutions: 0,
  }
  user.userId = userId || user.userId || ""
  user.username = username || user.username || "Unknown"
  user.placeId = placeId || user.placeId || ""
  user.jobId = jobId || user.jobId || ""
  user.script = script
  user.lastSeen = Date.now()
  user.lastSession = session
  user.totalExecutions += 1
  user.online = true
  users.set(key, user)

  const banned = isBanned(user.userId, user.username)
  const kick = kickRequests.has(key)
  if (kick) kickRequests.delete(key)

  res.json({
    ok: true,
    active: [...users.values()].filter((item) => item.online).length,
    banned,
    kick,
    reason: banned ? "Access revoked by administrator" : kick ? "Removed by administrator" : "",
  })
})

app.get("/api/stats", (_req, res) => {
  cleanup()
  res.json({
    active: [...users.values()].filter((user) => user.online).length,
    updatedAt: new Date().toISOString(),
  })
})

app.get("/api/admin/me", adminOnly, (_req, res) => res.json({ ok: true }))

app.get("/api/admin/players", adminOnly, async (_req, res) => {
  cleanup()
  const list = [...users.values()].sort((a, b) => b.lastSeen - a.lastSeen)
  const players = await Promise.all(list.map(async (user) => ({
    userId: user.userId || "",
    username: user.username || "Unknown",
    script: user.script || "default",
    firstSeen: user.firstSeen,
    lastSeen: user.lastSeen,
    totalExecutions: user.totalExecutions,
    online: Boolean(user.online),
    banned: isBanned(user.userId, user.username),
    headshot: await headshotFor(user.userId),
    profileUrl: user.userId ? `https://www.roblox.com/users/${user.userId}/profile` : "",
    joinUrl: user.online && user.placeId && user.jobId
      ? `https://www.roblox.com/games/start?placeId=${user.placeId}&gameInstanceId=${encodeURIComponent(user.jobId)}`
      : "",
    placeId: user.placeId || "",
  })))
  res.json({
    active: players.filter((player) => player.online).length,
    total: players.length,
    players,
  })
})

app.get("/api/admin/bans", adminOnly, (_req, res) => {
  res.json({ userIds: [...bannedUserIds], usernames: [...bannedUsernames.values()] })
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
  const targets = [...users.values()].filter((user) => user.online &&
    ((userId && user.userId === userId) ||
      (username && user.username.toLowerCase() === username.toLowerCase())))
  if (!targets.length) return res.status(404).json({ error: "player is not currently online" })
  targets.forEach((user) => kickRequests.add(user.key))
  res.json({ ok: true, matched: targets.length })
})

app.listen(port, () => console.log(`analytics listening on ${port}`))
