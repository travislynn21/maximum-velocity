import fs from "node:fs";
import path from "node:path";
import { daemon, REPO_ROOT } from "../core/daemon_client.mjs";

const MACROS_PATH = path.join(REPO_ROOT, "skills", "learned_macros.json");

export class DemoRecorderAgent {
  constructor(macrosPath = MACROS_PATH) {
    this.macrosPath = macrosPath;
  }

  async start() {
    await daemon.ensure();
    return daemon.recordStart();
  }

  async stop({ savePattern = "", description = "" } = {}) {
    await daemon.ensure();
    const res = await daemon.recordStop();
    const steps = Array.isArray(res.steps) ? res.steps : [];

    let savedMacro = null;
    const pat = (savePattern || "").trim().toLowerCase();
    if (pat && steps.length > 0) {
      let store;
      try {
        store = JSON.parse(fs.readFileSync(this.macrosPath, "utf8"));
        if (!Array.isArray(store.macros)) store.macros = [];
      } catch {
        store = { version: 1, macros: [] };
      }
      const macro = {
        id: `recorded-${Date.now().toString(36)}`,
        pattern: pat,
        description: description || `Show-Me-Once recorded macro (${steps.length} steps)`,
        uses: 0,
        steps
      };
      store.macros.push(macro);
      fs.mkdirSync(path.dirname(this.macrosPath), { recursive: true });
      fs.writeFileSync(this.macrosPath, JSON.stringify(store, null, 2), "utf8");
      savedMacro = macro;
    }

    return {
      ok: true,
      count: steps.length,
      steps,
      saved_macro: savedMacro
    };
  }
}
