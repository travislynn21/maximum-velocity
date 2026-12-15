import { daemon } from "../core/daemon_client.mjs";
import { SafetySentinel } from "./safety_sentinel.mjs";
import { PrivacyGuardian } from "./privacy_guardian.mjs";

export class ProgrammaticAgent {
  constructor() {
    this.safety = new SafetySentinel();
    this.privacy = new PrivacyGuardian();
  }

  async findAndClick({ query, button = "left", invokeFirst = true, ocrFallback = true, allowHighRisk = false }) {
    await daemon.ensure();
    await daemon.resetOverride().catch(() => {});
    await this.privacy.syncToDaemon();
    if (!allowHighRisk) {
      const qLower = String(query || "").toLowerCase();
      for (const term of this.safety.uiLabelTerms) {
        if (qLower.includes(term)) {
          return { ok: false, blocked: true, reason: `High-impact UI target "${query}" paused for confirmation.` };
        }
      }
    }
    const res = await daemon.findAndClick({ query, button, invokeFirst, ocrFallback, allowHighRisk });
    if (res.target && typeof res.target === "object") {
      res.target = {
        ...res.target,
        name: this.privacy.scrubText(res.target.name || ""),
        value: this.privacy.scrubText(res.target.value || "")
      };
    }
    return res;
  }

  async waitFor({ windowContains = "", textContains = "", timeoutMs = 6000, pollMs = 250 }) {
    await daemon.ensure();
    await this.privacy.syncToDaemon();
    const res = await daemon.waitFor({ windowContains, textContains, timeoutMs, pollMs });
    if (res.match && typeof res.match === "object") {
      res.match = {
        ...res.match,
        name: this.privacy.scrubText(res.match.name || ""),
        value: this.privacy.scrubText(res.match.value || ""),
        window: this.privacy.scrubText(res.match.window || "")
      };
    }
    return res;
  }

  async clipboard({ action = "get", text = "" }) {
    await daemon.ensure();
    if (action === "set") {
      return daemon.setClipboard(text);
    }
    const res = await daemon.getClipboard();
    return {
      ...res,
      text: this.privacy.scrubText(res.text || "")
    };
  }

  async windowControl({ action = "list", titleContains = "" }) {
    await daemon.ensure();
    if (action === "list") return daemon.listWindows();
    return daemon.manageWindow(action, titleContains);
  }
}
