import type { BroadcastChannel, PlayerEngineId, StreamSource } from '../src/types/broadcast.ts';
import { getCompatibleEngines } from '../src/utils/playerEngines.ts';

export interface ProbeResult {
  latencyMs: number;
  healthy: boolean;
  probedAt: string;
}

export interface FastScanStats {
  running: boolean;
  scannedChannels: number;
  healthySources: number;
  totalSourcesProbed: number;
  avgLatencyMs: number;
  lastScanMs: number;
  lastScanAt: string | null;
}

const DEFAULT_PROBE_TIMEOUT_MS = 820;
const FRESH_TTL_MS = 90_000;
const STALE_TTL_MS = 10 * 60_000;

export function clampProbeTimeout(timeoutMs: number): number {
  if (!Number.isFinite(timeoutMs)) return DEFAULT_PROBE_TIMEOUT_MS;
  return Math.max(250, Math.min(2500, Math.round(timeoutMs)));
}

function sourceTier(source: StreamSource): number {
  if (source.id.startsWith('admin_')) return -1;
  if (source.status === 'verified') return 0;
  if (source.status === 'embed') return 1;
  return 2;
}

export function extractOriginHost(rawUrl: string): string {
  if (!rawUrl) return '';
  try {
    const parsed = new URL(rawUrl);
    return parsed.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function getWorkingEnginesForSource(
  source: StreamSource,
  isRadioOrAudio = false
): PlayerEngineId[] {
  return getCompatibleEngines(source, isRadioOrAudio);
}

/**
 * Enriches every server with:
 * - originHost (CDN/origin hostname)
 * - isIndependentHost (true for the fastest server from each unique origin host)
 * - compatibleEngines (ALL working players/engines for that specific server)
 * - recommendedEngine (fastest compatible engine for that server)
 * Also promotes independent healthy hosts ahead of duplicate-host backups
 * so failover always jumps to a genuinely independent server first.
 */
export function enrichSourcesWithDiversityAndEngines(
  sources: StreamSource[],
  isRadioOrAudio = false
): StreamSource[] {
  const seenHosts = new Set<string>();
  const primaryIndependent: StreamSource[] = [];
  const sameHostBackups: StreamSource[] = [];

  const engineOverheadMs: Record<string, number> = {
    hlsjs: 45,
    html5: 35,
    shaka: 80,
    clappr: 110,
    embed: 180,
    webplayer: 210,
  };

  for (const raw of sources) {
    const host = extractOriginHost(raw.url);
    const engines = getWorkingEnginesForSource(raw, isRadioOrAudio);
    const baseLat =
      typeof raw.latencyMs === 'number' && Number.isFinite(raw.latencyMs) && raw.latencyMs > 0
        ? raw.latencyMs
        : 450;
    const engineLatencyEstimates: Record<string, number> = {};
    for (const eng of engines) {
      engineLatencyEstimates[eng] = baseLat + (engineOverheadMs[eng] ?? 95);
    }
    const sortedByEst = [...engines].sort(
      (a, b) => (engineLatencyEstimates[a] ?? 9999) - (engineLatencyEstimates[b] ?? 9999)
    );
    const recommended = sortedByEst[0] || (raw.format === 'iframe' ? 'embed' : 'hlsjs');
    const isIndependent = host ? !seenHosts.has(host) : true;
    if (host && isIndependent) {
      seenHosts.add(host);
    }

    const enriched: StreamSource = {
      ...raw,
      originHost: host || raw.originHost || '',
      isIndependentHost: isIndependent,
      compatibleEngines: sortedByEst,
      recommendedEngine: raw.recommendedEngine || recommended,
      engineLatencyEstimates,
    };

    if (isIndependent) {
      primaryIndependent.push(enriched);
    } else {
      sameHostBackups.push(enriched);
    }
  }

  return [...primaryIndependent, ...sameHostBackups];
}

/**
 * Pure ranking function: orders healthy + fastest-responding servers first
 * so viewers start immediately on the lowest-latency stream with reliable backups.
 */
export function rankSourcesByLatency(
  sources: StreamSource[],
  probes: Map<string, ProbeResult>
): StreamSource[] {
  const enriched = sources.map((src, originalIndex) => {
    const probe = probes.get(src.url) || probes.get(src.id);
    return {
      source: probe
        ? {
            ...src,
            latencyMs: probe.latencyMs,
            probeHealthy: probe.healthy,
            probedAt: probe.probedAt,
          }
        : src,
      originalIndex,
    };
  });

  enriched.sort((a, b) => {
    // 1. Explicitly healthy beats unknown, unknown beats explicitly unhealthy
    const healthRank = (s: StreamSource): number => {
      if (s.probeHealthy === true) return 0;
      if (s.probeHealthy === undefined) return 1;
      return 2;
    };
    const hDiff = healthRank(a.source) - healthRank(b.source);
    if (hDiff !== 0) return hDiff;

    // 2. When both are healthy, sort strictly by measured latency (with slight bonus for verified streams)
    const aLat = typeof a.source.latencyMs === 'number' && Number.isFinite(a.source.latencyMs)
      ? a.source.latencyMs
      : Number.POSITIVE_INFINITY;
    const bLat = typeof b.source.latencyMs === 'number' && Number.isFinite(b.source.latencyMs)
      ? b.source.latencyMs
      : Number.POSITIVE_INFINITY;
    if (a.source.probeHealthy === true && b.source.probeHealthy === true) {
      const aScore = aLat + (a.source.status === 'embed' ? 120 : 0);
      const bScore = bLat + (b.source.status === 'embed' ? 120 : 0);
      if (Math.abs(aScore - bScore) > 35) {
        return aScore - bScore;
      }
    }

    // 3. Fall back to source tier (admin -> verified -> embed -> backup)
    const tDiff = sourceTier(a.source) - sourceTier(b.source);
    if (tDiff !== 0) return tDiff;

    if (aLat !== bLat) return aLat - bLat;
    return a.originalIndex - b.originalIndex;
  });

  const diverse = enrichSourcesWithDiversityAndEngines(enriched.map(({ source }) => source));

  return diverse.map((source, idx) => {
    const baseTag = source.tag || source.qualityTag || source.format.toUpperCase();
    const cleaned = source.label.replace(/^سيرفر\s+\d+\s*·\s*/, '');
    return {
      ...source,
      isPrimary: idx === 0,
      label: source.id.startsWith('admin_')
        ? `سيرفر ${idx + 1} · ${cleaned}`
        : `سيرفر ${idx + 1} · ${baseTag || cleaned}`,
    };
  });
}

function isProbeableHttpUrl(raw: string): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Silent ultra-fast candidate probe (target < 900ms wall-clock).
 * Uses HEAD first, falls back to a 1-byte Range GET if HEAD is rejected.
 */
export async function probeStreamCandidate(
  source: StreamSource,
  timeoutMs = DEFAULT_PROBE_TIMEOUT_MS
): Promise<ProbeResult> {
  const probedAt = new Date().toISOString();
  const limit = clampProbeTimeout(timeoutMs);
  if (!isProbeableHttpUrl(source.url)) {
    return { latencyMs: limit, healthy: false, probedAt };
  }

  const start = Date.now();
  const headers: Record<string, string> = {};
  if (source.headers?.['User-Agent']) headers['User-Agent'] = source.headers['User-Agent'];
  if (source.headers?.Referer) headers.Referer = source.headers.Referer;

  const attemptFetch = async (method: 'HEAD' | 'GET'): Promise<Response> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), limit);
    try {
      const reqHeaders =
        method === 'GET' ? { ...headers, Range: 'bytes=0-1024' } : { ...headers };
      return await fetch(source.url, {
        method,
        headers: reqHeaders,
        redirect: 'follow',
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    let res = await attemptFetch('HEAD');
    if (res.status === 405 || res.status === 403 || res.status === 501) {
      const remaining = Math.max(250, limit - (Date.now() - start));
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), remaining);
      try {
        res = await fetch(source.url, {
          method: 'GET',
          headers: { ...headers, Range: 'bytes=0-1024' },
          redirect: 'follow',
          signal: controller.signal,
        });
        void res.body?.cancel().catch(() => {});
      } finally {
        clearTimeout(timer);
      }
    }
    const latencyMs = Math.max(1, Date.now() - start);
    const healthy = res.status >= 200 && res.status < 400;
    return { latencyMs, healthy, probedAt };
  } catch {
    return {
      latencyMs: Math.max(1, Date.now() - start),
      healthy: false,
      probedAt,
    };
  }
}

