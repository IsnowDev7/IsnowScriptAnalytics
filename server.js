import express from "express"
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"

const app = express()
const port = process.env.PORT || 3000
const ttl = 90_000
const sessions = new Map()
const adminToken = String(process.env.ADMIN_TOKEN || "").trim()
const stateStore = String(process.env.STATE_STORE_PATH || "./data/ccu.json")
const bootTime = Date.now()
const metrics = { peakCcu: 0, lastSavedCcu: 0, totalHeartbeats: 0, updatedAt: 0 }
let saveTimer = null

app.set("trust proxy", 1)
app.use(express.json({ limit: "32kb" }))
app.use(express.static("public"))

function validSession(value) { return typeof value === "string" && /^[A-Za-z0-9_-]{16,128}$/.test(value) }
function cleanup() {
  const cutoff = Date.now() - ttl
  for (const [session, item] of sessions) if (item.lastSeen < cutoff) sessions.delete(session)
}
function currentCcu() { cleanup(); return sessions.size }
function saveState() {
  try {
    fs.mkdirSync(path.dirname(stateStore), { recursive: true })
    const temp = `${stateStore}.tmp`
    fs.writeFileSync(temp, JSON.stringify({ ...metrics, savedAt: Date.now() }), "utf8")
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
    metrics.peakCcu = Number(saved.peakCcu) || 0
    metrics.lastSavedCcu = Number(saved.lastSavedCcu) || 0
    metrics.totalHeartbeats = Number(saved.totalHeartbeats) || 0
    metrics.updatedAt = Number(saved.updatedAt) || 0
  } catch {}
}
function adminOnly(req, res, next) {
  if (!adminToken) return res.status(503).json({ error: "ADMIN_TOKEN is not configured" })
  const supplied = Buffer.from(String(req.get("authorization") || "").replace(/^Bearer\s+/i, ""))
  const expected = Buffer.from(adminToken)
  if (!supplied.length || supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) return res.status(401).json({ error: "unauthorized" })
  next()
}

loadState()

app.get("/api/heartbeat", (req, res) => {
  const session = String(req.query.session || "")
  if (!validSession(session)) return res.status(400).json({ error: "invalid session" })
  sessions.set(session, { lastSeen: Date.now() })
  const active = currentCcu()
  metrics.lastSavedCcu = active
  metrics.peakCcu = Math.max(metrics.peakCcu, active)
  metrics.totalHeartbeats += 1
  metrics.updatedAt = Date.now()
  scheduleSave()
  res.json({ ok: true, ccu: active })
})

app.get("/api/stats", (_req, res) => {
  const ccu = currentCcu()
  res.json({ ccu, currentCcu: ccu, lastSavedCcu: metrics.lastSavedCcu, peakCcu: metrics.peakCcu, totalHeartbeats: metrics.totalHeartbeats, updatedAt: metrics.updatedAt || Date.now() })
})

app.get("/api/admin/me", adminOnly, (_req, res) => res.json({ ok: true }))
app.get("/api/admin/ccu", adminOnly, (_req, res) => {
  const ccu = currentCcu()
  res.json({ ccu, currentCcu: ccu, lastSavedCcu: metrics.lastSavedCcu, peakCcu: metrics.peakCcu, totalHeartbeats: metrics.totalHeartbeats, updatedAt: metrics.updatedAt || Date.now() })
})

app.listen(port, () => console.log(`CCU service listening on ${port}`))
