import { cropInsets, parseAspectRatio, ratioValue, targetViewportGeometry, type AspectRatio } from "./core/aspect-ratio";
import { findYouTubeVideo } from "./platform/youtube-player";
import { loadSettings } from "./infrastructure/settings";
import type { RuntimeDiagnostics, RuntimePhase } from "./core/runtime-state";
import { LocalVisionPipeline, type VisionSnapshot } from "./ai/local-vision";
import { CompositionEngine, type CompositionDecision } from "./composition/composition-engine";
import { VirtualCameraMotion } from "./motion/virtual-camera";
import { TimelineCacheClient, getYouTubeVideoId, type TimelineCacheRecord } from "./cache/timeline-cache";
import { AdaptiveInferenceScheduler, type PerformanceMode } from "./performance/adaptive-scheduler";

interface OriginalStyles {
  clipPath: string;
  transition: string;
  transform: string;
  transformOrigin: string;
  width: string;
  height: string;
  left: string;
  top: string;
  objectFit: string;
  objectPosition: string;
}

const state: {
  enabled: boolean;
  ratio: AspectRatio;
  pan: number;
  video: HTMLVideoElement | null;
  original: OriginalStyles | null;
  phase: RuntimePhase;
  message: string;
  vision: VisionSnapshot;
  composition: CompositionDecision;
  motionVelocity: number;
  cameraMoving: boolean;
  cacheStatus: "idle" | "hit" | "miss" | "error";
  cachedPoints: number;
  performanceMode: PerformanceMode;
  analysisInterval: number;
  inferenceCost: number;
  failsafeState: "healthy" | "degraded" | "fallback";
  consecutiveFailures: number;
} = {
  enabled: false,
  ratio: "4:3",
  pan: 0.5,
  video: null,
  original: null,
  phase: "idle",
  message: "Frame43 выключен",
  vision: {
    faceCount: 0,
    primaryFacePan: null,
    motionScore: 0,
    modelStatus: "loading",
    modelError: null,
    personCount: 0,
    objectCount: 0,
    objectModelStatus: "loading",
    textRegionCount: 0,
    uiScore: 0,
    objectPan: null,
    textPan: null,
    faceSpan: 0,
    textSpan: 0,
    gazeDirection: 0,
    speakerScore: 0,
    gesturePan: null,
    gestureScore: 0,
    advancedModelStatus: "loading",
    sceneChangeScore: 0,
    saliencyPan: 0.5,
    saliencyScore: 0,
  },
  composition: { pan: 0.5, confidence: 0.5, reason: "center", locked: false, intent: "general" },
  motionVelocity: 0,
  cameraMoving: false,
  cacheStatus: "idle",
  cachedPoints: 0,
  performanceMode: "normal",
  analysisInterval: 550,
  inferenceCost: 0,
  failsafeState: "healthy",
  consecutiveFailures: 0,
};

const localVision = new LocalVisionPipeline();
const compositionEngine = new CompositionEngine();
const cameraMotion = new VirtualCameraMotion();
const timelineCache = new TimelineCacheClient();
const inferenceScheduler = new AdaptiveInferenceScheduler();
let cachedTimeline: TimelineCacheRecord | null = null;
let cachedVideoId: string | null = null;
let lastCacheWriteTime = Number.NEGATIVE_INFINITY;
let analysisTimer: number | null = null;
let animationFrame: number | null = null;
let manualOverrideUntil = 0;
let startupBoostUntil = 0;
const boundVideos = new WeakSet<HTMLVideoElement>();

function reportError(context: string, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error ?? "Unknown error");
  void chrome.runtime.sendMessage({ type: "FRAME43_ERROR_LOG", context, message }).catch(() => undefined);
}

function boostStartup(duration = 2500): void {
  startupBoostUntil = Math.max(startupBoostUntil, performance.now() + duration);
}

