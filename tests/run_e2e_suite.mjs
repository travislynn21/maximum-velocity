import assert from "node:assert/strict";
import { spawn, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { daemon } from "../core/daemon_client.mjs";
import { MaxVelocityOrchestrator } from "../core/orchestrator.mjs";
import { SkillDistiller } from "../agents/skill_distiller.mjs";
import { ReflexRouter } from "../agents/reflex_router.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const MACROS_FILE = path.join(REPO_ROOT, "skills", "learned_macros.json");

function killPidSafe(pid) {
  if (!pid) return;
  try {
    execSync(`taskkill /PID ${pid} /F /T`, { stdio: "ignore" });
  } catch {}
}

function killAnyNotepad() {
  try {
    execSync(`taskkill /IM notepad.exe /F`, { stdio: "ignore" });
  } catch {}
}

async function testMcpTools(serverScript, expectedTools) {
  return new Promise((resolve, reject) => {
    const proc = spawn("node", [serverScript], { stdio: ["pipe", "pipe", "pipe"] });
    let buf = "";
    const timer = setTimeout(() => {
      proc.kill();
      reject(new Error(`MCP timeout for ${serverScript}`));
    }, 8000);

    proc.stdout.on("data", (d) => {
      buf += d.toString("utf8");
      for (const line of buf.split("\n")) {
        if (!line.trim()) continue;
        try {
          const msg = JSON.parse(line);
          if (msg.id === 2) {
            clearTimeout(timer);
            const names = (msg.result?.tools || []).map((t) => t.name);
            for (const req of expectedTools) {
              assert(names.includes(req), `Missing MCP tool ${req} in ${serverScript}`);
            }
            proc.kill();
            resolve(names);
          }
        } catch {}
      }
    });

    proc.stdin.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "e2e", version: "2.0" } }
      }) + "\n"
    );
    setTimeout(() => {
      proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }) + "\n");
    }, 250);
  });
}

