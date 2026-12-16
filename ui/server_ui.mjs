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
import { PrivacyGuardian } from "../agents/privacy_guardian.mjs";
import { DemoRecorderAgent } from "../agents/demo_recorder_agent.mjs";
import { ProgrammaticAgent } from "../agents/programmatic_agent.mjs";
import { VoicePilotAgent } from "../agents/voice_pilot_agent.mjs";
import { buildServerEntry, installMcpClient, scanMcpStatus } from "../cli/install_mcp.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.MAXVEL_UI_PORT) || 18766;
const INDEX_PATH = path.join(__dirname, "index.html");

const orchestrator = new MaxVelocityOrchestrator();
const reflex = new ReflexRouter();
const privacy = new PrivacyGuardian();
const recorder = new DemoRecorderAgent();
const programmatic = new ProgrammaticAgent();
const sseClients = new Set();
let activeRunPromise = null;

function broadcast(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of sseClients) {
    try { res.write(payload); } catch { sseClients.delete(res); }
  }
}

const voicePilot = new VoicePilotAgent({
  orchestrator,
  programmatic,
  privacy,
  safety: orchestrator.safety,
  reflex,
  onEvent: (ev) => broadcast("voice", ev)
});

function isLocalOrigin(origin) {
  if (!origin) return true;
  return origin === `http://127.0.0.1:${PORT}` || origin === `http://localhost:${PORT}`;
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function requireJsonContentType(req, res) {
  const ct = req.headers["content-type"] || "";
  if (!ct.toLowerCase().includes("application/json")) {
    sendJson(res, 415, { ok: false, error: "Content-Type must be application/json" });
    return false;
  }
  return true;
}

function validateLoopbackApiBase(apiBase) {
  if (!apiBase) return "";
  if (typeof apiBase !== "string") throw new HttpError(400, "api_base must be a string.");
  let parsed;
  try {
    parsed = new URL(apiBase);
  } catch {
    throw new HttpError(400, "api_base must be a valid URL.");
  }
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new HttpError(400, "api_base must use http or https.");
  }
  if (!["127.0.0.1", "localhost", "::1"].includes(parsed.hostname)) {
    throw new HttpError(400, "api_base must target localhost / 127.0.0.1.");
  }
  return parsed.toString().replace(/\/$/, "");
}

