import express from "express"

const app = express()
const port = process.env.PORT || 3000
const ownerUsername = String(process.env.OWNER_USERNAME || "El_pastor210").toLowerCase()
const ownerUserId = String(process.env.OWNER_USER_ID || "10727776230")
const state = {
  username: "",
  userId: "",
  placeId: 0,
  jobId: "",
  updatedAt: 0,
}

app.use(express.json({ limit: "8kb" }))

function clean(value, max = 100) {
  return String(value ?? "").trim().slice(0, max)
}

function validJobId(value) {
  return /^[a-zA-Z0-9-]{8,100}$/.test(value)
}

app.get("/api/server", (_req, res) => {
  if (!state.placeId || !state.jobId) {
    return res.status(404).json({ ok: false, error: "No controller server has been published." })
  }
  res.json({ ok: true, ...state })
})

app.post("/api/server", (req, res) => {
  const username = clean(req.body?.username, 40)
  const userId = clean(req.body?.userId, 32)
  const placeId = Number(req.body?.placeId)
  const jobId = clean(req.body?.jobId, 100)

  if (userId !== ownerUserId || username.toLowerCase() !== ownerUsername) {
    return res.status(403).json({ ok: false, error: "Only the configured controller account can publish." })
  }
  if (!Number.isSafeInteger(placeId) || placeId <= 0 || !validJobId(jobId)) {
    return res.status(400).json({ ok: false, error: "A valid placeId and jobId are required." })
  }

  Object.assign(state, {
    username,
    userId,
    placeId,
    jobId,
    updatedAt: Date.now(),
  })
  res.json({ ok: true, ...state })
})

app.get("/", (_req, res) => res.type("text").send("Isnow server relay is online."))
app.listen(port, () => console.log(`Isnow server relay listening on ${port}`))
