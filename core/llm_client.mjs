import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { REPO_ROOT } from "./daemon_client.mjs";

const DEFAULT_PROVIDERS = [
  { name: "lmstudio", baseUrl: "http://127.0.0.1:1234/v1" },
  { name: "ollama", baseUrl: "http://127.0.0.1:11434/v1" },
  { name: "llamacpp", baseUrl: "http://127.0.0.1:8080/v1" }
];

let bootPromise = null;

export async function autoStartLmStudio(onStatus = () => {}) {
  if (bootPromise) return bootPromise;
  const lmsExe = path.join(os.homedir(), ".lmstudio", "bin", "lms.exe");
  if (!fs.existsSync(lmsExe)) return false;

  bootPromise = (async () => {
    try {
      onStatus("Auto-starting LM Studio local server...");
      const script = path.join(REPO_ROOT, "scripts", "launch_lmstudio.ps1");
      const child = spawn(
        "powershell.exe",
        ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, "-Profile", "auto"],
        { detached: true, stdio: "ignore", windowsHide: true }
      );
      child.unref();

      const deadline = Date.now() + 35000;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 1000));
        const found = await probeProvider("http://127.0.0.1:1234/v1");
        if (found && found.models.length > 0) return true;
      }
      return false;
    } finally {
      bootPromise = null;
    }
  })();
  return bootPromise;
}

export function isVisionModel(modelId) {
  const s = (modelId || "").toLowerCase();
  return s.includes("gemma-4") || s.includes("qwen3.5-9b") || s.includes("vl") || s.includes("vision") || s.includes("llava") || s.includes("minicpm-v");
}

export async function probeProvider(baseUrl) {
  const clean = baseUrl.replace(/\/+$/, "");
  try {
    const res = await fetch(`${clean}/models`, { signal: AbortSignal.timeout(2000) });
    if (!res.ok) return null;
    const data = await res.json();
    const models = (data.data || []).map((m) => m.id).filter(Boolean);
    return { baseUrl: clean, models };
  } catch {
    return null;
  }
}

export async function discoverLlm({ apiBase = "", model = "", mode = "balanced", autoBoot = true, onStatus = () => {} } = {}) {
  const candidates = apiBase
    ? [{ name: "custom", baseUrl: apiBase.replace(/\/+$/, "") }]
    : DEFAULT_PROVIDERS;

  const scan = async () => {
    const reachable = [];
    for (const cand of candidates) {
      const found = await probeProvider(cand.baseUrl);
      if (found && found.models.length > 0) reachable.push({ name: cand.name, ...found });
    }
    return reachable;
  };

  let reachable = await scan();
  if (reachable.length === 0 && !apiBase && autoBoot) {
    const booted = await autoStartLmStudio(onStatus);
    if (booted) reachable = await scan();
  }
  if (reachable.length === 0) {
    throw new Error("No local OpenAI-compatible LLM server found on :1234 (LM Studio), :11434 (Ollama), or :8080 (llama.cpp).");
  }

  if (model) {
    for (const r of reachable) {
      if (r.models.includes(model)) {
        return { provider: r.name, baseUrl: r.baseUrl, model, models: r.models, visionCapable: isVisionModel(model) };
      }
      const partial = r.models.find((m) => m.toLowerCase().includes(model.toLowerCase()));
      if (partial) {
        return { provider: r.name, baseUrl: r.baseUrl, model: partial, models: r.models, visionCapable: isVisionModel(partial) };
      }
    }
  }

  const first = reachable[0];
  let picked = mode === "vision" ? (first.models.find(isVisionModel) || "") : "";
  if (!picked) {
    picked =
      first.models.find((m) => /maxvel-reflex|1\.5b|2b|3b|4b/i.test(m) && !/embed/i.test(m)) ||
      first.models.find((m) => !/embed/i.test(m)) ||
      first.models[0];
  }
  return {
    provider: first.name,
    baseUrl: first.baseUrl,
    model: picked,
    models: first.models,
    visionCapable: isVisionModel(picked)
  };
}

/**
 * Streams chat completions via SSE and fires onLine(line) immediately as each newline-delimited DSL line finishes.
 */
