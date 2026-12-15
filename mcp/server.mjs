#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema
} from "@modelcontextprotocol/sdk/types.js";
import { daemon, REPO_ROOT } from "../core/daemon_client.mjs";
import { MaxVelocityOrchestrator } from "../core/orchestrator.mjs";
import { ReflexRouter } from "../agents/reflex_router.mjs";
import { PrivacyGuardian } from "../agents/privacy_guardian.mjs";
import { ProgrammaticAgent } from "../agents/programmatic_agent.mjs";
import { SafetySentinel } from "../agents/safety_sentinel.mjs";
import { VoicePilotAgent } from "../agents/voice_pilot_agent.mjs";

const orchestrator = new MaxVelocityOrchestrator();
const reflex = new ReflexRouter();
const privacy = new PrivacyGuardian();
const programmatic = new ProgrammaticAgent();
const safety = new SafetySentinel();
const voicePilot = new VoicePilotAgent({ orchestrator, programmatic, privacy, safety, reflex });
let runLock = Promise.resolve();

const server = new Server(
  { name: "maximum-velocity", version: "3.1.0" },
  { capabilities: { tools: {}, resources: {}, prompts: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "maxvel_perceive",
      description: "Low-compute Windows perception: numbered UIA tree (or diff), WinRT OCR fallback, privacy blackout masking, open windows, and optional Set-of-Mark JPEG ROI.",
      inputSchema: {
        type: "object",
        properties: {
          diff: { type: "boolean", description: "Return compact delta vs last step (default true)." },
          ocr_fallback: { type: "boolean", description: "Run WinRT OCR if UIA yields <3 elements (default true)." },
          max_elements: { type: "number", description: "Max UI elements (default 90)." },
          include_vision: { type: "boolean", description: "Also capture SoM JPEG ROI (default false)." }
        }
      }
    },
    {
      name: "maxvel_find_and_click",
      description: "1-call plain-English clicker: searches UIA controls + WinRT OCR for query, highlights with a neon reticle, and invokes directly via UIA InvokePattern (or Win32 fallback).",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Visible button, menu, tab, or text label to click." },
          button: { type: "string", enum: ["left", "right", "double"] },
          invoke_first: { type: "boolean", description: "Prefer coordinate-free UIA InvokePattern first (default true)." },
          ocr_fallback: { type: "boolean", description: "Search WinRT OCR if UIA doesn't expose it (default true)." },
          allow_high_risk: { type: "boolean" }
        },
        required: ["query"]
      }
    },
    {
      name: "maxvel_act_batch",
      description: "Execute native Windows actions (invoke, smart_click, set_value, click, move, type, hotkey, scroll, focus_window, launch_app, wait) with SafetySentinel and Esc x2 / mouse override.",
      inputSchema: {
        type: "object",
        properties: {
          actions: { type: "array", items: { type: "object" } },
          allow_high_risk: { type: "boolean" },
          show_overlay: { type: "boolean" }
        },
        required: ["actions"]
      }
    },
    {
      name: "maxvel_wait_for",
      description: "Event-driven wait: pauses cleanly until a window title or UIA/OCR text appears (prevents app-lag race conditions).",
      inputSchema: {
        type: "object",
        properties: {
          window_contains: { type: "string" },
          text_contains: { type: "string" },
          timeout_ms: { type: "number" },
          poll_ms: { type: "number" }
        }
      }
    },
    {
      name: "maxvel_read_screen",
      description: "Read full text from the active window via UIA TextPattern/ValuePattern or WinRT OCR (respecting Privacy Blackout rules and secret scrubbing).",
      inputSchema: {
        type: "object",
        properties: {
          method: { type: "string", enum: ["auto", "uia", "ocr"] },
          full_screen: { type: "boolean" }
        }
      }
    },
    {
      name: "maxvel_clipboard",
      description: "Read or write the Windows system clipboard instantaneously (secret-scrubbed on read).",
      inputSchema: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["get", "set"] },
          text: { type: "string", description: "Text to copy when action='set'." }
        },
        required: ["action"]
      }
    },
    {
      name: "maxvel_windows",
      description: "List or manage open Windows desktop windows (focus, minimize, maximize, restore, snap_left, snap_right, close).",
      inputSchema: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["list", "focus", "minimize", "maximize", "restore", "snap_left", "snap_right", "close"] },
          title_contains: { type: "string" }
        },
        required: ["action"]
      }
    },
    {
      name: "maxvel_annotate",
      description: "Draw transparent click-through neon overlays (box, circle, banner, label) on the Windows desktop, or clear active overlays.",
      inputSchema: {
        type: "object",
        properties: {
          items: { type: "array", items: { type: "object" } },
          clear: { type: "boolean" },
          ttl_ms: { type: "number" }
        }
      }
    },
    {
      name: "maxvel_run_task",
      description: "Run the full 8-agent Maximum Velocity autonomous loop (Tier -1 Reflex -> Tier 0 UIA -> Tier 1 WinRT OCR -> Tier 2 Adaptive Vision) with streaming Micro-DSL.",
      inputSchema: {
        type: "object",
        properties: {
          task: { type: "string" },
          mode: { type: "string", enum: ["fast", "balanced", "vision"] },
          max_steps: { type: "number" },
          dry_run: { type: "boolean" },
          no_reflex: { type: "boolean" },
          api_base: { type: "string" },
          model: { type: "string" },
          allow_high_risk: { type: "boolean" }
        },
        required: ["task"]
      }
    },
    {
      name: "maxvel_macros",
      description: "Manage zero-token Tier -1 Reflex and learned macros (list, run, add, delete).",
      inputSchema: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["list", "run", "add", "delete"] },
          task: { type: "string" },
          pattern: { type: "string" },
          description: { type: "string" },
          steps: { type: "array", items: { type: "object" } },
          id: { type: "string" }
        },
        required: ["action"]
      }
    },
    {
      name: "maxvel_privacy_zones",
      description: "Manage on-device Privacy Blackout window patterns that are masked from UIA, OCR, and screenshots.",
      inputSchema: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["list", "add", "remove"] },
          pattern: { type: "string" }
        },
        required: ["action"]
      }
    },
    {
      name: "maxvel_stop",
      description: "Emergency stop: immediately halts any active desktop automation, disarms daemon, and clears screen overlays.",
      inputSchema: { type: "object", properties: {} }
    },
    {
      name: "maxvel_voice",
      description: "Control Live Voice Pilot (offline Windows SAPI speech-to-action, spoken TTS feedback, live desktop subtitle HUD): start listening, stop, get status, speak text, or run a spoken command.",
      inputSchema: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["start", "stop", "status", "speak", "command"] },
          mode: { type: "string", enum: ["live", "wake", "ptt"], description: "Listening mode: always-live, wake-word, or push-to-talk (Ctrl+Shift+Space / Right Alt)." },
          wake_word: { type: "string" },
          speak_replies: { type: "boolean" },
          voice: { type: "string" },
          rate: { type: "number" },
          text: { type: "string", description: "Speech text for action='speak' or spoken utterance for action='command'." }
        },
        required: ["action"]
      }
    }
  ]
}));

