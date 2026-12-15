# Maximum Velocity

**Ultra-low-compute, multi-agent local AI desktop operator for Windows.**

Inspired by OpenAI's real-time desktop interface (*Skydive*), **Maximum Velocity** delivers fast desktop perception, click-through visual overlays, mid-stream action execution, instant human override (`Esc × 2` or mouse move), and synchronous safety gating — engineered to run **100% locally on modest hardware** (even a 16 GB RAM CPU/iGPU laptop) with **LM Studio**, **Ollama**, or **llama.cpp**.

---

## Why It Uses 95%+ Less Compute Than Screenshot Loops

Traditional desktop agents capture full-screen PNGs (`2,000–4,000` vision tokens) on every step and send them to huge VLMs. **Maximum Velocity** flips the pipeline into a **4-tier cascade** coordinated by 5 lightweight agents:

| Tier | Agent / Engine | What It Does | Compute Cost |
| :--- | :--- | :--- | :--- |
| **Tier -1** | `ReflexRouter` + `SkillDistiller` | Matches deterministic commands & previously learned workflows (`skills/learned_macros.json`) | **0 LLM tokens** |
| **Tier 0** | `MaxVelocityDaemon` (UIA + Diff) | Walks native Windows UI Automation tree + sends only `[UNCHANGED]` or compact deltas | **~1–400 text tokens, 0 vision** |
| **Tier 1** | `WinRtOcrWorker` | Built-in `Windows.Media.Ocr` fallback for Electron, PDF, Canvas, or games | **0 GPU VRAM, 0 vision tokens** |
| **Tier 2** | `VerifierAgent` + ROI SoM | Adaptive `768px` active-window JPEG with Set-of-Mark `[id]` boxes (only when needed) | **~22–49 KB JPEG** |

On top of perception savings, **`OperatorAgent`** streams an ultra-compact **Micro-DSL** (`SAY`, `OVERLAY`, `ACT`, `VISION`, `DONE`) over SSE and dispatches each `ACT` line to Win32 `SendInput` **mid-stream**, cutting output tokens from ~142 tokens/step (JSON schema) down to **21–35 tokens/step**.

---

## Multi-Agent Architecture

1. **`ReflexRouter`** (`agents/reflex_router.mjs`) — Instant Tier -1 matcher for deterministic patterns and learned macros.
2. **`OperatorAgent`** (`agents/operator_agent.mjs`) — Pinned KV-cache Micro-DSL planner with SSE mid-stream execution.
3. **`VerifierAgent`** (`agents/verifier_agent.mjs`) — Tracks UI/pixel deltas and escalates perception (`UIA → WinRT OCR → ROI SoM Vision`) only on zero-delta streaks or unlabeled windows.
4. **`SafetySentinel`** (`agents/safety_sentinel.mjs`) — Synchronous pre-execution guard blocking destructive shell strings, system utilities, and high-impact UI labels (`config/safety_policy.json`).
5. **`SkillDistiller`** (`agents/skill_distiller.mjs`) — Automatically compiles successful multi-step runs into reusable zero-token macros.

---

## Requirements

- **Windows 10 / 11** (x64)
- **Node.js 20+**
- **.NET 10 SDK** (or update `<TargetFramework>` in `daemon/MaxVelocityDaemon.csproj` to `net8.0-windows` / `net9.0-windows`)
- Any local OpenAI-compatible runtime: **LM Studio** (`:1234`), **Ollama** (`:11434`), or **llama.cpp** (`:8080`)

---

## Quick Start

```powershell
# 1. Install dependencies and compile the native Windows daemon
powershell -ExecutionPolicy Bypass -File .\scripts\setup.ps1

# 2. (Optional) Auto-start LM Studio with your smallest installed model at 4096 context
powershell -ExecutionPolicy Bypass -File .\scripts\launch_lmstudio.ps1 -Profile reflex

# 3. Launch the Web Command Center (http://127.0.0.1:18766)
powershell -ExecutionPolicy Bypass -File .\scripts\start.ps1
```

### CLI Usage

```powershell
# Tier -1 zero-token reflex execution
node .\cli\maxvel.mjs --task "Open Notepad and type Hello Maximum Velocity"

# Overlay-only dry run (highlights targets without moving mouse or typing)
node .\cli\maxvel.mjs --task "Inspect the active window" --mode fast --dry-run

# Voice command mode (uses Windows Speech Recognition)
node .\cli\maxvel.mjs --voice
```

### MCP Server Usage (LM Studio / Claude Desktop / Cursor)

Add to your `mcp.json`:

```json
{
  "mcpServers": {
    "maximum_velocity": {
      "command": "node",
      "args": ["C:\\path\\to\\maximum-velocity\\mcp\\server.mjs"]
    }
  }
}
```

Exposes: `maxvel_perceive`, `maxvel_act_batch`, `maxvel_annotate`, `maxvel_run_task`, and `maxvel_list_macros`.

---

## Safety Controls

- **Double-Esc Kill Switch:** Press `Esc` twice within 500 ms to immediately disarm and halt all actions.
- **Physical Mouse Override:** Moving your mouse >45 px while armed pauses execution immediately.
- **SafetySentinel (`config/safety_policy.json`):** Blocks destructive commands (`rm -rf`, `format`, `reg delete`, etc.) unless `--allow-high-risk` is explicitly passed.

---

## License

MIT — see [LICENSE](LICENSE).
