import { daemon } from "../core/daemon_client.mjs";
import { discoverLlm } from "../core/llm_client.mjs";
import { SafetySentinel } from "../agents/safety_sentinel.mjs";
import { ReflexRouter } from "../agents/reflex_router.mjs";
import { OperatorAgent } from "../agents/operator_agent.mjs";
import { VerifierAgent } from "../agents/verifier_agent.mjs";
import { SkillDistiller } from "../agents/skill_distiller.mjs";
import { PrivacyGuardian } from "../agents/privacy_guardian.mjs";
import { ProgrammaticAgent } from "../agents/programmatic_agent.mjs";
import { DemoRecorderAgent } from "../agents/demo_recorder_agent.mjs";
import { VoicePilotAgent } from "../agents/voice_pilot_agent.mjs";

export const AGENT_ROSTER = [
  { id: "reflex_router", name: "ReflexRouter", tier: "Tier -1", role: "Instant 0-token pattern & learned macro matcher" },
  { id: "privacy_guardian", name: "PrivacyGuardian", tier: "Always-On", role: "On-device window blackout & secret scrubber" },
  { id: "safety_sentinel", name: "SafetySentinel", tier: "Always-On", role: "Synchronous destructive command/UI blocker" },
  { id: "operator_agent", name: "OperatorAgent", tier: "Tier 0-2", role: "Streaming Micro-DSL & direct UIA pattern planner" },
  { id: "programmatic_agent", name: "ProgrammaticAgent", tier: "Fast-Path", role: "find_and_click, wait_for, clipboard & window control" },
  { id: "verifier_agent", name: "VerifierAgent", tier: "Post-Step", role: "AX/pixel delta tracking & tier escalation" },
  { id: "skill_distiller", name: "SkillDistiller", tier: "Learning", role: "Converts verified tasks into 0-token macros" },
  { id: "demo_recorder", name: "DemoRecorderAgent", tier: "Show-Me-Once", role: "Records human clicks into reusable macros" },
  { id: "voice_pilot", name: "VoicePilotAgent", tier: "Live Speech", role: "Offline Windows SAPI speech-to-action, TTS & live HUD" }
];

export class MaxVelocityOrchestrator {
  constructor() {
    this.safety = new SafetySentinel();
    this.reflex = new ReflexRouter();
    this.operator = new OperatorAgent();
    this.distiller = new SkillDistiller();
    this.privacy = new PrivacyGuardian();
    this.programmatic = new ProgrammaticAgent();
    this.recorder = new DemoRecorderAgent();
    this.voicePilot = new VoicePilotAgent({
      orchestrator: this,
      programmatic: this.programmatic,
      privacy: this.privacy,
      safety: this.safety,
      reflex: this.reflex
    });
  }

  listAgents() {
    return AGENT_ROSTER;
  }

