# Maximum Velocity v4.0 — Complete Visual Guide

Welcome! **Maximum Velocity** turns any local AI (**LM Studio, Ollama, Claude Desktop, Cursor, or Windsurf**) — **and your own live voice** — into a super-fast Windows desktop assistant that can **hear you speak, see your screen, click buttons directly by name, type text, manage windows, and protect your private apps on-device** — **for free, 100% locally, using 95%+ less compute than screenshot loops**.

---

## Part 1: Why Maximum Velocity v3 Beats OpenAI Skydive

| Feature | OpenAI Skydive | Maximum Velocity v3 |
| :--- | :--- | :--- |
| **Operating System** | macOS only at launch (ChatGPT app) | **Windows 10/11 + Universal MCP Server** |
| **Cost & Usage Caps** | Paid ChatGPT Pro / Business Premium | **100% Free & Open Source (MIT), 0 API bills** |
| **Privacy Blackout Shield** | None — streams full desktop | **On-device pixel + UIA blackout masks (`1Password`, `Bank`, `.env`, etc.)** |
| **Clicking Accuracy** | Raw vision coordinates | **Direct OS `InvokePattern` + `ValuePattern` (zero coordinate drift)** |
| **Slow-App Handling** | Synchronous video stream lag | **Event-driven `wait_for` + programmatic clipboard & window control** |
| **Teach Custom Workflows** | Prompting each time | **"Show Me Once" Click Recorder → 0-token replay forever** |
| **Live Speech Control** | Cloud audio upload | **Neural `Whisper.net` (`base.en-q5_1`) + `NAudio` VAD + Floating Desktop Mic Bar + TTS** |
| **Works Offline / Low-End PC** | Cloud cluster required | **Runs on 16 GB RAM CPU/iGPU laptop (~71 MB daemon RAM)** |

---

## Part 2: What You Need First (All 100% Free)

1. **Node.js (v20 or newer):** [nodejs.org](https://nodejs.org/)
2. **.NET Desktop SDK (8, 9, or 10):** [dotnet.microsoft.com/download](https://dotnet.microsoft.com/download)
3. **Any Local AI or MCP Client:**
   - **LM Studio** ([lmstudio.ai](https://lmstudio.ai/)) — Download a fast small model like `Qwen3.5-4B` or `Gemma-4-E4B`
   - *Or* **Ollama**, **Claude Desktop**, **Cursor**, or **Windsurf**

---

## Part 3: 3-Click Setup, Connect MCP & Launch

1. Download or clone this repository (`git clone https://github.com/travislynn21/maximum-velocity.git`).
2. **First time only:** Double-click **`SETUP.bat`** (installs dependencies and compiles `MaxVelocityDaemon.exe` for your `.NET` version).
3. **Connect your AI apps (1 click):** Double-click **`INSTALL_MCP.bat`** (or use the **Connect MCP** tab inside the app) to automatically register all **13 MCP tools** into LM Studio, Claude Desktop, Cursor, or Windsurf.
4. **Launch the app anytime:** Double-click **`LAUNCH_MAXIMUM_VELOCITY.bat`**, then click **Start Live Voice** in the top bar!

---

## Part 4: Tour of the v3 Command Center

![Maximum Velocity v3 Command Center](images/01-command-center-annotated.png)

1. **Live Voice Floating Pill, Status & Big Red STOP Button:** Click **Start Live Voice** to launch the floating always-on-top desktop mic bar (`Hands-Free`, `Wake Word ("Velocity ...")`, or `Push-to-Talk: Ctrl+Shift+Space / Right Alt`) with a real-time 12-bar audio level meter powered by local `Whisper.net`. Say `"stop"`, click **STOP** on the floating bar, or tap `Esc` twice anytime to freeze execution immediately.
2. **Command Box + Browser Mic + Live Voice Pilot Card:** Type any goal or speak directly into your PC microphone; watch the live HUD subtitle bar show what was heard and spoken back!
3. **1-Click Safe Demos & Show Me Once Recorder:** Test **Notepad Demo (0 Tokens)**, **Open Calculator**, **Test Neon Overlay**, **Test Safety Blocker**, or click **Show Me Once (Record)** to teach a workflow just by doing it once!
4. **Local AI Server, Model & Safe Dry-Run:** Switch between LM Studio, Ollama, or llama.cpp, or check **Safe Dry-Run** to preview neon target boxes without moving your mouse.
5. **Live Stats, Activity Feed & 9-Agent Roster:** Watch all 9 specialized agents (`ReflexRouter`, `PrivacyGuardian`, `SafetySentinel`, `OperatorAgent`, `ProgrammaticAgent`, `VerifierAgent`, `SkillDistiller`, `DemoRecorderAgent`, `VoicePilotAgent`) work in real time.
6. **Active Window Preview & Zero-Token Macros:** Click **Refresh Preview** to see numbered `[1] [2] [3]` boxes on your active window, or click a saved macro to run it.

---

## Part 5: Watch a Live 0-Token Demo

Click **Notepad Demo (0 Tokens)**. Tier -1 Reflex launches Notepad, opens a fresh tab, types the message, and shows a neon click-through status banner — using **0 AI tokens**:

![Maximum Velocity Live Notepad Demo](images/02-live-notepad-demo.png)

---

## Part 6: How It Sees Without Melting Your PC

![How Maximum Velocity 4-Tier Cascade Works](images/05-how-it-works-diagram.png)

Click **Screen Inspector → Scan Active Window** to see what your AI actually reads (`~220–476` compact text tokens instead of `3,500+` image tokens):

![Maximum Velocity Screen Inspector](images/03-perception-inspector.png)

---

## Part 7: On-Device Privacy Blackout & "Show Me Once" Recorder

Open **Safety & Privacy** to protect sensitive apps and record custom zero-token shortcuts:

![Maximum Velocity Safety and Privacy](images/04-safety-and-macros.png)

- **On-Device Privacy Blackout Shield:** Add keywords like `1password`, `bank`, `metamask`, or `.env`. Matching windows are masked with opaque `PRIVACY BLACKOUT` blocks at **both the pixel layer and UI tree layer** before OCR, screenshots, or your AI ever sees them!
- **"Show Me Once" Click Recorder:** Click **Start Recording**, perform your clicks on Windows, type a name (like `open my workspace`), and click **Stop & Save Macro**. Replay it forever in **0 AI tokens**.

---

## Part 8: 1-Click MCP Connection (LM Studio, Claude, Cursor, Windsurf)

Open **Connect MCP** to register all **12 Maximum Velocity MCP Tools** into your installed AI apps in a single click (automatic `.bak` backup created):

![Maximum Velocity 1-Click MCP Connect](images/06-mcp-one-click-connect.png)

Once connected, just ask LM Studio or Claude things like:
- *"Click the Export button using `maxvel_find_and_click`"*
- *"Snap my browser to the left half of the screen with `maxvel_windows`"*
- *"Coach me on where to find settings using `maxvel_annotate`"*
