export interface CompositionSignals {
  faceCount: number;
  primaryFacePan: number | null;
  personCount: number;
  objectCount: number;
  objectPan: number | null;
  textRegionCount: number;
  textPan: number | null;
  uiScore: number;
  motionScore: number;
  faceSpan: number;
  textSpan: number;
  gazeDirection: number;
  speakerScore: number;
  gesturePan: number | null;
  gestureScore: number;
  sceneChangeScore: number;
  saliencyPan: number;
  saliencyScore: number;
}

export interface CompositionDecision {
  pan: number;
  confidence: number;
  reason: "face" | "person" | "object" | "text" | "ui" | "gesture" | "saliency" | "memory" | "center";
  locked: boolean;
  intent: "single-person" | "conversation" | "presentation" | "demonstration" | "object" | "general";
}

interface Candidate {
  pan: number;
  confidence: number;
  reason: CompositionDecision["reason"];
}

class MemoryFocus {
  private candidate: Candidate | null = null;
  private expiresAt = 0;

  remember(candidate: Candidate, now: number): void {
    if (candidate.reason === "center" || candidate.reason === "ui" || candidate.reason === "saliency") return;
    this.candidate = candidate;
    const duration = candidate.reason === "face" ? 3500 : candidate.reason === "gesture" ? 1200 : 2500;
    this.expiresAt = now + duration;
  }

  recall(now: number): Candidate | null {
    if (!this.candidate || now > this.expiresAt) return null;
    return { ...this.candidate, confidence: this.candidate.confidence * 0.72, reason: "memory" };
  }

  reset(): void {
    this.candidate = null;
    this.expiresAt = 0;
  }
}

class SceneLock {
  private currentPan = 0.5;
  private pending: Candidate | null = null;
  private pendingSince = 0;
  private lockedUntil = 0;
  private hasCommitted = false;

  update(candidate: Candidate, now: number): CompositionDecision {
    if (Math.abs(candidate.pan - this.currentPan) < 0.045) {
      this.pending = null;
      return { ...candidate, pan: this.currentPan, locked: now < this.lockedUntil, intent: "general" };
    }

    if (now < this.lockedUntil && candidate.confidence < 0.88) {
      return { ...candidate, pan: this.currentPan, locked: true, intent: "general" };
    }

    if (!this.pending || Math.abs(this.pending.pan - candidate.pan) > 0.1 || this.pending.reason !== candidate.reason) {
      this.pending = candidate;
      this.pendingSince = now;
      return { ...candidate, pan: this.currentPan, locked: true, intent: "general" };
    }

    this.pending = {
      ...candidate,
      pan: this.pending.pan * 0.65 + candidate.pan * 0.35,
    };

    const confirmationTime = this.hasCommitted
      ? candidate.confidence >= 0.9 ? 500 : 850
      : candidate.confidence >= 0.9 ? 220 : 420;
    if (now - this.pendingSince < confirmationTime) {
      return { ...candidate, pan: this.currentPan, locked: true, intent: "general" };
    }

    this.currentPan = Math.max(0, Math.min(1, this.pending.pan));
    this.hasCommitted = true;
    this.lockedUntil = now + 1800;
    this.pending = null;
    return { ...candidate, pan: this.currentPan, locked: true, intent: "general" };
  }

  reset(): void {
    this.currentPan = 0.5;
    this.pending = null;
    this.pendingSince = 0;
    this.lockedUntil = 0;
    this.hasCommitted = false;
  }

  jumpTo(candidate: Candidate, now: number): CompositionDecision {
    this.currentPan = Math.max(0, Math.min(1, candidate.pan));
    this.hasCommitted = true;
    this.pending = null;
    this.lockedUntil = now + 700;
    return { ...candidate, pan: this.currentPan, locked: true, intent: "general" };
  }
}

export class CompositionEngine {
  private memory = new MemoryFocus();
  private sceneLock = new SceneLock();

  decide(signals: CompositionSignals, now: number): CompositionDecision {
    const candidates: Candidate[] = [];
    const presentation = signals.uiScore >= 0.58 && signals.textRegionCount >= 3 && signals.textSpan >= 0.45;
    const conversation = signals.faceCount >= 2;
    let intent: CompositionDecision["intent"] = "general";

    if (presentation) intent = "presentation";
    else if (signals.gestureScore >= 0.55 && signals.gesturePan !== null) intent = "demonstration";
    else if (conversation) intent = "conversation";
    else if (signals.faceCount === 1 || signals.personCount === 1) intent = "single-person";
    else if (signals.objectCount > 0) intent = "object";

    if (presentation) {
      candidates.push({ pan: signals.textPan ?? 0.5, confidence: 0.98, reason: "ui" });
    }
    if (signals.gestureScore >= 0.55 && signals.gesturePan !== null) {
      candidates.push({ pan: signals.gesturePan, confidence: 0.86 + signals.gestureScore * 0.1, reason: "gesture" });
    }

    if (signals.faceCount > 0 && signals.primaryFacePan !== null) {
      const groupBoost = conversation ? Math.min(0.025, signals.faceSpan * 0.04) : 0;
      const gazePan = Math.max(0, Math.min(1, signals.primaryFacePan + signals.gazeDirection * 0.07));
      const speakerBoost = Math.min(0.025, signals.speakerScore * 0.04);
      candidates.push({ pan: gazePan, confidence: 0.945 + groupBoost + speakerBoost, reason: "face" });
    }
    if (signals.personCount > 0 && signals.objectPan !== null) {
      candidates.push({ pan: signals.objectPan, confidence: 0.84, reason: "person" });
    } else if (signals.objectCount > 0 && signals.objectPan !== null) {
      candidates.push({ pan: signals.objectPan, confidence: 0.62, reason: "object" });
    }
    if (signals.textRegionCount > 0 && signals.textPan !== null) {
      candidates.push({ pan: signals.textPan, confidence: 0.58 + Math.min(0.16, signals.textRegionCount * 0.02), reason: "text" });
    }
    if (signals.uiScore > 0.45) {
      candidates.push({ pan: 0.5, confidence: 0.7 + signals.uiScore * 0.18, reason: "ui" });
    }

    candidates.sort((left, right) => right.confidence - left.confidence);
    const saliencyCandidate: Candidate = {
      pan: signals.saliencyPan,
      confidence: 0.52 + signals.saliencyScore * 0.24,
      reason: "saliency",
    };
    let selected = candidates[0] ?? this.memory.recall(now) ?? saliencyCandidate;

    if (candidates[0]) this.memory.remember(candidates[0], now);
    if (signals.motionScore > 0.72 && selected.confidence < 0.85) {
      selected = this.memory.recall(now) ?? (selected.reason === "saliency" ? selected : { pan: 0.5, confidence: 0.5, reason: "center" });
    }

    if (signals.sceneChangeScore >= 0.42) {
      this.memory.reset();
      return { ...this.sceneLock.jumpTo(selected, now), intent };
    }

    return { ...this.sceneLock.update(selected, now), intent };
  }

  reset(): void {
    this.memory.reset();
    this.sceneLock.reset();
  }
}