  async runTask({
    task,
    mode = "balanced",
    maxSteps = 10,
    dryRun = false,
    allowHighRisk = false,
    noReflex = false,
    apiBase = "",
    model = "",
    onEvent = () => {}
  }) {
    const runStart = Date.now();
    const health = await daemon.ensure();
    await this.privacy.syncToDaemon().catch(() => {});
    const emit = (type, data = {}) => onEvent({ type, ts: Date.now(), ...data });

    emit("daemon_ready", { screen: `${health.screen_w}x${health.screen_h}`, ram_mb: health.ram_mb });

    // Tier -1: Deterministic Reflex / Learned Macro check (0 LLM tokens!)
    if (!noReflex && !dryRun) {
      const reflexHit = this.reflex.match(task);
      if (reflexHit.matched) {
        if (reflexHit.programmatic) {
          emit("reflex_hit", { source: reflexHit.source, macroId: reflexHit.macroId, steps: 1 });
          const fastRes = await this.voicePilot.executeProgrammaticFastPath(reflexHit.programmatic, reflexHit.macroId);
          if (!fastRes.fallback_to_llm) return fastRes;
        }
        if (Array.isArray(reflexHit.chain)) {
          emit("reflex_hit", { source: reflexHit.source, macroId: reflexHit.macroId, steps: reflexHit.chain.length });
          let lastRes = { ok: true };
          let totalActions = 0;
          for (let i = 0; i < reflexHit.chain.length; i++) {
            const part = reflexHit.chain[i];
            if (part.programmatic) {
              lastRes = await this.voicePilot.executeProgrammaticFastPath(part.programmatic, part.macroId);
              if (!lastRes.ok) return { ...lastRes, llm_tokens: 0, total_ms: Date.now() - runStart };
              totalActions++;
            } else if (Array.isArray(part.steps)) {
              for (const step of part.steps) {
                const check = this.safety.inspectAction(step, [], allowHighRisk);
                if (!check.safe) {
                  return { ok: false, tier: -1, status: `blocked:${check.reason}`, llm_tokens: 0, total_ms: Date.now() - runStart };
                }
              }
              await daemon.resetOverride();
              await daemon.arm();
              try {
                lastRes = await daemon.actBatch(part.steps, { allowHighRisk, showOverlay: true });
              } finally {
                await daemon.disarm().catch(() => {});
              }
              totalActions += lastRes.completed_steps || 0;
              if (!lastRes.ok) {
                return { ok: false, tier: -1, status: `error:${lastRes.error || "chain_step_failed"}`, llm_tokens: 0, total_ms: Date.now() - runStart };
              }
              if (i < reflexHit.chain.length - 1 && part.steps.some((s) => s.op === "launch_app" || s.op === "focus_window")) {
                await new Promise((r) => setTimeout(r, 700));
              }
            }
          }
          return {
            ok: true,
            tier: -1,
            source: reflexHit.source,
            macro_id: reflexHit.macroId,
            status: "done",
            llm_tokens: 0,
            prompt_tokens: 0,
            completion_tokens: 0,
            total_actions: totalActions,
            total_ms: Date.now() - runStart
          };
        }
        if (Array.isArray(reflexHit.steps)) {
          emit("reflex_hit", { source: reflexHit.source, macroId: reflexHit.macroId, steps: reflexHit.steps.length });

          for (const step of reflexHit.steps) {
            const check = this.safety.inspectAction(step, [], allowHighRisk);
            if (!check.safe) {
              emit("blocked", { reason: check.reason });
              return { ok: false, tier: -1, status: `blocked:${check.reason}`, llm_tokens: 0, total_ms: Date.now() - runStart };
            }
          }

          await daemon.resetOverride();
          await daemon.arm();
          let actRes;
          try {
            await daemon.overlay(
              [{ kind: "banner", x: 0, y: 0, text: `REFLEX [0 TOKENS] ${reflexHit.macroId}`, color: "lime" }],
              { ttlMs: 2200 }
            );
            actRes = await daemon.actBatch(reflexHit.steps, { allowHighRisk, showOverlay: true });
          } finally {
            await daemon.disarm().catch(() => {});
          }

          return {
            ok: Boolean(actRes.ok),
            tier: -1,
            source: reflexHit.source,
            macro_id: reflexHit.macroId,
            status: actRes.ok ? "done" : (actRes.aborted ? `aborted:${actRes.reason}` : `error:${actRes.error}`),
            llm_tokens: 0,
            prompt_tokens: 0,
            completion_tokens: 0,
            total_actions: actRes.completed_steps || 0,
            spawned_pid: actRes.spawned_pid || null,
            total_ms: Date.now() - runStart
          };
        }
      }
    }

    // Discover local LLM (LM Studio / Ollama / llama.cpp) — auto-boots LM Studio if needed
    const llm = await discoverLlm({
      apiBase,
      model,
      mode,
      autoBoot: true,
      onStatus: (message) => emit("llm_booting", { message })
    });
    emit("llm_ready", { provider: llm.provider, model: llm.model, visionCapable: llm.visionCapable });

    const verifier = new VerifierAgent();
    if (!dryRun) {
      await daemon.resetOverride();
      await daemon.arm();
    }

    const history = [];
    const stepMetrics = [];
    const recordedActions = [];
    let prevPerceive = null;
    let prevStepActions = 0;
    let forceVisionNext = mode === "vision";
    let totalActions = 0;
    let totalPromptTokens = 0;
    let totalCompletionTokens = 0;
    let finalStatus = "max_steps_reached";

    try {
      for (let step = 1; step <= maxSteps; step++) {
        const tP = Date.now();
        const rawPerceive = await daemon.perceive({
          diff: step > 1,
          ocrFallback: true,
          maxElements: mode === "vision" ? 65 : 45,
          budgetMs: 140
        });
        const perceive = {
          ...rawPerceive,
          compact_tree: this.privacy.scrubText(rawPerceive.compact_tree || ""),
          compact_delta: this.privacy.scrubText(rawPerceive.compact_delta || "")
        };
        const perceiveMs = Date.now() - tP;

        const ver = verifier.evaluateStep({
          prevPerceive,
          currPerceive: perceive,
          actionsCount: prevStepActions,
          mode,
          visionCapable: llm.visionCapable
        });
        prevPerceive = perceive;

        let capture = null;
        if ((forceVisionNext || ver.shouldEscalateVision) && llm.visionCapable && mode !== "fast") {
          capture = await daemon.capture({ maxWidth: 768, quality: 65, som: true });
        }
        forceVisionNext = false;

        let abortedReason = "";
        let blockedReason = "";
        let actionError = "";
        let stepActionsExecuted = 0;
        let actTimeAccum = 0;
        const overlayItems = [];

        const plan = await this.operator.planAndStream({
          llm,
          task,
          step,
          maxSteps,
          perceive,
          capture,
          history,
          dryRun,
          onCommand: async (cmd) => {
            if (cmd.type === "overlay") {
              const el = cmd.id != null ? (perceive.elements || []).find((e) => e.id === cmd.id) : null;
              overlayItems.push({
                kind: "box",
                x: cmd.x ?? el?.x ?? 40,
                y: cmd.y ?? el?.y ?? 40,
                w: el?.w ?? 90,
                h: el?.h ?? 34,
                text: cmd.text || "",
                color: cmd.color || "cyan"
              });
            }
            if (cmd.type === "act") {
              const check = this.safety.inspectAction(cmd.action, perceive.elements || [], allowHighRisk);
              if (!check.safe) {
                blockedReason = check.reason;
                return;
              }
              if (!dryRun && !abortedReason && !blockedReason && !actionError) {
                const tA = Date.now();
                let res;
                if (cmd.action.op === "wait_for") {
                  res = await daemon.waitFor({ textContains: cmd.action.text_contains || "", timeoutMs: 5000 });
                } else if (cmd.action.op === "clipboard_set") {
                  res = await daemon.setClipboard(cmd.action.text || "");
                } else {
                  res = await daemon.actOne(cmd.action, { allowHighRisk, showOverlay: true });
                }
                actTimeAccum += Date.now() - tA;
                if (res.aborted) abortedReason = res.reason || "override";
                else if (res.blocked) blockedReason = res.reason || "blocked";
                else if (!res.ok) {
                  actionError = res.error || "action_failed";
                  emit("action_error", { step, error: actionError });
                } else {
                  stepActionsExecuted++;
                  totalActions++;
                  recordedActions.push(cmd.action);
                }
              }
            }
          }
        });

        if (!abortedReason && !blockedReason) {
          overlayItems.unshift({
            kind: "banner",
            x: 0,
            y: 0,
            text: `MAXIMUM VELOCITY [${step}] ${plan.status}`.slice(0, 72),
            color: dryRun ? "cyan" : "lime"
          });
          await daemon.overlay(overlayItems, { ttlMs: 3000 }).catch(() => {});
        }

        totalPromptTokens += plan.promptTokens;
        totalCompletionTokens += plan.completionTokens;
        prevStepActions = stepActionsExecuted;

        const metric = {
          step,
          perception_tier: capture ? 2 : (perceive.perception_tier || 0),
          perceive_ms: perceiveMs,
          vision_bytes: capture ? capture.bytes : 0,
          ttft_ms: plan.ttftMs,
          llm_ms: plan.llmMs,
          act_ms: dryRun ? 0 : actTimeAccum,
          prompt_tokens: plan.promptTokens,
          completion_tokens: plan.completionTokens,
          actions: plan.actions.length,
          status: plan.status,
          dry_run: dryRun
        };
        stepMetrics.push(metric);
        emit("step_done", metric);

        history.push(actionError ? `#${step}:err:${actionError}` : `#${step}:${plan.status}`);

        if (abortedReason) { finalStatus = `aborted:${abortedReason}`; break; }
        if (blockedReason) { finalStatus = `blocked:${blockedReason}`; break; }
        if (plan.done) { finalStatus = "done"; break; }
        if (plan.needVision && llm.visionCapable) forceVisionNext = true;
        if (dryRun) { finalStatus = "dry_run_complete"; break; }
      }
    } finally {
      if (!dryRun) await daemon.disarm().catch(() => {});
    }

    const ok = finalStatus === "done" || finalStatus === "dry_run_complete";
    const distilled = this.distiller.distill({ task, steps: recordedActions, ok, dryRun });

    return {
      ok,
      tier: stepMetrics[0]?.perception_tier ?? 0,
      status: finalStatus,
      provider: llm.provider,
      model: llm.model,
      screen: `${health.screen_w}x${health.screen_h}`,
      prompt_tokens: totalPromptTokens,
      completion_tokens: totalCompletionTokens,
      llm_tokens: totalPromptTokens + totalCompletionTokens,
      total_actions: totalActions,
      distilled,
      total_ms: Date.now() - runStart,
      steps: stepMetrics
    };
  }
}
