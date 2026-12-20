import fs from 'node:fs';
import path from 'node:path';
import type { BroadcastChannel, StreamSource } from '../src/types/broadcast.ts';
import { adminStore } from './adminStore.ts';
import { beinRepairEngine } from './beinRepairEngine.ts';
import { dramaLiveService } from './dramaliveService.ts';
import { guaranteeBatchFastPlay } from './fastPlayGuarantor.ts';
import { fastStreamScanner } from './fastStreamScanner.ts';
import { silentCrawler } from './firecrawlCrawler.ts';
import { clearOfficialPlayerCache, pruneOfficialPlayerCache } from './officialPlayerFetcher.ts';
import { optimizeChannelsBestPlayers } from './playerOptimizer.ts';
import { upstreamConnectionManager } from './upstreamConnectionManager.ts';

const DATA_DIR = path.resolve(process.cwd(), 'server', 'data');
const STATUS_FILE = path.resolve(DATA_DIR, 'automation-status.json');

export const AUTOMATION_INTERVALS_MS = {
  bestPlayerMs: 15_000, // <= 20s automatic best-player optimization
  fastServerRefreshMs: 18_000, // continuous fast-server fetching & latency ranking
  fastPlayGuaranteeMs: 20_000, // permanent automatic fast-play guarantee for all channels
  cacheCleanupMs: 60_000, // automatic smart cache pruning (zero interruption)
} as const;

export interface AutomationStatusSnapshot {
  active: boolean;
  intervalsSec: {
    bestPlayer: number;
    fastServers: number;
    fastPlayGuarantee: number;
    cacheCleanup: number;
    beinAccelerator: number;
  };
  bestPlayer: {
    running: boolean;
    cycles: number;
    lastRunAt: string | null;
    totalEvaluated: number;
    updatedCount: number;
  };
  fastServers: {
    running: boolean;
    cycles: number;
    lastRunAt: string | null;
    channelsRefreshed: number;
    healthyServers: number;
    avgLatencyMs: number;
  };
  fastPlayGuarantee: {
    running: boolean;
    cycles: number;
    lastRunAt: string | null;
    totalChannels: number;
    guaranteedCount: number;
    avgFirstLatencyMs: number;
  };
  cacheCleanup: {
    cycles: number;
    lastRunAt: string | null;
    lastPrunedEntries: number;
    totalPrunedEntries: number;
  };
  lastError: string | null;
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

/**
 * Always-on silent automation orchestrator keeping:
 * 1) Best player assigned for every channel (every 15s)
 * 2) Fastest servers fetched & latency-ranked from the main source (every 18s)
 * 3) Fast-play guarantee active permanently for all indexed channels (every 20s)
 * 4) Smart cache cleanup running automatically every 60s without dropping live playback
 */
class AutoStreamOrchestrator {
  private timers: ReturnType<typeof setInterval>[] = [];
  private bootTimers: ReturnType<typeof setTimeout>[] = [];
  private status: AutomationStatusSnapshot = {
    active: false,
    intervalsSec: {
      bestPlayer: AUTOMATION_INTERVALS_MS.bestPlayerMs / 1000,
      fastServers: AUTOMATION_INTERVALS_MS.fastServerRefreshMs / 1000,
      fastPlayGuarantee: AUTOMATION_INTERVALS_MS.fastPlayGuaranteeMs / 1000,
      cacheCleanup: AUTOMATION_INTERVALS_MS.cacheCleanupMs / 1000,
      beinAccelerator: 15,
    },
    bestPlayer: {
      running: false,
      cycles: 0,
      lastRunAt: null,
      totalEvaluated: 0,
      updatedCount: 0,
    },
    fastServers: {
      running: false,
      cycles: 0,
      lastRunAt: null,
      channelsRefreshed: 0,
      healthyServers: 0,
      avgLatencyMs: 0,
    },
    fastPlayGuarantee: {
      running: false,
      cycles: 0,
      lastRunAt: null,
      totalChannels: 0,
      guaranteedCount: 0,
      avgFirstLatencyMs: 0,
    },
    cacheCleanup: {
      cycles: 0,
      lastRunAt: null,
      lastPrunedEntries: 0,
      totalPrunedEntries: 0,
    },
    lastError: null,
  };

  constructor() {
    this.loadStatus();
  }

  private loadStatus(): void {
    try {
      if (fs.existsSync(STATUS_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(STATUS_FILE, 'utf8')) as Partial<AutomationStatusSnapshot>;
        this.status = {
          ...this.status,
          ...parsed,
          active: false,
          bestPlayer: { ...this.status.bestPlayer, ...(parsed.bestPlayer || {}), running: false },
          fastServers: { ...this.status.fastServers, ...(parsed.fastServers || {}), running: false },
          fastPlayGuarantee: {
            ...this.status.fastPlayGuarantee,
            ...(parsed.fastPlayGuarantee || {}),
            running: false,
          },
          cacheCleanup: { ...this.status.cacheCleanup, ...(parsed.cacheCleanup || {}) },
        };
      }
    } catch {
      // ignore corrupted file
    }
  }

