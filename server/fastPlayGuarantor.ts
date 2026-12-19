import type { BroadcastKind, PlayerEngineId, StreamSource } from '../src/types/broadcast.ts';
import { clampProbeTimeout, rankSourcesByLatency, type ProbeResult } from './fastStreamScanner.ts';
import { chooseBestEngineForSources } from './playerOptimizer.ts';

export interface GuaranteeChannelInput {
  channelId: string;
  name?: string;
  type?: BroadcastKind;
  sources: StreamSource[];
}

export interface GuaranteeChannelResult {
  channelId: string;
  name: string;
  readyOnFirstClick: boolean;
  preferredEngine: PlayerEngineId;
  primaryLabel: string;
  primaryFormat: string;
  firstLatencyMs: number | null;
  healthyCount: number;
  totalSources: number;
  reason: string;
  rankedSources: StreamSource[];
}

export interface GuaranteeBatchSummary {
  totalChannels: number;
  guaranteedCount: number;
  fallbackCount: number;
  avgFirstLatencyMs: number;
  countsByEngine: Record<string, number>;
  results: GuaranteeChannelResult[];
  durationMs: number;
  ranAt: string;
}

export type SourceProbeFn = (source: StreamSource, timeoutMs: number) => Promise<ProbeResult>;

/**
 * Probes a single stream source with a fast abortable HEAD/GET check to confirm
 * it responds cleanly before a viewer clicks play.
 */
export async function defaultProbeStreamSource(
  source: StreamSource,
  timeoutMs: number
): Promise<ProbeResult> {
  const safeTimeout = clampProbeTimeout(timeoutMs);
  const start = Date.now();
  const probedAt = new Date().toISOString();

  if (!source.url || !/^https?:\/\//i.test(source.url)) {
    return { latencyMs: safeTimeout, healthy: false, probedAt };
  }

  // Embed iframes are treated as reachable if HTTPS URL parses cleanly
  if (source.format === 'iframe') {
    try {
      new URL(source.url);
      return { latencyMs: Math.max(12, Date.now() - start), healthy: true, probedAt };
    } catch {
      return { latencyMs: safeTimeout, healthy: false, probedAt };
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), safeTimeout);
  try {
    const headers: Record<string, string> = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
      ...(source.headers || {}),
    };

    // Fast lightweight range GET for HLS/DASH/audio playlists avoids servers blocking HEAD
    const resp = await fetch(source.url, {
      method: 'GET',
      headers: { ...headers, Range: 'bytes=0-1024' },
      redirect: 'follow',
      signal: controller.signal,
    });
    const latencyMs = Math.max(1, Date.now() - start);
    const healthy = resp.status >= 200 && resp.status < 400;
    try {
      await resp.body?.cancel();
    } catch {
      // ignore cancel errors
    }
    return { latencyMs, healthy, probedAt };
  } catch {
    return { latencyMs: Date.now() - start, healthy: false, probedAt };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Pure-friendly guarantor for one channel: probes sources in parallel, ranks the fastest
 * working server first, and selects the best player engine for instant first-click playback.
 */
export async function guaranteeChannelFastPlay(
  input: GuaranteeChannelInput,
  options: {
    timeoutMs?: number;
    probeFn?: SourceProbeFn;
  } = {}
): Promise<GuaranteeChannelResult> {
  const safeTimeout = clampProbeTimeout(options.timeoutMs ?? 820);
  const probeFn = options.probeFn ?? defaultProbeStreamSource;
  const sources = Array.isArray(input.sources) ? input.sources : [];
  const type: BroadcastKind = input.type === 'radio' ? 'radio' : 'tv';

  if (sources.length === 0) {
    return {
      channelId: input.channelId,
      name: input.name || input.channelId,
      readyOnFirstClick: false,
      preferredEngine: type === 'radio' ? 'html5' : 'auto',
      primaryLabel: '—',
      primaryFormat: 'unknown',
      firstLatencyMs: null,
      healthyCount: 0,
      totalSources: 0,
      reason: 'لا توجد سيرفرات مرفقة بهذه القناة حالياً',
      rankedSources: [],
    };
  }

  // Probe top 6 unique sources in parallel so verification always finishes under ~1s
  const toProbe = sources.slice(0, 6);
  const probeEntries = await Promise.all(
    toProbe.map(async (src) => {
      const result = await probeFn(src, safeTimeout);
      return [src.url || src.id, result] as const;
    })
  );

  const probeMap = new Map<string, ProbeResult>(probeEntries);
  const rankedSources = rankSourcesByLatency(sources, probeMap);
  const healthyCount = rankedSources.filter((s) => s.probeHealthy === true).length;
  const primary = rankedSources[0];
  const engineChoice = chooseBestEngineForSources(rankedSources, type);

  return {
    channelId: input.channelId,
    name: input.name || input.channelId,
    readyOnFirstClick: healthyCount > 0,
    preferredEngine: engineChoice.engine,
    primaryLabel: primary?.label || 'سيرفر 1',
    primaryFormat: engineChoice.primaryFormat,
    firstLatencyMs: typeof primary?.latencyMs === 'number' ? primary.latencyMs : null,
    healthyCount,
    totalSources: rankedSources.length,
    reason: engineChoice.reason,
    rankedSources,
  };
}

/**
 * Guarantees a batch of channels concurrently with bounded parallelism to warm streams
 * and assign winning engines without overwhelming upstream servers.
 */
export async function guaranteeBatchFastPlay(
  channels: GuaranteeChannelInput[],
  options: {
    concurrency?: number;
    timeoutMs?: number;
    probeFn?: SourceProbeFn;
  } = {}
): Promise<{
  assignments: Record<string, PlayerEngineId>;
  summary: GuaranteeBatchSummary;
}> {
  const startedAt = Date.now();
  const concurrency = Math.max(1, Math.min(12, Math.round(options.concurrency ?? 6)));
  const results: GuaranteeChannelResult[] = [];
  const assignments: Record<string, PlayerEngineId> = {};
  const countsByEngine: Record<string, number> = {};

  for (let i = 0; i < channels.length; i += concurrency) {
    const slice = channels.slice(i, i + concurrency);
    const batchOut = await Promise.all(
      slice.map((ch) =>
        guaranteeChannelFastPlay(ch, {
          timeoutMs: options.timeoutMs,
          probeFn: options.probeFn,
        })
      )
    );
    results.push(...batchOut);
  }

  let guaranteedCount = 0;
  let latencySum = 0;
  let latencyCount = 0;

  for (const r of results) {
    assignments[r.channelId] = r.preferredEngine;
    countsByEngine[r.preferredEngine] = (countsByEngine[r.preferredEngine] || 0) + 1;
    if (r.readyOnFirstClick) {
      guaranteedCount += 1;
      if (typeof r.firstLatencyMs === 'number' && Number.isFinite(r.firstLatencyMs)) {
        latencySum += r.firstLatencyMs;
        latencyCount += 1;
      }
    }
  }

  return {
    assignments,
    summary: {
      totalChannels: results.length,
      guaranteedCount,
      fallbackCount: results.length - guaranteedCount,
      avgFirstLatencyMs: latencyCount > 0 ? Math.round(latencySum / latencyCount) : 0,
      countsByEngine,
      results,
      durationMs: Math.max(1, Date.now() - startedAt),
      ranAt: new Date().toISOString(),
    },
  };
}
