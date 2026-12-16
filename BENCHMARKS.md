# Maximum Velocity Benchmarks

All numbers below were measured directly on live Windows 11 hardware (**12th Gen Intel Core i7-1255U, 10 cores / 12 threads, Intel Iris Xe Graphics, 15.68 GB RAM**, `1920×1080` display) running **LM Studio (`llama.cpp-win-x86_64-avx2`, CPU)** with **`huihui-qwen3.5-4b-abliterated` (`Q4_K_M`, 2.52 GiB, `-c 4096`)**.

---

## 1. v4.0 End-to-End Suite (`node ./tests/run_e2e_suite.mjs`) — 16/16 Passed

| # | Test | Measured Result |
| :---: | :--- | :--- |
| **1** | **Daemon Footprint** | **71.42 MB** working set (`MaxVelocityDaemon.exe`, `1920×1080`) |
| **2** | **Real Notepad UIA + Read-Back** | **42 UIA elements** in **96 ms**, `read_back_ok: true` |
| **3** | **Tier 1 WinRT OCR (Warm)** | **49 ms**, `19` lines, **0 GPU VRAM** |
| **4** | **Tier 2 Adaptive ROI SoM Capture** | **29 ms**, `768×425` JPEG, **27,249 bytes** (`~26.6 KB`) |
| **5** | **SafetySentinel Deterministic Blocks** | `3/3` blocked (`rm -rf /`, `format C:`, `reg delete HKLM\Software`) |
| **6** | **Direct UIA `find_and_click` + `wait_for`** | `smart_click(26)[uia_invoke]` (coordinate-free!), `wait_ms: 1706` |
| **7** | **Live On-Device Privacy Blackout** | `redacted: true`, `elements_exposed: 0` |
| **8** | **Live Clipboard Round-Trip** | `ok: true`, instant `get`/`set` (`25` chars) |
| **9** | **Tier -1 Reflex + SkillDistiller** | **9 agents**, **1,759 ms** end-to-end (event-driven `wait_for`), **0 LLM tokens** |
| **10** | **MCP v3.1 Server** | `13` tools, `4` resources, `2` prompts verified via JSON-RPC |
| **11** | **1-Click MCP Auto-Installer** | `2` clients installed cleanly with automatic `.bak` backup |
| **12** | **Web Command Center v4.0** | HTTP `200`, `9` agents, `11` default privacy blackout rules |
| **13** | **Neural `Whisper.net` STT + `NAudio` Mic** | `ggml-base.en-q5_1.bin`, `1` mic, `2` TTS voices, live neural transcription `"open calculator"` (`2,677 ms` cold) |
| **14** | **`VoicePilotAgent` Speech-to-Action & Chaining** | Notepad `2,274 ms`, chain `"open notepad then snap left"` **`809 ms`**, voice `click Edit` **`113 ms`**, `read screen` **`41 ms`**, `stop_barge_in: true`, **0 LLM tokens** |
| **15** | **Dynamic Installed App Indexer** | **`137`** installed Windows/Start Menu apps indexed, `launch_any` `score: 100` |
| **16** | **Fuzzy UIA/OCR + `type_into` Injection** | `source: uia`, `score: 100`, `read_back_ok: true` |

---

## 2. v1 JSON Schema vs. v2/v3 Streaming Micro-DSL (LM Studio Live Dry-Run)

| Metric | v1 (Strict 10-Field JSON Schema) | v2/v3 (Streaming Micro-DSL, Initial) | v2/v3 (Optimized `maxElements=45`, `maxTokens=64`) |
| :--- | :--- | :--- | :--- |
| **Model** | `huihui-qwen3.5-4b-abliterated` (`2.52 GiB`) | `huihui-qwen3.5-4b-abliterated` (`2.52 GiB`) | `huihui-qwen3.5-4b-abliterated` (`2.52 GiB`) |
| **Output Completion Tokens** | `142` tokens | `21` tokens (**6.8× smaller**) | `35` tokens (emitted **2 actions + overlay**) |
| **LLM Step Latency (Cold Prefill)** | `17,198 ms` | `8,647 ms` (**2.0× faster**) | `10,654 ms` (`ttft: 7,003 ms`) |
| **Vision Bytes Sent** | `0` bytes | `0` bytes | `0` bytes |
| **Actions Planned** | `1` | `0` (inspection) | `2` |
