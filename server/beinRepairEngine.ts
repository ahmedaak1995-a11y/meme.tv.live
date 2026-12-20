import fs from 'node:fs';
import path from 'node:path';
import type { BroadcastChannel, PlayerEngineId, StreamSource } from '../src/types/broadcast.ts';
import type { BeinRepairChannelReport, BeinRepairSummary } from '../src/types/config.ts';
import { adminStore } from './adminStore.ts';
import { buildOfficialPlayerUrl, dramaLiveService } from './dramaliveService.ts';
import { fastStreamScanner } from './fastStreamScanner.ts';
import { chooseBestEngineForSources } from './playerOptimizer.ts';
import { upstreamConnectionManager } from './upstreamConnectionManager.ts';

const DATA_DIR = path.resolve(process.cwd(), 'server', 'data');
const REPAIR_STATUS_FILE = path.resolve(DATA_DIR, 'bein-repair-status.json');
const BEIN_TOPIC_IDS = ['bein_sport', 'bein_entir', 'arabic_sport'];
const REPAIR_INTERVAL_MS = 15_000;

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function isLikelyHtmlEmbedUrl(url: string): boolean {
  const lower = (url || '').toLowerCase();
  return (
    lower.includes('/pages/') ||
    lower.includes('/player/v3/web.html') ||
    lower.includes('youtube.com/') ||
    lower.includes('youtu.be/') ||
    /\.html?(\?|#|$)/i.test(lower) ||
    /\.php(\?|#|$)/i.test(lower)
  );
}

export function isBeinSportsChannelName(name: string, channelId = ''): boolean {
  const n = `${name} ${channelId}`.toLowerCase();
  return (
    n.includes('bein') ||
    n.includes('بي ان') ||
    n.includes('بي إن') ||
    n.includes('بين سبورت')
  );
}

/**
 * Preserves previously verified healthy backup servers if an upstream batch transiently
 * drops slots for a beIN Sports channel, preventing playback gaps.
 */
export function mergePreservingHealthyServers(
  freshSources: StreamSource[],
  previousSources: StreamSource[] = []
): StreamSource[] {
  const merged = [...freshSources];
  const seenUrls = new Set(freshSources.map((s) => (s.url || '').trim()));

  for (const prev of previousSources) {
    const cleanUrl = (prev?.url || '').trim();
    if (!cleanUrl || seenUrls.has(cleanUrl)) continue;
    if (prev.probeHealthy === true || prev.status === 'verified' || prev.status === 'embed') {
      seenUrls.add(cleanUrl);
      merged.push(prev);
    }
  }
  return merged;
}

/**
 * Pure sanitizer & repair function for a beIN Sports channel's server list.
 * - Deduplicates identical stream URLs
 * - Corrects mislabeled HTML/embed URLs so hls.js never errors on them
 * - Ensures proxiedUrl matches source format & SSL/header rules
 * - Promotes diverse independent origins & ranks healthy fastest servers strictly first
 */
export function repairAndRankBeinSources(sources: StreamSource[]): {
  sources: StreamSource[];
  repairedCount: number;
} {
  const seen = new Set<string>();
  const cleaned: StreamSource[] = [];
  let repairedCount = 0;

  for (const raw of sources) {
    if (!raw || !raw.url || !/^https?:\/\//i.test(raw.url.trim())) {
      repairedCount += 1;
      continue;
    }
    const url = raw.url.trim();
    if (seen.has(url)) {
      repairedCount += 1;
      continue;
    }
    seen.add(url);

    let next: StreamSource = { ...raw, url };

    // Fix HTML/player pages falsely labeled as HLS
    if (next.format === 'hls' && isLikelyHtmlEmbedUrl(url)) {
      next = {
        ...next,
        format: 'iframe',
        proxiedUrl: url,
        status: 'embed',
      };
      repairedCount += 1;
    }

    // Ensure non-iframe sources have valid proxiedUrl
    if (next.format !== 'iframe' && (!next.proxiedUrl || !next.proxiedUrl.startsWith('/api/stream/proxy'))) {
      const params = new URLSearchParams({ url });
      if (next.headers && Object.keys(next.headers).length > 0) {
        params.set('h', JSON.stringify(next.headers));
      }
      if (next.acceptSSL) params.set('ssl', '1');
      if (next.clearKey) params.set('ck', '1');
      next = { ...next, proxiedUrl: `/api/stream/proxy?${params.toString()}` };
      repairedCount += 1;
    }

    cleaned.push(next);
  }

  // Sort fastest healthy streams first, compatible embeds next, dead/backup last
  cleaned.sort((a, b) => {
    const score = (s: StreamSource): number => {
      let val = 0;
      if (s.probeHealthy === true) val += 1000;
      else if (s.probeHealthy === false) val -= 600;

      if (s.status === 'verified') val += 500;
      else if (s.status === 'embed') val += 220;
      else if (s.status === 'backup') val -= 200;

      if (s.format === 'hls') val += 180;
      else if (s.format === 'dash') val += 140;
      else if (s.format === 'iframe') val += 90;

      if (typeof s.latencyMs === 'number' && s.latencyMs > 0) {
        val += Math.max(0, 300 - Math.round(s.latencyMs / 5));
      }
      if (s.isIndependentHost) val += 45;
      if (s.isPrimary) val += 30;
      return val;
    };
    return score(b) - score(a);
  });

  return { sources: cleaned, repairedCount };
}

export function selectFastestCompatibleEngine(sources: StreamSource[]): PlayerEngineId {
  if (sources.length === 0) return 'hlsjs';
  const fastest = sources[0];
  if (fastest.format === 'iframe') return 'embed';
  if (fastest.format === 'dash') return 'shaka';
  if (fastest.format === 'audio') return 'html5';
  if (fastest.format === 'hls' && (fastest.probeHealthy === true || fastest.status === 'verified')) {
    return 'hlsjs';
  }
  return chooseBestEngineForSources(sources, 'tv').engine;
}

class BeinSportsRepairEngine {
  private summary: BeinRepairSummary = {
    running: false,
    lastRunAt: null,
    totalChannels: 0,
    readyChannels: 0,
    fallbackChannels: 0,
    repairedServersTotal: 0,
    avgFastestLatencyMs: 0,
    durationMs: 0,
    channels: [],
    lastError: null,
  };

  private repairedStreamsByChannel = new Map<string, StreamSource[]>();
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    this.loadStatus();
  }

  private loadStatus(): void {
    ensureDataDir();
    try {
      if (fs.existsSync(REPAIR_STATUS_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(REPAIR_STATUS_FILE, 'utf8')) as Partial<BeinRepairSummary>;
        this.summary = {
          ...this.summary,
          ...parsed,
          running: false,
          channels: Array.isArray(parsed.channels) ? parsed.channels : [],
        };
      }
    } catch {
      // ignore corrupted file
    }
  }

  private saveStatus(): void {
    try {
      ensureDataDir();
      const target = path.resolve(REPAIR_STATUS_FILE);
      if (!target.startsWith(DATA_DIR + path.sep)) return;
      const tmp = `${target}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.summary), 'utf8');
      fs.renameSync(tmp, target);
    } catch {
      // ignore disk write issues
    }
  }

  getSummary(): BeinRepairSummary {
    return {
      ...this.summary,
      channels: [...this.summary.channels],
    };
  }

  getRepairedStreams(channelId: string): StreamSource[] | undefined {
    return this.repairedStreamsByChannel.get(channelId);
  }

  async runRepair(force = false): Promise<BeinRepairSummary> {
    if (this.summary.running) {
      return this.getSummary();
    }

    const startedMs = Date.now();
    const fgCode = adminStore.getEffectiveFgCode();
    this.summary.running = true;
    this.summary.lastError = null;

    try {
      const endpoints = await dramaLiveService.ensureSettings(force);
      await dramaLiveService.ensureActivated(fgCode);
      const secret = (endpoints as unknown as { webPlayerSecret?: string }).webPlayerSecret || 'REPLACE_WITH_YOUR_SECRET';

      const channelMap = new Map<string, BroadcastChannel>();
      for (const topicId of BEIN_TOPIC_IDS) {
        try {
          const list = await dramaLiveService.getChannelsByTopic(topicId, 'tv', fgCode, 'ar', force);
          for (const ch of list) {
            if (!ch?.id || channelMap.has(ch.id)) continue;
            // From arabic_sport, only pull channels belonging to beIN Sports mirrors
            if (topicId === 'arabic_sport' && !isBeinSportsChannelName(ch.name, ch.id)) {
              continue;
            }
            channelMap.set(ch.id, ch);
          }
        } catch {
          // continue with other topic
        }
      }

      const channels = Array.from(channelMap.values());
      const reports: BeinRepairChannelReport[] = [];
      const engineAssignments: Record<string, PlayerEngineId> = {};
      let repairedServersTotal = 0;
      let readyChannels = 0;
      let fallbackChannels = 0;
      const fastestLatencies: number[] = [];
      const originsToPrewarm: string[] = [];

      const batchSize = 6;
      for (let i = 0; i < channels.length; i += batchSize) {
        const batch = channels.slice(i, i + batchSize);
        await Promise.all(
          batch.map(async (ch) => {
            try {
              const payload = await dramaLiveService.getChannelStreams(ch.id, ch.type, fgCode, 'ar', force);
              const extra = adminStore.getExtraServersForChannel(ch.id);
              const previousBest = this.repairedStreamsByChannel.get(ch.id) || [];
              const rawMerged = mergePreservingHealthyServers(
                [...extra, ...(payload.sources || [])],
                previousBest
              );

              // First sanitize/fix format & deduplicate before probing
              const preRepair = repairAndRankBeinSources(rawMerged);
              // Fast latency probe across all candidates (< 950ms per server in parallel)
              const probed =
                preRepair.sources.length > 0
                  ? await fastStreamScanner.probeAndCache(ch.id, preRepair.sources, 950)
                  : [];
              // Final rank with measured latency & health + attach live main source web player URLs
              const finalRepair = repairAndRankBeinSources(probed);
              repairedServersTotal += preRepair.repairedCount + finalRepair.repairedCount;

              const bestSources = finalRepair.sources.map((s) => {
                if (s.format === 'iframe' || s.officialPlayerUrl) return s;
                const signed = buildOfficialPlayerUrl(s, endpoints.webPlayerUrl, secret);
                return signed ? { ...s, officialPlayerUrl: signed } : s;
              });

              if (bestSources.length > 0) {
                this.repairedStreamsByChannel.set(ch.id, bestSources);
                for (const s of bestSources.slice(0, 2)) {
                  if (s.url) originsToPrewarm.push(s.url);
                }
              }

              const recommendedEngine = selectFastestCompatibleEngine(bestSources);
              engineAssignments[ch.id] = recommendedEngine;

              const healthyServers = bestSources.filter(
                (s) => s.probeHealthy === true || s.status === 'verified' || s.status === 'embed'
              ).length;
              const fastest = bestSources[0];
              const fastestLatencyMs =
                typeof fastest?.latencyMs === 'number' && fastest.latencyMs > 0
                  ? Math.round(fastest.latencyMs)
                  : 0;
              if (fastestLatencyMs > 0) fastestLatencies.push(fastestLatencyMs);

              const status: BeinRepairChannelReport['status'] =
                healthyServers > 0 ? 'ready' : bestSources.length > 0 ? 'fallback' : 'empty';
              if (status === 'ready') readyChannels += 1;
              else if (status === 'fallback') fallbackChannels += 1;

              reports.push({
                channelId: ch.id,
                name: ch.name,
                totalServers: bestSources.length,
                healthyServers,
                repairedCount: preRepair.repairedCount + finalRepair.repairedCount,
                fastestLatencyMs,
                recommendedEngine,
                fastestFormat: fastest?.format || 'none',
                status,
              });
            } catch {
              reports.push({
                channelId: ch.id,
                name: ch.name,
                totalServers: 0,
                healthyServers: 0,
                repairedCount: 0,
                fastestLatencyMs: 0,
                recommendedEngine: 'hlsjs',
                fastestFormat: 'none',
                status: 'empty',
              });
            }
          })
        );
      }

      if (originsToPrewarm.length > 0) {
        void upstreamConnectionManager.prewarmStreamOrigins(originsToPrewarm, 6);
      }

      if (Object.keys(engineAssignments).length > 0) {
        adminStore.applyBulkPreferredEngines(engineAssignments);
      }

      const avgFastestLatencyMs =
        fastestLatencies.length > 0
          ? Math.round(fastestLatencies.reduce((a, b) => a + b, 0) / fastestLatencies.length)
          : 0;

      this.summary = {
        running: false,
        lastRunAt: new Date().toISOString(),
        totalChannels: channels.length,
        readyChannels,
        fallbackChannels,
        repairedServersTotal,
        avgFastestLatencyMs,
        durationMs: Date.now() - startedMs,
        channels: reports.sort((a, b) => {
          if (a.status !== b.status) {
            return a.status === 'ready' ? -1 : b.status === 'ready' ? 1 : 0;
          }
          return a.name.localeCompare(b.name, 'ar');
        }),
        lastError: null,
      };
      this.saveStatus();
    } catch (err) {
      this.summary.running = false;
      this.summary.lastError = err instanceof Error ? err.message : 'تعذر فحص وإصلاح قنوات beIN Sports';
      this.summary.durationMs = Date.now() - startedMs;
    } finally {
      this.summary.running = false;
    }

    return this.getSummary();
  }

  startScheduler(): void {
    if (this.timer) {
      clearInterval(this.timer);
    }
    setTimeout(() => {
      void this.runRepair(false);
    }, 2000);

    this.timer = setInterval(() => {
      void this.runRepair(false);
    }, REPAIR_INTERVAL_MS);
  }
}

export const beinRepairEngine = new BeinSportsRepairEngine();