/**
 * Probes every candidate server for a channel in parallel within the tight timeout budget
 * and returns them sorted fastest-healthy-first.
 */
export async function fastScanAndRankSources(
  sources: StreamSource[],
  timeoutMs = DEFAULT_PROBE_TIMEOUT_MS
): Promise<StreamSource[]> {
  if (sources.length === 0) return [];
  const limit = clampProbeTimeout(timeoutMs);
  const probeMap = new Map<string, ProbeResult>();

  const candidates = sources.slice(0, 14);
  const results = await Promise.allSettled(
    candidates.map(async (src) => {
      const res = await probeStreamCandidate(src, limit);
      return { src, res };
    })
  );

  for (const settled of results) {
    if (settled.status === 'fulfilled') {
      probeMap.set(settled.value.src.url, settled.value.res);
    }
  }

  return rankSourcesByLatency(sources, probeMap);
}

interface CacheSlot {
  sources: StreamSource[];
  fetchedAt: number;
}

class FastStreamScanner {
  private cache = new Map<string, CacheSlot>();
  private inFlight = new Map<string, Promise<StreamSource[]>>();
  private stats: FastScanStats = {
    running: false,
    scannedChannels: 0,
    healthySources: 0,
    totalSourcesProbed: 0,
    avgLatencyMs: 0,
    lastScanMs: 0,
    lastScanAt: null,
  };

