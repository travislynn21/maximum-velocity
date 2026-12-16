import { daemon } from "../core/daemon_client.mjs";
import { discoverLlm, quickChatCompletion } from "../core/llm_client.mjs";

const STOP_WORDS = new Set(["stop", "abort", "cancel", "freeze", "emergency stop", "never mind"]);

export class VoicePilotAgent {
  constructor({ orchestrator, programmatic, privacy, safety, reflex, onEvent = () => {} }) {
    this.orchestrator = orchestrator;
    this.programmatic = programmatic;
    this.privacy = privacy;
    this.safety = safety;
    this.reflex = reflex;
    this.onEvent = onEvent;

    this.active = false;
    this.mode = "live";
    this.wakeWord = "velocity";
    this.speakReplies = true;
    this.showHud = true;
    this.deviceIndex = 0;
    this.voice = "";
    this.rate = 1;
    this.computeMode = "balanced";
    this.lastSeq = 0;
    this.busy = false;
    this._pollRunning = false;
  }

  emit(type, data = {}) {
    try {
      this.onEvent({ type, ts: Date.now(), ...data });
    } catch {}
  }

  normalizeUtterance(raw) {
    let txt = String(raw || "").trim();
    if (!txt) return "";
    txt = txt.replace(/^(?:please|can you|could you|would you)\s+/i, "").trim();
    if (this.mode === "wake" && !STOP_WORDS.has(txt.toLowerCase())) {
      const w = this.wakeWord.toLowerCase();
      const lower = txt.toLowerCase();
      for (const prefix of [`hey ${w}, `, `hey ${w} `, `okay ${w} `, `${w}, `, `${w} `]) {
        if (lower.startsWith(prefix)) {
          txt = txt.slice(prefix.length).trim();
          break;
        }
      }
    }
    return txt;
  }

  async safeSpeak(text, opts = {}) {
    const clean = String(text || "").trim();
    if (!clean || !(opts.speakReplies ?? this.speakReplies)) return;
    try {
      await daemon.voiceSpeak(clean, {
        interrupt: opts.interrupt ?? true,
        voice: opts.voice ?? this.voice,
        rate: opts.rate ?? this.rate
      });
    } catch {}
  }

  async stopSpeakingOnly() {
    try {
      await daemon.voiceStopSpeaking();
    } catch {}
  }

