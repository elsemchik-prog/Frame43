import type { AspectRatio } from "./aspect-ratio";

export interface Frame43Settings {
  enabled: boolean;
  ratio: AspectRatio;
}

export interface FocusDecision {
  pan: number;
  confidence: number;
  source: "manual" | "local-ai" | "cloud-ai";
}

export interface FocusProvider {
  decide(video: HTMLVideoElement): Promise<FocusDecision>;
}