export async function streamChatLines({
  baseUrl,
  model,
  messages,
  temperature = 0.1,
  maxTokens = 110,
  stop = ["\nDONE", "\n\n"],
  onLine = async () => {},
  timeoutMs = 45000
}) {
  const startedAt = Date.now();
  let ttftMs = null;
  let promptTokens = 0;
  let completionTokens = 0;

  const payload = {
    model,
    messages,
    temperature,
    max_tokens: maxTokens,
    stream: true,
    stream_options: { include_usage: true },
    stop
  };

  let res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs)
  });

  if (res.status === 400) {
    delete payload.stream_options;
    res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs)
    });
  }

  if (!res.ok || !res.body) {
    const errText = await res.text().catch(() => "");
    throw new Error(`LLM HTTP ${res.status}: ${errText}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let sseBuf = "";
  let lineBuf = "";
  let fullText = "";
  let inThink = false;

  const flushLine = async (rawLine) => {
    const clean = rawLine.replace(/\r/g, "").trim();
    if (!clean) return;
    await onLine(clean);
  };

  const flushCompleteLines = async () => {
    let nl;
    while ((nl = lineBuf.indexOf("\n")) >= 0) {
      const complete = lineBuf.slice(0, nl);
      lineBuf = lineBuf.slice(nl + 1);
      await flushLine(complete);
    }
  };

  const processSseFrame = async (sseLine) => {
    if (!sseLine.startsWith("data:")) return;
    const dataStr = sseLine.slice(5).trim();
    if (dataStr === "[DONE]") return;
    let parsed;
    try { parsed = JSON.parse(dataStr); } catch { return; }
    if (parsed.usage) {
      promptTokens = parsed.usage.prompt_tokens || promptTokens;
      completionTokens = parsed.usage.completion_tokens || completionTokens;
    }
    const delta = parsed.choices?.[0]?.delta?.content ?? parsed.choices?.[0]?.message?.content ?? "";
    if (!delta) return;
    if (ttftMs === null) ttftMs = Date.now() - startedAt;

    fullText += delta;
    lineBuf += delta;

    while (true) {
      if (!inThink) {
        const startIdx = lineBuf.indexOf("<think>");
        if (startIdx >= 0) {
          const before = lineBuf.slice(0, startIdx);
          lineBuf = lineBuf.slice(startIdx + 7);
          inThink = true;
          for (const part of before.split("\n")) {
            if (part.trim()) await flushLine(part);
          }
          continue;
        }
        await flushCompleteLines();
        break;
      } else {
        const endIdx = lineBuf.indexOf("</think>");
        if (endIdx >= 0) {
          lineBuf = lineBuf.slice(endIdx + 8);
          inThink = false;
          continue;
        }
        break;
      }
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    sseBuf += done ? decoder.decode() : decoder.decode(value, { stream: true });

    let idx;
    while ((idx = sseBuf.indexOf("\n")) >= 0) {
      const sseLine = sseBuf.slice(0, idx).trim();
      sseBuf = sseBuf.slice(idx + 1);
      await processSseFrame(sseLine);
    }
    if (done) break;
  }

  if (sseBuf.trim()) await processSseFrame(sseBuf.trim());
  if (lineBuf.trim() && !inThink) {
    await flushLine(lineBuf);
  }

  return {
    text: fullText.replace(/<think>[\s\S]*?<\/think>/gi, "").trim(),
    ttftMs: ttftMs ?? Date.now() - startedAt,
    llmMs: Date.now() - startedAt,
    promptTokens: promptTokens || Math.ceil(JSON.stringify(messages).length / 4),
    completionTokens: completionTokens || Math.max(1, Math.ceil(fullText.length / 4))
  };
}

export async function quickChatCompletion({ baseUrl, model, systemPrompt, userPrompt, maxTokens = 160, timeoutMs = 25000 }) {
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt }
      ],
      temperature: 0.2,
      max_tokens: maxTokens,
      stream: false
    }),
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!res.ok) {
    const t = await res.text().catch(() => "");
    throw new Error(`LLM HTTP ${res.status}: ${t}`);
  }
  const data = await res.json();
  const raw = data.choices?.[0]?.message?.content || "";
  const clean = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  return {
    text: clean,
    promptTokens: data.usage?.prompt_tokens || 0,
    completionTokens: data.usage?.completion_tokens || 0
  };
}