  async executeProgrammaticFastPath(prog, macroId) {
    const t0 = Date.now();
    await daemon.resetOverride().catch(() => {});
    await this.privacy.syncToDaemon();

    if (prog.op === "launch_any") {
      for (const rx of this.safety.textRegexes || []) {
        if (rx.test(prog.query || "")) {
          return { ok: false, tier: -1, status: "blocked", llm_tokens: 0, total_ms: Date.now() - t0, reply: `Blocked launch of ${prog.query}.` };
        }
      }
      const res = await daemon.launchAny(prog.query);
      if (res.ok) {
        const reply = `Opened ${res.app || prog.query}.`;
        await daemon.voiceHud({ state: "done", text: reply }).catch(() => {});
        return { ok: true, tier: -1, source: "voice_app_index", macro_id: macroId, status: "done", llm_tokens: 0, total_ms: Date.now() - t0, reply, detail: res };
      }
      // Signal caller to fall through to local LLM if Start Menu app wasn't found locally
      return { ok: false, fallback_to_llm: true, tier: -1, status: "not_in_app_index", llm_tokens: 0, total_ms: Date.now() - t0, reply: res.error };
    }

    if (prog.op === "find_and_click") {
      const res = await daemon.findAndClick({
        query: prog.query,
        button: prog.button || "left",
        invokeFirst: !prog.doubleClick && !prog.hover,
        ocrFallback: true,
        doubleClick: Boolean(prog.doubleClick),
        hover: Boolean(prog.hover)
      });
      const verb = prog.hover ? "Hovered" : (prog.doubleClick ? "Double-clicked" : "Clicked");
      const reply = res.ok
        ? `${verb} ${res.target?.name || prog.query}.`
        : (res.blocked ? `Blocked: ${res.reason}` : `Could not find ${prog.query}.`);
      await daemon.voiceHud({ state: res.ok ? "done" : "error", text: reply }).catch(() => {});
      return {
        ok: Boolean(res.ok),
        tier: -1,
        source: `voice_programmatic:${res.source || "uia"}`,
        macro_id: macroId,
        status: res.ok ? "done" : (res.blocked ? "blocked" : "not_found"),
        llm_tokens: 0,
        total_ms: Date.now() - t0,
        reply,
        detail: res
      };
    }

    if (prog.op === "type_into") {
      const check = this.safety.inspectAction({ op: "set_value", text: prog.text || "" }, [], false);
      if (!check.safe) {
        return { ok: false, tier: -1, status: "blocked", llm_tokens: 0, total_ms: Date.now() - t0, reply: check.reason };
      }
      const res = await daemon.typeInto({
        query: prog.query,
        text: prog.text,
        submit: Boolean(prog.submit)
      });
      const reply = res.ok ? `Typed into ${res.target?.name || prog.query}.` : (res.error || `Could not find ${prog.query}.`);
      await daemon.voiceHud({ state: res.ok ? "done" : "error", text: reply }).catch(() => {});
      return {
        ok: Boolean(res.ok),
        tier: -1,
        source: "voice_programmatic",
        macro_id: macroId,
        status: res.ok ? "done" : "not_found",
        llm_tokens: 0,
        total_ms: Date.now() - t0,
        reply,
        detail: res
      };
    }

    if (prog.op === "window") {
      const res = await this.programmatic.windowControl({
        action: prog.action,
        titleContains: prog.title_contains || ""
      });
      const label = prog.action.replace("_", " ");
      const reply = res.ok
        ? `${label}${res.title ? `: ${res.title}` : " done"}.`
        : (res.error || `Window action ${label} failed.`);
      await daemon.voiceHud({ state: res.ok ? "done" : "error", text: reply }).catch(() => {});
      return {
        ok: Boolean(res.ok),
        tier: -1,
        source: "voice_programmatic",
        macro_id: macroId,
        status: res.ok ? "done" : "error",
        llm_tokens: 0,
        total_ms: Date.now() - t0,
        reply,
        detail: res
      };
    }

    if (prog.op === "read_screen") {
      const rt = await daemon.readText();
      let rawText = rt.redacted
        ? "Screen protected by Privacy Blackout."
        : (rt.text || "");
      if (!rawText && !rt.redacted) {
        const o = await daemon.ocr(false);
        rawText = o.compact_ocr || "Nothing readable on the active window.";
      }
      const scrubbed = this.privacy.scrubText(rawText).replace(/\s+/g, " ").trim();
      const shortReply = scrubbed.length > 220 ? `${scrubbed.slice(0, 220)}...` : scrubbed;
      return {
        ok: true,
        tier: -1,
        source: "voice_programmatic",
        macro_id: macroId,
        status: "done",
        llm_tokens: 0,
        total_ms: Date.now() - t0,
        reply: shortReply || "Nothing readable on screen.",
        text: scrubbed
      };
    }

    if (prog.op === "read_clipboard") {
      const clip = await this.programmatic.clipboard({ action: "get" });
      const text = (clip.text || "").replace(/\s+/g, " ").trim();
      const shortReply = text
        ? (text.length > 220 ? `Clipboard: ${text.slice(0, 220)}...` : `Clipboard: ${text}`)
        : "Clipboard is empty.";
      return {
        ok: true,
        tier: -1,
        source: "voice_programmatic",
        macro_id: macroId,
        status: "done",
        llm_tokens: 0,
        total_ms: Date.now() - t0,
        reply: shortReply,
        text
      };
    }

    if (prog.op === "ask_screen") {
      const perc = await daemon.perceive({ diff: false, ocrFallback: true, maxElements: 60 });
      if (perc.redacted) {
        return { ok: true, tier: 0, status: "redacted", llm_tokens: 0, total_ms: Date.now() - t0, reply: "This window is protected by Privacy Blackout." };
      }
      const rt = await daemon.readText();
      const content = this.privacy.scrubText((rt.text || perc.compact_tree || "").slice(0, 2200));
      const llm = await discoverLlm({ mode: this.computeMode, autoBoot: true, onStatus: (m) => this.emit("voice_hypothesis", { text: m }) });
      const ans = await quickChatCompletion({
        baseUrl: llm.baseUrl,
        model: llm.model,
        systemPrompt: "Answer the user's spoken question about their active Windows screen in 1 to 2 short clear sentences suitable for text-to-speech.",
        userPrompt: `Window: ${perc.active_window?.title || ""}\nQuestion: ${prog.question}\nScreen content:\n${content}`
      });
      await daemon.voiceHud({ state: "done", text: ans.text }).catch(() => {});
      return {
        ok: true,
        tier: 0,
        source: "voice_screen_qa",
        macro_id: macroId,
        status: "done",
        llm_tokens: (ans.promptTokens || 0) + (ans.completionTokens || 0),
        total_ms: Date.now() - t0,
        reply: ans.text
      };
    }

    return { ok: false, tier: -1, status: "unsupported_programmatic", llm_tokens: 0, total_ms: Date.now() - t0, reply: "Unsupported command." };
  }

