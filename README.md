# Maximum Velocity v4.0 — Neural Whisper Voice Pilot

**Ultra-low-compute, 9-agent Neural Whisper speech & local AI universal Windows operator + 13-tool MCP server.**

Inspired by OpenAI's real-time desktop interface (*Skydive*), **Maximum Velocity** delivers **faster, safer, more accurate** Windows desktop control for **100% free local AI** (**LM Studio, Ollama, llama.cpp**) and **any MCP client** (**Claude Desktop, Cursor, Windsurf, LM Studio**).

> **New to local AI or terminal tools?** Read the **[Visual Beginner's Guide ("Maximum Velocity for Dummies")](docs/HOW_TO_USE.md)** with step-by-step screenshots!

![Maximum Velocity Command Center](docs/images/01-command-center-annotated.png)

---

## Why Maximum Velocity v3 Beats Cloud-Only Computer Use

| Capability | OpenAI Skydive | Maximum Velocity v3.0 |
| :--- | :--- | :--- |
| **Platform & Cost** | macOS only, paid Pro/Business tier | **Windows 10/11 + Universal MCP, 100% Free (MIT)** |
| **Live Voice Pilot** | Cloud transcription | **Neural `Whisper.net` (`base.en-q5_1`) + `NAudio` VAD + Floating Desktop Mic Bar + TTS** |
| **Universal App Control** | Manual app clicking | **Auto-indexes 130+ Start Menu/Windows apps (`launch_any`) + Fuzzy UIA & WinRT OCR Click/Type** |
| **On-Device Privacy Blackout** | Missing (streams whole desktop) | **Pixel + UIA Blackout Shield** masks `1Password`, `Bank`, `MetaMask`, `.env` before OCR/Vision |
| **Clicking Accuracy** | Visual pixel guessing | **Direct UIA `InvokePattern` + `ValuePattern`** (`smart_click` / `set_value`) + Win32 fallback |
| **Slow-App Reliability** | Synchronous video stream lag | **Event-driven `maxvel_wait_for` + programmatic clipboard & window snapping** |
| **No-Code Workflow Teaching** | Re-prompt every time | **"Show Me Once" Click Recorder** turns live clicks into **0-token** macros |
| **Compute Footprint** | Datacenter GPU stream | **~65 MB daemon RAM; 0–400 text tokens/step** |

---

## 3-Click Quick Start (No Coding Required)

1. Install **Node.js 20+** and the **.NET Desktop SDK (8, 9, or 10)**.
2. Double-click **`SETUP.bat`** *(first time only — installs dependencies, downloads the ~57 MB quantized Whisper voice model, and compiles `MaxVelocityDaemon.exe` for your `.NET` version)*.
3. Double-click **`INSTALL_MCP.bat`** *(optional — 1-click installs all 13 MCP tools into LM Studio, Claude Desktop, Cursor, or Windsurf)*.
4. Double-click **`LAUNCH_MAXIMUM_VELOCITY.bat`** to open the desktop Command Center and click **Start Live Voice**!

---

## How It Saves 95%+ Compute Power

![4-Tier Compute Cascade](docs/images/05-how-it-works-diagram.png)

| Tier | Agent / Engine | What It Does | Compute Cost |
| :--- | :--- | :--- | :--- |
| **Tier -1** | `ReflexRouter` + `DemoRecorderAgent` | Matches built-ins, Show-Me-Once recordings, & distilled macros | **0 LLM tokens** |
| **Tier 0** | `MaxVelocityDaemon` (UIA + `InvokePattern`) | Direct OS control patterns + compact UI tree & `[UNCHANGED]` diffs | **~1–400 text tokens, 0 vision** |
| **Tier 1** | `WinRtOcrWorker` | Built-in `Windows.Media.Ocr` fallback for Electron, PDF, Canvas, or games | **0 GPU VRAM, 0 vision tokens** |
| **Tier 2** | `VerifierAgent` + ROI SoM | Adaptive `768px` active-window JPEG with Set-of-Mark `[id]` boxes (only when needed) | **~27–45 KB JPEG** |

---

## See It In Action

### 1-Click MCP Installer & 12 Hybrid Tools
![1-Click MCP Installer](docs/images/06-mcp-one-click-connect.png)

### On-Device Privacy Blackout Shield & Show-Me-Once Recorder
![Safety and Privacy](docs/images/04-safety-and-macros.png)

### Screen Inspector (Set-of-Mark + Token Savings Meter)
![Screen Inspector](docs/images/03-perception-inspector.png)

---

## The 9 Specialized Agents

1. **`ReflexRouter`** (`agents/reflex_router.mjs`) — Tier -1 instant 0-token matcher for deterministic reflexes, 40+ voice shortcuts, multi-step chaining, & learned workflows.
2. **`PrivacyGuardian`** (`agents/privacy_guardian.mjs`) — Syncs on-device window blackout masks & scrubs secrets (`sk-`, `ghp_`, private keys) before LLM calls.
3. **`SafetySentinel`** (`agents/safety_sentinel.mjs`) — Synchronous pre-execution guard blocking destructive commands, utilities, and high-impact buttons.
4. **`OperatorAgent`** (`agents/operator_agent.mjs`) — Pinned KV-cache streaming Micro-DSL planner (`ACT invoke`, `ACT set`, `ACT waitfor`, `ACT clip`, etc.).
5. **`ProgrammaticAgent`** (`agents/programmatic_agent.mjs`) — Fast-path `find_and_click`, `wait_for`, clipboard, and window management.
6. **`VerifierAgent`** (`agents/verifier_agent.mjs`) — Tracks UI/pixel deltas and escalates perception (`UIA → WinRT OCR → ROI SoM Vision`) only when needed.
7. **`SkillDistiller`** (`agents/skill_distiller.mjs`) — Automatically compiles successful multi-step runs into reusable zero-token macros.
8. **`DemoRecorderAgent`** (`agents/demo_recorder_agent.mjs`) — "Show Me Once" click recorder (skips blackout windows & passwords).
9. **`VoicePilotAgent`** (`agents/voice_pilot_agent.mjs`) — Always-live / wake-word / push-to-talk **Neural Whisper + NAudio VAD** speech-to-action, floating desktop voice bar with 12-bar mic meter, echo-guarded TTS replies, screen Q&A (auto-boots LM Studio), & instant stop barge-in.

---

## Live Voice Pilot Cheat Sheet (0 AI Tokens)

Click **Start Live Voice** in the Command Center (or the **MIC** button on the floating desktop pill) and speak naturally:

- **Open Any App on Your PC:** `"open calculator"`, `"open spotify"`, `"open discord"`, `"open downloads"`, `"open wifi settings"` *(auto-indexed Start Menu + Windows settings)*
- **Browse & Search:** `"google weather today"`, `"search youtube for lofi beats"`, `"go to github"`, `"new tab"`, `"close tab"`, `"go back"`, `"bookmark this"`
- **Click & Type Anywhere (UIA + WinRT OCR Fallback):** `"click Edit"`, `"double click Recycle Bin"`, `"right click File"`, `"hover Save"`, `"type hello in search"`
- **Window Control:** `"snap left"`, `"snap right"`, `"maximize"`, `"minimize notepad"`, `"close calculator"`, `"split screen"`, `"show desktop"`
- **Editing, Media & Readback:** `"copy"`, `"paste"`, `"undo"`, `"scroll down"`, `"zoom in"`, `"volume up"`, `"mute"`, `"play pause"`, `"read screen"`, `"read clipboard"`
- **Ask Your Screen (Auto-Boots LM Studio):** `"summarize this page"`, `"explain this"`, `"what does this say"`
- **Multi-Step Chaining:** `"open notepad then snap left"`, `"copy then paste"`, `"open notepad and type hello"`
- **Instant Stop:** Say **`"stop"`**, **`"abort"`**, or **`"cancel"`** at any moment (or click **STOP** on the floating desktop pill) to freeze immediately.

---

## Universal 13-Tool MCP Server (`v3.1.0`)

Install into **LM Studio, Claude Desktop, Cursor, or Windsurf** via `INSTALL_MCP.bat`, `node ./cli/install_mcp.mjs`, or the **Connect MCP** GUI tab:

- **13 Tools:** `maxvel_perceive`, `maxvel_find_and_click`, `maxvel_act_batch`, `maxvel_wait_for`, `maxvel_read_screen`, `maxvel_clipboard`, `maxvel_windows`, `maxvel_annotate`, `maxvel_run_task`, `maxvel_macros`, `maxvel_privacy_zones`, `maxvel_stop`, `maxvel_voice`
- **4 Resources:** `maxvel://screen/active`, `maxvel://macros`, `maxvel://privacy`, `maxvel://agents`
- **2 Prompts:** `automate-desktop-task`, `coach-me-on-active-app`

---

## CLI Usage

```powershell
# Tier -1 zero-token reflex execution
node .\cli\maxvel.mjs --task "Open Notepad and type Hello Maximum Velocity"

# Overlay-only dry run (highlights targets without moving mouse or typing)
node .\cli\maxvel.mjs --task "Inspect the active window" --mode fast --dry-run

# Voice command mode (uses Windows Speech Recognition)
node .\cli\maxvel.mjs --voice

# 1-click MCP installer CLI
node .\cli\install_mcp.mjs --client all
```

---

## Documentation & License

- [Visual Beginner's Guide (`docs/HOW_TO_USE.md`)](docs/HOW_TO_USE.md)
- [Real Hardware Benchmarks (`BENCHMARKS.md`)](BENCHMARKS.md)
- [Security Policy (`SECURITY.md`)](SECURITY.md)
- [Contributing (`CONTRIBUTING.md`)](CONTRIBUTING.md)
- MIT License — see [LICENSE](LICENSE).
