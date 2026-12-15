#!/usr/bin/env node
import { execSync } from "node:child_process";
import { SkyDiveOrchestrator } from "../core/orchestrator.mjs";

function printUsage() {
  console.log("Usage: skydive --task \"<goal>\" [--mode fast|balanced|vision] [--dry-run] [--no-reflex] [--voice] [--api-base URL] [--model ID] [--max-steps N] [--allow-high-risk] [--json]");
}

function parseArgs(argv) {
  const opts = {
    task: "",
    mode: "balanced",
    maxSteps: 10,
    dryRun: false,
    allowHighRisk: false,
    noReflex: false,
    voice: false,
    apiBase: "",
    model: "",
    json: false,
    help: false
  };
  const rest = [];
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") opts.help = true;
    else if (a === "--mode" && argv[i + 1]) opts.mode = argv[++i];
    else if (a === "--max-steps" && argv[i + 1]) opts.maxSteps = Math.max(1, parseInt(argv[++i], 10) || 10);
    else if (a === "--api-base" && argv[i + 1]) opts.apiBase = argv[++i];
    else if (a === "--model" && argv[i + 1]) opts.model = argv[++i];
    else if (a === "--task" && argv[i + 1]) opts.task = argv[++i];
    else if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--allow-high-risk") opts.allowHighRisk = true;
    else if (a === "--no-reflex") opts.noReflex = true;
    else if (a === "--voice") opts.voice = true;
    else if (a === "--json") opts.json = true;
    else rest.push(a);
  }
  if (!["fast", "balanced", "vision"].includes(opts.mode)) {
    throw new Error(`Invalid --mode "${opts.mode}". Expected fast, balanced, or vision.`);
  }
  if (!opts.task && rest.length > 0) opts.task = rest.join(" ");
  return opts;
}

function captureVoice(seconds = 8) {
  const ps = `
Add-Type -AssemblyName System.Speech
$rec = New-Object System.Speech.Recognition.SpeechRecognitionEngine
$rec.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
$rec.SetInputToDefaultAudioDevice()
$res = $rec.Recognize([TimeSpan]::FromSeconds(${seconds}))
if ($res) { Write-Output $res.Text }
`.trim();
  const b64 = Buffer.from(ps, "utf16le").toString("base64");
  return execSync(
    `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand ${b64}`,
    { encoding: "utf8", timeout: (seconds + 4) * 1000 }
  ).trim();
}

async function main() {
  const opts = parseArgs(process.argv);
  if (opts.help) {
    printUsage();
    return;
  }
  if (opts.voice && !opts.task) {
    if (!opts.json) console.log("[SkyDive-Local] Listening (8s)...");
    opts.task = captureVoice(8);
    if (!opts.task) throw new Error("No voice command detected.");
    if (!opts.json) console.log(`[SkyDive-Local] Heard: "${opts.task}"`);
  }
  if (!opts.task) {
    console.error("Usage: skydive --task \"<goal>\" [--mode fast|balanced|vision] [--dry-run] [--no-reflex] [--voice] [--api-base URL] [--model ID] [--json]");
    process.exit(1);
  }

  const orch = new SkyDiveOrchestrator();
  const res = await orch.runTask({
    ...opts,
    onEvent: (ev) => {
      if (opts.json) return;
      if (ev.type === "reflex_hit") {
        console.log(`[Tier -1 Reflex] Matched ${ev.macroId} (${ev.source}) -> 0 LLM tokens`);
      } else if (ev.type === "llm_ready") {
        console.log(`[LLM] ${ev.provider} / ${ev.model} (vision=${ev.visionCapable})`);
      } else if (ev.type === "step_done") {
        console.log(
          `[Step ${ev.step}] tier=${ev.perception_tier} perceive=${ev.perceive_ms}ms ttft=${ev.ttft_ms}ms llm=${ev.llm_ms}ms act=${ev.act_ms}ms tok=${ev.prompt_tokens}+${ev.completion_tokens} | ${ev.status}`
        );
      }
    }
  });

  if (opts.json) {
    console.log(JSON.stringify(res, null, 2));
  } else {
    console.log(`[SkyDive-Local] Status=${res.status} Total=${res.total_ms}ms Tokens=${res.llm_tokens} Actions=${res.total_actions}`);
  }
  if (!res.ok) process.exit(1);
}

main().catch((err) => {
  console.error(`[SkyDive-Local] Error: ${err.message}`);
  process.exit(1);
});
