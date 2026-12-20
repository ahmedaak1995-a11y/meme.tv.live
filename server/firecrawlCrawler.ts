import fs from 'node:fs';
import path from 'node:path';
import type { CrawlerSnapshot } from '../src/types/config.ts';
import type { BroadcastChannel, StreamSource } from '../src/types/broadcast.ts';
import { adminStore } from './adminStore.ts';
import { dramaLiveService, extractAllEmbedStreamCandidates } from './dramaliveService.ts';
import { fastStreamScanner } from './fastStreamScanner.ts';

const DATA_DIR = path.resolve(process.cwd(), 'server', 'data');
const SNAPSHOT_FILE = path.resolve(DATA_DIR, 'crawler-snapshot.json');

const PRIORITY_CRAWL_TOPICS = [
  'bein_sport',
  'bein_entir',
  'arabic_sport',
  'hot_now',
];

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export async function firecrawlScrapeEmbedUrls(targetUrl: string): Promise<string[]> {
  const apiKey = (process.env.FIRECRAWL_API_KEY || '').trim();
  if (!apiKey || !adminStore.getPublicConfig().useFirecrawlIfAvailable) {
    return [];
  }
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9000);
    try {
      const res = await fetch('https://api.firecrawl.dev/v1/scrape', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          url: targetUrl,
          formats: ['html', 'rawHtml'],
          onlyMainContent: false,
          waitFor: 1500,
        }),
        signal: controller.signal,
      });
      if (!res.ok) return [];
      const data = (await res.json()) as {
        data?: { html?: string; rawHtml?: string };
      };
      const combined = `${data.data?.rawHtml || ''}\n${data.data?.html || ''}`;
      if (!combined.trim()) return [];
      const candidates = extractAllEmbedStreamCandidates(combined);
      if (candidates.length > 0) {
        silentCrawler.recordFirecrawlHit();
      }
      return candidates;
    } finally {
      clearTimeout(timeout);
    }
  } catch {
    return [];
  }
}

interface PersistedCrawlerFile {
  snapshot: CrawlerSnapshot;
  streamsByChannel: Record<string, StreamSource[]>;
}

class SilentFirecrawlCrawler {
  private snapshot: CrawlerSnapshot = {
    running: false,
    phase: 'idle',
    fgCode: '232425',
    startedAt: null,
    finishedAt: null,
    lastSuccessAt: null,
    tvTopicsCount: 0,
    radioTopicsCount: 0,
    channelsIndexed: 0,
    channelsWithServers: 0,
    totalServersResolved: 0,
    verifiedServersCount: 0,
    firecrawlHits: 0,
    errorsCount: 0,
    lastError: null,
    recentLogs: [],
    firecrawlConfigured: Boolean((process.env.FIRECRAWL_API_KEY || '').trim()),
  };

  private streamsIndex = new Map<string, StreamSource[]>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private activeIntervalSec = 20;
  private topicCursor = 0;

  constructor() {
    this.loadSnapshot();
  }

  private addLog(message: string): void {
    const ts = new Date().toISOString();
    this.snapshot.recentLogs = [
      { ts, message },
      ...this.snapshot.recentLogs.slice(0, 19),
    ];
  }

  private loadSnapshot(): void {
    ensureDataDir();
    try {
      if (fs.existsSync(SNAPSHOT_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(SNAPSHOT_FILE, 'utf8')) as Partial<PersistedCrawlerFile>;
        if (parsed.snapshot) {
          this.snapshot = {
            ...this.snapshot,
            ...parsed.snapshot,
            running: false,
            firecrawlConfigured: Boolean((process.env.FIRECRAWL_API_KEY || '').trim()),
          };
        }
        if (parsed.streamsByChannel) {
          for (const [k, v] of Object.entries(parsed.streamsByChannel)) {
            if (Array.isArray(v) && v.length > 0) {
              this.streamsIndex.set(k, v);
            }
          }
        }
      }
    } catch {
      // ignore corrupted snapshot
    }
  }

