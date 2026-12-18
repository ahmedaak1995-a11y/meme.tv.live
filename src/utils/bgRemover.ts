/**
 * Pure image background removal engine (works 100% client-side, zero external API keys).
 * Exports pure pixel buffer manipulation so logic is decoupled and unit-testable via node:test.
 */

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface BgRemovalOptions {
  /** Color to remove (if omitted, automatically sampled from the 4 corners) */
  targetColor?: RgbColor;
  /** Color distance tolerance (0..180, default 42) */
  tolerance: number;
  /** Edge feathering smoothness (0..60, default 18) */
  feather: number;
  /** true = flood fill from outer edges only (preserves matching interior colors); false = global */
  contiguousOnly: boolean;
}

export function hexToRgb(hex: string): RgbColor | null {
  const clean = hex.replace('#', '').trim();
  if (!/^[a-fA-F0-9]{6}$/.test(clean)) return null;
  return {
    r: Number.parseInt(clean.slice(0, 2), 16),
    g: Number.parseInt(clean.slice(2, 4), 16),
    b: Number.parseInt(clean.slice(4, 6), 16),
  };
}

export function rgbToHex({ r, g, b }: RgbColor): string {
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/** Perceptually weighted Euclidean RGB distance (0..~441). */
export function colorDistance(a: RgbColor, b: RgbColor): number {
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  const rMean = (a.r + b.r) * 0.5;
  return Math.sqrt(
    ((512 + rMean) * dr * dr) / 256 +
      4 * dg * dg +
      ((767 - rMean) * db * db) / 256
  ) * 0.58;
}

/** Sample average RGB color from the image's four corners (ignoring transparent pixels). */
export function detectCornerBackgroundColor(
  data: Uint8ClampedArray,
  width: number,
  height: number
): RgbColor {
  if (width <= 0 || height <= 0) return { r: 255, g: 255, b: 255 };
  const sampleCoords = [
    [0, 0],
    [width - 1, 0],
    [0, height - 1],
    [width - 1, height - 1],
    [Math.min(2, width - 1), Math.min(2, height - 1)],
    [Math.max(0, width - 3), Math.min(2, height - 1)],
    [Math.min(2, width - 1), Math.max(0, height - 3)],
    [Math.max(0, width - 3), Math.max(0, height - 3)],
  ];
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;
  for (const [x, y] of sampleCoords) {
    const idx = (y * width + x) * 4;
    if (data[idx + 3] > 20) {
      sumR += data[idx];
      sumG += data[idx + 1];
      sumB += data[idx + 2];
      count += 1;
    }
  }
  if (count === 0) return { r: 255, g: 255, b: 255 };
  return {
    r: Math.round(sumR / count),
    g: Math.round(sumG / count),
    b: Math.round(sumB / count),
  };
}

/**
 * Removes background pixels from a raw RGBA buffer in place and returns detected color + stats.
 */
export function removeBackgroundFromPixels(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  options: BgRemovalOptions
): { targetColor: RgbColor; removedPixels: number } {
  const targetColor = options.targetColor || detectCornerBackgroundColor(data, width, height);
  const tol = Math.max(0, Math.min(180, options.tolerance));
  const soft = Math.max(0, Math.min(60, options.feather));
  const maxDist = tol + soft;
  const totalPixels = width * height;
  let removedPixels = 0;

  if (!options.contiguousOnly) {
    for (let i = 0; i < totalPixels; i += 1) {
      const idx = i * 4;
      const a = data[idx + 3];
      if (a === 0) continue;
      const d = colorDistance({ r: data[idx], g: data[idx + 1], b: data[idx + 2] }, targetColor);
      if (d <= tol) {
        data[idx + 3] = 0;
        removedPixels += 1;
      } else if (soft > 0 && d < maxDist) {
        const ratio = (d - tol) / soft;
        data[idx + 3] = Math.round(a * Math.max(0, Math.min(1, ratio)));
      }
    }
    return { targetColor, removedPixels };
  }

  // Contiguous edge-seeded flood fill using BFS (typed queue to stay fast & allocation-free)
  const visited = new Uint8Array(totalPixels);
  const queue = new Int32Array(totalPixels);
  let head = 0;
  let tail = 0;

  const tryEnqueue = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const p = y * width + x;
    if (visited[p]) return;
    const idx = p * 4;
    if (data[idx + 3] === 0) {
      visited[p] = 1;
      queue[tail++] = p;
      return;
    }
    const d = colorDistance({ r: data[idx], g: data[idx + 1], b: data[idx + 2] }, targetColor);
    if (d <= maxDist) {
      visited[p] = 1;
      queue[tail++] = p;
    }
  };

  for (let x = 0; x < width; x += 1) {
    tryEnqueue(x, 0);
    if (height > 1) tryEnqueue(x, height - 1);
  }
  for (let y = 1; y < height - 1; y += 1) {
    tryEnqueue(0, y);
    if (width > 1) tryEnqueue(width - 1, y);
  }

  while (head < tail) {
    const p = queue[head++];
    const idx = p * 4;
    const a = data[idx + 3];
    if (a > 0) {
      const d = colorDistance({ r: data[idx], g: data[idx + 1], b: data[idx + 2] }, targetColor);
      if (d <= tol) {
        data[idx + 3] = 0;
        removedPixels += 1;
      } else if (soft > 0 && d < maxDist) {
        const ratio = (d - tol) / soft;
        data[idx + 3] = Math.round(a * Math.max(0, Math.min(1, ratio)));
      }
      // Continue flood fill only through strongly matching background pixels
      if (d > tol + soft * 0.35) continue;
    }
    const x = p % width;
    const y = (p - x) / width;
    tryEnqueue(x - 1, y);
    tryEnqueue(x + 1, y);
    tryEnqueue(x, y - 1);
    tryEnqueue(x, y + 1);
  }

  return { targetColor, removedPixels };
}

/**
 * Loads an image from a dataURL/URL into an offscreen HTMLCanvas, runs background removal,
 * and returns a crisp transparent PNG data URL (capped to maxDim=512px for fast upload & player perf).
 */
export async function processImageRemoveBackground(
  src: string,
  options: BgRemovalOptions,
  maxDim = 512
): Promise<{ dataUrl: string; width: number; height: number; detectedHex: string; removedPct: number }> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('تعذر قراءة الصورة لتفريغ الخلفية'));
    el.src = src;
  });

  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  const width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
  const height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('المتصفح لا يدعم معالجة الصور');
  ctx.drawImage(img, 0, 0, width, height);

  const imageData = ctx.getImageData(0, 0, width, height);
  const { targetColor, removedPixels } = removeBackgroundFromPixels(
    imageData.data,
    width,
    height,
    options
  );
  ctx.putImageData(imageData, 0, 0);

  return {
    dataUrl: canvas.toDataURL('image/png'),
    width,
    height,
    detectedHex: rgbToHex(targetColor),
    removedPct: Math.round((removedPixels / Math.max(1, width * height)) * 100),
  };
}
