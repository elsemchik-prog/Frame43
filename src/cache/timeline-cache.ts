export interface CachedCameraPoint {
  time: number;
  pan: number;
  confidence: number;
  reason: string;
}

export interface TimelineCacheRecord {
  key: string;
  videoId: string;
  ratio: string;
  modelVersion: string;
  updatedAt: number;
  points: CachedCameraPoint[];
}

export const FRAME43_MODEL_VERSION = "local-vision-1";

export class TimelineCacheClient {
  async load(videoId: string, ratio: string): Promise<TimelineCacheRecord | null> {
    try {
      const response = await chrome.runtime.sendMessage({
        type: "FRAME43_CACHE_GET",
        videoId,
        ratio,
        modelVersion: FRAME43_MODEL_VERSION,
      });
      return response?.record ?? null;
    } catch {
      return null;
    }
  }

  async savePoint(videoId: string, ratio: string, point: CachedCameraPoint): Promise<void> {
    try {
      await chrome.runtime.sendMessage({
        type: "FRAME43_CACHE_PUT",
        videoId,
        ratio,
        modelVersion: FRAME43_MODEL_VERSION,
        point,
      });
    } catch {
      // Cache is optional and must never interrupt playback.
    }
  }

  nearest(record: TimelineCacheRecord | null, time: number, tolerance = 1.25): CachedCameraPoint | null {
    if (!record?.points.length) return null;
    let nearest: CachedCameraPoint | null = null;
    let distance = Number.POSITIVE_INFINITY;
    for (const point of record.points) {
      const currentDistance = Math.abs(point.time - time);
      if (currentDistance < distance) {
        nearest = point;
        distance = currentDistance;
      }
    }
    return distance <= tolerance ? nearest : null;
  }
}

export function getYouTubeVideoId(): string | null {
  return new URL(location.href).searchParams.get("v");
}
