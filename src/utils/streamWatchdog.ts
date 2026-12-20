import type { StreamSource } from '../types/broadcast';

export interface WatchdogState {
  lastTimeSec: number;
  lastAdvanceMs: number;
  stallEvents: number;
  lowRateTicks: number;
  cooldownUntilMs: number;
  lastDroppedFrames: number;
  lastTotalFrames: number;
}

export interface WatchdogTelemetry {
  throughputMbps?: number;
  bufferAheadSec?: number;
  droppedFrames?: number;
  totalFrames?: number;
  isRadio?: boolean;
}

export interface WatchdogConfig {
  enabled: boolean;
  recoverThresholdMs?: number;
  failoverThresholdMs?: number;
  initialStartupFailoverMs?: number;
  cooldownMs?: number;
  lowRateThresholdMbps?: number;
  lowRateFailoverTicks?: number;
  minBufferAheadSec?: number;
  maxDroppedFrameRatio?: number;
}

export interface WatchdogDecision {
  action: 'healthy' | 'recover' | 'failover';
  reason?: string;
  nextState: WatchdogState;
}

export function createInitialWatchdogState(nowMs: number): WatchdogState {
  return {
    lastTimeSec: -1,
    lastAdvanceMs: nowMs,
    stallEvents: 0,
    lowRateTicks: 0,
    cooldownUntilMs: nowMs + 1400,
    lastDroppedFrames: 0,
    lastTotalFrames: 0,
  };
}

/**
 * Computes contiguous buffered playback seconds ahead of currentTime.
 */
export function computeBufferAheadSec(
  ranges: ArrayLike<{ start: (i: number) => number; end: (i: number) => number }> | { length: number; start: (i: number) => number; end: (i: number) => number } | null | undefined,
  currentTimeSec: number
): number {
  if (!ranges || ranges.length === 0 || !Number.isFinite(currentTimeSec)) {
    return 0;
  }
  const len = ranges.length;
  for (let i = 0; i < len; i += 1) {
    try {
      const start = (ranges as { start: (i: number) => number }).start(i);
      const end = (ranges as { end: (i: number) => number }).end(i);
      if (currentTimeSec >= start - 0.15 && currentTimeSec <= end + 0.15) {
        return Math.max(0, end - currentTimeSec);
      }
    } catch {
      return 0;
    }
  }
  return 0;
}

/**
 * Pure playback anti-freeze & throughput-drop watchdog state machine.
 * - Never interrupts a healthy advancing stream with solid throughput.
 * - Reacts rapidly to sustained bitrate/throughput drops, buffer starvation,
 *   heavy dropped-frame spikes, or true time stalls by silently switching to
 *   the fastest healthy backup server.
 */