function assertLoopbackApiBase(apiBase) {
  if (!apiBase) return "";
  let parsed;
  try {
    parsed = new URL(apiBase);
  } catch {
    throw new Error("api_base must be a valid URL");
  }
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("api_base must use http or https");
  }
  if (!["127.0.0.1", "localhost", "::1"].includes(parsed.hostname)) {
    throw new Error("api_base must target localhost / 127.0.0.1");
  }
  return parsed.toString().replace(/\/$/, "");
}

function scrubElementsList(elements) {
  if (!Array.isArray(elements)) return elements;
  return elements.map((el) => ({
    ...el,
    name: privacy.scrubText(el.name || ""),
    value: privacy.scrubText(el.value || "")
  }));
}

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args = {} } = request.params;
  try {
    if (name === "maxvel_perceive") {
      await daemon.ensure();
      await privacy.syncToDaemon();
      const p = await daemon.perceive({
        diff: args.diff !== false,
        ocrFallback: args.ocr_fallback !== false,
        maxElements: Number(args.max_elements) || 90
      });
      const out = {
        redacted: Boolean(p.redacted),
        perception_tier: p.perception_tier,
        elapsed_ms: p.elapsed_ms,
        active_window: p.active_window,
        element_count: p.element_count,
        unchanged: p.unchanged,
        approx_tokens: p.approx_tokens,
        compact_view: p.unchanged
          ? "[UNCHANGED]"
          : privacy.scrubText(args.diff !== false && p.compact_delta ? p.compact_delta : p.compact_tree),
        open_windows: p.open_windows
      };
      if (args.include_vision) {
        const cap = await daemon.capture({ maxWidth: 768, quality: 65, som: true });
        out.vision = {
          width: cap.width,
          height: cap.height,
          bytes: cap.bytes,
          masked_windows: cap.masked_windows || 0,
          base64_jpeg: cap.base64_jpeg
        };
      }
      return { content: [{ type: "text", text: JSON.stringify(out, null, 2) }] };
    }

    if (name === "maxvel_find_and_click") {
      const res = await programmatic.findAndClick({
        query: args.query || "",
        button: args.button || "left",
        invokeFirst: args.invoke_first !== false,
        ocrFallback: args.ocr_fallback !== false,
        allowHighRisk: Boolean(args.allow_high_risk)
      });
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }

    if (name === "maxvel_act_batch") {
      await daemon.ensure();
      const res = await daemon.actBatch(args.actions || [], {
        allowHighRisk: Boolean(args.allow_high_risk),
        showOverlay: args.show_overlay !== false
      });
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }

    if (name === "maxvel_wait_for") {
      const res = await programmatic.waitFor({
        windowContains: args.window_contains || "",
        textContains: args.text_contains || "",
        timeoutMs: Number(args.timeout_ms) || 6000,
        pollMs: Number(args.poll_ms) || 250
      });
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }

    if (name === "maxvel_read_screen") {
      await daemon.ensure();
      await privacy.syncToDaemon();
      const method = args.method || "auto";
      if (method === "ocr") {
        const o = await daemon.ocr(Boolean(args.full_screen));
        o.compact_ocr = privacy.scrubText(o.compact_ocr || "");
        return { content: [{ type: "text", text: JSON.stringify(o, null, 2) }] };
      }
      const rt = await daemon.readText();
      if (method === "uia" || rt.redacted || (rt.text && rt.text.length > 0)) {
        rt.text = privacy.scrubText(rt.text || "");
        return { content: [{ type: "text", text: JSON.stringify(rt, null, 2) }] };
      }
      const o = await daemon.ocr(Boolean(args.full_screen));
      o.compact_ocr = privacy.scrubText(o.compact_ocr || "");
      return { content: [{ type: "text", text: JSON.stringify(o, null, 2) }] };
    }

    if (name === "maxvel_clipboard") {
      const res = await programmatic.clipboard({ action: args.action, text: args.text || "" });
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }

    if (name === "maxvel_windows") {
      const res = await programmatic.windowControl({ action: args.action, titleContains: args.title_contains || "" });
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }

    if (name === "maxvel_annotate") {
      await daemon.ensure();
      const res = args.clear
        ? await daemon.clearOverlay()
        : await daemon.overlay(args.items || [], { ttlMs: Number(args.ttl_ms) || 3500 });
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }

    if (name === "maxvel_run_task") {
      const safeApiBase = assertLoopbackApiBase(args.api_base || "");
      const next = runLock.then(() =>
        orchestrator.runTask({
          task: args.task || "",
          mode: args.mode || "balanced",
          maxSteps: Number(args.max_steps) || 10,
          dryRun: Boolean(args.dry_run),
          noReflex: Boolean(args.no_reflex),
          apiBase: safeApiBase,
          model: args.model || "",
          allowHighRisk: Boolean(args.allow_high_risk)
        })
      );
      runLock = next.catch(() => {});
      const res = await next;
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }

    if (name === "maxvel_macros") {
      if (args.action === "list") {
        return { content: [{ type: "text", text: JSON.stringify(reflex.listMacros(), null, 2) }] };
      }
      if (args.action === "run") {
        const next = runLock.then(() => orchestrator.runTask({ task: args.task || args.pattern || "" }));
        runLock = next.catch(() => {});
        const res = await next;
        return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
      }
      if (args.action === "add") {
        const store = reflex.loadStore();
        if (!Array.isArray(store.macros)) store.macros = [];
        const macro = {
          id: `mcp-${Date.now().toString(36)}`,
          pattern: (args.pattern || "").trim().toLowerCase(),
          description: args.description || "Added via MCP",
          uses: 0,
          steps: Array.isArray(args.steps) ? args.steps : []
        };
        if (!macro.pattern || macro.steps.length === 0) throw new Error("pattern and steps are required");
        store.macros.push(macro);
        reflex.saveStore(store);
        return { content: [{ type: "text", text: JSON.stringify({ ok: true, macro }, null, 2) }] };
      }
      if (args.action === "delete") {
        const store = reflex.loadStore();
        const before = (store.macros || []).length;
        store.macros = (store.macros || []).filter((m) => m.id !== args.id);
        reflex.saveStore(store);
        return { content: [{ type: "text", text: JSON.stringify({ ok: true, removed: before - store.macros.length }, null, 2) }] };
      }
      throw new Error(`Unsupported maxvel_macros action: ${args.action}`);
    }

    if (name === "maxvel_privacy_zones") {
      if (args.action === "list") {
        return { content: [{ type: "text", text: JSON.stringify({ ok: true, patterns: privacy.listPatterns() }, null, 2) }] };
      }
      if (args.action === "add") {
        const res = await privacy.addPattern(args.pattern || "");
        return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
      }
      if (args.action === "remove") {
        const res = await privacy.removePattern(args.pattern || "");
        return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
      }
      throw new Error(`Unsupported maxvel_privacy_zones action: ${args.action}`);
    }

    if (name === "maxvel_stop") {
      await daemon.ensure();
      const res = await daemon.stop();
      await daemon.clearOverlay().catch(() => {});
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }

    if (name === "maxvel_voice") {
      if (args.action === "status") {
        const res = await voicePilot.getStatus();
        return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
      }
      if (args.action === "start") {
        const res = await voicePilot.start({
          mode: args.mode,
          wake_word: args.wake_word,
          speak_replies: args.speak_replies,
          voice: args.voice,
          rate: args.rate
        });
        return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
      }
      if (args.action === "stop") {
        const res = await voicePilot.stop();
        return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
      }
      if (args.action === "speak") {
        const res = await voicePilot.speak(args.text || "", { voice: args.voice, rate: args.rate });
        return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
      }
      if (args.action === "command") {
        const next = runLock.then(() =>
          voicePilot.handleUtterance(args.text || "", {
            source: "mcp_voice",
            speakReplies: args.speak_replies ?? false
          })
        );
        runLock = next.catch(() => {});
        const res = await next;
        return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
      }
      throw new Error(`Unsupported maxvel_voice action: ${args.action}`);
    }

    throw new Error(`Unknown tool: ${name}`);
  } catch (err) {
    return { isError: true, content: [{ type: "text", text: `Error (${name}): ${err.message}` }] };
  }
});

