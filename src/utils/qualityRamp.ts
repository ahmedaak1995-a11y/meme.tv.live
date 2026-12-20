export interface QualityLevelInfo {
  index: number;
  height: number;
  bitrate: number; // bits per second
}

export interface QualityRampStepResult {
  targetIndex: number;
  direction: 'up' | 'down' | 'hold';
  targetHeight: number;
  reason: string;
}

/**
 * Picks the fastest, lightest video rendition to start playback immediately
 * without stalling or buffering on weak/mobile connections.
 * Prefers ~360p-480p when available; otherwise picks the lowest non-zero rung.
 */
export function pickFastStartLevelIndex(levels: QualityLevelInfo[]): number {
  if (!Array.isArray(levels) || levels.length === 0) return -1;

  const sorted = [...levels]
    .filter((lvl) => lvl && Number.isFinite(lvl.index) && lvl.index >= 0)
    .sort((a, b) => {
      const ah = a.height || 0;
      const bh = b.height || 0;
      if (ah !== bh) return ah - bh;
      return (a.bitrate || 0) - (b.bitrate || 0);
    });

  if (sorted.length === 0) return -1;
  if (sorted.length === 1) return sorted[0].index;

  // Prefer the lowest decent rung (>= 240p and <= 480p) for instant crisp start
  const fastSweetSpot = sorted.find((lvl) => lvl.height >= 240 && lvl.height <= 480);
  if (fastSweetSpot) return fastSweetSpot.index;

  return sorted[0].index;
}

function estimateRequiredMbps(level: QualityLevelInfo): number {
  if (level.bitrate && level.bitrate > 0) {
    return level.bitrate / 1_000_000;
  }
  const h = level.height || 480;
  if (h >= 2000) return 11.0;
  if (h >= 1000) return 4.2;
  if (h >= 700) return 2.2;
  if (h >= 450) return 1.1;
  return 0.65;
}

/**
 * Pure low-to-high seamless adaptive quality stepper.
 * - Escalates ONE rung at a time (e.g. 360p -> 480p -> 720p -> 1080p -> 4K)
 *   only when buffer ahead is safe AND measured throughput has comfortable headroom.
 * - Steps down smoothly ONE rung on low throughput / shrinking buffer to prevent freezing.
 * - Intended to be applied via `hls.nextLevel` (zero-interruption segment-boundary switch).
 */
export function computeNextSmoothQualityStep(params: {
  levels: QualityLevelInfo[];
  currentIndex: number;
  throughputMbps: number;
  bufferAheadSec: number;
  stableSamples: number;
  maxAllowedHeight?: number;
}): QualityRampStepResult {
  const {
    levels,
    currentIndex,
    throughputMbps,
    bufferAheadSec,
    stableSamples,
    maxAllowedHeight = 0,
  } = params;

  const valid = [...levels]
    .filter((l) => l && Number.isFinite(l.index) && l.index >= 0)
    .filter((l) => (maxAllowedHeight > 0 && l.height > 0 ? l.height <= maxAllowedHeight : true))
    .sort((a, b) => {
      const ah = a.height || 0;
      const bh = b.height || 0;
      if (ah !== bh) return ah - bh;
      return (a.bitrate || 0) - (b.bitrate || 0);
    });

  if (valid.length === 0) {
    return { targetIndex: currentIndex, direction: 'hold', targetHeight: 0, reason: 'لا توجد جودات متعددة' };
  }

  let pos = valid.findIndex((l) => l.index === currentIndex);
  if (pos === -1) {
    // Current level is above cap or unknown -> bring down smoothly to highest allowed or lowest
    const fallback = maxAllowedHeight > 0 ? valid[valid.length - 1] : valid[0];
    return {
      targetIndex: fallback.index,
      direction: 'down',
      targetHeight: fallback.height || 0,
      reason: maxAllowedHeight > 0 ? `ضبط الجودة إلى ${fallback.height}p` : 'استقرار تلقائي',
    };
  }

  const current = valid[pos];
  const currentReq = estimateRequiredMbps(current);

  // Smooth step-down when buffer shrinks or network slows below rung requirement
  if (pos > 0 && (bufferAheadSec < 1.8 || (throughputMbps > 0 && throughputMbps < currentReq * 0.92))) {
    const lower = valid[pos - 1];
    return {
      targetIndex: lower.index,
      direction: 'down',
      targetHeight: lower.height || 0,
      reason: lower.height
        ? `خفض الجودة بسلاسة إلى ${lower.height}p لمنع التقطّع`
        : 'خفض الجودة بسلاسة لمنع التقطّع',
    };
  }

  // Smooth step-up ONE rung when network throughput & buffer strongly support higher clarity
  if (pos < valid.length - 1 && bufferAheadSec >= 3.2 && stableSamples >= 2) {
    const higher = valid[pos + 1];
    const higherReq = estimateRequiredMbps(higher);
    if (throughputMbps >= higherReq * 1.25) {
      return {
        targetIndex: higher.index,
        direction: 'up',
        targetHeight: higher.height || 0,
        reason: higher.height
          ? `رفع الجودة تلقائياً إلى ${higher.height}p بدون انقطاع`
          : 'رفع الجودة تلقائياً بدون انقطاع',
      };
    }
  }

  return {
    targetIndex: current.index,
    direction: 'hold',
    targetHeight: current.height || 0,
    reason: 'الجودة مستقرة',
  };
}
