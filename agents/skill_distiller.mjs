import fs from "node:fs";
import path from "node:path";
import { REPO_ROOT } from "../core/daemon_client.mjs";

const MACROS_PATH = path.join(REPO_ROOT, "skills", "learned_macros.json");

export class SkillDistiller {
  constructor(macrosPath = MACROS_PATH) {
    this.macrosPath = macrosPath;
  }

  distill({ task, steps, ok, dryRun }) {
    if (!ok || dryRun || !Array.isArray(steps) || steps.length === 0 || steps.length > 8) {
      return { saved: false, reason: "ineligible" };
    }

    let store;
    try {
      store = JSON.parse(fs.readFileSync(this.macrosPath, "utf8"));
      if (!Array.isArray(store.macros)) store.macros = [];
    } catch {
      store = { version: 1, macros: [] };
    }

    const norm = (task || "").trim().toLowerCase();
    if (!norm || store.macros.some((m) => (m.pattern || "").toLowerCase() === norm)) {
      return { saved: false, reason: "already_exists" };
    }

    const id = `learned-${Date.now().toString(36)}`;
    store.macros.push({
      id,
      pattern: norm,
      description: `Distilled from verified task: ${task}`,
      uses: 1,
      steps
    });

    fs.mkdirSync(path.dirname(this.macrosPath), { recursive: true });
    fs.writeFileSync(this.macrosPath, JSON.stringify(store, null, 2), "utf8");
    return { saved: true, id, stepCount: steps.length };
  }
}