async function refreshTimelineCache(): Promise<void> {
  const videoId = getYouTubeVideoId();
  cachedVideoId = videoId;
  cachedTimeline = null;
  state.cachedPoints = 0;
  if (!videoId) {
    state.cacheStatus = "miss";
    return;
  }
  try {
    cachedTimeline = await timelineCache.load(videoId, state.ratio);
    state.cachedPoints = cachedTimeline?.points.length ?? 0;
    state.cacheStatus = cachedTimeline ? "hit" : "miss";
  } catch (error) {
    state.cacheStatus = "error";
    reportError("timeline-cache-load", error);
  }
}

function applyCachedPoint(video: HTMLVideoElement): boolean {
  const point = timelineCache.nearest(cachedTimeline, video.currentTime);
  if (!point) return false;
  cameraMotion.setTarget(point.pan, performance.now(), false, performance.now() < startupBoostUntil);
  state.cacheStatus = "hit";
  return true;
}

function bindVideoLifecycle(video: HTMLVideoElement): void {
  if (boundVideos.has(video)) return;
  boundVideos.add(video);
  video.addEventListener("seeking", () => {
    compositionEngine.reset();
    cameraMotion.jumpTo(state.pan);
    manualOverrideUntil = Date.now() + 750;
  });
  video.addEventListener("seeked", () => {
    compositionEngine.reset();
    manualOverrideUntil = 0;
    boostStartup(1500);
    applyCachedPoint(video);
  });
  video.addEventListener("pause", () => {
    state.cameraMoving = false;
  });
  video.addEventListener("playing", () => boostStartup(1200));
}

function startAnalysis(): void {
  if (analysisTimer !== null) return;
  boostStartup();
  void localVision.initialize();
  void refreshTimelineCache();
  const runAnalysis = () => {
    const video = findYouTubeVideo();
    if (state.enabled && video && !video.paused && !video.ended) {
      const startedAt = performance.now();
      try {
        const previousModelStatus = state.vision.modelStatus;
        const startup = performance.now() < startupBoostUntil;
        state.vision = localVision.analyze(video, state.performanceMode === "degraded" || startup);
        if (previousModelStatus !== "fallback" && state.vision.modelStatus === "fallback") {
          reportError("primary-model", state.vision.modelError);
        }
        if (previousModelStatus !== "ready" && state.vision.modelStatus === "ready") boostStartup();
        state.consecutiveFailures = Math.max(0, state.consecutiveFailures - 1);
        state.failsafeState = state.performanceMode === "degraded" ? "degraded" : "healthy";
      } catch (error) {
        state.consecutiveFailures += 1;
        reportError("vision-analysis", error);
        if (state.consecutiveFailures >= 3) {
          state.failsafeState = state.consecutiveFailures >= 12 ? "fallback" : "degraded";
          state.message = "AI временно недоступен — сохранён последний кадр";
        }
      }
      inferenceScheduler.recordCost(performance.now() - startedAt);
      if (state.vision.modelStatus !== "ready") applyCachedPoint(video);
      if (Date.now() >= manualOverrideUntil) {
        const decisionTime = performance.now();
        state.composition = compositionEngine.decide(state.vision, decisionTime);
        const sceneCut = state.vision.sceneChangeScore >= 0.42;
        const fastAcquire = decisionTime < startupBoostUntil && state.composition.reason !== "center";
        cameraMotion.setTarget(state.composition.pan, decisionTime, sceneCut, fastAcquire);
        if (
          cachedVideoId &&
          state.composition.confidence >= 0.75 &&
          video.currentTime - lastCacheWriteTime >= 4
        ) {
          lastCacheWriteTime = video.currentTime;
          void timelineCache.savePoint(cachedVideoId, state.ratio, {
            time: video.currentTime,
            pan: state.composition.pan,
            confidence: state.composition.confidence,
            reason: state.composition.reason,
          });
        }
      }
    }
    const schedule = inferenceScheduler.next({
      motionScore: state.vision.motionScore,
      sceneChangeScore: state.vision.sceneChangeScore,
      faceCount: state.vision.faceCount,
      cameraMoving: state.cameraMoving,
      startup: performance.now() < startupBoostUntil,
    });
    state.performanceMode = schedule.mode;
    state.analysisInterval = schedule.delay;
    state.inferenceCost = schedule.cost;
    analysisTimer = window.setTimeout(runAnalysis, schedule.delay);
  };
  analysisTimer = window.setTimeout(runAnalysis, 0);
  const animate = () => {
    const video = findYouTubeVideo();
    if (video?.paused || video?.seeking) {
      state.cameraMoving = false;
      animationFrame = requestAnimationFrame(animate);
      return;
    }
    const frame = cameraMotion.tick();
    state.motionVelocity = frame.velocity;
    state.cameraMoving = frame.moving;
    if (Math.abs(state.pan - frame.pan) >= 0.0005) {
      state.pan = frame.pan;
      try {
        applyCrop();
      } catch (error) {
        state.phase = "fallback";
        state.message = "Сохранён последний корректный кадр";
        reportError("camera-render", error);
      }
    }
    animationFrame = requestAnimationFrame(animate);
  };
  animationFrame = requestAnimationFrame(animate);
}