  private saveSnapshot(): void {
    try {
      ensureDataDir();
      const target = path.resolve(SNAPSHOT_FILE);
      if (!target.startsWith(DATA_DIR + path.sep)) return;
      const obj: Record<string, StreamSource[]> = {};
      for (const [k, v] of this.streamsIndex.entries()) {
        obj[k] = v;
      }
      const payload: PersistedCrawlerFile = {
        snapshot: this.snapshot,
        streamsByChannel: obj,
      };
      const tmp = `${target}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(payload), 'utf8');
      fs.renameSync(tmp, target);
    } catch {
      // ignore disk write issues
    }
  }

  getSnapshot(): CrawlerSnapshot {
    return {
      ...this.snapshot,
      firecrawlConfigured: Boolean((process.env.FIRECRAWL_API_KEY || '').trim()),
      recentLogs: [...this.snapshot.recentLogs],
    };
  }

  getIndexedStreams(channelId: string): StreamSource[] | undefined {
    return this.streamsIndex.get(channelId);
  }

  getAllIndexedStreams(): Array<[string, StreamSource[]]> {
    return Array.from(this.streamsIndex.entries());
  }

  recordFirecrawlHit(): void {
    this.snapshot.firecrawlHits += 1;
  }

  async runFullCrawl(force = false): Promise<CrawlerSnapshot> {
    if (this.snapshot.running) {
      return this.getSnapshot();
    }

    const cfg = adminStore.getPublicConfig();
    const fgCode = adminStore.getEffectiveFgCode();
    this.snapshot.running = true;
    this.snapshot.fgCode = fgCode;
    this.snapshot.phase = 'settings';
    this.snapshot.startedAt = new Date().toISOString();
    this.snapshot.lastError = null;
    this.snapshot.errorsCount = 0;
    this.addLog(`بدء الزحف الصامت للمصدر بكود ${fgCode}`);

    try {
      // 1. Refresh upstream endpoints & silently bypass terms / activate fgCode
      await dramaLiveService.ensureSettings(force);
      await dramaLiveService.ensureActivated(fgCode);

      // 2. Crawl all TV & Radio topics
      this.snapshot.phase = 'topics';
      const [tvTopics, radioTopics] = await Promise.all([
        dramaLiveService.getTopics('tv', fgCode, 'ar', force),
        dramaLiveService.getTopics('radio', fgCode, 'ar', force),
      ]);
      this.snapshot.tvTopicsCount = tvTopics.length;
      this.snapshot.radioTopicsCount = radioTopics.length;
      this.addLog(`تم تحديث ${tvTopics.length} باقة تلفزيون و${radioTopics.length} باقة إذاعة`);

      // 3. Crawl priority topics + rotating slice of ALL remaining topics so full catalog stays fresh
      this.snapshot.phase = 'channels';
      const prioritySet = new Set(
        [...PRIORITY_CRAWL_TOPICS, cfg.defaultTopicId, ...cfg.pinnedTopicIds].filter(Boolean)
      );
      const remainingTvTopics = tvTopics
        .map((t) => t.id)
        .filter((id) => id && !prioritySet.has(id));
      const rotatingTopics: string[] = [];
      for (let i = 0; i < Math.min(4, remainingTvTopics.length); i++) {
        rotatingTopics.push(remainingTvTopics[(this.topicCursor + i) % remainingTvTopics.length]);
      }
      this.topicCursor = (this.topicCursor + 4) % Math.max(1, remainingTvTopics.length);

      const targetTopics = Array.from(new Set([...prioritySet, ...rotatingTopics]));

      const channelMap = new Map<string, BroadcastChannel>();
      await Promise.all(
        targetTopics.map(async (topicId) => {
          try {
            const list = await dramaLiveService.getChannelsByTopic(topicId, 'tv', fgCode, 'ar', force);
            for (const ch of list) {
              if (ch.id && !channelMap.has(ch.id)) {
                channelMap.set(ch.id, ch);
              }
            }
          } catch {
            this.snapshot.errorsCount += 1;
          }
        })
      );
      this.snapshot.channelsIndexed = Math.max(this.snapshot.channelsIndexed, channelMap.size);
      this.addLog(`تم تحديث ${targetTopics.length} باقة وفهرسة ${channelMap.size} قناة مباشرة`);

      // 4. Silently resolve ALL servers per priority channel + rotating batch of remaining channels
      this.snapshot.phase = 'servers';
      const allChannels = Array.from(channelMap.values());
      const priorityChannels = allChannels.filter(
        (ch) =>
          ch.topicId === 'bein_sport' ||
          ch.id.includes('beinsport') ||
          cfg.featuredChannelIds.includes(ch.id)
      );
      const priorityIds = new Set(priorityChannels.map((c) => c.id));
      const secondaryChannels = allChannels.filter((ch) => !priorityIds.has(ch.id));
      const crawlList = [...priorityChannels, ...secondaryChannels].slice(0, force ? 48 : 24);

      let resolvedChannels = 0;
      let totalServers = 0;
      let verifiedServers = 0;

      const batchSize = 8;
      const fastScanEnabled = cfg.fastScanEnabled ?? true;
      for (let i = 0; i < crawlList.length; i += batchSize) {
        const batch = crawlList.slice(i, i + batchSize);
        await Promise.all(
          batch.map(async (ch) => {
            try {
              const res = await dramaLiveService.getChannelStreams(ch.id, ch.type, fgCode, 'ar', force);
              if (res.sources.length > 0) {
                const ranked = fastScanEnabled
                  ? await fastStreamScanner.probeAndCache(ch.id, res.sources, 820)
                  : res.sources;
                this.streamsIndex.set(ch.id, ranked);
                resolvedChannels += 1;
                totalServers += ranked.length;
                verifiedServers += ranked.filter((s) => s.status === 'verified' || s.probeHealthy).length;
              }
            } catch {
              this.snapshot.errorsCount += 1;
            }
          })
        );
      }

      // Accumulate global totals across indexed snapshot so stats stay accurate
      let totalIndexedServers = 0;
      let totalIndexedVerified = 0;
      for (const list of this.streamsIndex.values()) {
        totalIndexedServers += list.length;
        totalIndexedVerified += list.filter((s) => s.status === 'verified' || s.probeHealthy).length;
      }

      this.snapshot.channelsWithServers = Math.max(resolvedChannels, this.streamsIndex.size);
      this.snapshot.totalServersResolved = Math.max(totalServers, totalIndexedServers);
      this.snapshot.verifiedServersCount = Math.max(verifiedServers, totalIndexedVerified);
      this.snapshot.phase = 'done';
      this.snapshot.finishedAt = new Date().toISOString();
      this.snapshot.lastSuccessAt = this.snapshot.finishedAt;
      this.addLog(
        `اكتمل الزحف: ${this.snapshot.channelsWithServers} قناة · ${this.snapshot.totalServersResolved} سيرفر (${this.snapshot.verifiedServersCount} مؤكد)`
      );
      this.saveSnapshot();
    } catch (err) {
      this.snapshot.phase = 'error';
      this.snapshot.finishedAt = new Date().toISOString();
      this.snapshot.errorsCount += 1;
      this.snapshot.lastError = err instanceof Error ? err.message : 'تعذر إكمال الزحف';
      this.addLog(`خطأ أثناء الزحف: ${this.snapshot.lastError}`);
    } finally {
      this.snapshot.running = false;
    }

    return this.getSnapshot();
  }

  startScheduler(): void {
    const intervalSec = Math.max(20, Math.min(600, adminStore.getPublicConfig().syncIntervalSeconds || 20));
    this.activeIntervalSec = intervalSec;
    if (this.timer) {
      clearInterval(this.timer);
    }
    // Kick off first silent crawl quickly
    void this.runFullCrawl(false);

    this.timer = setInterval(() => {
      const latestSec = Math.max(20, Math.min(600, adminStore.getPublicConfig().syncIntervalSeconds || 20));
      if (latestSec !== this.activeIntervalSec) {
        this.startScheduler();
        return;
      }
      void this.runFullCrawl(true);
    }, intervalSec * 1000);
  }
}

export const silentCrawler = new SilentFirecrawlCrawler();
