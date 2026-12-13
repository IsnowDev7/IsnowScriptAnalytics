import express from "express"
import crypto from "node:crypto"

const app = express()
const port = process.env.PORT || 3000
const ttl = 90_000
const sessions = new Map()

app.use(express.json({ limit: "4kb" }))
app.use(express.static("public"))

function cleanup() {
  const cutoff = Date.now() - ttl
  for (const [id, time] of sessions) {
    if (time < cutoff) sessions.delete(id)
  }
}

function validSession(value) {
  return typeof value === "string" && /^[a-zA-Z0-9_-]{16,128}$/.test(value)
}

app.get("/api/heartbeat", (req, res) => {
  cleanup()
  const session = String(req.query.session || "")
  const script = String(req.query.script || "default")
  if (!validSession(session)) return res.status(400).json({ error: "invalid session" })
  const id = crypto.createHash("sha256").update(`${script}:${session}`).digest("hex")
  sessions.set(id, Date.now())
  res.json({ ok: true, active: sessions.size })
})

app.get("/api/stats", (_req, res) => {
  cleanup()
  res.json({ active: sessions.size, updatedAt: new Date().toISOString() })
})

app.listen(port, () => console.log(`analytics listening on ${port}`))