function stopAnalysis(): void {
  if (analysisTimer !== null) window.clearInterval(analysisTimer);
  analysisTimer = null;
  if (animationFrame !== null) cancelAnimationFrame(animationFrame);
  animationFrame = null;
  localVision.close();
  state.vision = {
    faceCount: 0,
    primaryFacePan: null,
    motionScore: 0,
    modelStatus: "loading",
    modelError: null,
    personCount: 0,
    objectCount: 0,
    objectModelStatus: "loading",
    textRegionCount: 0,
    uiScore: 0,
    objectPan: null,
    textPan: null,
    faceSpan: 0,
    textSpan: 0,
    gazeDirection: 0,
    speakerScore: 0,
    gesturePan: null,
    gestureScore: 0,
    advancedModelStatus: "loading",
    sceneChangeScore: 0,
    saliencyPan: 0.5,
    saliencyScore: 0,
  };
  compositionEngine.reset();
  cameraMotion.reset();
  inferenceScheduler.reset();
  state.composition = { pan: 0.5, confidence: 0.5, reason: "center", locked: false, intent: "general" };
  cachedTimeline = null;
  cachedVideoId = null;
  state.cacheStatus = "idle";
  state.cachedPoints = 0;
  state.failsafeState = "healthy";
  state.consecutiveFailures = 0;
  startupBoostUntil = 0;
}

function restore(): void {
  if (!state.video || !state.original) return;
  state.video.style.clipPath = state.original.clipPath;
  state.video.style.transition = state.original.transition;
  state.video.style.transform = state.original.transform;
  state.video.style.transformOrigin = state.original.transformOrigin;
  state.video.style.width = state.original.width;
  state.video.style.height = state.original.height;
  state.video.style.left = state.original.left;
  state.video.style.top = state.original.top;
  state.video.style.objectFit = state.original.objectFit;
  state.video.style.objectPosition = state.original.objectPosition;
  state.video.removeAttribute("data-frame43");
  state.video = null;
  state.original = null;
}

function saveOriginal(video: HTMLVideoElement): void {
  if (state.video === video && state.original) return;
  restore();
  state.video = video;
  state.original = {
    clipPath: video.style.clipPath,
    transition: video.style.transition,
    transform: video.style.transform,
    transformOrigin: video.style.transformOrigin,
    width: video.style.width,
    height: video.style.height,
    left: video.style.left,
    top: video.style.top,
    objectFit: video.style.objectFit,
    objectPosition: video.style.objectPosition,
  };
}

function isYouTubeFullscreen(): boolean {
  const player = document.querySelector("#movie_player");
  const webkitDocument = document as Document & { webkitFullscreenElement?: Element };
  return Boolean(
    document.fullscreenElement ||
      webkitDocument.webkitFullscreenElement ||
      player?.classList.contains("ytp-fullscreen"),
  );
}

function setStyle(video: HTMLVideoElement, property: string, value: string, important = false): void {
  const priority = important ? "important" : "";
  if (video.style.getPropertyValue(property) === value && video.style.getPropertyPriority(property) === priority) return;
  video.style.setProperty(property, value, priority);
}

