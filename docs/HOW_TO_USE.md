# Maximum Velocity for Dummies — Complete Visual Guide

Welcome! If you want an AI assistant that can actually **see your Windows screen, click buttons, and type for you** — **for free, 100% locally on your own computer, without melting your CPU/GPU** — you are in the right place.

No cloud subscriptions. No API keys. No complicated terminal commands required once you finish the 2-click setup.

---

## Part 1: What You Need First (All 100% Free)

Install these three free programs on your Windows 10 or Windows 11 PC:

1. **Node.js (v20 or newer):** [nodejs.org](https://nodejs.org/) *(pick the LTS green button, click Next → Next → Finish)*
2. **.NET Desktop SDK (8, 9, or 10):** [dotnet.microsoft.com/download](https://dotnet.microsoft.com/download) *(needed once to build the tiny 63 MB Windows helper)*
3. **A Local AI App (pick ONE):**
   - **LM Studio** *(easiest!)*: [lmstudio.ai](https://lmstudio.ai/) — Download any small model like `Qwen3.5-4B` or `Gemma-4-E4B` inside the app.
   - *Or* **Ollama**: [ollama.com](https://ollama.com/)

> **Tip:** Built-in Reflex commands (like *"Open Notepad and type Hello"*) work even with LM Studio turned **off**, using **0 AI tokens**!

---

## Part 2: 2-Click Setup & Launch

1. Download or clone this repository (`Code → Download ZIP` and unzip it, or `git clone https://github.com/travislynn21/maximum-velocity.git`).
2. **First time only:** Double-click **`SETUP.bat`** inside the folder.
   - It installs the Node dependencies and automatically detects your `.NET` version to build `bin\MaxVelocityDaemon.exe`.
   - Wait until it says `Setup complete!` and press any key.
3. **Every time you want to use it:** Double-click **`LAUNCH_MAXIMUM_VELOCITY.bat`**.
   - It silently starts the Windows helper in the background and pops open the **Maximum Velocity Command Center** in its own clean desktop window!

---

## Part 3: Tour of the Command Center

Here is what the main window looks like while running live with LM Studio (`maxvel-reflex`):

![Maximum Velocity Command Center Annotated](images/01-command-center-annotated.png)

1. **Live Status & Big Red STOP Button:**
   - Green `Daemon: 1920x1080` means Maximum Velocity can see your screen.
   - Green `Local AI: 1 online` means LM Studio / Ollama is connected. *(If offline, a **Start LM Studio** button appears right next to it!)*
   - Hit **STOP (ESC x2)** anytime — or tap `Esc` twice on your keyboard — to freeze everything immediately.
2. **Command Box + Voice + Execute:**
   - Type any plain-English goal (e.g., *"Open Notepad and type my grocery list"*) and press **Enter** or click **Execute**.
   - Or click **Voice** and speak your command out loud.
3. **1-Click "TRY ME" Safe Demos:**
   - Click **Notepad Demo (0 Tokens)**, **Open Calculator**, **Test Neon Overlay**, or **Test Safety Blocker** to see Maximum Velocity in action with zero guesswork.
4. **Local AI Server, Model & Safe Dry-Run:**
   - Pick your running server (`lmstudio`, `ollama`, `llamacpp`) and model.
   - Check **Safe Dry-Run (Overlay Only)** if you want the AI to *show* you where to click with glowing boxes without touching your mouse or keyboard.
5. **Live Stats & Activity Feed:**
   - Watch **Daemon RAM**, **Active Tier**, **Tokens Used**, **Total Time**, and every step the 5 agents take in real time.
6. **Active Window Preview & Zero-Token Macros:**
   - Click **Refresh Preview** to see the exact numbered `[1] [2] [3]` boxes the AI sees on your active window.
   - Click any saved macro below to fill it into the command box instantly.

---

## Part 4: Your First Live Demo (Watch It Work!)

Click **Notepad Demo (0 Tokens)** in the **TRY ME** row.

Maximum Velocity launches Windows Notepad, opens a clean tab, types the message using hardware-paced input, and flashes a neon click-through status banner at the top of your screen:

![Maximum Velocity Live Notepad Demo](images/02-live-notepad-demo.png)

Notice two things:
- It took **`~2.3 seconds`** total.
- It used **`0 LLM tokens`** because **Tier -1 Reflex** handled it locally without even waking up the AI model!

---

## Part 5: How It Sees Without Melting Your PC

Most AI computer-use tools take giant full-screen pictures on every click and burn thousands of tokens per step. **Maximum Velocity** uses a smart **4-Tier Cascade** so a normal laptop can run it smoothly:

![How Maximum Velocity 4-Tier Cascade Works](images/05-how-it-works-diagram.png)

Want to see exactly what your AI sees? Click the **Screen Inspector** tab and hit **Scan Active Window**:

![Maximum Velocity Screen Inspector](images/03-perception-inspector.png)

- On the left, every button, tab, and text box gets a numbered **Set-of-Mark** badge (`[1]`, `[2]`, `[3]`...).
- On the right, your local AI reads that compact text list (~`369–476` tokens instead of `3,500+` image tokens — **86%+ less compute**!).
- If an app hides its buttons (like a game or canvas app), **Tier 1 WinRT OCR** reads the screen text using Windows' built-in OCR engine (`0 MB` GPU VRAM).

---

## Part 6: Staying 100% Safe & Creating Zero-Token Macros

Click the **Safety & Macros** tab anytime to test built-in guardrails or add your own shortcuts:

![Maximum Velocity Safety and Macros](images/04-safety-and-macros.png)

### Three Built-In Kill Switches (Always Active)
1. **Wiggle Your Mouse:** Move your physical mouse more than `45 pixels` while an automation is running and Maximum Velocity immediately pauses.
2. **Tap `Esc` Twice:** Pressing `Esc` twice within `500 ms` disarms the agent anywhere in Windows.
3. **SafetySentinel Pre-Check:** Click **Run Live SafetySentinel Test (`rm -rf /`)** to watch it block destructive commands (`{ "blocked": true }`) before a single keystroke fires.

### Adding Your Own Instant Zero-Token Macros
1. Under **Zero-Token Reflex & Learned Macros**, type a trigger phrase (for example: `open paint`).
2. Type the Windows app or file to launch (for example: `mspaint.exe`).
3. Click **Add Macro**. Next time you type or say `open paint`, it runs instantly with **0 AI tokens**!

---

## Part 7: Troubleshooting FAQ

| Problem | Quick Fix |
| :--- | :--- |
| **`Local AI: offline (Reflex ready)`** | Click **Start LM Studio** in the top bar, or open LM Studio → Developer tab → Start Server (`port 1234`) with a 3B–9B model loaded. |
| **`SETUP.bat` says `.NET SDK missing`** | Install the free **.NET Desktop SDK** from `dotnet.microsoft.com/download`, then double-click `SETUP.bat` again. |
| **Agent clicked the wrong spot on a custom app** | Switch the Mode dropdown to **Vision (Set-of-Mark Picture)** and load a vision-capable model like `Gemma-4-E4B` or `Qwen3.5-9B`. |
| **How do I connect it to LM Studio's MCP tools?** | Point your `mcp.json` to `node C:\path\to\maximum-velocity\mcp\server.mjs` (see [README.md](../README.md)). |
