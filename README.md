# Maximum Velocity

**Ultra-low-compute, multi-agent local AI desktop operator for Windows.**

Inspired by OpenAI's real-time desktop interface (*Skydive*), **Maximum Velocity** brings real-time screen perception, click-through visual overlays, mid-stream action execution, instant human override (`Esc × 2` or mouse move), and synchronous safety gating to **100% local AI** — engineered to run smoothly on modest hardware (even a 16 GB RAM CPU/iGPU laptop) with **LM Studio**, **Ollama**, or **llama.cpp**.

> **New to local AI or terminal tools?** Read the **[Visual Beginner's Guide ("Maximum Velocity for Dummies")](docs/HOW_TO_USE.md)** with step-by-step pictures!

![Maximum Velocity Command Center](docs/images/01-command-center-annotated.png)

---

## 2-Click Quick Start (No Coding Required)

1. Install **Node.js 20+** and the **.NET Desktop SDK (8, 9, or 10)**.
2. Double-click **`SETUP.bat`** *(first time only — installs dependencies and auto-builds `MaxVelocityDaemon.exe` for your `.NET` version)*.
3. Double-click **`LAUNCH_MAXIMUM_VELOCITY.bat`** to open the desktop Command Center!

---

## How It Saves 95%+ Compute Power

![4-Tier Compute Cascade](docs/images/05-how-it-works-diagram.png)

| Tier | Agent / Engine | What It Does | Compute Cost |
| :--- | :--- | :--- | :--- |
| **Tier -1** | `ReflexRouter` + `SkillDistiller` | Matches deterministic commands & previously learned workflows (`skills/learned_macros.json`) | **0 LLM tokens** |
| **Tier 0** | `MaxVelocityDaemon` (UIA + Diff) | Walks native Windows UI Automation tree + sends only `[UNCHANGED]` or compact deltas | **~1–400 text tokens, 0 vision** |
| **Tier 1** | `WinRtOcrWorker` | Built-in `Windows.Media.Ocr` fallback for Electron, PDF, Canvas, or games | **0 GPU VRAM, 0 vision tokens** |
| **Tier 2** | `VerifierAgent` + ROI SoM | Adaptive `768px` active-window JPEG with Set-of-Mark `[id]` boxes (only when needed) | **~22–49 KB JPEG** |

On top of perception savings, **`OperatorAgent`** streams an ultra-compact **Micro-DSL** (`SAY`, `OVERLAY`, `ACT`, `VISION`, `DONE`) over SSE and dispatches each `ACT` line to Win32 `SendInput` **mid-stream**, cutting output tokens from ~142 tokens/step (JSON schema) down to **21–35 tokens/step**.

---

## See It In Action

### Live Tier -1 Reflex + Neon Click-Through Overlay
![Live Notepad Demo](docs/images/02-live-notepad-demo.png)

### Screen Inspector (Set-of-Mark + Token Savings Meter)
![Screen Inspector](docs/images/03-perception-inspector.png)

---

## Multi-Agent Architecture

1. **`ReflexRouter`** (`agents/reflex_router.mjs`) — Instant Tier -1 matcher for deterministic patterns and learned macros.
2. **`OperatorAgent`** (`agents/operator_agent.mjs`) — Pinned KV-cache Micro-DSL planner with SSE mid-stream execution.
3. **`VerifierAgent`** (`agents/verifier_agent.mjs`) — Tracks UI/pixel deltas and escalates perception (`UIA → WinRT OCR → ROI SoM Vision`) only on zero-delta streaks or unlabeled windows.
4. **`SafetySentinel`** (`agents/safety_sentinel.mjs`) — Synchronous pre-execution guard blocking destructive shell strings, system utilities, and high-impact UI labels (`config/safety_policy.json`).
5. **`SkillDistiller`** (`agents/skill_distiller.mjs`) — Automatically compiles successful multi-step runs into reusable zero-token macros.

---

## CLI & MCP Usage

```powershell
# Tier -1 zero-token reflex execution
node .\cli\maxvel.mjs --task "Open Notepad and type Hello Maximum Velocity"

# Overlay-only dry run (highlights targets without moving mouse or typing)
node .\cli\maxvel.mjs --task "Inspect the active window" --mode fast --dry-run

# Voice command mode (uses Windows Speech Recognition)
node .\cli\maxvel.mjs --voice
```

Add to your `mcp.json` (LM Studio / Claude Desktop / Cursor):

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
- **Emergency STOP Button (`POST /stop`):** Immediately disarms, clears overlays, and aborts active loops.
- **SafetySentinel (`config/safety_policy.json`):** Blocks destructive commands (`rm -rf`, `format`, `reg delete`, etc.) unless `--allow-high-risk` is explicitly passed.

---

## Documentation & License

- [Visual Beginner's Guide (`docs/HOW_TO_USE.md`)](docs/HOW_TO_USE.md)
- [Real Hardware Benchmarks (`BENCHMARKS.md`)](BENCHMARKS.md)
- [Security Policy (`SECURITY.md`)](SECURITY.md)
- [Contributing (`CONTRIBUTING.md`)](CONTRIBUTING.md)
- MIT License — see [LICENSE](LICENSE).