export function evaluatePlaybackWatchdog(
  state: WatchdogState,
  currentTimeSec: number,
  paused: boolean,
  hasStartedPlaying: boolean,
  nowMs: number,
  config: WatchdogConfig,
  telemetry?: WatchdogTelemetry
): WatchdogDecision {
  if (!config.enabled || paused) {
    return {
      action: 'healthy',
      nextState: {
        ...state,
        lastTimeSec: currentTimeSec,
        lastAdvanceMs: nowMs,
        lowRateTicks: 0,
      },
    };
  }

  const cooldownMs = config.cooldownMs ?? 1200;
  const minRateMbps =
    config.lowRateThresholdMbps ?? (telemetry?.isRadio ? 0.06 : 0.95);
  const lowRateFailoverTicks = config.lowRateFailoverTicks ?? 2;
  const minBufferAhead = config.minBufferAheadSec ?? 1.1;
  const maxDroppedRatio = config.maxDroppedFrameRatio ?? 0.35;

  const isAdvancing =
    Number.isFinite(currentTimeSec) && currentTimeSec > state.lastTimeSec + 0.06;

  // Update base progress trackers when advancing smoothly
  let nextState: WatchdogState = isAdvancing
    ? {
        ...state,
        lastTimeSec: currentTimeSec,
        lastAdvanceMs: nowMs,
        stallEvents: 0,
      }
    : { ...state };

  // Check dropped-frame spike ratio (indicates severe decoder/stream starvation)
  if (
    telemetry &&
    typeof telemetry.droppedFrames === 'number' &&
    typeof telemetry.totalFrames === 'number' &&
    telemetry.totalFrames >= state.lastTotalFrames + 25
  ) {
    const dDropped = Math.max(0, telemetry.droppedFrames - state.lastDroppedFrames);
    const dTotal = Math.max(1, telemetry.totalFrames - state.lastTotalFrames);
    nextState = {
      ...nextState,
      lastDroppedFrames: telemetry.droppedFrames,
      lastTotalFrames: telemetry.totalFrames,
    };
    if (dDropped / dTotal >= maxDroppedRatio && nowMs >= nextState.cooldownUntilMs) {
      return {
        action: 'failover',
        reason: 'انتقال صامت لتفادي تقطع الإطارات',
        nextState: {
          ...nextState,
          stallEvents: nextState.stallEvents + 1,
          lowRateTicks: 0,
          cooldownUntilMs: nowMs + cooldownMs,
        },
      };
    }
  }

  // Check live throughput/bitrate drop & buffer starvation even before video freezes
  const hasThroughputSample =
    typeof telemetry?.throughputMbps === 'number' &&
    Number.isFinite(telemetry.throughputMbps) &&
    telemetry.throughputMbps > 0;
  const bufferAhead =
    typeof telemetry?.bufferAheadSec === 'number' && Number.isFinite(telemetry.bufferAheadSec)
      ? telemetry.bufferAheadSec
      : Number.POSITIVE_INFINITY;

  if (hasStartedPlaying && hasThroughputSample) {
    if ((telemetry!.throughputMbps as number) < minRateMbps) {
      const nextLowTicks = nextState.lowRateTicks + 1;
      nextState = { ...nextState, lowRateTicks: nextLowTicks };

      if (nowMs >= nextState.cooldownUntilMs) {
        if (nextLowTicks >= lowRateFailoverTicks || bufferAhead < minBufferAhead) {
          return {
            action: 'failover',
            reason: 'انتقال صامت تلقائي لأسرع سيرفر بسبب انخفاض معدل البث',
            nextState: {
              ...nextState,
              lowRateTicks: 0,
              stallEvents: nextState.stallEvents + 1,
              cooldownUntilMs: nowMs + cooldownMs,
            },
          };
        }
        return {
          action: 'recover',
          reason: 'إعادة تنشيط التدفق عند هبوط السرعة',
          nextState: {
            ...nextState,
            cooldownUntilMs: nowMs + Math.min(1200, cooldownMs),
          },
        };
      }
      return { action: 'healthy', nextState };
    } else if (nextState.lowRateTicks > 0) {
      nextState = { ...nextState, lowRateTicks: 0 };
    }
  }

  // Stream advancing smoothly with healthy rate -> stay completely untouched
  if (isAdvancing) {
    return {
      action: 'healthy',
      nextState: {
        ...nextState,
        cooldownUntilMs: 0,
      },
    };
  }

  if (nowMs < nextState.cooldownUntilMs) {
    return { action: 'healthy', nextState };
  }

  const frozenMs = Math.max(0, nowMs - nextState.lastAdvanceMs);
  const recoverMs = config.recoverThresholdMs ?? 1400;
  const failoverMs = hasStartedPlaying
    ? (config.failoverThresholdMs ?? 3000)
    : (config.initialStartupFailoverMs ?? 4200);

  if (frozenMs >= failoverMs && nextState.stallEvents >= 1) {
    return {
      action: 'failover',
      reason: 'انتقال صامت تلقائي لأسرع سيرفر بديل',
      nextState: {
        ...nextState,
        lastTimeSec: currentTimeSec,
        lastAdvanceMs: nowMs,
        stallEvents: nextState.stallEvents + 1,
        lowRateTicks: 0,
        cooldownUntilMs: nowMs + cooldownMs,
      },
    };
  }

  if (frozenMs >= recoverMs && nextState.stallEvents === 0) {
    return {
      action: 'recover',
      reason: 'إعادة تنشيط التدفق تلقائياً',
      nextState: {
        ...nextState,
        stallEvents: 1,
        cooldownUntilMs: nowMs + Math.min(1400, cooldownMs),
      },
    };
  }

  return { action: 'healthy', nextState };
}

/**
 * Selects the fastest healthy untried backup server index for silent failover.
 */
export function pickFastestBackupSourceIndex(
  sources: StreamSource[],
  currentIndex: number,
  failedIndices: Set<number>
): number {
  const usedHosts = new Set<string>();
  const addHost = (s: StreamSource | undefined) => {
    if (!s) return;
    const host = s.originHost?.toLowerCase();
    if (host) usedHosts.add(host);
  };
  addHost(sources[currentIndex]);
  for (const idx of failedIndices) {
    addHost(sources[idx]);
  }

  let bestIdx = -1;
  let bestScore = Number.POSITIVE_INFINITY;

  for (let i = 0; i < sources.length; i += 1) {
    if (i === currentIndex || failedIndices.has(i)) continue;
    const s = sources[i];
    const healthPenalty = s.probeHealthy === true ? 0 : s.probeHealthy === undefined ? 5000 : 20000;
    const tierPenalty = s.status === 'verified' ? 0 : s.status === 'embed' ? 250 : 1200;
    const hostKey = s.originHost?.toLowerCase() || '';
    // Strongly prefer an independent CDN/origin host over another alias on a failing host
    const sameHostPenalty = hostKey && usedHosts.has(hostKey) ? 650 : 0;
    const diversityBonus = s.isIndependentHost ? -120 : 0;
    const latency = typeof s.latencyMs === 'number' && Number.isFinite(s.latencyMs) ? s.latencyMs : 900;
    const score = healthPenalty + tierPenalty + sameHostPenalty + diversityBonus + latency;
    if (score < bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  return bestIdx;
}