function applyCrop(): string {
  if (!state.enabled) {
    restore();
    state.phase = "idle";
    state.message = "Frame43 выключен";
    return state.message;
  }

  const video = findYouTubeVideo();
  if (!video || !video.videoWidth || !video.videoHeight) {
    if (state.video && !state.video.isConnected) {
      state.video = null;
      state.original = null;
    }
    state.phase = "fallback";
    state.message = "Ожидание YouTube-плеера";
    return state.message;
  }
  bindVideoLifecycle(video);

  const insets = cropInsets(video.videoWidth / video.videoHeight, ratioValue(state.ratio), state.pan);
  if (!insets) {
    restore();
    state.phase = "ready";
    state.message = `Видео уже соответствует ${state.ratio}`;
    return state.message;
  }

  saveOriginal(video);
  const fullscreen = isYouTubeFullscreen();
  const targetRatio = ratioValue(state.ratio);
  const geometryTransition = "width 420ms cubic-bezier(.22,.61,.36,1), height 420ms cubic-bezier(.22,.61,.36,1), left 420ms cubic-bezier(.22,.61,.36,1), top 420ms cubic-bezier(.22,.61,.36,1)";

  const player = document.querySelector<HTMLElement>("#movie_player");
  const viewportWidth = fullscreen ? window.innerWidth || screen.width : player?.clientWidth || video.clientWidth;
  const viewportHeight = fullscreen ? window.innerHeight || screen.height : player?.clientHeight || video.clientHeight;
  const geometry = targetViewportGeometry(viewportWidth, viewportHeight, targetRatio);
  if (!geometry) return state.message;

  setStyle(video, "transition", geometryTransition, true);
  setStyle(video, "clip-path", "none", true);
  setStyle(video, "transform-origin", "50% 50%", true);
  setStyle(video, "transform", "none", true);
  setStyle(video, "width", `${geometry.width.toFixed(2)}px`, true);
  setStyle(video, "height", `${geometry.height.toFixed(2)}px`, true);
  setStyle(video, "left", `${geometry.left.toFixed(2)}px`, true);
  setStyle(video, "top", `${geometry.top.toFixed(2)}px`, true);
  setStyle(video, "object-fit", "cover", true);
  setStyle(video, "object-position", `${(state.pan * 100).toFixed(1)}% 50%`, true);
  video.setAttribute("data-frame43", "active");
  state.phase = "cropping";
  state.message = `${state.ratio} включён`;
  return state.message;
}

function getDiagnostics(): RuntimeDiagnostics {
  const video = findYouTubeVideo();
  return {
    phase: state.phase,
    playerDetected: Boolean(video?.videoWidth && video?.videoHeight),
    fullscreen: isYouTubeFullscreen(),
    sourceRatio: video?.videoWidth && video.videoHeight ? `${video.videoWidth}:${video.videoHeight}` : null,
    targetRatio: state.ratio,
    message: state.message,
    faceCount: state.vision.faceCount,
    motionScore: state.vision.motionScore,
    modelStatus: state.vision.modelStatus,
    modelError: state.vision.modelError,
    personCount: state.vision.personCount,
    objectCount: state.vision.objectCount,
    objectModelStatus: state.vision.objectModelStatus,
    textRegionCount: state.vision.textRegionCount,
    uiScore: state.vision.uiScore,
    compositionPan: state.pan,
    compositionReason: state.composition.reason,
    compositionLocked: state.composition.locked,
    compositionIntent: state.composition.intent,
    motionVelocity: state.motionVelocity,
    cameraMoving: state.cameraMoving,
    gazeDirection: state.vision.gazeDirection,
    speakerScore: state.vision.speakerScore,
    gestureScore: state.vision.gestureScore,
    saliencyPan: state.vision.saliencyPan,
    saliencyScore: state.vision.saliencyScore,
    advancedModelStatus: state.vision.advancedModelStatus,
    sceneChangeScore: state.vision.sceneChangeScore,
    cacheStatus: state.cacheStatus,
    cachedPoints: state.cachedPoints,
    performanceMode: state.performanceMode,
    analysisInterval: state.analysisInterval,
    inferenceCost: state.inferenceCost,
    failsafeState: state.failsafeState,
    consecutiveFailures: state.consecutiveFailures,
  };
}

