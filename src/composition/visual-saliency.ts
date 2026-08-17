export interface SaliencyResult {
  pan: number;
  score: number;
}

export function estimateHorizontalSaliency(
  luma: Uint8Array,
  previousLuma: Uint8Array,
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): SaliencyResult {
  if (width < 3 || height < 3 || luma.length !== previousLuma.length || rgba.length !== luma.length * 4) {
    return { pan: 0.5, score: 0 };
  }

  const binCount = 9;
  const bins = new Float64Array(binCount);
  const samples = new Uint32Array(binCount);
  let lumaTotal = 0;
  for (let index = 0; index < luma.length; index += 4) lumaTotal += luma[index];
  const averageLuma = lumaTotal / Math.ceil(luma.length / 4);

  for (let y = 1; y < height - 1; y += 2) {
    for (let x = 1; x < width - 1; x += 2) {
      const index = y * width + x;
      const offset = index * 4;
      const horizontal = Math.abs(luma[index + 1] - luma[index - 1]);
      const vertical = Math.abs(luma[index + width] - luma[index - width]);
      const edge = Math.min(1, (horizontal + vertical) / 255);
      const motion = Math.min(1, Math.abs(luma[index] - previousLuma[index]) / 96);
      const red = rgba[offset];
      const green = rgba[offset + 1];
      const blue = rgba[offset + 2];
      const saturation = (Math.max(red, green, blue) - Math.min(red, green, blue)) / 255;
      const tonalContrast = Math.min(1, Math.abs(luma[index] - averageLuma) / 96);
      const normalizedX = x / width;
      const centerPrior = 0.88 + (1 - Math.abs(normalizedX - 0.5) * 2) * 0.12;
      const saliency = (edge * 0.44 + motion * 0.34 + saturation * 0.14 + tonalContrast * 0.08) * centerPrior;
      const bin = Math.min(binCount - 1, Math.floor(normalizedX * binCount));
      bins[bin] += saliency;
      samples[bin] += 1;
    }
  }

  const averages = Array.from(bins, (value, index) => value / Math.max(1, samples[index]));
  const mean = averages.reduce((sum, value) => sum + value, 0) / binCount;
  const peak = Math.max(...averages);
  const threshold = mean + (peak - mean) * 0.35;
  let weightedPosition = 0;
  let weightTotal = 0;
  for (let index = 0; index < averages.length; index += 1) {
    if (averages[index] < threshold) continue;
    const weight = averages[index] - threshold + 0.002;
    weightedPosition += ((index + 0.5) / binCount) * weight;
    weightTotal += weight;
  }

  const pan = weightTotal > 0 ? weightedPosition / weightTotal : 0.5;
  const separation = peak > 0.001 ? (peak - mean) / peak : 0;
  const activity = Math.min(1, peak / 0.28);
  const score = Math.max(0, Math.min(1, separation * 1.8 + activity * 0.25));
  return { pan: Math.max(0.05, Math.min(0.95, pan)), score };
}
