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
  notepad: { app: "notepad.exe" },
  calculator: { app: "calc.exe" },
  calc: { app: "calc.exe" },
  paint: { app: "mspaint.exe" },
  explorer: { app: "explorer.exe" },
  "file explorer": { app: "explorer.exe" },
  cmd: { app: "cmd.exe" },
  "command prompt": { app: "cmd.exe" },
  powershell: { app: "powershell.exe" },
  terminal: { app: "wt.exe" },
  settings: { app: "ms-settings:" },
  "task manager": { app: "taskmgr.exe" },
  "snipping tool": { app: "snippingtool.exe" },
  chrome: { app: "chrome.exe" },
  edge: { app: "msedge.exe" },
  browser: { app: "msedge.exe" },
  "vs code": { app: "code" },
  vscode: { app: "code" },
  "control panel": { app: "control.exe" },
  downloads: { app: "explorer.exe", args: "shell:Downloads" },
  documents: { app: "explorer.exe", args: "shell:Personal" },
  desktop: { app: "explorer.exe", args: "shell:Desktop" }
};

const SITE_SHORTCUTS = {
  youtube: "https://www.youtube.com",
  github: "https://github.com",
  gmail: "https://mail.google.com",
  reddit: "https://www.reddit.com",
  google: "https://www.google.com",
  wikipedia: "https://en.wikipedia.org",
  amazon: "https://www.amazon.com",
  chatgpt: "https://chatgpt.com",
  x: "https://x.com",
  twitter: "https://x.com"
};

