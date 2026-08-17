export type PerformanceMode = "fast" | "normal" | "idle" | "degraded";

export interface SchedulerSignals {
  motionScore: number;
  sceneChangeScore: number;
  faceCount: number;
  cameraMoving: boolean;
  startup: boolean;
}

export class AdaptiveInferenceScheduler {
  private inferenceCost = 0;
  private mode: PerformanceMode = "normal";

  recordCost(milliseconds: number): void {
    this.inferenceCost = this.inferenceCost === 0 ? milliseconds : this.inferenceCost * 0.75 + milliseconds * 0.25;
  }

  next(signals: SchedulerSignals): { delay: number; mode: PerformanceMode; cost: number } {
    if (signals.startup) {
      this.mode = "fast";
      const delay = this.inferenceCost >= 280 ? 350 : this.inferenceCost >= 160 ? 220 : 120;
      return { delay, mode: this.mode, cost: this.inferenceCost };
    }
    if (this.inferenceCost >= 280) {
      this.mode = "degraded";
      return { delay: 1400, mode: this.mode, cost: this.inferenceCost };
    }
    if (this.inferenceCost >= 160) {
      this.mode = "degraded";
      return { delay: 900, mode: this.mode, cost: this.inferenceCost };
    }
    if (signals.sceneChangeScore >= 0.3 || signals.motionScore >= 0.42 || signals.cameraMoving) {
      this.mode = "fast";
      return { delay: 300, mode: this.mode, cost: this.inferenceCost };
    }
    if (signals.motionScore <= 0.07 && signals.faceCount <= 1) {
      this.mode = "idle";
      return { delay: 1000, mode: this.mode, cost: this.inferenceCost };
    }
    this.mode = "normal";
    return { delay: 550, mode: this.mode, cost: this.inferenceCost };
  }

  reset(): void {
    this.inferenceCost = 0;
    this.mode = "normal";
  }
}
