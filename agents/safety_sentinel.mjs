import fs from "node:fs";
import path from "node:path";
import { REPO_ROOT } from "../core/daemon_client.mjs";

const POLICY_PATH = path.join(REPO_ROOT, "config", "safety_policy.json");

export class SafetySentinel {
  constructor(policyPath = POLICY_PATH) {
    const raw = JSON.parse(fs.readFileSync(policyPath, "utf8"));
    this.textRegexes = (raw.blocked_text_patterns || []).map((p) => new RegExp(p, "i"));
    this.uiLabelTerms = (raw.blocked_ui_labels || []).map((s) => s.toLowerCase());
    this.blockedApps = new Set((raw.blocked_launch_apps || []).map((s) => s.toLowerCase()));
    this.blockedHotkeys = (raw.blocked_hotkeys || []).map((arr) => arr.map((k) => k.toLowerCase()).sort().join("+"));
  }

  inspectAction(action, elements = [], allowHighRisk = false) {
    if (allowHighRisk) return { safe: true };

    const op = (action?.op || "").toLowerCase();
    if ((op === "type" || op === "set_value") && action.text) {
      for (const rx of this.textRegexes) {
        if (rx.test(action.text)) {
          return { safe: false, reason: `Destructive text blocked by SafetySentinel: "${action.text}"` };
        }
      }
    }

    if (op === "launch_app" && action.app) {
      const base = path.win32.basename(action.app.trim()).toLowerCase().replace(/\.exe$|\.com$/i, "");
      if (this.blockedApps.has(base)) {
        return { safe: false, reason: `High-risk system utility launch blocked: "${action.app}"` };
      }
      const combined = `${action.app} ${action.args || ""}`;
      for (const rx of this.textRegexes) {
        if (rx.test(combined)) {
          return { safe: false, reason: `Destructive launch arguments blocked: "${combined}"` };
        }
      }
    }

    if (op === "hotkey" && Array.isArray(action.keys)) {
      const sig = action.keys.map((k) => k.toLowerCase()).sort().join("+");
      if (this.blockedHotkeys.includes(sig)) {
        return { safe: false, reason: `Protected OS hotkey blocked: ${action.keys.join("+")}` };
      }
    }

    if (op === "click" || op === "move" || op === "invoke" || op === "smart_click" || op === "set_value") {
      let el = null;
      if (action.id != null) {
        el = elements.find((e) => e.id === action.id);
      } else if (action.x != null && action.y != null) {
        el = elements.find((e) => action.x >= e.x && action.x <= e.x + e.w && action.y >= e.y && action.y <= e.y + e.h);
      }
      const label = (el?.name || "").toLowerCase();
      for (const term of this.uiLabelTerms) {
        if (label.includes(term)) {
          return { safe: false, reason: `High-impact UI control "${el.name}" paused for confirmation.` };
        }
      }
    }

    return { safe: true };
  }
}
