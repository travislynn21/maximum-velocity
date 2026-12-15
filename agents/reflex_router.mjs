import fs from "node:fs";
import path from "node:path";
import { REPO_ROOT } from "../core/daemon_client.mjs";

const MACROS_PATH = path.join(REPO_ROOT, "skills", "learned_macros.json");

function tokenize(text) {
  return new Set(
    (text || "")
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 1)
  );
}

function jaccard(a, b) {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

const BUILTIN_APP_MAP = {
  notepad: "notepad.exe",
  calculator: "calc.exe",
  calc: "calc.exe",
  paint: "mspaint.exe",
  explorer: "explorer.exe",
  "file explorer": "explorer.exe",
  cmd: "cmd.exe",
  powershell: "powershell.exe",
  terminal: "wt.exe",
  settings: "ms-settings:"
};

export class ReflexRouter {
  constructor(macrosPath = MACROS_PATH) {
    this.macrosPath = macrosPath;
  }

  loadStore() {
    try {
      return JSON.parse(fs.readFileSync(this.macrosPath, "utf8"));
    } catch {
      return { version: 1, macros: [] };
    }
  }

  saveStore(store) {
    fs.writeFileSync(this.macrosPath, JSON.stringify(store, null, 2), "utf8");
  }

  listMacros() {
    return this.loadStore().macros || [];
  }

  match(task) {
    const raw = (task || "").trim();
    const lower = raw.toLowerCase();

    // 1. Deterministic ultra-fast zero-token rules
    const notepadType = raw.match(/^(?:open|launch|start)\s+notepad(?:\.exe)?\s+(?:and\s+)?type\s+["']?(.+?)["']?$/i);
    if (notepadType) {
      return {
        matched: true,
        source: "deterministic_reflex",
        macroId: "reflex-notepad-type",
        steps: [
          { op: "launch_app", app: "notepad.exe" },
          { op: "wait", ms: 1300 },
          { op: "focus_window", title_contains: "Notepad" },
          { op: "hotkey", keys: ["ctrl", "n"] },
          { op: "wait", ms: 300 },
          { op: "type", text: notepadType[1] }
        ]
      };
    }

    const launchOnly = lower.match(/^(?:open|launch|start)\s+(notepad|calculator|calc|paint|explorer|file explorer|cmd|powershell|terminal|settings)$/);
    if (launchOnly) {
      const app = BUILTIN_APP_MAP[launchOnly[1]];
      if (app) {
        return {
          matched: true,
          source: "deterministic_reflex",
          macroId: `reflex-launch-${launchOnly[1]}`,
          steps: [{ op: "launch_app", app }]
        };
      }
    }

    const focusMatch = !/\s+and\s+/i.test(raw)
      ? raw.match(/^(?:switch to|focus)\s+(?:window\s+)?["']?(.+?)["']?$/i)
      : null;
    if (focusMatch) {
      return {
        matched: true,
        source: "deterministic_reflex",
        macroId: "reflex-focus-window",
        steps: [{ op: "focus_window", title_contains: focusMatch[1] }]
      };
    }

    // 2. Learned macro store matching
    const store = this.loadStore();
    const taskTokens = tokenize(raw);
    let best = null;
    let bestScore = 0;

    for (const macro of store.macros || []) {
      const pat = (macro.pattern || "").toLowerCase();
      if (!pat) continue;
      if (lower.startsWith(pat) && (lower.length === pat.length || /^\s/.test(lower.slice(pat.length)))) {
        const payload = raw.slice(pat.length).trim().replace(/^["']|["']$/g, "");
        macro.uses = (macro.uses || 0) + 1;
        this.saveStore(store);
        return {
          matched: true,
          source: "learned_macro_prefix",
          macroId: macro.id,
          steps: macro.steps.map((s) => ({
            ...s,
            text: typeof s.text === "string" ? s.text.replace(/\$\{payload\}/g, payload) : s.text
          }))
        };
      }
      const score = jaccard(taskTokens, tokenize(pat));
      if (score >= 0.85 && score > bestScore && !JSON.stringify(macro.steps).includes("${payload}")) {
        best = macro;
        bestScore = score;
      }
    }

    if (best) {
      best.uses = (best.uses || 0) + 1;
      this.saveStore(store);
      return {
        matched: true,
        source: "learned_macro_fuzzy",
        macroId: best.id,
        score: Number(bestScore.toFixed(2)),
        steps: best.steps
      };
    }

    return { matched: false };
  }
}
