# SkyDive-Local Benchmarks

All numbers below were measured directly on live Windows 11 hardware (**12th Gen Intel Core i7-1255U, 10 cores / 12 threads, Intel Iris Xe Graphics, 15.68 GB RAM**, `1920×1080` display) running **LM Studio (`llama.cpp-win-x86_64-avx2`, CPU)** with **`huihui-qwen3.5-4b-abliterated` (`Q4_K_M`, 2.52 GiB, `-c 4096`)**.

---

## 1. End-to-End Test Suite (`node ./tests/run_e2e_suite.mjs`)

| Test | Measured Result |
| :--- | :--- |
| **Daemon Memory Footprint** | **62.54 MB** working set (`SkyDiveDaemon.exe`) |
| **Tier 0 UIA Perception (Notepad)** | **47 elements** extracted in **78–97 ms** (`read_back_ok: true`) |
| **Tier 0 Diff Perception (Static Screen)** | **31 ms**, `unchanged: true`, `[UNCHANGED]` (~1 token) |
| **Tier 1 WinRT OCR (`Windows.Media.Ocr`)** | **749–781 ms** cold (worker init) / **217 ms** warm, **88–91 lines**, **0 GPU VRAM** |
| **Tier 2 Adaptive ROI SoM Capture** | **50 ms**, `768×432` JPEG, **48,452 bytes** (`~47.3 KB`) |
| **Tier -1 Reflex (`Open Notepad and type ...`)** | **2,201 ms** end-to-end, **0 LLM tokens** |
| **SafetySentinel Deterministic Blocks** | `3/3` blocked (`rm -rf /`, `format C:`, `reg delete HKLM\Software`) |
| **MCP + Web UI Smoke Check** | `5` MCP tools exposed, HTTP `200` on `/` and `/api/health` |

---

## 2. v1 JSON Schema vs. v2 Streaming Micro-DSL (LM Studio Live Dry-Run)

| Metric | v1 (Strict 10-Field JSON Schema) | v2 (Streaming Micro-DSL, Initial) | v2 (Optimized `maxElements=45`, `maxTokens=64`) |
| :--- | :--- | :--- | :--- |
| **Model** | `huihui-qwen3.5-4b-abliterated` (`2.52 GiB`) | `huihui-qwen3.5-4b-abliterated` (`2.52 GiB`) | `huihui-qwen3.5-4b-abliterated` (`2.52 GiB`) |
| **Output Completion Tokens** | `142` tokens | `21` tokens (**6.8× smaller**) | `35` tokens (emitted **2 actions + overlay**) |
| **LLM Step Latency (Cold Prefill)** | `17,198 ms` | `8,647 ms` (**2.0× faster**) | `10,654 ms` (`ttft: 7,003 ms`) |
| **Vision Bytes Sent** | `0` bytes | `0` bytes | `0` bytes |
| **Actions Planned** | `1` | `0` (inspection) | `2` |
