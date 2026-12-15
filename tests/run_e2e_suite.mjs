import assert from "node:assert/strict";
import { spawn, execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { daemon } from "../core/daemon_client.mjs";
import { MaxVelocityOrchestrator } from "../core/orchestrator.mjs";
import { SkillDistiller } from "../agents/skill_distiller.mjs";
import { ReflexRouter } from "../agents/reflex_router.mjs";
import { installMcpClient, scanMcpStatus } from "../cli/install_mcp.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const MACROS_FILE = path.join(REPO_ROOT, "skills", "learned_macros.json");
const PRIVACY_FILE = path.join(REPO_ROOT, "config", "privacy_blackout.json");

function killPidSafe(pid) {
  if (!pid) return;
  try { execSync(`taskkill /PID ${pid} /F /T`, { stdio: "ignore" }); } catch {}
}

function killAnyNotepad() {
  try { execSync(`taskkill /IM notepad.exe /F`, { stdio: "ignore" }); } catch {}
}

async function testMcpV3(serverScript) {
  return new Promise((resolve, reject) => {
    const proc = spawn("node", [serverScript], { stdio: ["pipe", "pipe", "pipe"] });
    let buf = "";
    const state = { tools: null, resources: null, prompts: null };
    const timer = setTimeout(() => {
      proc.kill();
      reject(new Error(`MCP v3 timeout for ${serverScript}`));
    }, 9000);

    proc.stdout.on("data", (d) => {
      buf += d.toString("utf8");
      for (const line of buf.split("\n")) {
        if (!line.trim()) continue;
        try {
          const msg = JSON.parse(line);
          if (msg.id === 2) state.tools = (msg.result?.tools || []).map((t) => t.name);
          if (msg.id === 3) state.resources = (msg.result?.resources || []).map((r) => r.uri);
          if (msg.id === 4) state.prompts = (msg.result?.prompts || []).map((p) => p.name);
          if (state.tools && state.resources && state.prompts) {
            clearTimeout(timer);
            proc.kill();
            resolve(state);
          }
        } catch {}
      }
    });

    const send = (id, method, params = {}) =>
      proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");

    send(1, "initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "e2e-v3", version: "3.0.0" }
    });
    setTimeout(() => {
      send(2, "tools/list");
      send(3, "resources/list");
      send(4, "prompts/list");
    }, 250);
  });
}