function setPan(value: number): string {
  manualOverrideUntil = Date.now() + 5000;
  state.pan = Math.max(0, Math.min(1, value));
  cameraMotion.jumpTo(state.pan);
  return applyCrop();
}

chrome.runtime.onMessage.addListener((message: Record<string, unknown>, _sender, sendResponse) => {
  if (message.type === "FRAME43_SET_ENABLED") {
    state.enabled = Boolean(message.enabled);
    if (state.enabled) startAnalysis();
    else stopAnalysis();
    sendResponse({ status: applyCrop() });
  } else if (message.type === "FRAME43_SET_RATIO") {
    state.ratio = parseAspectRatio(message.ratio);
    void refreshTimelineCache();
    sendResponse({ status: applyCrop() });
  } else if (message.type === "FRAME43_PAN") {
    sendResponse({ status: setPan(state.pan + Number(message.delta || 0)) });
  } else if (message.type === "FRAME43_CENTER") {
    sendResponse({ status: setPan(0.5) });
  } else if (message.type === "FRAME43_GET_STATUS") {
    try {
      applyCrop();
      sendResponse({ status: state.message, diagnostics: getDiagnostics() });
    } catch (error) {
      state.phase = "fallback";
      state.message = "Сохранён последний корректный кадр";
      reportError("popup-status", error);
      sendResponse({ status: state.message, diagnostics: getDiagnostics() });
    }
  }
});

loadSettings().then(({ enabled, ratio }) => {
  state.enabled = enabled;
  state.ratio = ratio;
  if (enabled) startAnalysis();
  try {
    applyCrop();
  } catch (error) {
    state.phase = "fallback";
    state.message = "Сохранён последний корректный кадр";
    reportError("initial-render", error);
  }
});

let applyScheduled = false;
const observer = new MutationObserver((mutations) => {
  if (!state.enabled || applyScheduled) return;
  const relevant = mutations.some((mutation) => {
    if (mutation.type === "childList") return findYouTubeVideo() !== state.video;
    const target = mutation.target as Element;
    return target === state.video || target.id === "movie_player";
  });
  if (!relevant) return;
  applyScheduled = true;
  requestAnimationFrame(() => {
    applyScheduled = false;
    try {
      applyCrop();
    } catch (error) {
      state.phase = "fallback";
      state.message = "Сохранён последний корректный кадр";
      reportError("youtube-mutation", error);
    }
  });
});

observer.observe(document.documentElement, {
  attributes: true,
  attributeFilter: ["class", "style"],
  childList: true,
  subtree: true,
});
window.addEventListener("resize", applyCrop, { passive: true });

function reapplyAfterFullscreenChange(): void {
  const safeApply = () => {
    try {
      applyCrop();
    } catch (error) {
      state.phase = "fallback";
      state.message = "Сохранён последний корректный кадр";
      reportError("fullscreen-render", error);
    }
  };
  safeApply();
  window.setTimeout(safeApply, 100);
  window.setTimeout(safeApply, 350);
  window.setTimeout(safeApply, 800);
}

document.addEventListener("fullscreenchange", reapplyAfterFullscreenChange);
document.addEventListener("webkitfullscreenchange", reapplyAfterFullscreenChange);
document.addEventListener("yt-navigate-finish", () => {
  compositionEngine.reset();
  cameraMotion.reset();
  boostStartup();
  state.pan = 0.5;
  lastCacheWriteTime = Number.NEGATIVE_INFINITY;
  void refreshTimelineCache();
  reapplyAfterFullscreenChange();
});

window.addEventListener("pagehide", () => {
  stopAnalysis();
  restore();
});
