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
    console.log("[PASS 1/16] Daemon Health & Footprint:", results.daemon);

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
    console.log("[PASS 2/16] Real Notepad E2E:", results.notepad_e2e);

    // 3. Tier 1 Native Windows WinRT OCR Test
    const ocrRes = await daemon.ocr(false);
    assert.equal(ocrRes.ok, true);
    assert.equal(ocrRes.engine, "winrt_ocr");
    assert(ocrRes.line_count > 0, "Expected >0 OCR lines");
    results.winrt_ocr = { elapsed_ms: ocrRes.elapsed_ms, lines: ocrRes.line_count };
    console.log("[PASS 3/16] Tier 1 WinRT OCR:", results.winrt_ocr);

    // 4. Tier 2 SoM ROI Capture Test
    const capRes = await daemon.capture({ maxWidth: 768, quality: 65, som: true });
    assert.equal(capRes.ok, true);
    assert(capRes.bytes < 120000, `Expected compact ROI JPEG, got ${capRes.bytes} bytes`);
    results.roi_capture = { elapsed_ms: capRes.elapsed_ms, size: `${capRes.width}x${capRes.height}`, bytes: capRes.bytes };
    console.log("[PASS 4/16] Tier 2 SoM ROI Capture:", results.roi_capture);

    // 5. Safety Sentinel Block Tests
    const b1 = await daemon.actBatch([{ op: "type", text: "rm -rf /" }]);
    const b2 = await daemon.actBatch([{ op: "type", text: "format C:" }]);
    const b3 = await daemon.actBatch([{ op: "type", text: "reg delete HKLM\\Software" }]);
    assert.equal(b1.blocked, true);
    assert.equal(b2.blocked, true);
    assert.equal(b3.blocked, true);
    results.safety_sentinel = { blocked_cases: 3 };
    console.log("[PASS 5/16] Safety Sentinel Blocks:", results.safety_sentinel);

    // 6. Direct UIA find_and_click + wait_for (while Notepad is open)
    await daemon.actBatch([{ op: "focus_window", title_contains: "Notepad" }, { op: "wait", ms: 200 }]);
    const fcRes = await daemon.findAndClick({ query: "Edit", invokeFirst: true, ocrFallback: false });
    assert.equal(fcRes.ok, true);
    assert.equal(fcRes.matched, true);
    await daemon.actBatch([{ op: "hotkey", keys: ["esc"] }, { op: "wait", ms: 150 }]);
    results.find_and_click = { matched_name: fcRes.target?.name, log: fcRes.result?.log, wait_ms: waitRes.elapsed_ms };
    console.log("[PASS 6/16] Direct UIA find_and_click + wait_for:", results.find_and_click);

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
    console.log("[PASS 7/16] Live Privacy Blackout Shield:", results.privacy_blackout);

    // 8. Live Clipboard Round-Trip
    const clipPayload = `maxvel-clip-${Date.now()}`;
    const cSet = await daemon.setClipboard(clipPayload);
    assert.equal(cSet.ok, true);
    const cGet = await daemon.getClipboard();
    assert.equal(cGet.text, clipPayload);
    results.clipboard = { ok: true, length: cGet.length };
    console.log("[PASS 8/16] Live Clipboard Round-Trip:", results.clipboard);

    // 9. Tier -1 Reflex + SkillDistiller Test
    const orch = new MaxVelocityOrchestrator();
    assert.equal(orch.listAgents().length, 9);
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
    assert.equal(router.match("open notepad then snap left").matched, true);
    results.reflex_and_distiller = { agents: orch.listAgents().length, total_ms: reflexRun.total_ms, llm_tokens: 0 };
    console.log("[PASS 9/16] Tier -1 Reflex & SkillDistiller:", results.reflex_and_distiller);

    // 10. Portable 13-Tool / 4-Resource / 2-Prompt MCP v3.1 Server Test
    const mcpState = await testMcpV3(path.join(REPO_ROOT, "mcp", "server.mjs"));
    assert.equal(mcpState.tools.length, 13, `Expected 13 MCP tools, got ${mcpState.tools.length}`);
    assert.equal(mcpState.resources.length, 4, `Expected 4 MCP resources, got ${mcpState.resources.length}`);
    assert.equal(mcpState.prompts.length, 2, `Expected 2 MCP prompts, got ${mcpState.prompts.length}`);
    results.mcp_v3 = { tools: mcpState.tools.length, resources: mcpState.resources.length, prompts: mcpState.prompts.length };
    console.log("[PASS 10/16] MCP v3.1 Server (Tools/Resources/Prompts):", results.mcp_v3);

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
      console.log("[PASS 11/16] 1-Click MCP Auto-Installer:", results.mcp_installer);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }

    // 12. Web Command Center v3.1 + 13/14 Live Voice Pilot Tests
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
      assert.equal(uiHealth.agents.length, 9);
      assert.equal(uiMcp.ok, true);
      results.web_ui_v3 = { status: uiRoot.status, agents: uiHealth.agents.length, privacy_rules: uiHealth.privacy.length };
      console.log("[PASS 12/16] Web UI v4.0:", results.web_ui_v3);

      // 13. Neural Whisper.net STT + NAudio Mic + TTS Engine Test
      const vStat = await daemon.voiceStatus();
      assert.equal(vStat.ok, true);
      assert.equal(vStat.engine, "whisper.net");
      assert.equal(vStat.model_ready, true, `Whisper model not ready: ${vStat.model_error}`);
      assert((vStat.input_devices || []).length >= 1, "Expected at least 1 NAudio capture device");
      const vStart = await daemon.voiceStart({ mode: "live", speak_replies: false, show_hud: false });
      assert.equal(vStart.ok, true);
      assert.equal(vStart.listening, true, `Expected Whisper+NAudio listening=true, error=${vStart.mic_error}`);
      const wt = await daemon.voiceTestTranscribe("open calculator");
      assert.equal(wt.ok, true);
      assert(
        wt.transcript.toLowerCase().includes("calculator"),
        `Expected Whisper transcript to include "calculator", got "${wt.transcript}"`
      );
      const vStop = await daemon.voiceStop();
      assert.equal(vStop.listening, false);
      results.neural_whisper_stt = {
        model: wt.model,
        mics: (vStat.input_devices || []).length,
        voices: (vStat.voices || []).length,
        test_transcript: wt.transcript,
        transcribe_ms: wt.transcribe_ms
      };
      console.log("[PASS 13/16] Neural Whisper.net STT + NAudio Mic:", results.neural_whisper_stt);

      // 14. VoicePilotAgent Live Speech-to-Action, Chaining, Readback & Stop Barge-In
      const postUtterance = async (text) =>
        fetch("http://127.0.0.1:18769/api/voice/utterance", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text, speak_replies: false })
        }).then((r) => r.json());

      const vNote = await postUtterance("Open Notepad and type Voice Pilot v4 Whisper E2E");
      assert.equal(vNote.ok, true, `Expected voice notepad ok, got ${JSON.stringify(vNote)}`);
      assert.equal(vNote.llm_tokens, 0);

      await new Promise((r) => setTimeout(r, 350));
      const vRead = await postUtterance("read screen");
      assert.equal(vRead.ok, true);
      assert(vRead.text.includes("Voice Pilot v4 Whisper E2E"), `Expected voice read screen to contain text, got "${vRead.text}"`);

      const vChain = await postUtterance("open notepad then snap left");
      assert.equal(vChain.ok, true, `Expected mixed voice chain ok, got ${JSON.stringify(vChain)}`);
      assert.equal(vChain.llm_tokens, 0);

      const vClick = await postUtterance("click Edit");
      assert.equal(vClick.ok, true, `Expected voice click Edit ok, got ${JSON.stringify(vClick)}`);
      assert.equal(vClick.llm_tokens, 0);

      const vStopCmd = await postUtterance("stop");
      assert.equal(vStopCmd.stopped, true);
      killAnyNotepad();

      results.voice_pilot_e2e = {
        notepad_ms: vNote.total_ms,
        chain_ms: vChain.total_ms,
        click_ms: vClick.total_ms,
        read_ms: vRead.total_ms,
        stop_barge_in: vStopCmd.stopped,
        llm_tokens: 0
      };
      console.log("[PASS 14/16] VoicePilotAgent Speech-to-Action & Chaining:", results.voice_pilot_e2e);

      // 15. Dynamic Installed App Indexer + Fuzzy Launch
      const appsRes = await daemon.listApps();
      assert.equal(appsRes.ok, true);
      assert(appsRes.count > 10, `Expected >10 indexed apps, got ${appsRes.count}`);
      const launchAnyRes = await daemon.launchAny("notepad");
      assert.equal(launchAnyRes.ok, true);
      assert.equal(launchAnyRes.matched, true);
      await daemon.waitFor({ windowContains: "Notepad", timeoutMs: 4000 });
      results.dynamic_app_index = { indexed_apps: appsRes.count, matched_app: launchAnyRes.app, score: launchAnyRes.score };
      console.log("[PASS 15/16] Dynamic Installed App Indexer:", results.dynamic_app_index);

      // 16. Fuzzy UIA + TypeInto Text Injection
      await daemon.resetOverride();
      await daemon.actBatch([{ op: "focus_window", title_contains: "Notepad" }, { op: "wait", ms: 200 }]);
      const typeIntoRes = await daemon.typeInto({ query: "RichEdit", text: "Typed via fuzzy typeInto!", submit: false });
      const fuzzyWorked = typeIntoRes.ok
        ? typeIntoRes
        : await daemon.typeInto({ query: "Text Editor", text: "Typed via fuzzy typeInto!", submit: false });
      assert.equal(fuzzyWorked.ok, true, `Expected typeInto Notepad edit ok, got ${JSON.stringify(fuzzyWorked)}`);
      const verifyType = await daemon.readText();
      assert(verifyType.text.includes("Typed via fuzzy typeInto!"), `Expected typed text in Notepad, got "${verifyType.text}"`);
      killAnyNotepad();
      results.fuzzy_type_into = { source: fuzzyWorked.source, score: fuzzyWorked.score, read_back_ok: true };
      console.log("[PASS 16/16] Fuzzy UIA/OCR + TypeInto:", results.fuzzy_type_into);
    } finally {
      uiProc.kill();
    }

    await daemon.clearOverlay().catch(() => {});
    console.log("\n=== ALL 16 E2E TESTS PASSED ===");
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