async function run() {
  const results = {};
  const macrosBackup = fs.readFileSync(MACROS_FILE, "utf8");
  const privacyBackup = fs.readFileSync(PRIVACY_FILE, "utf8");
  const origClipRes = await daemon.ensure().then(() => daemon.getClipboard()).catch(() => ({ text: "" }));

  try {
    // 1. Daemon Health & Footprint
    const health = await daemon.ensure();
    assert.equal(health.ok, true);
    assert(health.ram_mb < 150, `Expected low daemon RAM, got ${health.ram_mb} MB`);
    const metrics = await daemon.metrics();
    results.daemon = { screen: `${health.screen_w}x${health.screen_h}`, ram_mb: metrics.ram_mb };
    console.log("[PASS 1/12] Daemon Health & Footprint:", results.daemon);

    // 2. Real Notepad UIA + Type + ReadBack E2E
    killAnyNotepad();
    const launchRes = await daemon.actBatch([{ op: "launch_app", app: "notepad.exe" }]);
    assert.equal(launchRes.ok, true);
    const waitRes = await daemon.waitFor({ windowContains: "Notepad", textContains: "Edit", timeoutMs: 5000, pollMs: 250 });
    assert.equal(waitRes.matched, true, "Expected wait_for Notepad + Edit control match");
    await daemon.actBatch([{ op: "focus_window", title_contains: "Notepad" }, { op: "wait", ms: 200 }]);
    const npPerceive = await daemon.perceive({ diff: false, ocrFallback: false });
    assert(npPerceive.element_count > 0, `Expected >0 UIA elements in Notepad, got ${npPerceive.element_count}`);
    const okBtn = (npPerceive.elements || []).find((e) => e.type === "Button" && e.name === "OK");
    if (okBtn) {
      await daemon.actBatch([{ op: "smart_click", id: okBtn.id }, { op: "wait", ms: 250 }]);
    }
    const marker = "Maximum Velocity v3 verified OK";
    await daemon.actBatch([
      { op: "hotkey", keys: ["ctrl", "n"] },
      { op: "wait", ms: 300 },
      { op: "type", text: marker },
      { op: "wait", ms: 300 }
    ]);
    const readRes = await daemon.readText();
    assert(readRes.text.includes(marker), `Expected Notepad text to include "${marker}", got "${readRes.text}"`);
    results.notepad_e2e = {
      uia_elements: npPerceive.element_count,
      perceive_ms: npPerceive.elapsed_ms,
      read_back_ok: true
    };
    console.log("[PASS 2/12] Real Notepad E2E:", results.notepad_e2e);

    // 3. Tier 1 Native Windows WinRT OCR Test
    const ocrRes = await daemon.ocr(false);
    assert.equal(ocrRes.ok, true);
    assert.equal(ocrRes.engine, "winrt_ocr");
    assert(ocrRes.line_count > 0, "Expected >0 OCR lines");
    results.winrt_ocr = { elapsed_ms: ocrRes.elapsed_ms, lines: ocrRes.line_count };
    console.log("[PASS 3/12] Tier 1 WinRT OCR:", results.winrt_ocr);

    // 4. Tier 2 SoM ROI Capture Test
    const capRes = await daemon.capture({ maxWidth: 768, quality: 65, som: true });
    assert.equal(capRes.ok, true);
    assert(capRes.bytes < 120000, `Expected compact ROI JPEG, got ${capRes.bytes} bytes`);
    results.roi_capture = { elapsed_ms: capRes.elapsed_ms, size: `${capRes.width}x${capRes.height}`, bytes: capRes.bytes };
    console.log("[PASS 4/12] Tier 2 SoM ROI Capture:", results.roi_capture);

    // 5. Safety Sentinel Block Tests
    const b1 = await daemon.actBatch([{ op: "type", text: "rm -rf /" }]);
    const b2 = await daemon.actBatch([{ op: "type", text: "format C:" }]);
    const b3 = await daemon.actBatch([{ op: "type", text: "reg delete HKLM\\Software" }]);
    assert.equal(b1.blocked, true);
    assert.equal(b2.blocked, true);
    assert.equal(b3.blocked, true);
    results.safety_sentinel = { blocked_cases: 3 };
    console.log("[PASS 5/12] Safety Sentinel Blocks:", results.safety_sentinel);

    // 6. Direct UIA find_and_click + wait_for (while Notepad is open)
    await daemon.actBatch([{ op: "focus_window", title_contains: "Notepad" }, { op: "wait", ms: 200 }]);
    const fcRes = await daemon.findAndClick({ query: "Edit", invokeFirst: true, ocrFallback: false });
    assert.equal(fcRes.ok, true);
    assert.equal(fcRes.matched, true);
    await daemon.actBatch([{ op: "hotkey", keys: ["esc"] }, { op: "wait", ms: 150 }]);
    results.find_and_click = { matched_name: fcRes.target?.name, log: fcRes.result?.log, wait_ms: waitRes.elapsed_ms };
    console.log("[PASS 6/12] Direct UIA find_and_click + wait_for:", results.find_and_click);

    // 7. Live Privacy Blackout Shield Verification
    const origPriv = await daemon.getPrivacy();
    await daemon.setPrivacy([...(origPriv.patterns || []), "notepad"]);
    await daemon.actBatch([{ op: "focus_window", title_contains: "Notepad" }, { op: "wait", ms: 150 }]);
    const redactedPerceive = await daemon.perceive({ diff: false, ocrFallback: false });
    assert.equal(redactedPerceive.redacted, true, "Expected Privacy Blackout to redact Notepad");
    assert.equal(redactedPerceive.element_count, 0);
    await daemon.setPrivacy(origPriv.patterns || []);
    killPidSafe(launchRes.spawned_pid);
    killAnyNotepad();
    results.privacy_blackout = { redacted: redactedPerceive.redacted, elements_exposed: redactedPerceive.element_count };
    console.log("[PASS 7/12] Live Privacy Blackout Shield:", results.privacy_blackout);

    // 8. Live Clipboard Round-Trip
    const clipPayload = `maxvel-clip-${Date.now()}`;
    const cSet = await daemon.setClipboard(clipPayload);
    assert.equal(cSet.ok, true);
    const cGet = await daemon.getClipboard();
    assert.equal(cGet.text, clipPayload);
    results.clipboard = { ok: true, length: cGet.length };
    console.log("[PASS 8/12] Live Clipboard Round-Trip:", results.clipboard);

    // 9. Tier -1 Reflex + SkillDistiller Test
    const orch = new MaxVelocityOrchestrator();
    assert.equal(orch.listAgents().length, 8);
    const reflexMarker = "Reflex zero-token v3 OK";
    const reflexRun = await orch.runTask({ task: `Open Notepad and type ${reflexMarker}` });
    assert.equal(reflexRun.ok, true);
    assert.equal(reflexRun.tier, -1);
    assert.equal(reflexRun.llm_tokens, 0);
    await new Promise((r) => setTimeout(r, 350));
    const readReflex = await daemon.readText();
    assert(readReflex.text.includes(reflexMarker), `Expected "${reflexMarker}" in Notepad, got "${readReflex.text}"`);
    killPidSafe(reflexRun.spawned_pid);
    killAnyNotepad();

    const distiller = new SkillDistiller();
    const dist = distiller.distill({ task: "focus test window e2e", steps: [{ op: "wait", ms: 50 }], ok: true, dryRun: false });
    assert.equal(dist.saved, true);
    const router = new ReflexRouter();
    assert.equal(router.match("focus test window e2e").matched, true);
    results.reflex_and_distiller = { agents: orch.listAgents().length, total_ms: reflexRun.total_ms, llm_tokens: 0 };
    console.log("[PASS 9/12] Tier -1 Reflex & SkillDistiller:", results.reflex_and_distiller);

    // 10. Portable 12-Tool / 4-Resource / 2-Prompt MCP v3 Server Test
    const mcpState = await testMcpV3(path.join(REPO_ROOT, "mcp", "server.mjs"));
    assert.equal(mcpState.tools.length, 12, `Expected 12 MCP tools, got ${mcpState.tools.length}`);
    assert.equal(mcpState.resources.length, 4, `Expected 4 MCP resources, got ${mcpState.resources.length}`);
    assert.equal(mcpState.prompts.length, 2, `Expected 2 MCP prompts, got ${mcpState.prompts.length}`);
    results.mcp_v3 = { tools: mcpState.tools.length, resources: mcpState.resources.length, prompts: mcpState.prompts.length };
    console.log("[PASS 10/12] MCP v3 Server (Tools/Resources/Prompts):", results.mcp_v3);

    // 11. 1-Click MCP Auto-Installer Isolated Test
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "maxvel-mcp-test-"));
    try {
      fs.mkdirSync(path.join(tmpRoot, ".lmstudio"), { recursive: true });
      fs.writeFileSync(path.join(tmpRoot, ".lmstudio", "mcp.json"), JSON.stringify({ mcpServers: { existing: { command: "node" } } }), "utf8");
      fs.mkdirSync(path.join(tmpRoot, "AppData", "Roaming", "Claude"), { recursive: true });
      const inst = installMcpClient("all", { configRoot: tmpRoot });
      assert.equal(inst.length, 2);
      const after = scanMcpStatus(tmpRoot).filter((s) => s.installed);
      assert.equal(after.length, 2);
      const lmJson = JSON.parse(fs.readFileSync(path.join(tmpRoot, ".lmstudio", "mcp.json"), "utf8"));
      assert.ok(lmJson.mcpServers.existing, "Existing MCP server entries must be preserved");
      assert.ok(lmJson.mcpServers.maximum_velocity, "maximum_velocity must be added");
      results.mcp_installer = { installed_clients: after.length, backup_created: Boolean(inst[0].backupPath) };
      console.log("[PASS 11/12] 1-Click MCP Auto-Installer:", results.mcp_installer);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }

    // 12. Web Command Center v3 Smoke Test
    const uiProc = spawn("node", [path.join(REPO_ROOT, "ui", "server_ui.mjs")], {
      env: { ...process.env, MAXVEL_UI_PORT: "18769" },
      stdio: "ignore"
    });
    try {
      await new Promise((r) => setTimeout(r, 900));
      const uiRoot = await fetch("http://127.0.0.1:18769/");
      const uiHealth = await fetch("http://127.0.0.1:18769/api/health").then((r) => r.json());
      const uiMcp = await fetch("http://127.0.0.1:18769/api/mcp/status").then((r) => r.json());
      assert.equal(uiRoot.status, 200);
      assert.equal(uiHealth.agents.length, 8);
      assert.equal(uiMcp.ok, true);
      results.web_ui_v3 = { status: uiRoot.status, agents: uiHealth.agents.length, privacy_rules: uiHealth.privacy.length };
      console.log("[PASS 12/12] Web UI v3:", results.web_ui_v3);
    } finally {
      uiProc.kill();
    }

    await daemon.clearOverlay().catch(() => {});
    console.log("\n=== ALL 12 E2E TESTS PASSED ===");
    console.log(JSON.stringify(results, null, 2));
  } finally {
    fs.writeFileSync(MACROS_FILE, macrosBackup, "utf8");
    fs.writeFileSync(PRIVACY_FILE, privacyBackup, "utf8");
    await daemon.setClipboard(origClipRes.text || "").catch(() => {});
    killAnyNotepad();
  }
}

run().catch((err) => {
  console.error("E2E SUITE FAILED:", err);
  process.exit(1);
});
