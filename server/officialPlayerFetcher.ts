import type { BroadcastChannel, BroadcastKind, PlayerEngineId, StreamSource } from '../src/types/broadcast.ts';
import { adminStore } from './adminStore.ts';
import { beinRepairEngine, repairAndRankBeinSources } from './beinRepairEngine.ts';
import { dramaLiveService } from './dramaliveService.ts';
import { enrichSourcesWithDiversityAndEngines, fastStreamScanner } from './fastStreamScanner.ts';
import { silentCrawler } from './firecrawlCrawler.ts';

export interface OfficialPlayerBundle {
  channelId: string;
  channel?: BroadcastChannel;
  officialPlayerUrl: string | null;
  webPlayerEndpoint: string;
  sources: StreamSource[];
  primarySourceIndex: number;
  preferredEngine?: BroadcastChannel['preferredEngine'];
  allWorkingEngines: PlayerEngineId[];
  independentHostsCount: number;
  resolvedAt: string;
  cached: boolean;
}

function summarizeWorkingEngines(sources: StreamSource[]): {
  allWorkingEngines: PlayerEngineId[];
  independentHostsCount: number;
} {
  const engineSet = new Set<PlayerEngineId>();
  const hostSet = new Set<string>();
  for (const s of sources) {
    if (Array.isArray(s.compatibleEngines)) {
      for (const eng of s.compatibleEngines) {
        engineSet.add(eng);
      }
    }
    if (s.originHost) {
      hostSet.add(s.originHost.toLowerCase());
    }
  }
  return {
    allWorkingEngines: Array.from(engineSet),
    independentHostsCount: hostSet.size || (sources.length > 0 ? 1 : 0),
  };
}

const bundleCache = new Map<string, { payload: OfficialPlayerBundle; expiresAt: number }>();
const BUNDLE_TTL_MS = 25_000;

export function pickOfficialPlayerUrl(sources: StreamSource[]): string | null {
  if (!Array.isArray(sources) || sources.length === 0) return null;
  // Prefer verified direct stream wrapped with the main source webPlayerUrl
  const verifiedWithOfficial = sources.find(
    (s) => s.status === 'verified' && s.officialPlayerUrl && s.officialPlayerUrl.startsWith('http')
  );
  if (verifiedWithOfficial?.officialPlayerUrl) {
    return verifiedWithOfficial.officialPlayerUrl;
  }
  const anyWithOfficial = sources.find(
    (s) => s.officialPlayerUrl && s.officialPlayerUrl.startsWith('http')
  );
  if (anyWithOfficial?.officialPlayerUrl) {
    return anyWithOfficial.officialPlayerUrl;
  }
  const embedSrc = sources.find((s) => s.format === 'iframe' && s.url.startsWith('http'));
  return embedSrc ? embedSrc.url : null;
}

