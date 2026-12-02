import crypto from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
} from "@whiskeysockets/baileys";
import pino from "pino";
import qrcode from "qrcode-terminal";

const PORT = Number(process.env.PORT || "4100");
const API_SECRET = process.env.BAILEYS_API_SECRET || "";
const AUTH_DIR = path.resolve(process.env.BAILEYS_AUTH_DIR || "./auth_state");
const DEFAULT_GROUP_JID = process.env.WHATSAPP_GROUP_JID || "";
const LIST_GROUPS_MODE = process.argv.includes("--list-groups");

if (!LIST_GROUPS_MODE && API_SECRET.length < 24) {
  console.error("FATAL: BAILEYS_API_SECRET must be set (>= 24 characters).");
  process.exit(1);
}

const logger = pino({ level: process.env.LOG_LEVEL || "info" });

let activeSocket = null;
let connectionReady = false;
let reconnectAttempt = 0;

function timingSafeMatch(provided, expected) {
  const bufA = Buffer.from(provided || "", "utf8");
  const bufB = Buffer.from(expected || "", "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

async function connectWhatsApp() {
  await fs.mkdir(AUTH_DIR, { recursive: true, mode: 0o700 });
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    auth: state,
    logger: logger.child({ module: "baileys" }),
    printQRInTerminal: false,
    browser: ["Ashiana Committee Relay", "Chrome", "124.0"],
    markOnlineOnConnect: false,
  });

  activeSocket = sock;
  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      logger.info("Scan this QR code with the DEDICATED Ashiana bot WhatsApp number:");
      qrcode.generate(qr, { small: true });
    }

    if (connection === "open") {
      connectionReady = true;
      reconnectAttempt = 0;
      logger.info("WhatsApp Baileys relay connected.");

      if (LIST_GROUPS_MODE) {
        try {
          const groups = await sock.groupFetchAllParticipating();
          console.log("\n=== Joined WhatsApp Groups (copy the @g.us JID into WHATSAPP_GROUP_JID) ===");
          for (const [jid, meta] of Object.entries(groups)) {
            console.log(`- ${meta.subject}: ${jid}`);
          }
          process.exit(0);
        } catch (err) {
          logger.error({ err: err?.message }, "Failed to fetch group list");
          process.exit(1);
        }
      }
    }

    if (connection === "close") {
      connectionReady = false;
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const loggedOut = statusCode === DisconnectReason.loggedOut;

      if (loggedOut) {
        logger.error("Session logged out by WhatsApp. Re-pair dedicated number cleanly.");
        return;
      }

      reconnectAttempt += 1;
      const delayMs = Math.min(60_000, 2000 * Math.pow(2, Math.min(reconnectAttempt, 5)));
      logger.warn({ statusCode, delayMs }, "WhatsApp disconnected; scheduling reconnect");
      setTimeout(() => {
        void connectWhatsApp();
      }, delayMs);
    }
  });
}

function readJsonBody(req, maxBytes = 16_384) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error("PAYLOAD_TOO_LARGE"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new Error("INVALID_JSON"));
      }
    });
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    res.writeHead(connectionReady ? 200 : 503, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: connectionReady }));
    return;
  }

  if (req.method === "POST" && req.url === "/send") {
    const providedSecret = String(req.headers["x-baileys-secret"] || "");
    if (!timingSafeMatch(providedSecret, API_SECRET)) {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: "Unauthorized" }));
      return;
    }

    if (!connectionReady || !activeSocket) {
      res.writeHead(503, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: "WhatsApp socket not ready" }));
      return;
    }

    try {
      const body = await readJsonBody(req);
      const groupJid = String(body.groupJid || DEFAULT_GROUP_JID || "").trim();
      const text = String(body.text || "").trim();

      if (!groupJid.endsWith("@g.us")) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: "Invalid group JID" }));
        return;
      }
      if (text.length < 1 || text.length > 2000) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: "Invalid message length" }));
        return;
      }

      await activeSocket.sendMessage(groupJid, { text });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    } catch (err) {
      logger.error({ code: err?.message }, "Failed to send WhatsApp group message");
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: "Relay send failed" }));
    }
    return;
  }

  res.writeHead(404, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ ok: false, error: "Not found" }));
});

void connectWhatsApp();
if (!LIST_GROUPS_MODE) {
  server.listen(PORT, "127.0.0.1", () => {
    logger.info({ port: PORT }, "Ashiana Baileys WhatsApp relay listening");
  });
}
