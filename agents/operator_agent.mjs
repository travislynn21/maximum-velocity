import { streamChatLines } from "../core/llm_client.mjs";

// Static system prompt kept under ~200 tokens so local KV-cache hits 100% across turns.
export const OPERATOR_SYSTEM_PROMPT = `Maximum Velocity Windows operator. Output ONLY Micro-DSL lines:
SAY <brief status>
OVERLAY <id|x,y> <label> [cyan|lime|orange]
ACT invoke <id>
ACT set <id> <text>
ACT click <id|x,y> [left|right|double]
ACT type <text>
ACT hotkey <k1+k2>
ACT scroll <delta>
ACT focus <title>
ACT launch <app.exe>
ACT waitfor <text>
ACT clip <text>
ACT wait <ms>
VISION
DONE
Prefer invoke/set [id] or hotkeys. Emit 1-4 ACT lines then DONE. /no_think`;

export function parseDslLine(line) {
  const s = (line || "").trim();
  if (!s) return null;

  if (/^DONE\b/i.test(s)) return { type: "done" };
  if (/^VISION\b/i.test(s)) return { type: "vision" };

  if (/^SAY\s+/i.test(s)) {
    return { type: "say", text: s.replace(/^SAY\s+/i, "").trim() };
  }

  if (/^OVERLAY\s+/i.test(s)) {
    const rest = s.replace(/^OVERLAY\s+/i, "").trim();
    const parts = rest.split(/\s+/);
    const target = parts[0] || "";
    let color = "cyan";
    let labelParts = parts.slice(1);
    const last = (labelParts[labelParts.length - 1] || "").toLowerCase();
    if (["cyan", "lime", "green", "orange", "red", "yellow"].includes(last)) {
      color = last;
      labelParts = labelParts.slice(0, -1);
    }
    const coords = parseTargetToken(target);
    return {
      type: "overlay",
      ...coords,
      text: labelParts.join(" "),
      color
    };
  }

  if (/^ACT\s+/i.test(s)) {
    const rest = s.replace(/^ACT\s+/i, "").trim();
    const sp = rest.indexOf(" ");
    const op = (sp >= 0 ? rest.slice(0, sp) : rest).toLowerCase();
    const arg = sp >= 0 ? rest.slice(sp + 1).trim() : "";

    if (op === "invoke" || op === "smart_click") {
      const tokens = arg.split(/\s+/);
      const coords = parseTargetToken(tokens[0]);
      return { type: "act", action: { op, ...coords } };
    }
    if (op === "set") {
      const sp2 = arg.indexOf(" ");
      const idTok = sp2 >= 0 ? arg.slice(0, sp2) : arg;
      const valTxt = sp2 >= 0 ? arg.slice(sp2 + 1) : "";
      return { type: "act", action: { op: "set_value", ...parseTargetToken(idTok), text: valTxt } };
    }
    if (op === "waitfor") return { type: "act", action: { op: "wait_for", text_contains: arg } };
    if (op === "clip") return { type: "act", action: { op: "clipboard_set", text: arg } };
    if (op === "click" || op === "move") {
      const tokens = arg.split(/\s+/);
      const coords = parseTargetToken(tokens[0]);
      const btn = op === "click" && tokens[1] ? tokens[1].toLowerCase() : undefined;
      return { type: "act", action: { op, ...coords, ...(btn ? { button: btn } : {}) } };
    }
    if (op === "type") return { type: "act", action: { op: "type", text: arg } };
    if (op === "hotkey") return { type: "act", action: { op: "hotkey", keys: arg.split("+").map((k) => k.trim()).filter(Boolean) } };
    if (op === "scroll") return { type: "act", action: { op: "scroll", delta: parseInt(arg, 10) || -240 } };
    if (op === "focus") return { type: "act", action: { op: "focus_window", title_contains: arg } };
    if (op === "launch") return { type: "act", action: { op: "launch_app", app: arg } };
    if (op === "wait") return { type: "act", action: { op: "wait", ms: parseInt(arg, 10) || 300 } };
  }

  return null;
}

function parseTargetToken(tok) {
  const clean = (tok || "").replace(/^\[|\]$/g, "").trim();
  if (clean.includes(",")) {
    const [xs, ys] = clean.split(",");
    const x = parseInt(xs, 10);
    const y = parseInt(ys, 10);
    if (!Number.isNaN(x) && !Number.isNaN(y)) return { x, y };
  }
  const id = parseInt(clean.replace(/^#/, ""), 10);
  if (!Number.isNaN(id)) return { id };
  return {};
}

export class OperatorAgent {
  async planAndStream({
    llm,
    task,
    step,
    maxSteps,
    perceive,
    capture = null,
    history = [],
    dryRun = false,
    onCommand = async () => {}
  }) {
    const recent = history.slice(-3).join(" | ") || "none";
    const uiText =
      step === 1 || !perceive.unchanged
        ? (step > 1 && perceive.compact_delta ? `DELTA:\n${perceive.compact_delta}` : `UI:\n${perceive.compact_tree}`)
        : "UI: [UNCHANGED]";

    const userText =
      `GOAL: ${task}\n` +
      `STEP: ${step}/${maxSteps}${dryRun ? " [DRY_RUN_OVERLAY_ONLY]" : ""}\n` +
      `WIN: "${perceive.active_window?.title || ""}" (${perceive.active_window?.process || ""})\n` +
      `OPEN: ${(perceive.open_windows || []).slice(0, 4).join(" | ")}\n` +
      `LOG: ${recent}\n` +
      uiText;

    const userContent = capture
      ? [
          { type: "text", text: userText },
          { type: "image_url", image_url: { url: `data:image/jpeg;base64,${capture.base64_jpeg}` } }
        ]
      : userText;

    let status = "";
    let done = false;
    let needVision = false;
    const actions = [];
    const overlays = [];

    const streamRes = await streamChatLines({
      baseUrl: llm.baseUrl,
      model: llm.model,
      messages: [
        { role: "system", content: OPERATOR_SYSTEM_PROMPT },
        { role: "user", content: userContent }
      ],
      temperature: 0.1,
      maxTokens: 64,
      stop: ["\n\n"],
      onLine: async (line) => {
        const cmd = parseDslLine(line);
        if (!cmd) return;
        if (cmd.type === "say") status = cmd.text;
        if (cmd.type === "done") done = true;
        if (cmd.type === "vision") needVision = true;
        if (cmd.type === "overlay") overlays.push(cmd);
        if (cmd.type === "act") actions.push(cmd.action);
        await onCommand(cmd);
      }
    });

    if (/\bDONE\b/i.test(streamRes.text)) done = true;

    return {
      done,
      needVision,
      status: status || (actions.length ? `Executed ${actions.length} action(s)` : "Inspected desktop"),
      actions,
      overlays,
      rawText: streamRes.text,
      ttftMs: streamRes.ttftMs,
      llmMs: streamRes.llmMs,
      promptTokens: streamRes.promptTokens,
      completionTokens: streamRes.completionTokens
    };
  }
}
