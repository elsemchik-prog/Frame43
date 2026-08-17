declare const Vision: {
  FilesetResolver: {
    forVisionTasks(path: string): Promise<unknown>;
  };
  FaceDetector: {
    createFromOptions(fileset: unknown, options: unknown): Promise<{
      detectForVideo(video: HTMLVideoElement, timestamp: number): {
        detections: Array<{ boundingBox?: { originX: number; width: number } }>;
      };
      close(): void;
    }>;
  };
  ObjectDetector: {
    createFromOptions(fileset: unknown, options: unknown): Promise<{
      detectForVideo(video: HTMLVideoElement, timestamp: number): {
        detections: Array<{
          categories: Array<{ categoryName: string; score: number }>;
          boundingBox?: { originX: number; width: number };
        }>;
      };
      close(): void;
    }>;
  };
  FaceLandmarker: {
    createFromOptions(fileset: unknown, options: unknown): Promise<{
      detectForVideo(video: HTMLVideoElement, timestamp: number): {
        faceLandmarks: Array<Array<{ x: number; y: number; z: number }>>;
        faceBlendshapes: Array<{ categories: Array<{ categoryName: string; score: number }> }>;
      };
      close(): void;
    }>;
  };
  PoseLandmarker: {
    createFromOptions(fileset: unknown, options: unknown): Promise<{
      detectForVideo(video: HTMLVideoElement, timestamp: number): {
        landmarks: Array<Array<{ x: number; y: number; z: number; visibility?: number }>>;
      };
      close(): void;
    }>;
  };
};

export interface VisionSnapshot {
  faceCount: number;
  primaryFacePan: number | null;
  motionScore: number;
  modelStatus: "loading" | "ready" | "fallback";
  modelError: string | null;
  personCount: number;
  objectCount: number;
  objectModelStatus: "loading" | "ready" | "fallback";
  textRegionCount: number;
  uiScore: number;
  objectPan: number | null;
  textPan: number | null;
  faceSpan: number;
  textSpan: number;
  gazeDirection: number;
  speakerScore: number;
  gesturePan: number | null;
  gestureScore: number;
  advancedModelStatus: "loading" | "ready" | "fallback";
  sceneChangeScore: number;
  saliencyPan: number;
  saliencyScore: number;
}

export class LocalVisionPipeline {
  private detector: Awaited<ReturnType<typeof Vision.FaceDetector.createFromOptions>> | null = null;
  private objectDetector: Awaited<ReturnType<typeof Vision.ObjectDetector.createFromOptions>> | null = null;
  private faceLandmarker: Awaited<ReturnType<typeof Vision.FaceLandmarker.createFromOptions>> | null = null;
  private poseLandmarker: Awaited<ReturnType<typeof Vision.PoseLandmarker.createFromOptions>> | null = null;
  private moduleFactory = (globalThis as typeof globalThis & { ModuleFactory?: unknown }).ModuleFactory;
  private modelStatus: VisionSnapshot["modelStatus"] = "loading";
  private modelError: string | null = null;
  private objectModelStatus: VisionSnapshot["objectModelStatus"] = "loading";
  private personCount = 0;
  private objectCount = 0;
  private objectPan: number | null = null;
  private analysisIndex = 0;
  private advancedModelStatus: VisionSnapshot["advancedModelStatus"] = "loading";
  private gazeDirection = 0;
  private speakerScore = 0;
  private previousJawOpen = 0;
  private gesturePan: number | null = null;
  private gestureScore = 0;
  private canvas = document.createElement("canvas");
  private context: CanvasRenderingContext2D | null;
  private previousLuma: Uint8Array | null = null;
  private previousHistogram: Float32Array | null = null;
  private saliencyPan = 0.5;
  private saliencyScore = 0;
  private lifecycle = 0;

  constructor() {
    this.canvas.width = 160;
    this.canvas.height = 90;
    this.context = this.canvas.getContext("2d", { willReadFrequently: true });
  }

