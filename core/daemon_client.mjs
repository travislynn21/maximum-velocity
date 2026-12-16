import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, "..");
export const DAEMON_URL = process.env.MAXVEL_DAEMON_URL || "http://127.0.0.1:18765";
export const DAEMON_EXE = path.join(REPO_ROOT, "bin", "MaxVelocityDaemon.exe");

const DAEMON_TOKEN = process.env.MAXVEL_DAEMON_TOKEN || "";

async function request(endpoint, init = {}, timeoutMs = 15000) {
  const headers = { ...(init.headers || {}) };
  if (DAEMON_TOKEN) {
    headers["X-MaxVel-Token"] = DAEMON_TOKEN;
  }
  const res = await fetch(`${DAEMON_URL}${endpoint}`, {
    ...init,
    headers,
    signal: AbortSignal.timeout(timeoutMs)
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Daemon ${endpoint} HTTP ${res.status}: ${text}`);
  return JSON.parse(text);
}

export async function ensureDaemon() {
  try {
    const h = await request("/health", {}, 1500);
    if (h?.ok) return h;
  } catch {}

  if (!fs.existsSync(DAEMON_EXE)) {
    throw new Error(`MaxVelocityDaemon.exe not found at ${DAEMON_EXE}. Run scripts/setup.ps1 first.`);
  }

  const child = spawn(DAEMON_EXE, [], {
    detached: true,
    stdio: "ignore",
    windowsHide: true
  });
  child.unref();

  const deadline = Date.now() + 7000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 200));
    try {
      const h = await request("/health", {}, 1200);
      if (h?.ok) return h;
    } catch {}
  }
  throw new Error(`Timed out waiting for MaxVelocityDaemon at ${DAEMON_URL}`);
}

export const daemon = {
  ensure: ensureDaemon,
  health: () => request("/health"),
  metrics: () => request("/metrics"),
  status: () => request("/status"),
  arm: () => request("/arm", { method: "POST" }),
  disarm: () => request("/disarm", { method: "POST" }),
  stop: () => request("/stop", { method: "POST" }),
  resetOverride: () => request("/reset_override", { method: "POST" }),
  perceive: ({ diff = true, ocrFallback = true, maxElements = 90, budgetMs = 150 } = {}) =>
    request(`/perceive?diff=${diff}&ocr_fallback=${ocrFallback}&max_elements=${maxElements}&budget_ms=${budgetMs}`),
  ocr: (fullScreen = false) => request(`/ocr?full_screen=${fullScreen}`),
  readText: () => request("/read_text"),
  capture: ({ maxWidth = 768, quality = 65, som = true, fullScreen = false } = {}) =>
    request(`/capture?max_width=${maxWidth}&quality=${quality}&som=${som}&full_screen=${fullScreen}`),
  actOne: (action, { allowHighRisk = false, showOverlay = true } = {}) =>
    request("/act_one", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, allow_high_risk: allowHighRisk, show_overlay: showOverlay })
    }),
  actBatch: (actions, { allowHighRisk = false, showOverlay = true } = {}) =>
    request("/act", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actions, allow_high_risk: allowHighRisk, show_overlay: showOverlay })
    }),
  overlay: (items, { append = false, ttlMs = 3500 } = {}) =>
    request("/overlay", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items, append, ttl_ms: ttlMs })
    }),
  clearOverlay: () => request("/overlay/clear", { method: "POST" }),
  getPrivacy: () => request("/privacy"),
  setPrivacy: (patterns) =>
    request("/privacy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patterns })
    }),
  getClipboard: () => request("/clipboard"),
  setClipboard: (text) =>
    request("/clipboard", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text })
    }),
  listWindows: () => request("/windows"),
  manageWindow: (action, titleContains = "") =>
    request("/windows", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, title_contains: titleContains })
    }),
  findAndClick: ({ query, button = "left", invokeFirst = true, ocrFallback = true, allowHighRisk = false, doubleClick = false, hover = false }) =>
    request("/find_and_click", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query,
        button,
        invoke_first: invokeFirst,
        ocr_fallback: ocrFallback,
        allow_high_risk: allowHighRisk,
        double_click: doubleClick,
        hover
      })
    }),
  listApps: (q = "", refresh = false) =>
    request(`/apps?q=${encodeURIComponent(q)}&refresh=${refresh}`),
  launchAny: (query) =>
    request("/launch_any", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query })
    }),
  typeInto: ({ query, text = "", submit = false, allowHighRisk = false }) =>
    request("/type_into", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, text, submit, allow_high_risk: allowHighRisk })
    }),
  waitFor: ({ windowContains = "", textContains = "", timeoutMs = 6000, pollMs = 250 }) =>
    request(
      "/wait_for",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          window_contains: windowContains,
          text_contains: textContains,
          timeout_ms: timeoutMs,
          poll_ms: pollMs
        })
      },
      Math.max(15000, timeoutMs + 5000)
    ),
  recordStart: () => request("/record/start", { method: "POST" }),
  recordStop: () => request("/record/stop", { method: "POST" }),
  voiceStatus: () => request("/voice/status"),
  voiceStart: (opts = {}) =>
    request("/voice/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(opts)
    }),
  voiceStop: () =>
    request("/voice/stop", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}"
    }),
  voiceSpeak: (text, { interrupt = true, voice = "", rate = 1 } = {}) =>
    request("/voice/speak", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, interrupt, voice, rate })
    }),
  voiceStopSpeaking: () =>
    request("/voice/stop_speaking", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}"
    }),
  voiceEvents: (since = 0, timeoutMs = 2500) =>
    request(`/voice/events?since=${since}&timeout_ms=${timeoutMs}`, {}, Math.max(15000, timeoutMs + 5000)),
  voiceInject: (text, confidence = 0.99) =>
    request("/voice/inject", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, confidence })
    }),
  voiceRefreshGrammar: () =>
    request("/voice/refresh_grammar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}"
    }),
  voiceHud: ({ visible, state, text } = {}) =>
    request("/voice/hud", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ visible, state, text })
    }),
  voiceTestTranscribe: (text) =>
    request("/voice/test_transcribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text })
    }, 30000),
  shutdown: () => request("/shutdown", { method: "POST" })
};
