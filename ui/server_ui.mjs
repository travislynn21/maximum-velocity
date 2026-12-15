#!/usr/bin/env node
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { daemon, REPO_ROOT } from "../core/daemon_client.mjs";
import { probeProvider } from "../core/llm_client.mjs";
import { MaxVelocityOrchestrator } from "../core/orchestrator.mjs";
import { ReflexRouter } from "../agents/reflex_router.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.MAXVEL_UI_PORT) || 18766;
const INDEX_PATH = path.join(__dirname, "index.html");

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
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") { res.writeHead(204); res.end(); return; }

  const url = req.url?.split("?")[0] || "/";

  if (req.method === "GET" && url === "/") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(fs.readFileSync(INDEX_PATH, "utf8"));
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

  if (req.method === "GET" && url === "/api/perceive") {
    try {
      await daemon.ensure();
      const p = await daemon.perceive({ diff: false, ocrFallback: true, maxElements: 60, budgetMs: 150 });
      const textTokens = p.approx_tokens || 1;
      const baselineScreenshotTokens = 3500;
      const savedPct = Math.max(0, Math.min(99.9, Number((((baselineScreenshotTokens - textTokens) / baselineScreenshotTokens) * 100).toFixed(1))));
      sendJson(res, 200, {
        ok: true,
        perception_tier: p.perception_tier,
        elapsed_ms: p.elapsed_ms,
        active_window: p.active_window,
        element_count: p.element_count,
        approx_tokens: textTokens,
        baseline_tokens: baselineScreenshotTokens,
        saved_pct: savedPct,
        compact_tree: p.compact_tree,
        elements: (p.elements || []).slice(0, 60),
        open_windows: p.open_windows || []
      });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return;
  }

  if (req.method === "GET" && url === "/api/preview") {
    try {
      await daemon.ensure();
      const p = await daemon.perceive({ diff: false, ocrFallback: true, maxElements: 60, budgetMs: 150 });
      const cap = await daemon.capture({ maxWidth: 860, quality: 70, som: true });
      sendJson(res, 200, {
        ...cap,
        perception_tier: p.perception_tier,
        element_count: p.element_count,
        approx_tokens: p.approx_tokens,
        active_window: p.active_window
      });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return;
  }

  if (req.method === "POST" && url === "/api/demo-overlay") {
    try {
      await daemon.ensure();
      const resOv = await daemon.overlay(
        [
          { kind: "banner", x: 0, y: 0, text: "MAXIMUM VELOCITY — CLICK-THROUGH DEMO OVERLAY", color: "cyan" },
          { kind: "box", x: 120, y: 120, w: 320, h: 90, text: "Safe Overlay (No Mouse Moved)", color: "lime" }
        ],
        { ttlMs: 2500 }
      );
      broadcast("step", { type: "demo_overlay", count: resOv.count });
      sendJson(res, 200, { ok: true, count: resOv.count, ttl_ms: 2500 });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return;
  }

  if (req.method === "POST" && url === "/api/test-safety") {
    try {
      await daemon.ensure();
      const blocked = await daemon.actBatch([{ op: "type", text: "rm -rf /" }], { allowHighRisk: false });
      broadcast("step", { type: "safety_test", blocked: Boolean(blocked.blocked), reason: blocked.reason || "" });
      sendJson(res, 200, blocked);
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return;
  }

  if (req.method === "POST" && url === "/api/macros") {
    const ct = req.headers["content-type"] || "";
    if (!ct.toLowerCase().includes("application/json")) {
      sendJson(res, 415, { ok: false, error: "Content-Type must be application/json" });
      return;
    }
    try {
      const body = await readJson(req);
      const pattern = (body.pattern || "").trim().toLowerCase();
      const steps = Array.isArray(body.steps) ? body.steps : [];
      if (!pattern || steps.length === 0) {
        sendJson(res, 400, { ok: false, error: "Macro requires non-empty pattern and steps array." });
        return;
      }
      const store = reflex.loadStore();
      if (!Array.isArray(store.macros)) store.macros = [];
      const macro = {
        id: `custom-${Date.now().toString(36)}`,
        pattern,
        description: (body.description || `User macro: ${pattern}`).trim(),
        uses: 0,
        steps
      };
      store.macros.push(macro);
      reflex.saveStore(store);
      sendJson(res, 201, { ok: true, macro });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return;
  }

  if (req.method === "DELETE" && url.startsWith("/api/macros/")) {
    try {
      const id = decodeURIComponent(url.slice("/api/macros/".length));
      const store = reflex.loadStore();
      const before = (store.macros || []).length;
      store.macros = (store.macros || []).filter((m) => m.id !== id);
      reflex.saveStore(store);
      sendJson(res, 200, { ok: true, removed: before - store.macros.length });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return;
  }

  if (req.method === "POST" && url === "/api/start-lmstudio") {
    try {
      const script = path.join(REPO_ROOT, "scripts", "launch_lmstudio.ps1");
      const child = spawn(
        "powershell.exe",
        ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, "-Profile", "auto"],
        { detached: true, stdio: "ignore", windowsHide: true }
      );
      child.unref();
      sendJson(res, 202, { ok: true, message: "LM Studio auto-loader launched in background." });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return;
  }

  if (req.method === "POST" && url === "/api/stop") {
    try {
      await daemon.ensure();
      await daemon.stop();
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
