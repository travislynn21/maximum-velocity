#!/usr/bin/env node
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { daemon } from "../core/daemon_client.mjs";
import { probeProvider } from "../core/llm_client.mjs";
import { MaxVelocityOrchestrator } from "../core/orchestrator.mjs";
import { ReflexRouter } from "../agents/reflex_router.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.MAXVEL_UI_PORT) || 18766;
const INDEX_HTML = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");

const orchestrator = new MaxVelocityOrchestrator();
const reflex = new ReflexRouter();
const sseClients = new Set();
let activeRunPromise = null;

function isLocalOrigin(origin) {
  if (!origin) return true;
  return /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(origin);
}

function broadcast(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of sseClients) {
    try { res.write(payload); } catch { sseClients.delete(res); }
  }
}

async function readJson(req, maxBytes = 65536) {
  let body = "";
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) throw new Error("Request body too large.");
    body += chunk.toString("utf8");
  }
  return body ? JSON.parse(body) : {};
}

function sendJson(res, code, data) {
  const buf = Buffer.from(JSON.stringify(data), "utf8");
  res.writeHead(code, { "Content-Type": "application/json", "Content-Length": buf.length });
  res.end(buf);
}

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin;
  if (!isLocalOrigin(origin)) {
    sendJson(res, 403, { ok: false, error: "Forbidden origin" });
    return;
  }
  if (origin) res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") { res.writeHead(204); res.end(); return; }

  const url = req.url?.split("?")[0] || "/";

  if (req.method === "GET" && url === "/") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(INDEX_HTML);
    return;
  }

  if (req.method === "GET" && url === "/api/events") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive"
    });
    sseClients.add(res);
    req.on("close", () => sseClients.delete(res));
    return;
  }

  if (req.method === "GET" && url === "/api/health") {
    let dHealth = null;
    let dMetrics = null;
    try {
      dHealth = await daemon.ensure();
      dMetrics = await daemon.metrics();
    } catch (e) {
      dHealth = { ok: false, error: e.message };
    }
    const [lmstudio, ollama, llamacpp] = await Promise.all([
      probeProvider("http://127.0.0.1:1234/v1"),
      probeProvider("http://127.0.0.1:11434/v1"),
      probeProvider("http://127.0.0.1:8080/v1")
    ]);
    sendJson(res, 200, {
      ok: true,
      daemon: dHealth,
      metrics: dMetrics,
      providers: { lmstudio, ollama, llamacpp },
      macros: reflex.listMacros()
    });
    return;
  }

  if (req.method === "GET" && url === "/api/preview") {
    try {
      await daemon.ensure();
      const cap = await daemon.capture({ maxWidth: 640, quality: 55, som: true });
      sendJson(res, 200, cap);
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return;
  }

  if (req.method === "POST" && url === "/api/stop") {
    try {
      await daemon.ensure();
      await daemon.disarm();
      await daemon.clearOverlay();
      broadcast("stopped", { ts: Date.now() });
      sendJson(res, 200, { ok: true, stopped: true });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return;
  }

  if (req.method === "POST" && url === "/api/run") {
    const ct = req.headers["content-type"] || "";
    if (!ct.toLowerCase().includes("application/json")) {
      sendJson(res, 415, { ok: false, error: "Content-Type must be application/json" });
      return;
    }
    if (activeRunPromise) {
      sendJson(res, 409, { ok: false, error: "Another Maximum Velocity task is already running." });
      return;
    }
    try {
      const body = await readJson(req);
      activeRunPromise = orchestrator.runTask({
        task: body.task || "",
        mode: body.mode || "balanced",
        maxSteps: Number(body.max_steps) || 10,
        dryRun: Boolean(body.dry_run),
        noReflex: Boolean(body.no_reflex),
        apiBase: body.api_base || "",
        model: body.model || "",
        allowHighRisk: Boolean(body.allow_high_risk),
        onEvent: (ev) => broadcast("step", ev)
      });
      const result = await activeRunPromise;
      broadcast("done", result);
      sendJson(res, 200, result);
    } catch (e) {
      broadcast("error", { error: e.message });
      sendJson(res, 500, { ok: false, error: e.message });
    } finally {
      activeRunPromise = null;
    }
    return;
  }

  res.writeHead(404);
  res.end("Not Found");
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`[Maximum Velocity UI] Command Center running at http://127.0.0.1:${PORT}`);
});
