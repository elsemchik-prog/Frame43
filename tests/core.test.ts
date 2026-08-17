import test from "node:test";
import assert from "node:assert/strict";
import { cropInsets, ratioValue, targetViewportGeometry } from "../src/core/aspect-ratio.ts";
import { CompositionEngine, type CompositionSignals } from "../src/composition/composition-engine.ts";
import { VirtualCameraMotion } from "../src/motion/virtual-camera.ts";
import { AdaptiveInferenceScheduler } from "../src/performance/adaptive-scheduler.ts";
import { appendErrorReport, MAX_ERROR_REPORTS, sanitizeErrorText, type LocalErrorReport } from "../src/diagnostics/error-reporting.ts";
import { estimateHorizontalSaliency } from "../src/composition/visual-saliency.ts";

test("cropInsets creates a centered 5:4 crop from 16:9", () => {
  const insets = cropInsets(16 / 9, ratioValue("5:4"), 0.5);
  assert.ok(insets);
  assert.ok(Math.abs(insets.left - insets.right) < 0.0001);
  assert.ok(insets.left > 14 && insets.left < 16);
});

test("cropInsets keeps video that already matches the target", () => {
  assert.equal(cropInsets(4 / 3, ratioValue("4:3"), 0.5), null);
});

test("cropInsets force-crops a narrow source vertically", () => {
  const insets = cropInsets(1, ratioValue("5:4"), 0.5);
  assert.ok(insets);
  assert.equal(insets.left, 0);
  assert.equal(insets.right, 0);
  assert.ok(insets.top > 9 && insets.top < 11);
  assert.equal(insets.top, insets.bottom);
});

test("ultrawide video uses the same Smart Crop geometry", () => {
  const insets = cropInsets(21 / 9, ratioValue("5:4"), 0.5);
  assert.ok(insets);
  assert.ok(Math.abs(insets.left - insets.right) < 0.0001);
  assert.ok(insets.left > 23 && insets.left < 24);
});

test("target viewport remains centered after a window resize", () => {
  const geometry = targetViewportGeometry(1337, 754, ratioValue("5:4"));
  assert.ok(geometry);
  assert.equal(geometry.left, (1337 - geometry.width) / 2);
  assert.equal(geometry.top, 0);
  assert.ok(geometry.width > 900);
});

const faceSignals: CompositionSignals = {
  faceCount: 1,
  primaryFacePan: 0.2,
  personCount: 1,
  objectCount: 1,
  objectPan: 0.2,
  textRegionCount: 0,
  textPan: null,
  uiScore: 0,
  motionScore: 0.1,
  faceSpan: 0,
  textSpan: 0,
  gazeDirection: 0,
  speakerScore: 0.5,
  gesturePan: null,
  gestureScore: 0,
  sceneChangeScore: 0,
  saliencyPan: 0.5,
  saliencyScore: 0,
};

test("Director Score confirms a stable face before moving", () => {
  const engine = new CompositionEngine();
  const first = engine.decide(faceSignals, 0);
  const confirmed = engine.decide(faceSignals, 600);
  assert.equal(first.pan, 0.5);
  assert.ok(confirmed.pan < 0.3);
  assert.equal(confirmed.reason, "face");
});

test("Director Score acquires the first confident face within 240 ms", () => {
  const engine = new CompositionEngine();
  engine.decide(faceSignals, 0);
  engine.decide(faceSignals, 120);
  const acquired = engine.decide(faceSignals, 240);
  assert.ok(acquired.pan < 0.3);
});

test("Director Score classifies a two-face scene as conversation", () => {
  const engine = new CompositionEngine();
  const decision = engine.decide({ ...faceSignals, faceCount: 2, faceSpan: 0.45, primaryFacePan: 0.52 }, 0);
  assert.equal(decision.intent, "conversation");
  assert.equal(decision.reason, "face");
});