const SIMPLE_HOTKEY_REFLEXES = {
  "show desktop": { id: "reflex-show-desktop", keys: ["win", "d"] },
  "switch window": { id: "reflex-switch-window", keys: ["alt", "tab"] },
  "next window": { id: "reflex-switch-window", keys: ["alt", "tab"] },
  copy: { id: "reflex-copy", keys: ["ctrl", "c"] },
  "copy that": { id: "reflex-copy", keys: ["ctrl", "c"] },
  paste: { id: "reflex-paste", keys: ["ctrl", "v"] },
  "paste that": { id: "reflex-paste", keys: ["ctrl", "v"] },
  cut: { id: "reflex-cut", keys: ["ctrl", "x"] },
  undo: { id: "reflex-undo", keys: ["ctrl", "z"] },
  redo: { id: "reflex-redo", keys: ["ctrl", "y"] },
  "select all": { id: "reflex-select-all", keys: ["ctrl", "a"] },
  save: { id: "reflex-save", keys: ["ctrl", "s"] },
  "save as": { id: "reflex-save-as", keys: ["ctrl", "shift", "s"] },
  "new tab": { id: "reflex-new-tab", keys: ["ctrl", "t"] },
  "close tab": { id: "reflex-close-tab", keys: ["ctrl", "w"] },
  "reopen tab": { id: "reflex-reopen-tab", keys: ["ctrl", "shift", "t"] },
  "next tab": { id: "reflex-next-tab", keys: ["ctrl", "tab"] },
  "previous tab": { id: "reflex-prev-tab", keys: ["ctrl", "shift", "tab"] },
  refresh: { id: "reflex-refresh", keys: ["f5"] },
  reload: { id: "reflex-refresh", keys: ["f5"] },
  "press enter": { id: "reflex-enter", keys: ["enter"] },
  "hit enter": { id: "reflex-enter", keys: ["enter"] },
  "press escape": { id: "reflex-escape", keys: ["esc"] },
  "press backspace": { id: "reflex-backspace", keys: ["backspace"] },
  "press tab": { id: "reflex-tab", keys: ["tab"] },
  "page down": { id: "reflex-pgdn", keys: ["pgdn"] },
  "page up": { id: "reflex-pgup", keys: ["pgup"] },
  "top of page": { id: "reflex-top", keys: ["ctrl", "home"] },
  "bottom of page": { id: "reflex-bottom", keys: ["ctrl", "end"] },
  "zoom in": { id: "reflex-zoom-in", keys: ["ctrl", "plus"] },
  "zoom out": { id: "reflex-zoom-out", keys: ["ctrl", "minus"] },
  "reset zoom": { id: "reflex-zoom-reset", keys: ["ctrl", "0"] },
  mute: { id: "reflex-mute", keys: ["volume_mute"] },
  unmute: { id: "reflex-mute", keys: ["volume_mute"] },
  play: { id: "reflex-play-pause", keys: ["media_play_pause"] },
  pause: { id: "reflex-play-pause", keys: ["media_play_pause"] },
  "play pause": { id: "reflex-play-pause", keys: ["media_play_pause"] },
  "next track": { id: "reflex-media-next", keys: ["media_next"] },
  "skip song": { id: "reflex-media-next", keys: ["media_next"] },
  "previous track": { id: "reflex-media-prev", keys: ["media_prev"] },
  "take screenshot": { id: "reflex-screenshot", keys: ["win", "shift", "s"] },
  screenshot: { id: "reflex-screenshot", keys: ["win", "shift", "s"] },
  "go back": { id: "reflex-back", keys: ["alt", "left"] },
  back: { id: "reflex-back", keys: ["alt", "left"] },
  "go forward": { id: "reflex-forward", keys: ["alt", "right"] },
  forward: { id: "reflex-forward", keys: ["alt", "right"] },
  "address bar": { id: "reflex-address-bar", keys: ["ctrl", "l"] },
  "new window": { id: "reflex-new-window", keys: ["ctrl", "n"] },
  incognito: { id: "reflex-incognito", keys: ["ctrl", "shift", "n"] },
  "full screen": { id: "reflex-fullscreen", keys: ["f11"] },
  "bookmark this": { id: "reflex-bookmark", keys: ["ctrl", "d"] },
  "open history": { id: "reflex-history", keys: ["ctrl", "h"] },
  "open browser downloads": { id: "reflex-browser-downloads", keys: ["ctrl", "j"] },
  "clipboard history": { id: "reflex-clip-history", keys: ["win", "v"] },
  emoji: { id: "reflex-emoji", keys: ["win", "period"] }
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

  matchDeterministicSingle(task) {
    const raw = (task || "").trim();
    const lower = raw.toLowerCase();
    if (!raw) return null;

    if (lower === "read screen" || lower === "what is on my screen" || lower === "whats on my screen" || lower === "what's on my screen") {
      return { matched: true, source: "voice_programmatic", macroId: "reflex-read-screen", programmatic: { op: "read_screen" } };
    }
    if (lower === "read clipboard" || lower === "what is in my clipboard" || lower === "whats in my clipboard" || lower === "what's in my clipboard") {
      return { matched: true, source: "voice_programmatic", macroId: "reflex-read-clipboard", programmatic: { op: "read_clipboard" } };
    }
    if (/^(?:summarize(?:\s+this|\s+the\s+screen|\s+the\s+page)?|explain\s+this|what\s+does\s+this\s+say)$/.test(lower)) {
      return { matched: true, source: "voice_programmatic", macroId: "reflex-ask-screen", programmatic: { op: "ask_screen", question: raw } };
    }
    if (lower === "split screen") {
      return { matched: true, source: "voice_programmatic", macroId: "reflex-split-screen", programmatic: { op: "window", action: "snap_left", title_contains: "" } };
    }

    const notepadType = raw.match(/^(?:open|launch|start)\s+notepad(?:\.exe)?\s+(?:and\s+)?type\s+["']?(.+?)["']?$/i);
    if (notepadType) {
      return {
        matched: true,
        source: "deterministic_reflex",
        macroId: "reflex-notepad-type",
        steps: [
          { op: "launch_app", app: "notepad.exe" },
          { op: "wait_for", title_contains: "Notepad", text: "Edit", ms: 6000 },
          { op: "focus_window", title_contains: "Notepad" },
          { op: "wait", ms: 150 },
          { op: "hotkey", keys: ["ctrl", "n"] },
          { op: "wait", ms: 350 },
          { op: "type", text: notepadType[1] }
        ]
      };
    }

    const dblClickMatch = raw.match(/^(?:double\s+click)\s+(?:on\s+)?(?:the\s+)?["']?(.+?)["']?$/i);
    if (dblClickMatch && dblClickMatch[1].trim() && !/\s+(?:then|and)\s+/i.test(raw)) {
      return {
        matched: true,
        source: "voice_programmatic",
        macroId: "reflex-dblclick",
        programmatic: { op: "find_and_click", query: dblClickMatch[1].trim(), doubleClick: true }
      };
    }

    const rClickMatch = raw.match(/^(?:right\s+click)\s+(?:on\s+)?(?:the\s+)?["']?(.+?)["']?$/i);
    if (rClickMatch && rClickMatch[1].trim() && !/\s+(?:then|and)\s+/i.test(raw)) {
      return {
        matched: true,
        source: "voice_programmatic",
        macroId: "reflex-rclick",
        programmatic: { op: "find_and_click", query: rClickMatch[1].trim(), button: "right" }
      };
    }

    const hoverMatch = raw.match(/^(?:hover(?:\s+over)?|point\s+at)\s+(?:the\s+)?["']?(.+?)["']?$/i);
    if (hoverMatch && hoverMatch[1].trim() && !/\s+(?:then|and)\s+/i.test(raw)) {
      return {
        matched: true,
        source: "voice_programmatic",
        macroId: "reflex-hover",
        programmatic: { op: "find_and_click", query: hoverMatch[1].trim(), hover: true }
      };
    }

    const clickMatch = raw.match(/^(?:click|tap|press button|select)\s+(?:on\s+)?(?:the\s+)?["']?(.+?)["']?$/i);
    if (clickMatch && clickMatch[1].trim() && !/\s+(?:then|and)\s+/i.test(raw)) {
      return {
        matched: true,
        source: "voice_programmatic",
        macroId: "reflex-click",
        programmatic: { op: "find_and_click", query: clickMatch[1].trim() }
      };
    }

    const typeIntoMatch = raw.match(/^(?:type|enter|write)\s+["']?(.+?)["']?\s+(?:in|into)\s+(?:the\s+)?["']?(.+?)["']?$/i);
    if (typeIntoMatch && !/\s+then\s+/i.test(raw)) {
      return {
        matched: true,
        source: "voice_programmatic",
        macroId: "reflex-type-into",
        programmatic: {
          op: "type_into",
          text: typeIntoMatch[1].trim(),
          query: typeIntoMatch[2].trim(),
          submit: /\b(?:search|address|url|prompt)\b/i.test(typeIntoMatch[2])
        }
      };
    }

    const typeMatch = raw.match(/^(?:type|write|dictate)\s+(.+?)(?:\s+and\s+(?:press\s+enter|hit\s+enter|send))?$/i);
    if (typeMatch) {
      const withEnter = /\s+and\s+(?:press\s+enter|hit\s+enter|send)$/i.test(raw);
      const steps = [{ op: "type", text: typeMatch[1] }];
      if (withEnter) steps.push({ op: "hotkey", keys: ["enter"] });
      return { matched: true, source: "deterministic_reflex", macroId: "reflex-type", steps };
    }

    const findMatch = raw.match(/^find\s+(.+)$/i);
    if (findMatch && findMatch[1].trim()) {
      return {
        matched: true,
        source: "deterministic_reflex",
        macroId: "reflex-find-text",
        steps: [
          { op: "hotkey", keys: ["ctrl", "f"] },
          { op: "wait", ms: 120 },
          { op: "type", text: findMatch[1].trim() },
          { op: "hotkey", keys: ["enter"] }
        ]
      };
    }

    const snapNamed = lower.match(/^(?:snap(?:\s+window)?|move\s+window)(?:\s+(.+?))?\s+(left|right)$/);
    if (snapNamed) {
      return {
        matched: true,
        source: "voice_programmatic",
        macroId: `reflex-snap-${snapNamed[2]}`,
        programmatic: {
          op: "window",
          action: snapNamed[2] === "left" ? "snap_left" : "snap_right",
          title_contains: (snapNamed[1] || "").trim()
        }
      };
    }

    const snapSimple = lower.match(/^snap\s+(left|right)$/);
    if (snapSimple) {
      return {
        matched: true,
        source: "voice_programmatic",
        macroId: `reflex-snap-${snapSimple[1]}`,
        programmatic: {
          op: "window",
          action: snapSimple[1] === "left" ? "snap_left" : "snap_right",
          title_contains: ""
        }
      };
    }

    const winOpMatch = lower.match(/^(maximize|minimize|restore)(?:\s+window)?(?:\s+(.+))?$/);
    if (winOpMatch) {
      return {
        matched: true,
        source: "voice_programmatic",
        macroId: `reflex-window-${winOpMatch[1]}`,
        programmatic: {
          op: "window",
          action: winOpMatch[1],
          title_contains: (winOpMatch[2] || "").trim()
        }
      };
    }

    const closeWinMatch = lower.match(/^close\s+(?:the\s+)?window(?:\s+(.+))?$/) ||
      (lower !== "close tab" && lower.match(/^close\s+(?!tab\b)(.+)$/));
    if (closeWinMatch) {
      return {
        matched: true,
        source: "voice_programmatic",
        macroId: "reflex-window-close",
        programmatic: {
          op: "window",
          action: "close",
          title_contains: (closeWinMatch[1] || "").trim()
        }
      };
    }

    if (SIMPLE_HOTKEY_REFLEXES[lower]) {
      const hk = SIMPLE_HOTKEY_REFLEXES[lower];
      return {
        matched: true,
        source: "deterministic_reflex",
        macroId: hk.id,
        steps: [{ op: "hotkey", keys: hk.keys }]
      };
    }

    if (lower === "delete line") {
      return {
        matched: true,
        source: "deterministic_reflex",
        macroId: "reflex-delete-line",
        steps: [
          { op: "hotkey", keys: ["home"] },
          { op: "hotkey", keys: ["shift", "end"] },
          { op: "hotkey", keys: ["backspace"] }
        ]
      };
    }

    if (lower === "scroll down") return { matched: true, source: "deterministic_reflex", macroId: "reflex-scroll-down", steps: [{ op: "scroll", delta: -480 }] };
    if (lower === "scroll up") return { matched: true, source: "deterministic_reflex", macroId: "reflex-scroll-up", steps: [{ op: "scroll", delta: 480 }] };
    if (lower === "scroll down fast") return { matched: true, source: "deterministic_reflex", macroId: "reflex-scroll-down-fast", steps: [{ op: "scroll", delta: -1200 }] };
    if (lower === "scroll up fast") return { matched: true, source: "deterministic_reflex", macroId: "reflex-scroll-up-fast", steps: [{ op: "scroll", delta: 1200 }] };

    if (lower === "volume up" || lower === "turn up the volume" || lower === "louder") {
      return { matched: true, source: "deterministic_reflex", macroId: "reflex-volume-up", steps: [{ op: "hotkey", keys: ["volume_up"] }, { op: "hotkey", keys: ["volume_up"] }] };
    }
    if (lower === "volume down" || lower === "turn down the volume" || lower === "quieter") {
      return { matched: true, source: "deterministic_reflex", macroId: "reflex-volume-down", steps: [{ op: "hotkey", keys: ["volume_down"] }, { op: "hotkey", keys: ["volume_down"] }] };
    }

    const ytMatch = raw.match(/^(?:search\s+youtube\s+for|youtube\s+search|play\s+(.+?)\s+on\s+youtube)\s*(.*)$/i);
    if (ytMatch) {
      const q = (ytMatch[1] || ytMatch[2] || "").trim();
      if (q) {
        const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
        return { matched: true, source: "deterministic_reflex", macroId: "reflex-youtube-search", steps: [{ op: "launch_app", app: url }] };
      }
    }

    const searchMatch = raw.match(/^(?:google|search(?:\s+the\s+web)?\s+for|look\s+up)\s+(.+)$/i);
    if (searchMatch && searchMatch[1].trim()) {
      const url = `https://www.google.com/search?q=${encodeURIComponent(searchMatch[1].trim())}`;
      return { matched: true, source: "deterministic_reflex", macroId: "reflex-web-search", steps: [{ op: "launch_app", app: url }] };
    }

    const siteMatch = lower.match(/^(?:go to|open website)\s+([a-z0-9.\- ]+)$/);
    if (siteMatch) {
      const target = siteMatch[1].trim();
      let url = SITE_SHORTCUTS[target] || "";
      if (!url) {
        const cleanHost = target.replace(/\s+dot\s+/g, ".").replace(/\s+/g, "");
        if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(cleanHost)) {
          url = `https://${cleanHost}`;
        }
      }
      if (url) {
        return { matched: true, source: "deterministic_reflex", macroId: "reflex-open-site", steps: [{ op: "launch_app", app: url }] };
      }
    }

    const launchOnly = lower.match(/^(?:open|launch|start)\s+(.+)$/);
    if (launchOnly) {
      const appQuery = launchOnly[1].trim();
      const appSpec = BUILTIN_APP_MAP[appQuery];
      if (appSpec) {
        return {
          matched: true,
          source: "deterministic_reflex",
          macroId: `reflex-launch-${appQuery.replace(/\s+/g, "-")}`,
          steps: [{ op: "launch_app", app: appSpec.app, args: appSpec.args || "" }]
        };
      }
      if (!/\s+(?:then|and)\s+/i.test(raw)) {
        return {
          matched: true,
          source: "voice_programmatic",
          macroId: "reflex-launch-any",
          programmatic: { op: "launch_any", query: appQuery }
        };
      }
    }

    const focusMatch = !/\s+(?:and|then)\s+/i.test(raw)
      ? raw.match(/^(?:switch to|focus)\s+(?:window\s+)?["']?(.+?)["']?$/i)
      : null;
    if (focusMatch && focusMatch[1].trim()) {
      return {
        matched: true,
        source: "deterministic_reflex",
        macroId: "reflex-focus-window",
        steps: [{ op: "focus_window", title_contains: focusMatch[1].trim() }]
      };
    }

    return null;
  }

  match(task) {
    const raw = (task || "").trim();
    const lower = raw.toLowerCase();
    if (!raw) return { matched: false };

    // 1. Single deterministic reflex
    const single = this.matchDeterministicSingle(raw);
    if (single) return single;

    // 2. Multi-step spoken command chaining ("open chrome then go to github", "open notepad then snap left")
    const sepRegex = /\s+then\s+/i.test(raw) ? /\s+then\s+/i : (/\s+and\s+/i.test(raw) ? /\s+and\s+/i : null);
    if (sepRegex) {
      const parts = raw.split(sepRegex).map((p) => p.trim()).filter(Boolean);
      if (parts.length >= 2 && parts.length <= 4) {
        const subMatches = parts.map((p) => this.matchDeterministicSingle(p));
        if (subMatches.every((m) => m && ((Array.isArray(m.steps) && m.steps.length > 0) || m.programmatic))) {
          if (subMatches.every((m) => Array.isArray(m.steps) && m.steps.length > 0)) {
            const combined = [];
            subMatches.forEach((m, idx) => {
              for (const st of m.steps) combined.push(st);
              if (idx < subMatches.length - 1) {
                const lastOp = m.steps[m.steps.length - 1]?.op;
                if (lastOp === "launch_app" || lastOp === "focus_window") {
                  combined.push({ op: "wait", ms: 400 });
                }
              }
            });
            return {
              matched: true,
              source: "deterministic_reflex_chain",
              macroId: `reflex-chain-${parts.length}`,
              steps: combined
            };
          }
          return {
            matched: true,
            source: "deterministic_reflex_mixed_chain",
            macroId: `reflex-chain-${parts.length}`,
            chain: subMatches
          };
        }
      }
    }

    // 3. Learned macro store matching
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