export function pickFastestFirstPlayIndex(sources: StreamSource[]): number {
  if (!Array.isArray(sources) || sources.length === 0) return 0;
  let bestIdx = 0;
  let bestScore = Number.NEGATIVE_INFINITY;

  for (let i = 0; i < sources.length; i++) {
    const s = sources[i];
    let score = 0;
    if (s.probeHealthy) score += 600;
    if (s.status === 'verified') score += 450;
    else if (s.status === 'embed') score += 260;
    else if (s.status === 'backup') score -= 180;

    if (s.format === 'hls') score += 160;
    else if (s.format === 'dash') score += 120;
    else if (s.format === 'audio') score += 140;
    else if (s.format === 'iframe') score += 100;

    if (typeof s.latencyMs === 'number' && s.latencyMs > 0) {
      score += Math.max(0, 220 - Math.round(s.latencyMs / 8));
    }

    if (s.isPrimary) score += 40;

    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  return bestIdx;
}

export async function resolveOfficialPlayerBundle(
  channelId: string,
  type: BroadcastKind,
  fgCode: string,
  lang: 'ar' | 'en' = 'ar',
  forceRefresh = false
): Promise<OfficialPlayerBundle> {
  const cacheKey = `${fgCode}:${type}:${channelId}`;
  const now = Date.now();
  const cachedEntry = bundleCache.get(cacheKey);

  if (!forceRefresh && cachedEntry && now < cachedEntry.expiresAt) {
    return { ...cachedEntry.payload, cached: true };
  }

  const endpoints = await dramaLiveService.ensureSettings(false);
  const customChannel = adminStore.getCustomChannelById(channelId);
  const override = adminStore.getChannelOverride(channelId);

  if (customChannel) {
    const extra = adminStore.getExtraServersForChannel(channelId);
    const enrichedSources = enrichSourcesWithDiversityAndEngines(
      [...customChannel.sources, ...extra],
      type === 'radio'
    ).map((s, idx) => ({
      ...s,
      label: `سيرفر ${idx + 1} · ${s.label.replace(/^سيرفر\s+\d+\s*·\s*/, '')}`,
    }));
    const meta = summarizeWorkingEngines(enrichedSources);
    const bundle: OfficialPlayerBundle = {
      channelId,
      channel: { ...customChannel, sources: enrichedSources },
      officialPlayerUrl: pickOfficialPlayerUrl(enrichedSources),
      webPlayerEndpoint: endpoints.webPlayerUrl,
      sources: enrichedSources,
      primarySourceIndex: pickFastestFirstPlayIndex(enrichedSources),
      preferredEngine: override?.preferredEngine || customChannel.preferredEngine,
      allWorkingEngines: meta.allWorkingEngines,
      independentHostsCount: meta.independentHostsCount,
      resolvedAt: new Date().toISOString(),
      cached: false,
    };
    bundleCache.set(cacheKey, { payload: bundle, expiresAt: now + BUNDLE_TTL_MS });
    return bundle;
  }

  // Try repaired beIN cache & warm fast-scan index first for zero-wait first click
  if (!forceRefresh) {
    const repaired = beinRepairEngine.getRepairedStreams(channelId);
    const warm = fastStreamScanner.getCached(channelId);
    const indexed = repaired || warm?.sources || silentCrawler.getIndexedStreams(channelId);
    if (indexed && indexed.length > 0) {
      const extra = adminStore.getExtraServersForChannel(channelId);
      const seen = new Set(indexed.map((s) => s.url));
      const { sources: mergedRaw } = repairAndRankBeinSources([
        ...extra.filter((s) => !seen.has(s.url)),
        ...indexed,
      ]);
      const merged = enrichSourcesWithDiversityAndEngines(mergedRaw, type === 'radio');
      const meta = summarizeWorkingEngines(merged);
      const bundle: OfficialPlayerBundle = {
        channelId,
        officialPlayerUrl: pickOfficialPlayerUrl(merged),
        webPlayerEndpoint: endpoints.webPlayerUrl,
        sources: merged,
        primarySourceIndex: pickFastestFirstPlayIndex(merged),
        preferredEngine: override?.preferredEngine,
        allWorkingEngines: meta.allWorkingEngines,
        independentHostsCount: meta.independentHostsCount,
        resolvedAt: new Date().toISOString(),
        cached: true,
      };
      if (!warm || !warm.isFresh) {
        void fastStreamScanner.probeAndCache(channelId, merged, 820).catch(() => {});
      }
      bundleCache.set(cacheKey, { payload: bundle, expiresAt: now + 10_000 });
      return bundle;
    }
  }

  // Fresh fetch from main source
  const payload = await dramaLiveService.getChannelStreams(channelId, type, fgCode, lang, forceRefresh);
  const fastScanEnabled = adminStore.getPublicConfig().fastScanEnabled ?? true;
  const rankedRaw =
    fastScanEnabled && payload.sources.length > 1
      ? await fastStreamScanner.probeAndCache(channelId, payload.sources, 820)
      : payload.sources;
  const rankedSources = enrichSourcesWithDiversityAndEngines(rankedRaw, type === 'radio');
  const meta = summarizeWorkingEngines(rankedSources);

  const bundle: OfficialPlayerBundle = {
    channelId,
    channel: payload.channel
      ? adminStore.applyOverrideToChannel({ ...payload.channel, sources: rankedSources })
      : undefined,
    officialPlayerUrl: pickOfficialPlayerUrl(rankedSources),
    webPlayerEndpoint: endpoints.webPlayerUrl,
    sources: rankedSources,
    primarySourceIndex: pickFastestFirstPlayIndex(rankedSources),
    preferredEngine: override?.preferredEngine,
    allWorkingEngines: meta.allWorkingEngines,
    independentHostsCount: meta.independentHostsCount,
    resolvedAt: new Date().toISOString(),
    cached: false,
  };

  bundleCache.set(cacheKey, { payload: bundle, expiresAt: now + BUNDLE_TTL_MS });
  return bundle;
}

export function pruneOfficialPlayerCache(): number {
  const now = Date.now();
  let removed = 0;
  for (const [key, entry] of bundleCache.entries()) {
    if (now >= entry.expiresAt) {
      bundleCache.delete(key);
      removed += 1;
    }
  }
  return removed;
}

export function clearOfficialPlayerCache(): void {
  bundleCache.clear();
}