  private saveStatus(): void {
    try {
      ensureDataDir();
      fs.writeFileSync(STATUS_FILE, JSON.stringify(this.status, null, 2), 'utf8');
    } catch {
      // ignore write error
    }
  }

  getStatus(): AutomationStatusSnapshot {
    return {
      ...this.status,
      bestPlayer: { ...this.status.bestPlayer },
      fastServers: { ...this.status.fastServers },
      fastPlayGuarantee: { ...this.status.fastPlayGuarantee },
      cacheCleanup: { ...this.status.cacheCleanup },
      intervalsSec: { ...this.status.intervalsSec },
    };
  }

  private getTrackedChannelsWithSources(): Array<{
    channelId: string;
    name: string;
    type: 'tv' | 'radio';
    sources: StreamSource[];
  }> {
    const map = new Map<
      string,
      { channelId: string; name: string; type: 'tv' | 'radio'; sources: StreamSource[] }
    >();

    const indexed = silentCrawler.getAllIndexedStreams();
    for (const [channelId, sources] of indexed) {
      if (sources && sources.length > 0) {
        const warm = fastStreamScanner.getCached(channelId);
        map.set(channelId, {
          channelId,
          name: channelId,
          type: channelId.includes('radio') ? 'radio' : 'tv',
          sources: warm?.sources && warm.sources.length > 0 ? warm.sources : sources,
        });
      }
    }

    // Always include repaired beIN Sports channels with priority
    const beinSummary = beinRepairEngine.getSummary();
    for (const report of beinSummary.channels) {
      const repaired = beinRepairEngine.getRepairedStreams(report.channelId);
      if (repaired && repaired.length > 0) {
        map.set(report.channelId, {
          channelId: report.channelId,
          name: report.name,
          type: 'tv',
          sources: repaired,
        });
      }
    }

    return Array.from(map.values());
  }

  /**
   * Task A: Automatically optimize & assign the best working player engine per channel (every 15s)
   */
  async runBestPlayerPass(): Promise<void> {
    if (this.status.bestPlayer.running) return;
    this.status.bestPlayer.running = true;
    try {
      const entries = this.getTrackedChannelsWithSources();
      if (entries.length === 0) return;

      const overrides = adminStore.getAdminConfig().channelOverrides || {};
      const { assignments, summary } = optimizeChannelsBestPlayers(
        entries.map((e) => ({ channelId: e.channelId, type: e.type, sources: e.sources })),
        overrides
      );

      if (Object.keys(assignments).length > 0) {
        adminStore.applyBulkPreferredEngines(assignments);
      }

      this.status.bestPlayer = {
        running: false,
        cycles: this.status.bestPlayer.cycles + 1,
        lastRunAt: summary.ranAt,
        totalEvaluated: summary.totalEvaluated,
        updatedCount: summary.updatedCount,
      };
      this.status.lastError = null;
      this.saveStatus();
    } catch (err) {
      this.status.lastError = err instanceof Error ? err.message : 'تعذر ضبط أفضل مشغل تلقائياً';
    } finally {
      this.status.bestPlayer.running = false;
    }
  }

  /**
   * Task B: Continuously refresh fastest servers from the main source & rank by latency (every 18s)
   */
  async runFastServerRefreshPass(): Promise<void> {
    if (this.status.fastServers.running) return;
    this.status.fastServers.running = true;
    try {
      const fgCode = adminStore.getPublicConfig().fgCode || '232425';
      const tracked = this.getTrackedChannelsWithSources();
      let targetChannels: BroadcastChannel[] = [];

      // Rotate across bein_sport + top cached bouquets to keep servers fresh without rate-limiting
      try {
        const bein = await dramaLiveService.getChannelsByTopic('bein_sport', 'tv', fgCode, 'ar', false);
        targetChannels = bein.slice(0, 12);
      } catch {
        // Fallback to already tracked channels
      }

      const items =
        targetChannels.length > 0
          ? targetChannels.map((channel) => ({
              channel,
              fetchSources: async () => {
                const warm = fastStreamScanner.getCached(channel.id);
                if (warm && warm.isFresh && warm.sources.length > 0) {
                  return warm.sources;
                }
                const payload = await dramaLiveService.getChannelStreams(channel.id, 'tv', fgCode, 'ar', false);
                return payload.sources;
              },
            }))
          : tracked.slice(0, 12).map((t) => ({
              channel: {
                id: t.channelId,
                name: t.name,
                topicId: 'bein_sport',
                type: t.type,
                logoUrl: '',
                rawUrl: '',
                agent: '',
                backupRaw: '',
                sources: t.sources,
              },
              fetchSources: async () => t.sources,
            }));

      if (items.length === 0) return;

      const stats = await fastStreamScanner.scanChannelBatch(items, 6, 750);
      const warmUrls = items
        .flatMap((it) => fastStreamScanner.getCached(it.channel.id)?.sources.slice(0, 1) || [])
        .map((s) => s.url)
        .filter(Boolean);
      if (warmUrls.length > 0) {
        void upstreamConnectionManager.prewarmStreamOrigins(warmUrls, 6);
      }
      this.status.fastServers = {
        running: false,
        cycles: this.status.fastServers.cycles + 1,
        lastRunAt: new Date().toISOString(),
        channelsRefreshed: stats.scannedChannels,
        healthyServers: stats.healthySources,
        avgLatencyMs: stats.avgLatencyMs,
      };
      this.status.lastError = null;
      this.saveStatus();
    } catch (err) {
      this.status.lastError = err instanceof Error ? err.message : 'تعذر تحديث السيرفرات السريعة';
    } finally {
      this.status.fastServers.running = false;
    }
  }