test("Director Score preserves a text-heavy presentation", () => {
  const engine = new CompositionEngine();
  const decision = engine.decide({
    ...faceSignals,
    faceCount: 0,
    primaryFacePan: null,
    personCount: 0,
    uiScore: 0.82,
    textRegionCount: 8,
    textPan: 0.5,
    textSpan: 0.8,
  }, 0);
  assert.equal(decision.intent, "presentation");
  assert.equal(decision.reason, "ui");
});

test("Director Score recognizes a demonstration gesture", () => {
  const engine = new CompositionEngine();
  const decision = engine.decide({
    ...faceSignals,
    faceCount: 0,
    primaryFacePan: null,
    gesturePan: 0.78,
    gestureScore: 0.9,
  }, 0);
  assert.equal(decision.intent, "demonstration");
  assert.equal(decision.reason, "gesture");
});

test("Director Score uses visual saliency when semantic triggers are absent", () => {
  const engine = new CompositionEngine();
  const signals: CompositionSignals = {
    ...faceSignals,
    faceCount: 0,
    primaryFacePan: null,
    personCount: 0,
    objectCount: 0,
    objectPan: null,
    saliencyPan: 0.82,
    saliencyScore: 0.8,
  };
  engine.decide(signals, 0);
  const decision = engine.decide(signals, 500);
  assert.equal(decision.reason, "saliency");
  assert.ok(decision.pan > 0.75);
});

test("semantic face detection has priority over saliency", () => {
  const engine = new CompositionEngine();
  const decision = engine.decide({ ...faceSignals, saliencyPan: 0.9, saliencyScore: 1 }, 0);
  assert.equal(decision.reason, "face");
});

test("visual saliency finds an expressive region without semantic triggers", () => {
  const width = 90;
  const height = 50;
  const luma = new Uint8Array(width * height).fill(30);
  const previous = new Uint8Array(width * height).fill(30);
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let index = 0; index < width * height; index += 1) {
    rgba[index * 4] = 30;
    rgba[index * 4 + 1] = 30;
    rgba[index * 4 + 2] = 30;
    rgba[index * 4 + 3] = 255;
  }
  for (let y = 10; y < 40; y += 1) {
    for (let x = 65; x < 85; x += 1) {
      const index = y * width + x;
      luma[index] = 90;
      rgba[index * 4] = 230;
      rgba[index * 4 + 1] = 45;
      rgba[index * 4 + 2] = 35;
    }
  }
  const saliency = estimateHorizontalSaliency(luma, previous, rgba, width, height);
  assert.ok(saliency.pan > 0.65);
  assert.ok(saliency.score > 0.25);
});

test("Scene Lock rejects oscillating saliency targets", () => {
  const engine = new CompositionEngine();
  const emptySignals: CompositionSignals = {
    ...faceSignals,
    faceCount: 0,
    primaryFacePan: null,
    personCount: 0,
    objectCount: 0,
    objectPan: null,
    saliencyScore: 0.8,
  };
  let decision = engine.decide({ ...emptySignals, saliencyPan: 0.15 }, 0);
  for (let index = 1; index <= 8; index += 1) {
    decision = engine.decide({ ...emptySignals, saliencyPan: index % 2 ? 0.85 : 0.15 }, index * 180);
  }
  assert.equal(decision.pan, 0.5);
});

test("scene cut releases Scene Lock immediately", () => {
  const engine = new CompositionEngine();
  engine.decide(faceSignals, 0);
  const cut = engine.decide({ ...faceSignals, primaryFacePan: 0.82, sceneChangeScore: 0.9 }, 100);
  assert.ok(cut.pan > 0.75);
});

test("Memory Focus retains a recently lost face", () => {
  const engine = new CompositionEngine();
  engine.decide(faceSignals, 0);
  engine.decide(faceSignals, 600);
  const lost = engine.decide({
    ...faceSignals,
    faceCount: 0,
    primaryFacePan: null,
    personCount: 0,
    objectCount: 0,
    objectPan: null,
  }, 1200);
  assert.equal(lost.reason, "memory");
});