  async handleUtterance(rawText, { source = "voice", confidence = 1.0, speakReplies = this.speakReplies } = {}) {
    const clean = this.normalizeUtterance(rawText);
    if (!clean) return { ok: false, ignored: true };
    const lower = clean.toLowerCase();

    if (lower === "stop listening" || lower === "pause listening" || lower === "go to sleep") {
      await this.stop();
      const reply = "Voice Pilot paused.";
      this.emit("voice_stopped", { text: clean, reply, reason: "voice_pause" });
      await this.safeSpeak(reply, { speakReplies });
      return { ok: true, stopped_listening: true, status: "voice_paused", llm_tokens: 0, total_ms: 0, reply };
    }

    if (STOP_WORDS.has(lower)) {
      await daemon.ensure();
      await daemon.stop().catch(() => {});
      await daemon.voiceStopSpeaking().catch(() => {});
      await daemon.clearOverlay().catch(() => {});
      const reply = "Stopped.";
      this.emit("voice_stopped", { text: clean, reply, reason: "voice_stop" });
      return { ok: true, stopped: true, status: "stopped", llm_tokens: 0, total_ms: 0, reply };
    }

    this.busy = true;
    const started = Date.now();
    this.emit("voice_command", { text: clean, source, confidence });

    try {
      const reflexHit = this.reflex.match(clean);
      if (reflexHit?.matched && reflexHit.programmatic) {
        const res = await this.executeProgrammaticFastPath(reflexHit.programmatic, reflexHit.macroId);
        if (!res.fallback_to_llm) {
          this.emit("voice_result", { text: clean, ...res });
          await this.safeSpeak(res.reply, { speakReplies });
          return res;
        }
      }

      const res = await this.orchestrator.runTask({
        task: clean,
        mode: this.computeMode,
        onEvent: (ev) => this.emit("step", ev)
      });
      const reply = res.reply || (res.ok
        ? (res.tier === -1 ? `Done (${res.total_ms} ms).` : `Done in ${res.total_ms} milliseconds.`)
        : `Could not complete: ${res.status || "error"}`);

      await daemon.voiceHud({ state: res.ok ? "done" : "error", text: reply }).catch(() => {});
      this.emit("voice_result", { text: clean, reply, ...res });
      await this.safeSpeak(reply, { speakReplies });
      return { ...res, reply };
    } catch (err) {
      const reply = err.message || "Voice command failed.";
      const errRes = { ok: false, status: `error:${reply}`, llm_tokens: 0, total_ms: Date.now() - started, reply };
      await daemon.voiceHud({ state: "error", text: reply }).catch(() => {});
      this.emit("voice_result", { text: clean, ...errRes });
      await this.safeSpeak(reply, { speakReplies });
      return errRes;
    } finally {
      this.busy = false;
    }
  }

  async start(opts = {}) {
    await daemon.ensure();
    if (opts.mode) this.mode = opts.mode;
    if (opts.wakeWord || opts.wake_word) this.wakeWord = String(opts.wakeWord || opts.wake_word).trim().toLowerCase();
    if (opts.speakReplies !== undefined || opts.speak_replies !== undefined) {
      this.speakReplies = Boolean(opts.speakReplies ?? opts.speak_replies);
    }
    if (opts.showHud !== undefined || opts.show_hud !== undefined) {
      this.showHud = Boolean(opts.showHud ?? opts.show_hud);
    }
    if (opts.deviceIndex !== undefined || opts.device_index !== undefined) {
      this.deviceIndex = Number(opts.deviceIndex ?? opts.device_index) || 0;
    }
    if (opts.voice !== undefined) this.voice = String(opts.voice || "");
    if (opts.rate !== undefined) this.rate = Number(opts.rate) || 1;
    if (opts.computeMode) this.computeMode = opts.computeMode;

    const status = await daemon.voiceStart({
      mode: this.mode,
      wake_word: this.wakeWord,
      speak_replies: this.speakReplies,
      show_hud: this.showHud,
      device_index: this.deviceIndex,
      voice: this.voice,
      rate: this.rate
    });
    this.lastSeq = status.last_seq || this.lastSeq;
    this.active = Boolean(status.listening);
    this.emit("voice_status", { ...status, agent_active: this.active });
    if (this.active && !this._pollRunning) {
      this._startPollLoop();
    }
    return status;
  }

  async stop() {
    this.active = false;
    await daemon.ensure();
    const status = await daemon.voiceStop();
    this.emit("voice_status", { ...status, agent_active: false });
    return status;
  }

  async speak(text, opts = {}) {
    await daemon.ensure();
    return daemon.voiceSpeak(text, {
      interrupt: opts.interrupt ?? true,
      voice: opts.voice ?? this.voice,
      rate: opts.rate ?? this.rate
    });
  }

  async getStatus() {
    try {
      await daemon.ensure();
      const s = await daemon.voiceStatus();
      return { ...s, agent_active: this.active };
    } catch (err) {
      return { ok: false, listening: false, agent_active: false, error: err.message };
    }
  }

  _startPollLoop() {
    this._pollRunning = true;
    (async () => {
      while (this.active) {
        try {
          const poll = await daemon.voiceEvents(this.lastSeq, 2500);
          if (poll?.last_seq && poll.last_seq > this.lastSeq) {
            this.lastSeq = poll.last_seq;
          }
          for (const ev of poll?.events || []) {
            if (ev.type === "hypothesis") {
              this.emit("voice_hypothesis", ev);
            } else if (ev.type === "final") {
              await this.handleUtterance(ev.text, {
                source: ev.grammar || "whisper",
                confidence: ev.confidence
              });
            }
          }
        } catch {
          if (!this.active) break;
          await new Promise((r) => setTimeout(r, 350));
        }
      }
      this._pollRunning = false;
    })();
  }
}
