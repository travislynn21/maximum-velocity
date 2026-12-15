export class VerifierAgent {
  constructor() {
    this.zeroDeltaStreak = 0;
  }

  reset() {
    this.zeroDeltaStreak = 0;
  }

  evaluateStep({ prevPerceive, currPerceive, actionsCount, mode, visionCapable }) {
    if (prevPerceive) {
      const sameWin = prevPerceive.active_window?.hwnd === currPerceive.active_window?.hwnd;
      const sameHash = prevPerceive.tree_hash === currPerceive.tree_hash;
      if (sameWin && sameHash && actionsCount > 0) {
        this.zeroDeltaStreak++;
      } else {
        this.zeroDeltaStreak = 0;
      }
    }

    const lowElements = (currPerceive.element_count || 0) < 3;
    const shouldEscalateVision =
      visionCapable &&
      mode !== "fast" &&
      (mode === "vision" || lowElements || this.zeroDeltaStreak >= 2);

    return {
      changed: !currPerceive.unchanged,
      zeroDeltaStreak: this.zeroDeltaStreak,
      shouldEscalateVision,
      perceptionTier: currPerceive.perception_tier || 0
    };
  }
}
