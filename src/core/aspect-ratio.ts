export type AspectRatio = "4:3" | "5:4";

export function parseAspectRatio(value: unknown): AspectRatio {
  return value === "5:4" ? "5:4" : "4:3";
}

export function ratioValue(ratio: AspectRatio): number {
  return ratio === "5:4" ? 5 / 4 : 4 / 3;
}

export function targetViewportGeometry(viewportWidth: number, viewportHeight: number, targetRatio: number) {
  if (![viewportWidth, viewportHeight, targetRatio].every(Number.isFinite)) return null;
  if (viewportWidth <= 0 || viewportHeight <= 0 || targetRatio <= 0) return null;
  const width = Math.min(viewportWidth, viewportHeight * targetRatio);
  const height = width / targetRatio;
  return {
    width,
    height,
    left: (viewportWidth - width) / 2,
    top: (viewportHeight - height) / 2,
  };
}

export function cropInsets(sourceRatio: number, targetRatio: number, pan: number) {
  if (!Number.isFinite(sourceRatio) || !Number.isFinite(targetRatio) || sourceRatio <= 0 || targetRatio <= 0) return null;
  if (Math.abs(sourceRatio - targetRatio) < 0.001) return null;

  const clampedPan = Math.max(0, Math.min(1, pan));
  if (sourceRatio > targetRatio) {
    const hiddenFraction = 1 - targetRatio / sourceRatio;
    return {
      top: 0,
      right: hiddenFraction * (1 - clampedPan) * 100,
      bottom: 0,
      left: hiddenFraction * clampedPan * 100,
    };
  }

  const hiddenFraction = 1 - sourceRatio / targetRatio;
  return {
    top: hiddenFraction * 50,
    right: 0,
    bottom: hiddenFraction * 50,
    left: 0,
  };
}