server.setRequestHandler(ListResourcesRequestSchema, async () => ({
  resources: [
    { uri: "maxvel://screen/active", name: "Active Window UI Tree", mimeType: "application/json" },
    { uri: "maxvel://macros", name: "Zero-Token Reflex & Learned Macros", mimeType: "application/json" },
    { uri: "maxvel://privacy", name: "Privacy Blackout Patterns", mimeType: "application/json" },
    { uri: "maxvel://agents", name: "Maximum Velocity 9-Agent Roster", mimeType: "application/json" }
  ]
}));

server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
  const { uri } = request.params;
  if (uri === "maxvel://screen/active") {
    await daemon.ensure();
    await privacy.syncToDaemon();
    const p = await daemon.perceive({ diff: false, ocrFallback: true });
    const scrubbed = {
      ...p,
      compact_tree: privacy.scrubText(p.compact_tree || ""),
      compact_delta: privacy.scrubText(p.compact_delta || ""),
      elements: scrubElementsList(p.elements)
    };
    return { contents: [{ uri, mimeType: "application/json", text: JSON.stringify(scrubbed, null, 2) }] };
  }
  if (uri === "maxvel://macros") {
    return { contents: [{ uri, mimeType: "application/json", text: JSON.stringify(reflex.listMacros(), null, 2) }] };
  }
  if (uri === "maxvel://privacy") {
    return { contents: [{ uri, mimeType: "application/json", text: JSON.stringify(privacy.loadPolicy(), null, 2) }] };
  }
  if (uri === "maxvel://agents") {
    return { contents: [{ uri, mimeType: "application/json", text: JSON.stringify(orchestrator.listAgents(), null, 2) }] };
  }
  throw new Error(`Unknown resource: ${uri}`);
});