  async initialize(): Promise<void> {
    if (this.detector || this.modelStatus === "ready") return;
    const lifecycle = this.lifecycle;
    this.modelStatus = "loading";
    this.modelError = null;
    try {
      const fileset = {
        wasmLoaderPath: "",
        wasmBinaryPath: chrome.runtime.getURL("vendor/mediapipe/wasm/vision_wasm_internal.wasm"),
      };
      const modelResponse = await fetch(chrome.runtime.getURL("assets/models/blaze_face_short_range.tflite"));
      if (!modelResponse.ok) throw new Error(`model HTTP ${modelResponse.status}`);
      const modelAssetBuffer = new Uint8Array(await modelResponse.arrayBuffer());
      (globalThis as typeof globalThis & { ModuleFactory?: unknown }).ModuleFactory = this.moduleFactory;
      const detector = await Vision.FaceDetector.createFromOptions(fileset, {
        baseOptions: {
          modelAssetBuffer,
          delegate: "CPU",
        },
        runningMode: "VIDEO",
        minDetectionConfidence: 0.5,
        minSuppressionThreshold: 0.3,
      });
      if (lifecycle !== this.lifecycle) {
        detector.close();
        return;
      }
      this.detector = detector;
      this.modelStatus = "ready";

      await new Promise<void>((resolve) => window.setTimeout(resolve, 900));
      if (lifecycle !== this.lifecycle || !this.detector) return;

      try {
        const objectResponse = await fetch(chrome.runtime.getURL("assets/models/efficientdet_lite0.tflite"));
        if (!objectResponse.ok) throw new Error(`object model HTTP ${objectResponse.status}`);
        const objectModelBuffer = new Uint8Array(await objectResponse.arrayBuffer());
        (globalThis as typeof globalThis & { ModuleFactory?: unknown }).ModuleFactory = this.moduleFactory;
        const objectDetector = await Vision.ObjectDetector.createFromOptions(fileset, {
          baseOptions: { modelAssetBuffer: objectModelBuffer, delegate: "CPU" },
          runningMode: "VIDEO",
          scoreThreshold: 0.45,
          maxResults: 8,
        });
        if (lifecycle !== this.lifecycle) {
          objectDetector.close();
          return;
        }
        this.objectDetector = objectDetector;
        this.objectModelStatus = "ready";
      } catch {
        if (lifecycle === this.lifecycle) this.objectModelStatus = "fallback";
      }

      try {
        const faceLandmarkerResponse = await fetch(chrome.runtime.getURL("assets/models/face_landmarker.task"));
        const poseLandmarkerResponse = await fetch(chrome.runtime.getURL("assets/models/pose_landmarker_lite.task"));
        if (!faceLandmarkerResponse.ok || !poseLandmarkerResponse.ok) throw new Error("advanced model unavailable");

        (globalThis as typeof globalThis & { ModuleFactory?: unknown }).ModuleFactory = this.moduleFactory;
        const faceLandmarker = await Vision.FaceLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetBuffer: new Uint8Array(await faceLandmarkerResponse.arrayBuffer()), delegate: "CPU" },
          runningMode: "VIDEO",
          numFaces: 2,
          outputFaceBlendshapes: true,
          minFaceDetectionConfidence: 0.5,
          minFacePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
        if (lifecycle !== this.lifecycle) {
          faceLandmarker.close();
          return;
        }
        this.faceLandmarker = faceLandmarker;

        (globalThis as typeof globalThis & { ModuleFactory?: unknown }).ModuleFactory = this.moduleFactory;
        const poseLandmarker = await Vision.PoseLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetBuffer: new Uint8Array(await poseLandmarkerResponse.arrayBuffer()), delegate: "CPU" },
          runningMode: "VIDEO",
          numPoses: 2,
          minPoseDetectionConfidence: 0.5,
          minPosePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
        if (lifecycle !== this.lifecycle) {
          poseLandmarker.close();
          return;
        }
        this.poseLandmarker = poseLandmarker;
        this.advancedModelStatus = "ready";
      } catch {
        if (lifecycle === this.lifecycle) this.advancedModelStatus = "fallback";
      }
    } catch (error) {
      if (lifecycle !== this.lifecycle) return;
      this.modelStatus = "fallback";
      this.modelError = error instanceof Error ? error.message : String(error);
    }
  }

  analyze(video: HTMLVideoElement, reduced = false): VisionSnapshot {
    let faceCount = 0;
    let primaryFacePan: number | null = null;
    let faceSpan = 0;
    this.analysisIndex += 1;

    if (this.detector && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
      try {
        const result = this.detector.detectForVideo(video, performance.now());
        faceCount = result.detections.length;
        const faceCenters = result.detections
          .map((detection) => detection.boundingBox)
          .filter((box): box is { originX: number; width: number } => Boolean(box))
          .map((box) => (box.originX + box.width / 2) / video.videoWidth);
        if (faceCenters.length) {
          primaryFacePan = faceCenters.reduce((sum, center) => sum + center, 0) / faceCenters.length;
          faceSpan = Math.max(...faceCenters) - Math.min(...faceCenters);
        }
      } catch (error) {
        this.modelStatus = "fallback";
        this.modelError = error instanceof Error ? error.message : String(error);
      }
    }

    const objectFrequency = reduced ? 4 : 2;
    if (this.objectDetector && this.analysisIndex % objectFrequency === 0 && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
      try {
        const result = this.objectDetector.detectForVideo(video, performance.now());
        this.objectCount = result.detections.length;
        this.personCount = result.detections.filter(
          (detection) => detection.categories[0]?.categoryName.toLowerCase() === "person",
        ).length;
        const preferred = result.detections.filter(
          (detection) => detection.categories[0]?.categoryName.toLowerCase() === "person",
        );
        const subjects = preferred.length ? preferred : result.detections.slice(0, 3);
        const centers = subjects
          .map((detection) => detection.boundingBox)
          .filter((box): box is { originX: number; width: number } => Boolean(box))
          .map((box) => (box.originX + box.width / 2) / video.videoWidth);
        this.objectPan = centers.length ? centers.reduce((sum, center) => sum + center, 0) / centers.length : null;
      } catch {
        this.objectModelStatus = "fallback";
      }
    }

    if (!reduced && this.analysisIndex % 2 === 0 && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
      this.analyzeFaceIntent(video);
      this.analyzePoseIntent(video);
    }

    const visualSignals = this.analyzeVisualSignals(video);
    return {
      faceCount,
      primaryFacePan,
      motionScore: visualSignals.motionScore,
      modelStatus: this.modelStatus,
      modelError: this.modelError,
      personCount: this.personCount,
      objectCount: this.objectCount,
      objectModelStatus: this.objectModelStatus,
      textRegionCount: visualSignals.textRegionCount,
      uiScore: visualSignals.uiScore,
      objectPan: this.objectPan,
      textPan: visualSignals.textPan,
      faceSpan,
      textSpan: visualSignals.textSpan,
      gazeDirection: this.gazeDirection,
      speakerScore: this.speakerScore,
      gesturePan: this.gesturePan,
      gestureScore: this.gestureScore,
      advancedModelStatus: this.advancedModelStatus,
      sceneChangeScore: visualSignals.sceneChangeScore,
      saliencyPan: visualSignals.saliencyPan,
      saliencyScore: visualSignals.saliencyScore,
    };
  }

  close(): void {
    this.lifecycle += 1;
    this.detector?.close();
    this.objectDetector?.close();
    this.faceLandmarker?.close();
    this.poseLandmarker?.close();
    this.detector = null;
    this.objectDetector = null;
    this.faceLandmarker = null;
    this.poseLandmarker = null;
    this.previousLuma = null;
    this.previousHistogram = null;
    this.saliencyPan = 0.5;
    this.saliencyScore = 0;
    this.modelStatus = "loading";
    this.modelError = null;
    this.objectModelStatus = "loading";
    this.personCount = 0;
    this.objectCount = 0;
    this.objectPan = null;
    this.analysisIndex = 0;
    this.advancedModelStatus = "loading";
    this.gazeDirection = 0;
    this.speakerScore = 0;
    this.previousJawOpen = 0;
    this.gesturePan = null;
    this.gestureScore = 0;
  }

  private analyzeFaceIntent(video: HTMLVideoElement): void {
    if (!this.faceLandmarker) return;
    try {
      const result = this.faceLandmarker.detectForVideo(video, performance.now());
      const landmarks = result.faceLandmarks[0];
      if (landmarks?.[1] && landmarks[234] && landmarks[454]) {
        const faceWidth = Math.max(0.001, landmarks[454].x - landmarks[234].x);
        const faceCenter = (landmarks[234].x + landmarks[454].x) / 2;
        this.gazeDirection = Math.max(-1, Math.min(1, (landmarks[1].x - faceCenter) / faceWidth * 3));
      }
      const jawOpen = result.faceBlendshapes[0]?.categories.find((category) => category.categoryName === "jawOpen")?.score ?? 0;
      const mouthMovement = Math.abs(jawOpen - this.previousJawOpen);
      this.speakerScore = this.speakerScore * 0.65 + Math.min(1, mouthMovement * 8) * 0.35;
      this.previousJawOpen = jawOpen;
    } catch {
      this.advancedModelStatus = "fallback";
    }
  }

  private analyzePoseIntent(video: HTMLVideoElement): void {
    if (!this.poseLandmarker) return;
    try {
      const result = this.poseLandmarker.detectForVideo(video, performance.now());
      const pose = result.landmarks[0];
      if (!pose) {
        this.gesturePan = null;
        this.gestureScore *= 0.7;
        return;
      }
      const candidates = [
        { shoulder: pose[11], elbow: pose[13], wrist: pose[15] },
        { shoulder: pose[12], elbow: pose[14], wrist: pose[16] },
      ].filter((arm) => arm.shoulder && arm.elbow && arm.wrist && (arm.wrist.visibility ?? 1) > 0.5);
      const extended = candidates
        .map((arm) => ({ ...arm, extension: Math.hypot(arm.wrist.x - arm.shoulder.x, arm.wrist.y - arm.shoulder.y) }))
        .sort((left, right) => right.extension - left.extension)[0];
      if (extended && (extended.extension > 0.22 || extended.wrist.y < extended.elbow.y - 0.04)) {
        this.gesturePan = extended.wrist.x;
        this.gestureScore = Math.min(1, extended.extension * 2.4);
      } else {
        this.gesturePan = null;
        this.gestureScore *= 0.7;
      }
    } catch {
      this.advancedModelStatus = "fallback";
    }
  }

  private analyzeVisualSignals(video: HTMLVideoElement): {
    motionScore: number;
    textRegionCount: number;
    uiScore: number;
    textPan: number | null;
    textSpan: number;
    sceneChangeScore: number;
    saliencyPan: number;
    saliencyScore: number;
  } {
    if (!this.context || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      return { motionScore: 0, textRegionCount: 0, uiScore: 0, textPan: null, textSpan: 0, sceneChangeScore: 0, saliencyPan: this.saliencyPan, saliencyScore: this.saliencyScore };
    }
    try {
      this.context.drawImage(video, 0, 0, this.canvas.width, this.canvas.height);
      const rgba = this.context.getImageData(0, 0, this.canvas.width, this.canvas.height).data;
      const current = new Uint8Array(rgba.length / 4);
      for (let index = 0; index < current.length; index += 1) {
        const offset = index * 4;
        current[index] = Math.round(rgba[offset] * 0.299 + rgba[offset + 1] * 0.587 + rgba[offset + 2] * 0.114);
      }
      if (!this.previousLuma) {
        this.previousLuma = current;
        const histogram = this.buildHistogram(current);
        this.previousHistogram = histogram;
        return { motionScore: 0, textRegionCount: 0, uiScore: 0, textPan: null, textSpan: 0, sceneChangeScore: 0, saliencyPan: this.saliencyPan, saliencyScore: this.saliencyScore };
      }
      const previousLuma = this.previousLuma;
      let difference = 0;
      for (let index = 0; index < current.length; index += 1) {
        difference += Math.abs(current[index] - this.previousLuma[index]);
      }
      this.previousLuma = current;
      const motionScore = Math.min(1, difference / current.length / 64);
      const histogram = this.buildHistogram(current);
      let histogramDistance = 0;
      if (this.previousHistogram) {
        for (let index = 0; index < histogram.length; index += 1) {
          histogramDistance += Math.abs(histogram[index] - this.previousHistogram[index]);
        }
      }
      this.previousHistogram = histogram;
      const sceneChangeScore = Math.min(1, histogramDistance / 2);
      const rawSaliency = estimateHorizontalSaliency(current, previousLuma, rgba, this.canvas.width, this.canvas.height);
      const saliencyAlpha = sceneChangeScore >= 0.42 ? 0.5 : 0.2;
      this.saliencyPan += (rawSaliency.pan - this.saliencyPan) * saliencyAlpha;
      this.saliencyScore = this.saliencyScore * 0.65 + rawSaliency.score * 0.35;

      const width = this.canvas.width;
      const height = this.canvas.height;
      const cellWidth = 16;
      const cellHeight = 10;
      let strongEdges = 0;
      let horizontalEdges = 0;
      let verticalEdges = 0;
      const textCells = new Set<string>();

      for (let y = 1; y < height - 1; y += 1) {
        for (let x = 1; x < width - 1; x += 1) {
          const index = y * width + x;
          const horizontal = Math.abs(current[index + 1] - current[index - 1]);
          const vertical = Math.abs(current[index + width] - current[index - width]);
          if (horizontal > 38 || vertical > 38) strongEdges += 1;
          if (horizontal > 42) horizontalEdges += 1;
          if (vertical > 42) verticalEdges += 1;
          if (horizontal > 48 && horizontal > vertical * 1.15) {
            textCells.add(`${Math.floor(x / cellWidth)}:${Math.floor(y / cellHeight)}`);
          }
        }
      }

      const textRegionCount = Math.min(12, Math.round(textCells.size / 2));
      const textColumns = [...textCells].map((cell) => Number(cell.split(":")[0]));
      const textPan = textColumns.length
        ? (textColumns.reduce((sum, column) => sum + column + 0.5, 0) / textColumns.length) / (width / cellWidth)
        : null;
      const textSpan = textColumns.length
        ? (Math.max(...textColumns) - Math.min(...textColumns) + 1) / (width / cellWidth)
        : 0;
      const edgeDensity = strongEdges / ((width - 2) * (height - 2));
      const axisBalance = Math.min(horizontalEdges, verticalEdges) / Math.max(1, Math.max(horizontalEdges, verticalEdges));
      const uiScore = Math.min(1, edgeDensity * 4 * (0.6 + axisBalance * 0.4));
      return {
        motionScore,
        textRegionCount,
        uiScore,
        textPan,
        textSpan,
        sceneChangeScore,
        saliencyPan: this.saliencyPan,
        saliencyScore: this.saliencyScore,
      };
    } catch {
      this.saliencyScore *= 0.8;
      return { motionScore: 0, textRegionCount: 0, uiScore: 0, textPan: null, textSpan: 0, sceneChangeScore: 0, saliencyPan: this.saliencyPan, saliencyScore: this.saliencyScore };
    }
  }

  private buildHistogram(luma: Uint8Array): Float32Array {
    const histogram = new Float32Array(16);
    for (const value of luma) histogram[Math.min(15, Math.floor(value / 16))] += 1;
    for (let index = 0; index < histogram.length; index += 1) histogram[index] /= luma.length;
    return histogram;
  }
}
import { estimateHorizontalSaliency } from "../composition/visual-saliency";
