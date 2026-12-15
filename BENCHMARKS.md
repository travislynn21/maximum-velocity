# Maximum Velocity Benchmarks

All numbers below were measured directly on live Windows 11 hardware (**12th Gen Intel Core i7-1255U, 10 cores / 12 threads, Intel Iris Xe Graphics, 15.68 GB RAM**, `1920×1080` display) running **LM Studio (`llama.cpp-win-x86_64-avx2`, CPU)** with **`huihui-qwen3.5-4b-abliterated` (`Q4_K_M`, 2.52 GiB, `-c 4096`)**.

---

## 1. v3.0 End-to-End Suite (`node ./tests/run_e2e_suite.mjs`) — 12/12 Passed

| # | Test | Measured Result |
| :---: | :--- | :--- |
| **1** | **Daemon Footprint** | **65.67 MB** working set (`MaxVelocityDaemon.exe`, `1920×1080`) |
| **2** | **Real Notepad UIA + Read-Back** | **42 UIA elements** in **77 ms**, `read_back_ok: true` |
| **3** | **Tier 1 WinRT OCR (Warm)** | **77 ms**, `18` lines, **0 GPU VRAM** |
| **4** | **Tier 2 Adaptive ROI SoM Capture** | **30 ms**, `768×425` JPEG, **27,131 bytes** (`~26.5 KB`) |
| **5** | **SafetySentinel Deterministic Blocks** | `3/3` blocked (`rm -rf /`, `format C:`, `reg delete HKLM\Software`) |
| **6** | **Direct UIA `find_and_click` + `wait_for`** | `smart_click(26)[uia_invoke]` (coordinate-free!), `wait_ms: 1590` |
| **7** | **Live On-Device Privacy Blackout** | `redacted: true`, `elements_exposed: 0` |
| **8** | **Live Clipboard Round-Trip** | `ok: true`, instant `get`/`set` |
| **9** | **Tier -1 Reflex + SkillDistiller** | **8 agents**, **2,210 ms** end-to-end, **0 LLM tokens** |
| **10** | **MCP v3 Server** | `12` tools, `4` resources, `2` prompts verified via JSON-RPC |
| **11** | **1-Click MCP Auto-Installer** | `2` clients installed cleanly with automatic `.bak` backup |
| **12** | **Web Command Center v3** | HTTP `200`, `8` agents, `11` default privacy blackout rules |

---

## 2. v1 JSON Schema vs. v2/v3 Streaming Micro-DSL (LM Studio Live Dry-Run)

| Metric | v1 (Strict 10-Field JSON Schema) | v2/v3 (Streaming Micro-DSL, Initial) | v2/v3 (Optimized `maxElements=45`, `maxTokens=64`) |
| :--- | :--- | :--- | :--- |
| **Model** | `huihui-qwen3.5-4b-abliterated` (`2.52 GiB`) | `huihui-qwen3.5-4b-abliterated` (`2.52 GiB`) | `huihui-qwen3.5-4b-abliterated` (`2.52 GiB`) |
| **Output Completion Tokens** | `142` tokens | `21` tokens (**6.8× smaller**) | `35` tokens (emitted **2 actions + overlay**) |
| **LLM Step Latency (Cold Prefill)** | `17,198 ms` | `8,647 ms` (**2.0× faster**) | `10,654 ms` (`ttft: 7,003 ms`) |
| **Vision Bytes Sent** | `0` bytes | `0` bytes | `0` bytes |
| **Actions Planned** | `1` | `0` (inspection) | `2` |