test("virtual camera converges without overshooting", () => {
  const camera = new VirtualCameraMotion();
  const start = performance.now();
  camera.setTarget(0.8, start + 1000);
  let frame = camera.tick(start + 1016);
  for (let index = 2; index < 240; index += 1) frame = camera.tick(start + 1000 + index * 16);
  assert.ok(frame.pan > 0.78 && frame.pan <= 0.8);
  assert.ok(Math.abs(frame.velocity) < 0.02);
});

test("scene cut uses the smooth camera speed limit", () => {
  const camera = new VirtualCameraMotion();
  const start = performance.now() + 1000;
  camera.setTarget(0.9, start, true);
  let maximumVelocity = 0;
  for (let index = 1; index <= 50; index += 1) {
    const frame = camera.tick(start + index * 16);
    maximumVelocity = Math.max(maximumVelocity, Math.abs(frame.velocity));
  }
  assert.ok(maximumVelocity <= 0.1601);
});

test("initial focus uses fast acquisition without overshoot", () => {
  const camera = new VirtualCameraMotion();
  const start = performance.now() + 1000;
  camera.setTarget(0.2, start, false, true);
  let frame = camera.tick(start + 16);
  for (let index = 2; index <= 75; index += 1) frame = camera.tick(start + index * 16);
  assert.ok(frame.pan >= 0.2 && frame.pan < 0.28);
  assert.ok(Math.abs(frame.velocity) <= 0.2401);
});

test("virtual camera remains stable through repeated scene cuts", () => {
  const camera = new VirtualCameraMotion();
  const start = performance.now() + 1000;
  for (let frameIndex = 0; frameIndex < 6000; frameIndex += 1) {
    const now = start + frameIndex * 16;
    if (frameIndex % 45 === 0) camera.setTarget(frameIndex % 90 === 0 ? 0.08 : 0.92, now, true);
    const frame = camera.tick(now);
    assert.ok(Number.isFinite(frame.pan));
    assert.ok(Number.isFinite(frame.velocity));
    assert.ok(frame.pan >= 0 && frame.pan <= 1);
    assert.ok(Math.abs(frame.velocity) <= 0.2401);
  }
});

test("scheduler selects idle, fast and degraded modes", () => {
  const scheduler = new AdaptiveInferenceScheduler();
  assert.equal(scheduler.next({ motionScore: 0, sceneChangeScore: 0, faceCount: 0, cameraMoving: false, startup: false }).mode, "idle");
  assert.equal(scheduler.next({ motionScore: 0.8, sceneChangeScore: 0, faceCount: 1, cameraMoving: false, startup: false }).mode, "fast");
  scheduler.recordCost(400);
  assert.equal(scheduler.next({ motionScore: 0, sceneChangeScore: 0, faceCount: 0, cameraMoving: false, startup: false }).mode, "degraded");
});

test("scheduler keeps a responsive cadence during startup", () => {
  const scheduler = new AdaptiveInferenceScheduler();
  const schedule = scheduler.next({ motionScore: 0, sceneChangeScore: 0, faceCount: 0, cameraMoving: false, startup: true });
  assert.equal(schedule.mode, "fast");
  assert.equal(schedule.delay, 120);
});

test("error reports remove URLs and line breaks", () => {
  const sanitized = sanitizeErrorText("Failed at https://youtube.com/watch?v=secret\nnext line");
  assert.equal(sanitized, "Failed at [url] next line");
});

test("local error report keeps a bounded history", () => {
  let reports: LocalErrorReport[] = [];
  for (let index = 0; index < MAX_ERROR_REPORTS + 10; index += 1) {
    reports = appendErrorReport(reports, {
      timestamp: new Date(index * 1000).toISOString(),
      context: "test",
      message: String(index),
      version: "test",
    });
  }
  assert.equal(reports.length, MAX_ERROR_REPORTS);
  assert.equal(reports[0].message, "10");
});
