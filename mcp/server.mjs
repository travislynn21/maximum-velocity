#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { daemon } from "../core/daemon_client.mjs";
import { MaxVelocityOrchestrator } from "../core/orchestrator.mjs";
import { ReflexRouter } from "../agents/reflex_router.mjs";

const orchestrator = new MaxVelocityOrchestrator();
const reflex = new ReflexRouter();
let runLock = Promise.resolve();

const server = new Server(
  { name: "maximum-velocity", version: "2.0.0" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "maxvel_perceive",
      description: "Low-compute Windows desktop perception: numbered UIA tree (or diff), WinRT OCR fallback, open windows, and optional Set-of-Mark JPEG ROI.",
      inputSchema: {
        type: "object",
        properties: {
          diff: { type: "boolean", description: "Return compact delta vs last step (default true)." },
          ocr_fallback: { type: "boolean", description: "Run native WinRT OCR if UIA yields <3 elements (default true)." },
          max_elements: { type: "number", description: "Max UI elements (default 90)." },
          include_vision: { type: "boolean", description: "Also capture SoM JPEG ROI (default false)." }
        }
      }
    },
    {
      name: "maxvel_act_batch",
      description: "Execute native Win32 desktop actions (click, move, type, hotkey, scroll, focus_window, launch_app, wait) with live reticles, SafetySentinel, and Esc x2 / mouse override protection.",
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
      name: "maxvel_annotate",
      description: "Draw transparent click-through desktop overlays (box, circle, banner, label) or clear active overlays.",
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
      description: "Run the full multi-agent Maximum Velocity loop (Tier -1 Reflex -> Tier 0 UIA -> Tier 1 WinRT OCR -> Tier 2 Adaptive Vision) with streaming Micro-DSL.",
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
      name: "maxvel_list_macros",
      description: "List all zero-token Tier -1 reflex and learned macros.",
      inputSchema: { type: "object", properties: {} }
    }
  ]
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args = {} } = request.params;
  try {
    if (name === "maxvel_perceive") {
      await daemon.ensure();
      const p = await daemon.perceive({
        diff: args.diff !== false,
        ocrFallback: args.ocr_fallback !== false,
        maxElements: Number(args.max_elements) || 90
      });
      const out = {
        perception_tier: p.perception_tier,
        elapsed_ms: p.elapsed_ms,
        active_window: p.active_window,
        element_count: p.element_count,
        unchanged: p.unchanged,
        approx_tokens: p.approx_tokens,
        compact_view: p.unchanged ? "[UNCHANGED]" : (args.diff !== false && p.compact_delta ? p.compact_delta : p.compact_tree),
        open_windows: p.open_windows
      };
      if (args.include_vision) {
        const cap = await daemon.capture({ maxWidth: 768, quality: 65, som: true });
        out.vision = { width: cap.width, height: cap.height, bytes: cap.bytes, base64_jpeg: cap.base64_jpeg };
      }
      return { content: [{ type: "text", text: JSON.stringify(out, null, 2) }] };
    }

    if (name === "maxvel_act_batch") {
      await daemon.ensure();
      const res = await daemon.actBatch(args.actions || [], {
        allowHighRisk: Boolean(args.allow_high_risk),
        showOverlay: args.show_overlay !== false
      });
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
      const next = runLock.then(() =>
        orchestrator.runTask({
          task: args.task || "",
          mode: args.mode || "balanced",
          maxSteps: Number(args.max_steps) || 10,
          dryRun: Boolean(args.dry_run),
          noReflex: Boolean(args.no_reflex),
          apiBase: args.api_base || "",
          model: args.model || "",
          allowHighRisk: Boolean(args.allow_high_risk)
        })
      );
      runLock = next.catch(() => {});
      const res = await next;
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }

    if (name === "maxvel_list_macros") {
      return { content: [{ type: "text", text: JSON.stringify(reflex.listMacros(), null, 2) }] };
    }

    throw new Error(`Unknown tool: ${name}`);
  } catch (err) {
    return { isError: true, content: [{ type: "text", text: `Error (${name}): ${err.message}` }] };
  }
});

const transport = new StdioServerTransport();
await server.connect(transport);