  /**
   * Task C: Permanently guarantee instant first-click playback for ALL indexed channels (every 20s)
   */
  async runFastPlayGuaranteePass(): Promise<void> {
    if (this.status.fastPlayGuarantee.running) return;
    this.status.fastPlayGuarantee.running = true;
    try {
      const tracked = this.getTrackedChannelsWithSources();
      if (tracked.length === 0) return;

      // Rotate slice cleanly while always covering up to 36 channels per pass
      const offset = (this.status.fastPlayGuarantee.cycles * 24) % Math.max(1, tracked.length);
      const batch = [...tracked.slice(offset, offset + 24), ...tracked.slice(0, Math.max(0, 24 - (tracked.length - offset)))];

      const { assignments, summary } = await guaranteeBatchFastPlay(
        batch.map((ch) => ({
          channelId: ch.channelId,
          name: ch.name,
          type: ch.type,
          sources: ch.sources,
        })),
        { concurrency: 6, timeoutMs: 650 }
      );

      if (Object.keys(assignments).length > 0) {
        adminStore.applyBulkPreferredEngines(assignments);
      }

      this.status.fastPlayGuarantee = {
        running: false,
        cycles: this.status.fastPlayGuarantee.cycles + 1,
        lastRunAt: summary.ranAt,
        totalChannels: tracked.length,
        guaranteedCount: summary.guaranteedCount,
        avgFirstLatencyMs: summary.avgFirstLatencyMs,
      };
      this.status.lastError = null;
      this.saveStatus();
    } catch (err) {
      this.status.lastError = err instanceof Error ? err.message : 'تعذر تأمين التشغيل الفوري';
    } finally {
      this.status.fastPlayGuarantee.running = false;
    }
  }

  /**
   * Task D: Smart automatic cache cleanup (evicts stale/expired entries without disturbing active streams)
   */
  runAutoCacheCleanup(fullClear = false): { prunedEntries: number } {
    let prunedEntries = 0;
    if (fullClear) {
      dramaLiveService.clearCaches();
      fastStreamScanner.clear();
      clearOfficialPlayerCache();
      upstreamConnectionManager.clearDnsCache();
      prunedEntries = 1;
    } else {
      prunedEntries += dramaLiveService.pruneExpiredCaches();
      prunedEntries += fastStreamScanner.pruneStaleEntries();
      prunedEntries += pruneOfficialPlayerCache();
      prunedEntries += upstreamConnectionManager.pruneCaches();
    }

    this.status.cacheCleanup = {
      cycles: this.status.cacheCleanup.cycles + 1,
      lastRunAt: new Date().toISOString(),
      lastPrunedEntries: prunedEntries,
      totalPrunedEntries: this.status.cacheCleanup.totalPrunedEntries + prunedEntries,
    };
    this.saveStatus();
    return { prunedEntries };
  }

  async runFullCycle(forceBein = true): Promise<AutomationStatusSnapshot> {
    this.runAutoCacheCleanup(false);
    await Promise.allSettled([
      beinRepairEngine.runRepair(forceBein),
      this.runFastServerRefreshPass(),
      this.runBestPlayerPass(),
      this.runFastPlayGuaranteePass(),
    ]);
    return this.getStatus();
  }

  startAll(): void {
    this.stopAll();
    this.status.active = true;

    // Stagger initial startup passes so server opens instantaneously
    this.bootTimers.push(setTimeout(() => void this.runBestPlayerPass(), 3500));
    this.bootTimers.push(setTimeout(() => void this.runFastServerRefreshPass(), 5000));
    this.bootTimers.push(setTimeout(() => void this.runFastPlayGuaranteePass(), 7500));

    this.timers.push(
      setInterval(() => void this.runBestPlayerPass(), AUTOMATION_INTERVALS_MS.bestPlayerMs),
      setInterval(() => void this.runFastServerRefreshPass(), AUTOMATION_INTERVALS_MS.fastServerRefreshMs),
      setInterval(() => void this.runFastPlayGuaranteePass(), AUTOMATION_INTERVALS_MS.fastPlayGuaranteeMs),
      setInterval(() => this.runAutoCacheCleanup(false), AUTOMATION_INTERVALS_MS.cacheCleanupMs)
    );
  }

  stopAll(): void {
    for (const t of this.bootTimers) clearTimeout(t);
    for (const t of this.timers) clearInterval(t);
    this.bootTimers = [];
    this.timers = [];
    this.status.active = false;
  }
}

export const autoStreamOrchestrator = new AutoStreamOrchestrator();
