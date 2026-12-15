# Security Policy

## Local-Only Execution
SkyDive-Local binds all local services (`SkyDiveDaemon` on `127.0.0.1:18765`, Web Command Center on `127.0.0.1:18766`) exclusively to `127.0.0.1` loopback. No screenshots, OCR text, or UI trees are transmitted outside your local network or configured local LLM endpoint.

## Built-In Protections
- **Double-Esc Kill Switch:** Pressing `Esc` twice within 500 ms halts execution and disarms the daemon.
- **Physical Mouse Override:** Moving the mouse >45 px while armed pauses execution immediately.
- **SafetySentinel (`config/safety_policy.json`):** Blocks destructive shell patterns, high-risk system tools, and irreversible UI action labels unless explicitly overridden with `--allow-high-risk`.

## Reporting Issues
Please open a GitHub Security Advisory or issue without posting private logs or screenshots containing sensitive data.
