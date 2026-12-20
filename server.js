import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import WhatsAppWeb from "whatsapp-web.js";
import QRCode from "qrcode";
import crypto from "node:crypto";
import path from "node:path";
import fs from "node:fs";

const { Client, LocalAuth } = WhatsAppWeb;
const app = express();
app.disable("x-powered-by");
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "32kb" }));

const PORT = Number(process.env.PORT || 3000);
const API_SECRET = process.env.API_SECRET;
const DATA_DIR = path.resolve(process.env.DATA_DIR || "./data");
const MAX_SESSIONS = Math.max(1, Number(process.env.MAX_SESSIONS || 1));

if (!API_SECRET || API_SECRET.length < 32) {
  console.error("Set API_SECRET to a random value of at least 32 characters.");
  process.exit(1);
}
fs.mkdirSync(DATA_DIR, { recursive: true });

const sessions = new Map();

function authenticate(req, res, next) {
  const supplied = req.get("authorization") || "";
  const token = supplied.startsWith("Bearer ") ? supplied.slice(7) : "";
  const a = Buffer.from(token);
  const b = Buffer.from(API_SECRET);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  next();
}

function getUserId(req, res) {
  const userId = String(req.get("x-user-id") || "").trim();
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(userId)) {
    res.status(400).json({ error: "A valid X-User-Id header is required." });
    return null;
  }
  return userId;
}

function sessionFor(userId) {
  if (!sessions.has(userId)) {
    sessions.set(userId, {
      userId,
      status: "stopped",
      qr: null,
      client: null,
      error: null,
      starting: false
    });
  }
  return sessions.get(userId);
}

function publicStatus(s) {
  return {
    status: s.status,
    connected: s.status === "ready",
    hasQr: Boolean(s.qr),
    error: s.error
  };
}

app.get("/health", (_req, res) => res.json({ ok: true, service: "whatsapp-cloud-server" }));

app.use("/api", authenticate, rateLimit({
  windowMs: 60_000,
  limit: 60,
  standardHeaders: "draft-7",
  legacyHeaders: false
}));

app.get("/api/status", (req, res) => {
  const userId = getUserId(req, res);
  if (!userId) return;
  const s = sessions.get(userId);
  res.json(s ? publicStatus(s) : { status: "stopped", connected: false, hasQr: false, error: null });
});

app.post("/api/start", async (req, res) => {
  const userId = getUserId(req, res);
  if (!userId) return;
  let s = sessionFor(userId);
  if (s.status === "ready" || s.starting) return res.json(publicStatus(s));
  if ([...sessions.values()].filter(x => x.status !== "stopped" && x.status !== "error").length >= MAX_SESSIONS) {
    return res.status(503).json({ error: "Server session capacity reached. Try again later." });
  }

  s.starting = true;
  s.status = "starting";
  s.error = null;
  s.qr = null;

  const clientId = crypto.createHash("sha256").update(userId).digest("hex").slice(0, 32);
  const client = new Client({
    authStrategy: new LocalAuth({ clientId, dataPath: DATA_DIR }),
    puppeteer: {
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"]
    },
    takeoverOnConflict: true
  });
  s.client = client;

  client.on("qr", async qr => {
    try {
      s.qr = await QRCode.toDataURL(qr);
      s.status = "qr";
    } catch {
      s.error = "Could not generate QR image.";
      s.status = "error";
    }
  });
  client.on("authenticated", () => { s.status = "authenticated"; s.qr = null; });
  client.on("ready", () => { s.status = "ready"; s.qr = null; s.error = null; s.starting = false; });
  client.on("auth_failure", message => {
    s.status = "error";
    s.error = String(message || "Authentication failed").slice(0, 300);
    s.starting = false;
  });
  client.on("disconnected", reason => {
    s.status = "disconnected";
    s.qr = null;
    s.error = String(reason || "Disconnected").slice(0, 300);
    s.starting = false;
  });

  try {
    await client.initialize();
    s.starting = false;
    res.json(publicStatus(s));
  } catch (error) {
    s.status = "error";
    s.error = String(error?.message || error).slice(0, 300);
    s.starting = false;
    res.status(500).json(publicStatus(s));
  }
});

app.get("/api/qr", (req, res) => {
  const userId = getUserId(req, res);
  if (!userId) return;
  const s = sessions.get(userId);
  if (!s?.qr) return res.status(404).json({ error: "QR is not ready. Start the session first." });
  res.json({ qr: s.qr });
});

app.post("/api/stop", async (req, res) => {
  const userId = getUserId(req, res);
  if (!userId) return;
  const s = sessions.get(userId);
  if (!s?.client) return res.json({ status: "stopped", connected: false, hasQr: false, error: null });
  try {
    await s.client.destroy();
  } catch {}
  s.client = null;
  s.qr = null;
  s.starting = false;
  s.status = "stopped";
  s.error = null;
  res.json(publicStatus(s));
});

app.use((err, _req, res, _next) => {
  console.error("Request error:", err?.message || err);
  res.status(500).json({ error: "Internal server error" });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`WhatsApp Cloud Server listening on port ${PORT}`);
});
