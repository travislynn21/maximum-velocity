# Contributing to Maximum Velocity

We welcome contributions that keep **Maximum Velocity** fast, lightweight, and 100% local-first.

## Guidelines
1. **Zero Cloud Lock-In:** Never require paid API keys or telemetry.
2. **Low-Compute Discipline:** Prefer native OS APIs (UIA, WinRT OCR, Win32 `SendInput`) over heavy VLM calls whenever possible.
3. **Zero External Bloat:** Keep `MaxVelocityDaemon` dependency-free on `.NET` and minimize Node.js dependencies.
4. **Verify Before PR:** Run the full live suite and confirm all 7 tests pass:
   ```powershell
   node ./tests/run_e2e_suite.mjs
   ```