async function run() {
  const results = {};
  const macrosBackup = fs.readFileSync(MACROS_FILE, "utf8");

  try {
    // 1. Daemon Health & Footprint
    const health = await daemon.ensure();
    assert.equal(health.ok, true);
    assert(health.ram_mb < 150, `Expected low daemon RAM, got ${health.ram_mb} MB`);
    const metrics = await daemon.metrics();
    results.daemon = { screen: `${health.screen_w}x${health.screen_h}`, ram_mb: metrics.ram_mb };
    console.log("[PASS 1/7] Daemon Health & Footprint:", results.daemon);

    // 2. Real Notepad UIA + Type + ReadBack E2E
    killAnyNotepad();
    const launchRes = await daemon.actBatch([{ op: "launch_app", app: "notepad.exe" }]);
    assert.equal(launchRes.ok, true);
    let npPerceive = null;
    for (let i = 0; i < 12; i++) {
      await new Promise((r) => setTimeout(r, 250));
      await daemon.actBatch([{ op: "focus_window", title_contains: "Notepad" }]);
      npPerceive = await daemon.perceive({ diff: false, ocrFallback: false });
      if ((npPerceive.active_window?.process || "").toLowerCase() === "notepad" && npPerceive.element_count > 0) break;
    }
    assert(npPerceive && npPerceive.element_count > 0, `Expected >0 UIA elements in Notepad, got ${npPerceive?.element_count}`);
    const okBtn = (npPerceive.elements || []).find((e) => e.type === "Button" && e.name === "OK");
    if (okBtn) {
      await daemon.actBatch([{ op: "click", id: okBtn.id }, { op: "wait", ms: 250 }]);
    }
    const marker = "Maximum Velocity v2 verified OK";
    await daemon.actBatch([
      { op: "hotkey", keys: ["ctrl", "n"] },
      { op: "wait", ms: 300 },
      { op: "type", text: marker },
      { op: "wait", ms: 300 }
    ]);
    const readRes = await daemon.readText();
    assert(readRes.text.includes(marker), `Expected Notepad text to include "${marker}", got "${readRes.text}"`);
    killPidSafe(launchRes.spawned_pid);
    killAnyNotepad();
    results.notepad_e2e = {
      uia_elements: npPerceive.element_count,
      perceive_ms: npPerceive.elapsed_ms,
      read_back_ok: true
    };
    console.log("[PASS 2/7] Real Notepad E2E:", results.notepad_e2e);

    // 3. Tier 1 Native Windows WinRT OCR Test
    const ocrRes = await daemon.ocr(false);
    assert.equal(ocrRes.ok, true);
    assert.equal(ocrRes.engine, "winrt_ocr");
    assert(ocrRes.line_count > 0, "Expected >0 OCR lines on desktop/active window");
    results.winrt_ocr = { elapsed_ms: ocrRes.elapsed_ms, lines: ocrRes.line_count };
    console.log("[PASS 3/7] Tier 1 WinRT OCR:", results.winrt_ocr);

    // 4. Tier 2 SoM ROI Capture Test
    const capRes = await daemon.capture({ maxWidth: 768, quality: 65, som: true });
    assert.equal(capRes.ok, true);
    assert(capRes.bytes < 120000, `Expected compact ROI JPEG, got ${capRes.bytes} bytes`);
    results.roi_capture = { elapsed_ms: capRes.elapsed_ms, size: `${capRes.width}x${capRes.height}`, bytes: capRes.bytes };
    console.log("[PASS 4/7] Tier 2 SoM ROI Capture:", results.roi_capture);

    // 5. Safety Sentinel Block Tests
    const b1 = await daemon.actBatch([{ op: "type", text: "rm -rf /" }]);
    const b2 = await daemon.actBatch([{ op: "type", text: "format C:" }]);
    const b3 = await daemon.actBatch([{ op: "type", text: "reg delete HKLM\\Software" }]);
    assert.equal(b1.blocked, true);
    assert.equal(b2.blocked, true);
    assert.equal(b3.blocked, true);
    results.safety_sentinel = { blocked_cases: 3 };
    console.log("[PASS 5/7] Safety Sentinel Blocks:", results.safety_sentinel);

    // 6. Tier -1 Reflex + SkillDistiller Test
    const orch = new MaxVelocityOrchestrator();
    const reflexMarker = "Reflex zero-token test OK";
    const reflexRun = await orch.runTask({ task: `Open Notepad and type ${reflexMarker}` });
    assert.equal(reflexRun.ok, true);
    assert.equal(reflexRun.tier, -1);
    assert.equal(reflexRun.llm_tokens, 0);
    await new Promise((r) => setTimeout(r, 300));
    const readReflex = await daemon.readText();
    assert(readReflex.text.includes(reflexMarker), `Expected "${reflexMarker}" in Notepad, got "${readReflex.text}"`);
    killPidSafe(reflexRun.spawned_pid);
    killAnyNotepad();

    const distiller = new SkillDistiller();
    const dist = distiller.distill({
      task: "focus test window e2e",
      steps: [{ op: "wait", ms: 50 }],
      ok: true,
      dryRun: false
    });
    assert.equal(dist.saved, true);
    const router = new ReflexRouter();
    const rematch = router.match("focus test window e2e");
    assert.equal(rematch.matched, true);
    results.reflex_and_distiller = { total_ms: reflexRun.total_ms, llm_tokens: reflexRun.llm_tokens, distilled_id: dist.id };
    console.log("[PASS 6/7] Tier -1 Reflex & SkillDistiller:", results.reflex_and_distiller);

    // 7. Portable MCP + Web UI Smoke Test
    const mcpTools = await testMcpTools(path.join(REPO_ROOT, "mcp", "server.mjs"), [
      "maxvel_perceive",
      "maxvel_act_batch",
      "maxvel_annotate",
      "maxvel_run_task",
      "maxvel_list_macros"
    ]);

    const uiProc = spawn("node", [path.join(REPO_ROOT, "ui", "server_ui.mjs")], {
      env: { ...process.env, MAXVEL_UI_PORT: "18769" },
      stdio: "ignore"
    });
    try {
      await new Promise((r) => setTimeout(r, 900));
      const uiRoot = await fetch("http://127.0.0.1:18769/");
      const uiHealth = await fetch("http://127.0.0.1:18769/api/health");
      assert.equal(uiRoot.status, 200);
      assert.equal(uiHealth.status, 200);
      results.mcp_and_ui = { mcp_tools: mcpTools.length, ui_status: uiRoot.status, api_status: uiHealth.status };
      console.log("[PASS 7/7] MCP & Web UI:", results.mcp_and_ui);
    } finally {
      uiProc.kill();
    }

    await daemon.clearOverlay().catch(() => {});
    console.log("\n=== ALL 7 E2E TESTS PASSED ===");
    console.log(JSON.stringify(results, null, 2));
  } finally {
    fs.writeFileSync(MACROS_FILE, macrosBackup, "utf8");
    killAnyNotepad();
  }
}

run().catch((err) => {
  console.error("E2E SUITE FAILED:", err);
  process.exit(1);
});