async function readJson(req, maxBytes = 65536) {
  let body = "";
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) throw new HttpError(413, "Request body too large.");
    body += chunk.toString("utf8");
  }
  if (!body.trim()) return {};
  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new HttpError(400, "Malformed JSON request body.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new HttpError(400, "JSON request body must be an object.");
  }
  return parsed;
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
      await privacy.syncToDaemon().catch(() => {});
      dMetrics = await daemon.metrics();
    } catch (e) {
      dHealth = { ok: false, error: e.message };
    }
    const [lmstudio, ollama, llamacpp, voice] = await Promise.all([
      probeProvider("http://127.0.0.1:1234/v1"),
      probeProvider("http://127.0.0.1:11434/v1"),
      probeProvider("http://127.0.0.1:8080/v1"),
      voicePilot.getStatus()
    ]);
    sendJson(res, 200, {
      ok: true,
      daemon: dHealth,
      metrics: dMetrics,
      providers: { lmstudio, ollama, llamacpp },
      macros: reflex.listMacros(),
      privacy: privacy.listPatterns(),
      agents: orchestrator.listAgents(),
      mcp_clients: scanMcpStatus(),
      voice
    });
    return;
  }

  if (req.method === "GET" && url === "/api/apps") {
    try {
      await daemon.ensure();
      const qs = new URLSearchParams(req.url.split("?")[1] || "");
      sendJson(res, 200, await daemon.listApps(qs.get("q") || ""));
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return;
  }

  if (req.method === "GET" && url === "/api/voice/status") {
    sendJson(res, 200, await voicePilot.getStatus());
    return;
  }

  if (req.method === "POST" && url === "/api/voice/hud") {
    if (!requireJsonContentType(req, res)) return;
    try {
      const body = await readJson(req);
      await daemon.ensure();
      sendJson(res, 200, await daemon.voiceHud({
        visible: body.visible,
        state: typeof body.state === "string" ? body.state : "",
        text: typeof body.text === "string" ? body.text : ""
      }));
    } catch (e) {
      sendJson(res, e.status || 500, { ok: false, error: e.message });
    }
    return;
  }

  if (req.method === "POST" && url === "/api/voice/start") {
    if (!requireJsonContentType(req, res)) return;
    try {
      const body = await readJson(req);
      const status = await voicePilot.start({
        mode: typeof body.mode === "string" ? body.mode : "live",
        wakeWord: typeof body.wake_word === "string" ? body.wake_word : undefined,
        speakReplies: body.speak_replies !== undefined ? Boolean(body.speak_replies) : undefined,
        showHud: body.show_hud !== undefined ? Boolean(body.show_hud) : undefined,
        deviceIndex: body.device_index !== undefined ? Number(body.device_index) : undefined,
        voice: typeof body.voice === "string" ? body.voice : undefined,
        rate: body.rate !== undefined ? Number(body.rate) : undefined,
        computeMode: typeof body.compute_mode === "string" ? body.compute_mode : undefined
      });
      sendJson(res, 200, status);
    } catch (e) {
      sendJson(res, e.status || 500, { ok: false, error: e.message });
    }
    return;
  }

  if (req.method === "POST" && url === "/api/voice/stop") {
    if (!requireJsonContentType(req, res)) return;
    try {
      const status = await voicePilot.stop();
      sendJson(res, 200, status);
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return;
  }

  if (req.method === "POST" && url === "/api/voice/speak") {
    if (!requireJsonContentType(req, res)) return;
    try {
      const body = await readJson(req);
      if (typeof body.text !== "string") throw new HttpError(400, "text must be a string.");
      const resSp = await voicePilot.speak(body.text, {
        interrupt: body.interrupt !== false,
        voice: typeof body.voice === "string" ? body.voice : undefined,
        rate: body.rate !== undefined ? Number(body.rate) : undefined
      });
      sendJson(res, 200, resSp);
    } catch (e) {
      sendJson(res, e.status || 500, { ok: false, error: e.message });
    }
    return;
  }

  if (req.method === "POST" && url === "/api/voice/utterance") {
    if (!requireJsonContentType(req, res)) return;
    try {
      const body = await readJson(req);
      if (typeof body.text !== "string" || !body.text.trim()) {
        throw new HttpError(400, "text must be a non-empty string.");
      }
      const lower = body.text.trim().toLowerCase();
      const isStop = ["stop", "abort", "cancel", "freeze", "emergency stop", "stop listening"].includes(lower);
      if (!isStop && activeRunPromise) {
        sendJson(res, 409, { ok: false, error: "Another task is currently running." });
        return;
      }
      const p = voicePilot.handleUtterance(body.text, {
        source: typeof body.source === "string" ? body.source : "ui_voice",
        confidence: typeof body.confidence === "number" ? body.confidence : 1.0,
        speakReplies: body.speak_replies !== undefined ? Boolean(body.speak_replies) : undefined
      });
      if (!isStop) activeRunPromise = p;
      const result = await p;
      if (!isStop) activeRunPromise = null;
      sendJson(res, 200, result);
    } catch (e) {
      activeRunPromise = null;
      sendJson(res, e.status || 500, { ok: false, error: e.message });
    }
    return;
  }

  if (req.method === "GET" && url === "/api/agents") {
    sendJson(res, 200, { ok: true, agents: orchestrator.listAgents() });
    return;
  }

  if (req.method === "GET" && url === "/api/perceive") {
    try {
      await daemon.ensure();
      await privacy.syncToDaemon();
      const p = await daemon.perceive({ diff: false, ocrFallback: true, maxElements: 60, budgetMs: 150 });
      const textTokens = p.approx_tokens || 1;
      const baselineScreenshotTokens = 3500;
      const savedPct = Math.max(0, Math.min(99.9, Number((((baselineScreenshotTokens - textTokens) / baselineScreenshotTokens) * 100).toFixed(1))));
      const scrubbedElements = (p.elements || []).slice(0, 60).map((el) => ({
        ...el,
        name: privacy.scrubText(el.name || ""),
        value: privacy.scrubText(el.value || "")
      }));
      sendJson(res, 200, {
        ok: true,
        redacted: Boolean(p.redacted),
        perception_tier: p.perception_tier,
        elapsed_ms: p.elapsed_ms,
        active_window: p.active_window,
        element_count: p.element_count,
        approx_tokens: textTokens,
        baseline_tokens: baselineScreenshotTokens,
        saved_pct: savedPct,
        compact_tree: privacy.scrubText(p.compact_tree || ""),
        elements: scrubbedElements,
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
      await privacy.syncToDaemon();
      const p = await daemon.perceive({ diff: false, ocrFallback: true, maxElements: 60, budgetMs: 150 });
      const cap = await daemon.capture({ maxWidth: 860, quality: 70, som: true });
      sendJson(res, 200, {
        ...cap,
        redacted: Boolean(p.redacted),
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

  if (req.method === "POST" && url === "/api/find-and-click") {
    if (!requireJsonContentType(req, res)) return;
    try {
      const body = await readJson(req);
      if (typeof body.query !== "string" || !body.query.trim()) {
        throw new HttpError(400, "query must be a non-empty string.");
      }
      const resFc = await programmatic.findAndClick({
        query: body.query,
        button: typeof body.button === "string" ? body.button : "left",
        invokeFirst: body.invoke_first !== false,
        ocrFallback: body.ocr_fallback !== false
      });
      sendJson(res, 200, resFc);
    } catch (e) {
      sendJson(res, e.status || 500, { ok: false, error: e.message });
    }
    return;
  }

  if (req.method === "POST" && url === "/api/demo-overlay") {
    if (!requireJsonContentType(req, res)) return;
    try {
      await daemon.ensure();
      const resOv = await daemon.overlay(
        [
          { kind: "banner", x: 0, y: 0, text: "MAXIMUM VELOCITY v3 — CLICK-THROUGH DEMO OVERLAY", color: "cyan" },
          { kind: "box", x: 120, y: 120, w: 340, h: 90, text: "Safe Overlay (No Mouse Moved)", color: "lime" }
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
    if (!requireJsonContentType(req, res)) return;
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

  if (req.method === "GET" && url === "/api/privacy") {
    sendJson(res, 200, { ok: true, patterns: privacy.listPatterns() });
    return;
  }

  if (req.method === "POST" && url === "/api/privacy") {
    if (!requireJsonContentType(req, res)) return;
    try {
      const body = await readJson(req);
      if (typeof body.pattern !== "string" || !body.pattern.trim()) {
        throw new HttpError(400, "pattern must be a non-empty string.");
      }
      const resP = await privacy.addPattern(body.pattern);
      sendJson(res, 201, resP);
    } catch (e) {
      sendJson(res, e.status || 400, { ok: false, error: e.message });
    }
    return;
  }

  if (req.method === "DELETE" && url.startsWith("/api/privacy/")) {
    let pat;
    try {
      pat = decodeURIComponent(url.slice("/api/privacy/".length));
    } catch {
      sendJson(res, 400, { ok: false, error: "Invalid URL encoding in privacy pattern." });
      return;
    }
    try {
      const resP = await privacy.removePattern(pat);
      sendJson(res, 200, resP);
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return;
  }

  if (req.method === "POST" && url === "/api/record/start") {
    if (!requireJsonContentType(req, res)) return;
    try {
      const resR = await recorder.start();
      broadcast("step", { type: "record_start" });
      sendJson(res, 200, resR);
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return;
  }

  if (req.method === "POST" && url === "/api/record/stop") {
    if (!requireJsonContentType(req, res)) return;
    try {
      const body = await readJson(req);
      const resR = await recorder.stop({
        savePattern: typeof body.pattern === "string" ? body.pattern : "",
        description: typeof body.description === "string" ? body.description : ""
      });
      broadcast("step", { type: "record_stop", count: resR.count });
      sendJson(res, 200, resR);
    } catch (e) {
      sendJson(res, e.status || 500, { ok: false, error: e.message });
    }
    return;
  }

  if (req.method === "GET" && url === "/api/mcp/status") {
    sendJson(res, 200, {
      ok: true,
      clients: scanMcpStatus(),
      snippet: { mcpServers: { maximum_velocity: buildServerEntry() } }
    });
    return;
  }

  if (req.method === "POST" && url === "/api/mcp/install") {
    if (!requireJsonContentType(req, res)) return;
    try {
      const body = await readJson(req);
      const resM = installMcpClient(typeof body.client === "string" ? body.client : "all", { uninstall: Boolean(body.uninstall) });
      sendJson(res, 200, { ok: true, results: resM, clients: scanMcpStatus() });
    } catch (e) {
      sendJson(res, e.status || 400, { ok: false, error: e.message });
    }
    return;
  }

  if (req.method === "POST" && url === "/api/macros") {
    if (!requireJsonContentType(req, res)) return;
    try {
      const body = await readJson(req);
      const pattern = typeof body.pattern === "string" ? body.pattern.trim().toLowerCase() : "";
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
        description: (typeof body.description === "string" ? body.description : `User macro: ${pattern}`).trim(),
        uses: 0,
        steps
      };
      store.macros.push(macro);
      reflex.saveStore(store);
      sendJson(res, 201, { ok: true, macro });
    } catch (e) {
      sendJson(res, e.status || 500, { ok: false, error: e.message });
    }
    return;
  }

  if (req.method === "DELETE" && url.startsWith("/api/macros/")) {
    let id;
    try {
      id = decodeURIComponent(url.slice("/api/macros/".length));
    } catch {
      sendJson(res, 400, { ok: false, error: "Invalid URL encoding in macro id." });
      return;
    }
    try {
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
    if (!requireJsonContentType(req, res)) return;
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
    if (!requireJsonContentType(req, res)) return;
    try {
      await daemon.ensure();
      await daemon.stop();
      await voicePilot.stopSpeakingOnly();
      await daemon.clearOverlay();
      broadcast("stopped", { ts: Date.now() });
      sendJson(res, 200, { ok: true, stopped: true });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return;
  }

  if (req.method === "POST" && url === "/api/run") {
    if (!requireJsonContentType(req, res)) return;
    if (activeRunPromise) {
      sendJson(res, 409, { ok: false, error: "Another Maximum Velocity task is already running." });
      return;
    }
    try {
      const body = await readJson(req);
      if (typeof body.task !== "string" || !body.task.trim()) {
        throw new HttpError(400, "task must be a non-empty string.");
      }
      const safeApiBase = validateLoopbackApiBase(body.api_base || "");
      activeRunPromise = orchestrator.runTask({
        task: body.task,
        mode: typeof body.mode === "string" ? body.mode : "balanced",
        maxSteps: Number(body.max_steps) || 10,
        dryRun: Boolean(body.dry_run),
        noReflex: Boolean(body.no_reflex),
        apiBase: safeApiBase,
        model: typeof body.model === "string" ? body.model : "",
        allowHighRisk: Boolean(body.allow_high_risk),
        onEvent: (ev) => broadcast("step", ev)
      });
      const result = await activeRunPromise;
      broadcast("done", result);
      sendJson(res, 200, result);
    } catch (e) {
      broadcast("error", { error: e.message });
      sendJson(res, e.status || 500, { ok: false, error: e.message });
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