server.setRequestHandler(ListPromptsRequestSchema, async () => ({
  prompts: [
    {
      name: "automate-desktop-task",
      description: "Step-by-step low-compute Windows desktop automation using Maximum Velocity MCP tools.",
      arguments: [{ name: "goal", description: "Plain-English desktop task", required: true }]
    },
    {
      name: "coach-me-on-active-app",
      description: "Inspect the active window and draw non-intrusive neon overlay arrows/boxes showing the user what to click without taking over mouse/keyboard.",
      arguments: [{ name: "question", description: "What the user wants to find or do", required: true }]
    }
  ]
}));

server.setRequestHandler(GetPromptRequestSchema, async (request) => {
  const { name, arguments: args = {} } = request.params;
  if (name === "automate-desktop-task") {
    return {
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Complete this Windows task with minimum tokens: "${args.goal || ""}". First check maxvel_macros or call maxvel_find_and_click / maxvel_perceive(diff=true). Use maxvel_wait_for after launching apps. Never bypass Privacy Blackout.`
          }
        }
      ]
    };
  }
  if (name === "coach-me-on-active-app") {
    return {
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Help the user with "${args.question || ""}" on their active window. Call maxvel_perceive(diff=false) to find the target control, then call maxvel_annotate to draw a glowing box + label around it without clicking.`
          }
        }
      ]
    };
  }
  throw new Error(`Unknown prompt: ${name}`);
});

const transport = new StdioServerTransport();
await server.connect(transport);
