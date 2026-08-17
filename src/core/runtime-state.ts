export type RuntimePhase = "idle" | "ready" | "cropping" | "fallback";

export interface RuntimeDiagnostics {
  phase: RuntimePhase;
  playerDetected: boolean;
  fullscreen: boolean;
  sourceRatio: string | null;
  targetRatio: string;
  message: string;
  faceCount: number;
  motionScore: number;
  modelStatus: "loading" | "ready" | "fallback";
  modelError: string | null;
  personCount: number;
  objectCount: number;
  objectModelStatus: "loading" | "ready" | "fallback";
  textRegionCount: number;
  uiScore: number;
  compositionPan: number;
  compositionReason: "face" | "person" | "object" | "text" | "ui" | "gesture" | "saliency" | "memory" | "center";
  compositionLocked: boolean;
  compositionIntent: "single-person" | "conversation" | "presentation" | "demonstration" | "object" | "general";
  motionVelocity: number;
  cameraMoving: boolean;
  gazeDirection: number;
  speakerScore: number;
  gestureScore: number;
  saliencyPan: number;
  saliencyScore: number;
  advancedModelStatus: "loading" | "ready" | "fallback";
  sceneChangeScore: number;
  cacheStatus: "idle" | "hit" | "miss" | "error";
  cachedPoints: number;
  performanceMode: "fast" | "normal" | "idle" | "degraded";
  analysisInterval: number;
  inferenceCost: number;
  failsafeState: "healthy" | "degraded" | "fallback";
  consecutiveFailures: number;
}