  getCached(channelId: string): { sources: StreamSource[]; isFresh: boolean } | null {
    const slot = this.cache.get(channelId);
    if (!slot || slot.sources.length === 0) return null;
    const age = Date.now() - slot.fetchedAt;
    if (age > STALE_TTL_MS) {
      this.cache.delete(channelId);
      return null;
    }
    return { sources: slot.sources, isFresh: age <= FRESH_TTL_MS };
  }

  setCached(channelId: string, sources: StreamSource[]): void {
    if (sources.length > 0) {
      this.cache.set(channelId, { sources, fetchedAt: Date.now() });
    }
  }

  async probeAndCache(
    channelId: string,
    sources: StreamSource[],
    timeoutMs = DEFAULT_PROBE_TIMEOUT_MS
  ): Promise<StreamSource[]> {
    if (sources.length === 0) return [];
    const existing = this.inFlight.get(channelId);
    if (existing) return existing;

    const job = fastScanAndRankSources(sources, timeoutMs)
      .then((ranked) => {
        this.setCached(channelId, ranked);
        return ranked;
      })
      .finally(() => {
        this.inFlight.delete(channelId);
      });

    this.inFlight.set(channelId, job);
    return job;
  }

  async scanChannelBatch(
    items: Array<{ channel: BroadcastChannel; fetchSources: () => Promise<StreamSource[]> }>,
    concurrency = 8,
    timeoutMs = DEFAULT_PROBE_TIMEOUT_MS
  ): Promise<FastScanStats> {
    if (this.stats.running) return this.getStats();
    const started = Date.now();
    this.stats.running = true;

    let scanned = 0;
    let healthyCount = 0;
    let totalProbed = 0;
    let latencySum = 0;
    let latencyCount = 0;

    try {
      const safeConc = Math.max(2, Math.min(12, Math.round(concurrency)));
      for (let i = 0; i < items.length; i += safeConc) {
        const chunk = items.slice(i, i + safeConc);
        await Promise.allSettled(
          chunk.map(async ({ channel, fetchSources }) => {
            const rawSources = await fetchSources();
            if (!rawSources || rawSources.length === 0) return;
            const ranked = await this.probeAndCache(channel.id, rawSources, timeoutMs);
            scanned += 1;
            totalProbed += ranked.length;
            for (const s of ranked) {
              if (s.probeHealthy) {
                healthyCount += 1;
                if (typeof s.latencyMs === 'number' && Number.isFinite(s.latencyMs)) {
                  latencySum += s.latencyMs;
                  latencyCount += 1;
                }
              }
            }
          })
        );
      }

      this.stats = {
        running: false,
        scannedChannels: scanned,
        healthySources: healthyCount,
        totalSourcesProbed: totalProbed,
        avgLatencyMs: latencyCount > 0 ? Math.round(latencySum / latencyCount) : 0,
        lastScanMs: Math.max(1, Date.now() - started),
        lastScanAt: new Date().toISOString(),
      };
    } catch {
      this.stats.running = false;
    }

    return this.getStats();
  }

  getStats(): FastScanStats {
    return { ...this.stats };
  }

  pruneStaleEntries(): number {
    const now = Date.now();
    let removed = 0;
    for (const [channelId, slot] of this.cache.entries()) {
      if (now - slot.fetchedAt > STALE_TTL_MS || slot.sources.length === 0) {
        this.cache.delete(channelId);
        removed += 1;
      }
    }
    return removed;
  }

  clear(): void {
    this.cache.clear();
  }
}

export const fastStreamScanner = new FastStreamScanner();
