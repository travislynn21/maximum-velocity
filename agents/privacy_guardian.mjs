import fs from "node:fs";
import path from "node:path";
import { daemon, REPO_ROOT } from "../core/daemon_client.mjs";

const PRIVACY_PATH = path.join(REPO_ROOT, "config", "privacy_blackout.json");

export class PrivacyGuardian {
  constructor(policyPath = PRIVACY_PATH) {
    this.policyPath = policyPath;
    this._cachedPolicy = null;
    this._cachedMtime = -1;
  }

  loadPolicy() {
    try {
      const stat = fs.statSync(this.policyPath);
      if (this._cachedPolicy && stat.mtimeMs === this._cachedMtime) {
        return this._cachedPolicy;
      }
      const raw = JSON.parse(fs.readFileSync(this.policyPath, "utf8"));
      this._cachedPolicy = {
        blackout_windows: Array.isArray(raw.blackout_windows) ? raw.blackout_windows : [],
        secret_patterns: Array.isArray(raw.secret_patterns) ? raw.secret_patterns : []
      };
      this._cachedMtime = stat.mtimeMs;
      return this._cachedPolicy;
    } catch {
      this._cachedPolicy = { blackout_windows: [], secret_patterns: [] };
      this._cachedMtime = -1;
      return this._cachedPolicy;
    }
  }

  savePolicy(policy) {
    fs.mkdirSync(path.dirname(this.policyPath), { recursive: true });
    fs.writeFileSync(this.policyPath, JSON.stringify(policy, null, 2), "utf8");
    this._cachedPolicy = null;
    this._cachedMtime = -1;
  }

  listPatterns() {
    return this.loadPolicy().blackout_windows;
  }

  async syncToDaemon() {
    const patterns = this.listPatterns();
    await daemon.ensure();
    return daemon.setPrivacy(patterns);
  }

  async addPattern(pattern) {
    const clean = (pattern || "").trim().toLowerCase();
    if (!clean) throw new Error("Privacy pattern cannot be empty.");
    const policy = this.loadPolicy();
    if (!policy.blackout_windows.includes(clean)) {
      policy.blackout_windows.push(clean);
      this.savePolicy(policy);
    }
    await daemon.ensure();
    return daemon.setPrivacy(policy.blackout_windows);
  }

  async removePattern(pattern) {
    const clean = (pattern || "").trim().toLowerCase();
    const policy = this.loadPolicy();
    policy.blackout_windows = policy.blackout_windows.filter((p) => p !== clean);
    this.savePolicy(policy);
    await daemon.ensure();
    return daemon.setPrivacy(policy.blackout_windows);
  }

  scrubText(text) {
    let out = String(text || "");
    const { secret_patterns } = this.loadPolicy();
    for (const pat of secret_patterns) {
      try {
        out = out.replace(new RegExp(pat, "g"), "[REDACTED_SECRET]");
      } catch {}
    }
    return out;
  }
}
