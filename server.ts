import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { dramaLiveService, setEmbedFallbackScraper } from './server/dramaliveService.ts';
import { adminStore } from './server/adminStore.ts';
import { firecrawlScrapeEmbedUrls, silentCrawler } from './server/firecrawlCrawler.ts';
import { fastStreamScanner } from './server/fastStreamScanner.ts';
import {
  guaranteeBatchFastPlay,
  type GuaranteeBatchSummary,
} from './server/fastPlayGuarantor.ts';
import { beinRepairEngine } from './server/beinRepairEngine.ts';
import { autoStreamOrchestrator } from './server/autoStreamOrchestrator.ts';
import {
  clearOfficialPlayerCache,
  pickFastestFirstPlayIndex,
  pickOfficialPlayerUrl,
  resolveOfficialPlayerBundle,
} from './server/officialPlayerFetcher.ts';
import { optimizeChannelsBestPlayers } from './server/playerOptimizer.ts';
import { handleLogoProxy, handleStreamProxy } from './server/proxy.ts';
import { upstreamConnectionManager } from './server/upstreamConnectionManager.ts';
import type { BroadcastKind } from './src/types/broadcast.ts';
import type {
  ChannelOverrideEntry,
  CustomChannelEntry,
  ExtraServerEntry,
  PublicSiteConfig,
} from './src/types/config.ts';

const PORT = 3000;
const isProduction = process.env.NODE_ENV === 'production';

// Register optional Firecrawl embed scraper fallback without circular imports
setEmbedFallbackScraper(firecrawlScrapeEmbedUrls);

function parseKind(value: unknown): BroadcastKind {
  return value === 'radio' ? 'radio' : 'tv';
}

function parseLang(value: unknown): 'ar' | 'en' {
  return value === 'en' ? 'en' : 'ar';
}

function parseFgCode(value: unknown): string {
  const effectiveDefault = adminStore.getEffectiveFgCode();
  if (typeof value !== 'string') return effectiveDefault;
  const cleaned = value.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  return cleaned || effectiveDefault;
}

function extractBearerToken(req: Request): string | undefined {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    const token = auth.slice(7).trim();
    return token || undefined;
  }
  return undefined;
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  const check = adminStore.verifySessionToken(token);
  if (!check.valid) {
    res.status(401).json({ error: 'يلزم تسجيل الدخول إلى لوحة الإدارة' });
    return;
  }
  res.locals.adminUser = check.username;
  next();
}

const EXCLUDED_TOPIC_IDS = new Set(['live_matches']);

function requireAndroidApiKey(req: Request, res: Response, next: NextFunction): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-API-Key, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  const headerKey = req.header('x-api-key');
  const queryKey = typeof req.query.apiKey === 'string' ? req.query.apiKey : undefined;
  const candidate = (headerKey || queryKey || '').trim();
  if (!adminStore.verifyXApiKey(candidate)) {
    res.status(401).json({
      ok: false,
      error: 'مفتاح X-API-Key غير صالح أو مفقود',
    });
    return;
  }
  next();
}

async function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);
  app.use(express.json({ limit: '512kb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      fgCode: adminStore.getEffectiveFgCode(),
      termsBypassed: adminStore.getPublicConfig().autoAcceptTerms,
    });
  });

  app.get('/api/config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ config: adminStore.getPublicConfig() });
  });

  app.get('/api/status', async (req, res) => {
    try {
      const fgCode = parseFgCode(req.query.fgCode);
      const status = await dramaLiveService.getStatus(fgCode);
      res.json({
        ...status,
        syncIntervalSeconds: adminStore.getPublicConfig().syncIntervalSeconds,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'تعذر الاتصال بخدمة التحديث المباشر',
      });
    }
  });

  app.post('/api/sync', async (req, res) => {
    try {
      const body = (req.body || {}) as { fgCode?: string; force?: boolean; lang?: string };
      const fgCode = parseFgCode(body.fgCode);
      const lang = parseLang(body.lang);
      const force = Boolean(body.force);

      if (force) {
        dramaLiveService.clearCaches();
      }
      await dramaLiveService.ensureSettings(force);
      await dramaLiveService.ensureActivated(fgCode);
      const [rawTvTopics, radioTopics, status] = await Promise.all([
        dramaLiveService.getTopics('tv', fgCode, lang, force),
        dramaLiveService.getTopics('radio', fgCode, lang, force),
        dramaLiveService.getStatus(fgCode),
      ]);
      const tvTopics = rawTvTopics.filter((t) => !EXCLUDED_TOPIC_IDS.has(t.id));

      res.json({ status, tvTopics, radioTopics });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'فشل مزامنة القنوات المباشرة',
      });
    }
  });

  app.get('/api/topics', async (req, res) => {
    try {
      const type = parseKind(req.query.type);
      const fgCode = parseFgCode(req.query.fgCode);
      const lang = parseLang(req.query.lang);
      const refresh = req.query.refresh === '1';

      const rawTopics = await dramaLiveService.getTopics(type, fgCode, lang, refresh);
      const topics = rawTopics.filter((t) => !EXCLUDED_TOPIC_IDS.has(t.id));
      res.json({ topics, fgCode, type, updatedAt: new Date().toISOString() });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'تعذر جلب باقات القنوات',
      });
    }
  });

  app.get('/api/channels', async (req, res) => {
    try {
      const defaultTopic = adminStore.getPublicConfig().defaultTopicId || 'bein_sport';
      const topic = typeof req.query.topic === 'string' ? req.query.topic.trim() : defaultTopic;
      if (!topic || topic.length > 100) {
        res.status(400).json({ error: 'معرف الباقة غير صالح' });
        return;
      }
      const type = parseKind(req.query.type);
      const fgCode = parseFgCode(req.query.fgCode);
      const lang = parseLang(req.query.lang);
      const refresh = req.query.refresh === '1';

      const customForTopic = adminStore.getCustomChannelsForTopic(topic, type);
      let upstream: typeof customForTopic = [];
      try {
        upstream = await dramaLiveService.getChannelsByTopic(topic, type, fgCode, lang, refresh);
      } catch (err) {
        if (customForTopic.length === 0) throw err;
      }

      const channels = adminStore.applyOverridesToChannels([...customForTopic, ...upstream]);
      res.json({ channels, topic, type, updatedAt: new Date().toISOString() });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'تعذر جلب القنوات المباشرة',
      });
    }
  });

  app.get('/api/search', async (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      if (!q) {
        res.json({ channels: [] });
        return;
      }
      if (q.length > 80) {
        res.status(400).json({ error: 'عبارة البحث طويلة جداً' });
        return;
      }
      const fgCode = parseFgCode(req.query.fgCode);
      const lang = parseLang(req.query.lang);
      const lower = q.toLowerCase();
      const customMatches = adminStore
        .getPublicConfig()
        .customChannels.filter((c) => c.name.toLowerCase().includes(lower))
        .flatMap((c) => {
          const mapped = adminStore.getCustomChannelById(c.id);
          return mapped ? [mapped] : [];
        });
      const upstream = await dramaLiveService.searchChannels(q, fgCode, lang);
      res.json({
        channels: adminStore.applyOverridesToChannels([...customMatches, ...upstream]),
        query: q,
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'فشل البحث في القنوات',
      });
    }
  });

  app.get('/api/channel/:id/streams', async (req, res) => {
    try {
      const channelId = String(req.params.id || '').trim();
      if (!channelId || channelId.length > 120) {
        res.status(400).json({ error: 'معرف القناة غير صالح' });
        return;
      }
      const customChannel = adminStore.getCustomChannelById(channelId);
      if (customChannel) {
        const extra = adminStore.getExtraServersForChannel(channelId);
        const sources = [...customChannel.sources, ...extra].map((s, idx) => ({
          ...s,
          label: `سيرفر ${idx + 1} · ${s.label}`,
        }));
        res.json({
          channel: { ...customChannel, sources },
          sources,
          updatedAt: new Date().toISOString(),
        });
        return;
      }

      const type = parseKind(req.query.type);
      const fgCode = parseFgCode(req.query.fgCode);
      const lang = parseLang(req.query.lang);
      const refresh = req.query.refresh === '1';

      const fastScanEnabled = adminStore.getPublicConfig().fastScanEnabled ?? true;

      if (!refresh) {
        const warm = fastStreamScanner.getCached(channelId);
        const indexed = warm?.sources || silentCrawler.getIndexedStreams(channelId);
        if (indexed && indexed.length > 0) {
          const extra = adminStore.getExtraServersForChannel(channelId);
          const seenUrls = new Set(indexed.map((s) => s.url));
          const merged = [
            ...extra.filter((s) => !seenUrls.has(s.url)),
            ...indexed,
          ];
          res.json({
            sources: merged,
            officialPlayerUrl: pickOfficialPlayerUrl(merged),
            primarySourceIndex: pickFastestFirstPlayIndex(merged),
            preferredEngine: adminStore.getChannelOverride(channelId)?.preferredEngine,
            updatedAt: new Date().toISOString(),
            cached: true,
          });
          // Stale-while-revalidate in the background so the viewer never waits
          if (fastScanEnabled && (!warm || !warm.isFresh)) {
            void fastStreamScanner.probeAndCache(channelId, merged, 820).catch(() => {});
          }
          return;
        }
      }

      const payload = await dramaLiveService.getChannelStreams(channelId, type, fgCode, lang, refresh);
      const rankedSources = fastScanEnabled && payload.sources.length > 1
        ? await fastStreamScanner.probeAndCache(channelId, payload.sources, 820)
        : payload.sources;
      const override = adminStore.getChannelOverride(channelId);
      res.json({
        ...payload,
        sources: rankedSources,
        officialPlayerUrl: pickOfficialPlayerUrl(rankedSources),
        primarySourceIndex: pickFastestFirstPlayIndex(rankedSources),
        ...(payload.channel
          ? { channel: adminStore.applyOverrideToChannel({ ...payload.channel, sources: rankedSources }) }
          : {}),
        ...(override?.preferredEngine ? { preferredEngine: override.preferredEngine } : {}),
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'تعذر جلب سيرفرات القناة',
      });
    }
  });

  app.get('/api/channel/:id/official-player', async (req, res) => {
    try {
      const channelId = String(req.params.id || '').trim();
      if (!channelId || channelId.length > 120) {
        res.status(400).json({ error: 'معرف القناة غير صالح' });
        return;
      }
      const type = parseKind(req.query.type);
      const fgCode = parseFgCode(req.query.fgCode);
      const lang = parseLang(req.query.lang);
      const refresh = req.query.refresh === '1';

      const bundle = await resolveOfficialPlayerBundle(channelId, type, fgCode, lang, refresh);
      res.json(bundle);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'تعذر جلب المشغل الرئيسي من المصدر',
      });
    }
  });

  app.get('/api/bein/status', (_req, res) => {
    res.json({ summary: beinRepairEngine.getSummary() });
  });

  app.get('/api/upstream/players', async (req, res) => {
    try {
      const refresh = req.query.refresh === '1';
      const catalog = await dramaLiveService.getUpstreamPlayersCatalog(refresh);
      res.json({ ok: true, ...catalog });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'تعذر جلب مشغلات المصدر الرئيسي',
      });
    }
  });

  app.get('/api/automation/status', (_req, res) => {
    res.json({
      automation: autoStreamOrchestrator.getStatus(),
      bein: beinRepairEngine.getSummary(),
      connection: upstreamConnectionManager.getTelemetry(),
    });
  });

  // Real Android App REST API v1 — Authenticated via persistent X-API-Key header
  app.options('/api/v1/android/*', (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-API-Key, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.status(204).end();
  });

  app.get('/api/v1/android/bootstrap', requireAndroidApiKey, async (req, res) => {
    try {
      const fgCode = parseFgCode(req.query.fgCode);
      const cfg = adminStore.getPublicConfig();
      const [rawTvTopics, radioTopics, beinChannels] = await Promise.all([
        dramaLiveService.getTopics('tv', fgCode, 'ar', false),
        dramaLiveService.getTopics('radio', fgCode, 'ar', false),
        dramaLiveService.getChannelsByTopic('bein_sport', 'tv', fgCode, 'ar', false),
      ]);
      const tvTopics = rawTvTopics.filter((t) => !EXCLUDED_TOPIC_IDS.has(t.id));
      res.json({
        ok: true,
        app: {
          siteName: cfg.siteName,
          siteBrandTag: cfg.siteBrandTag,
          copyrightText: cfg.copyrightText,
          logoUrl: cfg.logoUrl,
          defaultEngine: cfg.defaultEngine,
          fgCode,
        },
        tvTopics,
        radioTopics,
        beinChannels: adminStore.applyOverridesToChannels(beinChannels),
        beinRepair: beinRepairEngine.getSummary(),
        serverTime: new Date().toISOString(),
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'تعذر تحميل بيانات التطبيق',
      });
    }
  });

  app.get('/api/v1/android/topics', requireAndroidApiKey, async (req, res) => {
    try {
      const type = parseKind(req.query.type);
      const fgCode = parseFgCode(req.query.fgCode);
      const raw = await dramaLiveService.getTopics(type, fgCode, 'ar', req.query.refresh === '1');
      res.json({
        ok: true,
        topics: raw.filter((t) => !EXCLUDED_TOPIC_IDS.has(t.id)),
      });
    } catch (err) {
      res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'فشل جلب الباقات' });
    }
  });

  app.get('/api/v1/android/channels', requireAndroidApiKey, async (req, res) => {
    try {
      const topic = typeof req.query.topic === 'string' && req.query.topic.trim()
        ? req.query.topic.trim()
        : 'bein_sport';
      const type = parseKind(req.query.type);
      const fgCode = parseFgCode(req.query.fgCode);
      const custom = adminStore.getCustomChannelsForTopic(topic, type);
      const upstream = await dramaLiveService.getChannelsByTopic(topic, type, fgCode, 'ar', req.query.refresh === '1');
      res.json({
        ok: true,
        topic,
        channels: adminStore.applyOverridesToChannels([...custom, ...upstream]),
      });
    } catch (err) {
      res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'فشل جلب القنوات' });
    }
  });

  app.get('/api/v1/android/bein', requireAndroidApiKey, async (req, res) => {
    try {
      const fgCode = parseFgCode(req.query.fgCode);
      const channels = await dramaLiveService.getChannelsByTopic('bein_sport', 'tv', fgCode, 'ar', req.query.refresh === '1');
      const enriched = adminStore.applyOverridesToChannels(channels).map((ch) => {
        const repaired = beinRepairEngine.getRepairedStreams(ch.id);
        return repaired && repaired.length > 0
          ? { ...ch, sources: repaired }
          : ch;
      });
      res.json({
        ok: true,
        channels: enriched,
        repairSummary: beinRepairEngine.getSummary(),
      });
    } catch (err) {
      res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'فشل جلب قنوات beIN Sports' });
    }
  });

  app.get('/api/v1/android/channel/:id/streams', requireAndroidApiKey, async (req, res) => {
    try {
      const channelId = String(req.params.id || '').trim();
      const type = parseKind(req.query.type);
      const fgCode = parseFgCode(req.query.fgCode);
      const bundle = await resolveOfficialPlayerBundle(channelId, type, fgCode, 'ar', req.query.refresh === '1');
      res.json({ ok: true, ...bundle });
    } catch (err) {
      res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'فشل جلب سيرفرات القناة' });
    }
  });

  app.get('/api/v1/android/search', requireAndroidApiKey, async (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      if (!q) {
        res.json({ ok: true, channels: [] });
        return;
      }
      if (q.length > 80) {
        res.status(400).json({ ok: false, error: 'عبارة البحث طويلة جداً' });
        return;
      }
      const fgCode = parseFgCode(req.query.fgCode);
      const lower = q.toLowerCase();
      const customMatches = adminStore
        .getPublicConfig()
        .customChannels.filter((c) => c.name.toLowerCase().includes(lower))
        .flatMap((c) => {
          const mapped = adminStore.getCustomChannelById(c.id);
          return mapped ? [mapped] : [];
        });
      const upstream = await dramaLiveService.searchChannels(q, fgCode, 'ar');
      res.json({
        ok: true,
        query: q,
        channels: adminStore.applyOverridesToChannels([...customMatches, ...upstream]),
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'فشل البحث في القنوات',
      });
    }
  });

  // Silent ultra-fast hover/focus prefetch endpoint (warms latency-ranked server cache)
  app.post('/api/channel/:id/prefetch', (req, res) => {
    const channelId = String(req.params.id || '').trim();
    if (!channelId || channelId.length > 120) {
      res.status(400).json({ ok: false });
      return;
    }
    const cfg = adminStore.getPublicConfig();
    if (!(cfg.prefetchOnHoverEnabled ?? true)) {
      res.json({ ok: true, skipped: true });
      return;
    }
    const warm = fastStreamScanner.getCached(channelId);
    if (warm && warm.isFresh) {
      res.json({ ok: true, warm: true, servers: warm.sources.length });
      return;
    }
    const type = parseKind(req.query.type);
    const fgCode = parseFgCode(req.query.fgCode);
    const lang = parseLang(req.query.lang);
    res.json({ ok: true, queued: true });
    void (async () => {
      try {
        const indexed = silentCrawler.getIndexedStreams(channelId);
        if (indexed && indexed.length > 0) {
          await fastStreamScanner.probeAndCache(channelId, indexed, 820);
          return;
        }
        const payload = await dramaLiveService.getChannelStreams(channelId, type, fgCode, lang, false);
        if (payload.sources.length > 0) {
          await fastStreamScanner.probeAndCache(channelId, payload.sources, 820);
        }
      } catch {
        // silent background prefetch
      }
    })();
  });

  // =========================================================================
  // Admin Dashboard API (/meme) — Server-authenticated, no wildcard CORS
  // =========================================================================
  app.use('/api/admin', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.post('/api/admin/login', (req, res) => {
    const body = (req.body || {}) as { username?: unknown; password?: unknown };
    const username = typeof body.username === 'string' ? body.username : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!username || !password) {
      res.status(400).json({ error: 'أدخل اسم المستخدم وكلمة المرور' });
      return;
    }
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const check = adminStore.verifyCredentials(username, password, clientIp);
    if (check.rateLimited) {
      res.status(429).json({ error: 'تم تجاوز محاولات الدخول المسموحة، انتظر قليلاً ثم أعد المحاولة' });
      return;
    }
    if (!check.ok) {
      res.status(401).json({ error: 'بيانات الدخول غير صحيحة' });
      return;
    }
    const token = adminStore.createSessionToken();
    res.json({
      token,
      admin: adminStore.getAdminConfig(),
      crawler: silentCrawler.getSnapshot(),
    });
  });

  app.post('/api/admin/logout', requireAdmin, (req, res) => {
    adminStore.revokeToken(extractBearerToken(req));
    res.json({ ok: true });
  });

  app.get('/api/admin/me', requireAdmin, (_req, res) => {
    res.json({
      username: res.locals.adminUser,
      admin: adminStore.getAdminConfig(),
      crawler: silentCrawler.getSnapshot(),
    });
  });

  app.get('/api/admin/config', requireAdmin, (_req, res) => {
    res.json({ config: adminStore.getAdminConfig() });
  });

  app.put('/api/admin/config', requireAdmin, (req, res) => {
    try {
      const prevFg = adminStore.getEffectiveFgCode();
      const prevInterval = adminStore.getPublicConfig().syncIntervalSeconds;
      const patch = (req.body || {}) as Partial<PublicSiteConfig>;
      const updated = adminStore.updateConfig(patch);

      if (updated.fgCode !== prevFg) {
        dramaLiveService.clearCaches();
      }
      if (updated.syncIntervalSeconds !== prevInterval) {
        silentCrawler.startScheduler();
      }
      res.json({ config: updated });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'تعذر حفظ الإعدادات',
      });
    }
  });

  app.put('/api/admin/credentials', requireAdmin, (req, res) => {
    const body = (req.body || {}) as {
      currentPassword?: unknown;
      newUsername?: unknown;
      newPassword?: unknown;
    };
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newUsername = typeof body.newUsername === 'string' ? body.newUsername : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    const result = adminStore.updateCredentials(currentPassword, newUsername, newPassword);
    if (!result.ok) {
      res.status(400).json({ error: result.error || 'تعذر تحديث بيانات الدخول' });
      return;
    }
    adminStore.revokeToken(extractBearerToken(req));
    const token = adminStore.createSessionToken();
    res.json({ ok: true, username: result.username, token, config: adminStore.getAdminConfig() });
  });

  app.post('/api/admin/channels', requireAdmin, (req, res) => {
    try {
      const channel = adminStore.upsertCustomChannel((req.body || {}) as Partial<CustomChannelEntry>);
      res.json({ channel, config: adminStore.getAdminConfig() });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'تعذر حفظ القناة المخصصة',
      });
    }
  });

  app.delete('/api/admin/channels/:id', requireAdmin, (req, res) => {
    const id = String(req.params.id || '').trim();
    const ok = adminStore.deleteCustomChannel(id);
    if (!ok) {
      res.status(404).json({ error: 'القناة غير موجودة' });
      return;
    }
    res.json({ ok: true, config: adminStore.getAdminConfig() });
  });

  app.post('/api/admin/extra-servers', requireAdmin, (req, res) => {
    try {
      const body = (req.body || {}) as { channelId?: unknown; server?: Partial<ExtraServerEntry> };
      const channelId = typeof body.channelId === 'string' ? body.channelId : '';
      const server = adminStore.addExtraServer(channelId, body.server || {});
      dramaLiveService.clearCaches();
      res.json({ server, config: adminStore.getAdminConfig() });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'تعذر إضافة السيرفر',
      });
    }
  });

  app.delete('/api/admin/extra-servers/:channelId/:serverId', requireAdmin, (req, res) => {
    const channelId = String(req.params.channelId || '').trim();
    const serverId = String(req.params.serverId || '').trim();
    const ok = adminStore.deleteExtraServer(channelId, serverId);
    if (!ok) {
      res.status(404).json({ error: 'السيرفر غير موجود' });
      return;
    }
    dramaLiveService.clearCaches();
    res.json({ ok: true, config: adminStore.getAdminConfig() });
  });

  app.get('/api/admin/crawler/status', requireAdmin, (_req, res) => {
    res.json({ crawler: silentCrawler.getSnapshot() });
  });

  app.post('/api/admin/crawler/run', requireAdmin, async (_req, res) => {
    // Run asynchronously when triggered manually or return snapshot promptly after starting
    const current = silentCrawler.getSnapshot();
    if (!current.running) {
      void silentCrawler.runFullCrawl(true);
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
    res.json({ crawler: silentCrawler.getSnapshot() });
  });

  app.get('/api/admin/fast-scan/stats', requireAdmin, (_req, res) => {
    res.json({ fastScan: fastStreamScanner.getStats() });
  });

  app.post('/api/admin/fast-scan', requireAdmin, async (_req, res) => {
    try {
      const fgCode = adminStore.getEffectiveFgCode();
      const indexedEntries = silentCrawler.getAllIndexedStreams();
      const items = indexedEntries.slice(0, 24).map(([id, sources]) => ({
        channel: {
          id,
          name: id,
          topicId: 'bein_sport',
          type: 'tv' as const,
          logoUrl: '',
          rawUrl: '',
          agent: '',
          backupRaw: '',
          sources,
        },
        fetchSources: async () => {
          try {
            const fresh = await dramaLiveService.getChannelStreams(id, 'tv', fgCode, 'ar', false);
            return fresh.sources.length > 0 ? fresh.sources : sources;
          } catch {
            return sources;
          }
        },
      }));
      const stats = await fastStreamScanner.scanChannelBatch(items, 8, 820);
      res.json({ ok: true, fastScan: stats });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'تعذر إتمام الفحص السريع',
      });
    }
  });

  let lastFastPlaySummary: GuaranteeBatchSummary | null = null;

  app.get('/api/admin/fast-play-guarantee', requireAdmin, (_req, res) => {
    res.json({ ok: true, summary: lastFastPlaySummary });
  });

  app.post('/api/admin/fast-play-guarantee', requireAdmin, async (req, res) => {
    try {
      const fgCode = adminStore.getEffectiveFgCode();
      const body = (req.body || {}) as { topicId?: unknown; limit?: unknown };
      const topicId =
        typeof body.topicId === 'string' && body.topicId.trim()
          ? body.topicId.trim()
          : 'bein_sport';
      const limit =
        typeof body.limit === 'number' && Number.isFinite(body.limit)
          ? Math.max(4, Math.min(48, Math.round(body.limit)))
          : 24;

      const items: Array<{
        channelId: string;
        name: string;
        type: BroadcastKind;
        sources: import('./src/types/broadcast.ts').StreamSource[];
      }> = [];
      const seen = new Set<string>();

      // Prioritize requested topic channels (default bein_sport) first
      try {
        const topicChannels = await dramaLiveService.getChannelsByTopic(
          topicId,
          'tv',
          fgCode,
          'ar',
          false
        );
        for (const ch of topicChannels) {
          if (items.length >= limit || seen.has(ch.id)) continue;
          seen.add(ch.id);
          const extra = adminStore.getExtraServersForChannel(ch.id);
          let sources = [...extra, ...(ch.sources || [])];
          if (sources.length === 0) {
            try {
              const resolved = await dramaLiveService.getChannelStreams(
                ch.id,
                'tv',
                fgCode,
                'ar',
                false
              );
              sources = [...extra, ...resolved.sources];
            } catch {
              // keep empty list so guarantor flags it cleanly
            }
          }
          items.push({ channelId: ch.id, name: ch.name, type: ch.type, sources });
        }
      } catch {
        // fallback to indexed crawler entries
      }

      // Include custom channels & top indexed streams up to limit
      for (const custom of adminStore.getPublicConfig().customChannels) {
        if (items.length >= limit || seen.has(custom.id)) continue;
        const mapped = adminStore.getCustomChannelById(custom.id);
        if (!mapped) continue;
        seen.add(custom.id);
        const extra = adminStore.getExtraServersForChannel(custom.id);
        items.push({
          channelId: custom.id,
          name: custom.name,
          type: custom.type,
          sources: [...mapped.sources, ...extra],
        });
      }

      for (const [channelId, crawledSources] of silentCrawler.getAllIndexedStreams()) {
        if (items.length >= limit || seen.has(channelId)) continue;
        seen.add(channelId);
        const extra = adminStore.getExtraServersForChannel(channelId);
        items.push({
          channelId,
          name: channelId,
          type: channelId.includes('radio') ? 'radio' : 'tv',
          sources: [...extra, ...crawledSources],
        });
      }

      const { assignments, summary } = await guaranteeBatchFastPlay(items, {
        concurrency: 6,
        timeoutMs: 820,
      });

      // Persist winning ranked engine assignments for instant first-click playback
      adminStore.applyBulkPreferredEngines(assignments);
      lastFastPlaySummary = summary;

      res.json({
        ok: true,
        summary,
        assignments,
        config: adminStore.getAdminConfig(),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'تعذر تشغيل سكريبت ضمان التشغيل الفوري',
      });
    }
  });

  app.post('/api/admin/upload-logo', requireAdmin, express.json({ limit: '4mb' }), (req, res) => {
    try {
      const body = (req.body || {}) as { dataUrl?: unknown };
      const dataUrl = typeof body.dataUrl === 'string' ? body.dataUrl : '';
      const saved = adminStore.saveUploadedLogo(dataUrl);
      res.json({ ok: true, ...saved });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'تعذر رفع الشعار',
      });
    }
  });

  app.put('/api/admin/channel-override/:channelId', requireAdmin, (req, res) => {
    try {
      const channelId = String(req.params.channelId || '').trim();
      const body = (req.body || {}) as Partial<ChannelOverrideEntry>;
      const override = adminStore.setChannelOverride(channelId, body);
      res.json({ ok: true, override, config: adminStore.getAdminConfig() });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'تعذر حفظ تعديل القناة',
      });
    }
  });

  app.delete('/api/admin/channel-override/:channelId', requireAdmin, (req, res) => {
    const channelId = String(req.params.channelId || '').trim();
    const ok = adminStore.deleteChannelOverride(channelId);
    if (!ok) {
      res.status(404).json({ error: 'لا توجد تعديلات مخصصة لهذه القناة' });
      return;
    }
    res.json({ ok: true, config: adminStore.getAdminConfig() });
  });

  app.post('/api/admin/optimize-players', requireAdmin, async (req, res) => {
    try {
      const fgCode = adminStore.getEffectiveFgCode();
      const body = (req.body || {}) as { topicId?: unknown; fetchTopicIfEmpty?: unknown };
      const topicId = typeof body.topicId === 'string' && body.topicId.trim() ? body.topicId.trim() : 'bein_sport';

      const entries: Array<{ channelId: string; type?: BroadcastKind; sources: import('./src/types/broadcast.ts').StreamSource[] }> = [];
      const seen = new Set<string>();

      // 1. All indexed channels from the silent crawler
      for (const [channelId, sources] of silentCrawler.getAllIndexedStreams()) {
        seen.add(channelId);
        const extra = adminStore.getExtraServersForChannel(channelId);
        entries.push({
          channelId,
          type: channelId.includes('radio') ? 'radio' : 'tv',
          sources: [...extra, ...sources],
        });
      }

      // 2. All admin custom channels
      for (const custom of adminStore.getPublicConfig().customChannels) {
        const mapped = adminStore.getCustomChannelById(custom.id);
        if (!mapped) continue;
        seen.add(custom.id);
        const extra = adminStore.getExtraServersForChannel(custom.id);
        entries.push({
          channelId: custom.id,
          type: custom.type,
          sources: [...mapped.sources, ...extra],
        });
      }

      // 3. Also evaluate requested topic (default bein_sport) if not yet indexed
      if (body.fetchTopicIfEmpty !== false) {
        try {
          const topicChannels = await dramaLiveService.getChannelsByTopic(topicId, 'tv', fgCode, 'ar', false);
          for (const ch of topicChannels) {
            if (seen.has(ch.id)) continue;
            seen.add(ch.id);
            const extra = adminStore.getExtraServersForChannel(ch.id);
            entries.push({
              channelId: ch.id,
              type: ch.type,
              sources: [...extra, ...(ch.sources || [])],
            });
          }
        } catch {
          // Proceed with already-indexed channels
        }
      }

      const existingOverrides = adminStore.getPublicConfig().channelOverrides || {};
      const { assignments, summary } = optimizeChannelsBestPlayers(entries, existingOverrides);
      adminStore.applyBulkPreferredEngines(assignments);
      res.json({
        ok: true,
        summary,
        assignments,
        config: adminStore.getAdminConfig(),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'تعذر تشغيل سكريبت تحسين المشغلات',
      });
    }
  });

  app.post('/api/admin/bein/repair', requireAdmin, async (_req, res) => {
    try {
      const summary = await beinRepairEngine.runRepair(true);
      res.json({ ok: true, summary, config: adminStore.getAdminConfig() });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'تعذر تشغيل سكريبت إصلاح قنوات beIN Sports',
      });
    }
  });

  app.post('/api/admin/automation/run', requireAdmin, async (_req, res) => {
    try {
      const automation = await autoStreamOrchestrator.runFullCycle(true);
      res.json({ ok: true, automation, bein: beinRepairEngine.getSummary() });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'تعذر تشغيل دورة الأتمتة الكاملة',
      });
    }
  });

  app.get('/api/admin/api-key', requireAdmin, (req, res) => {
    const proto = req.header('x-forwarded-proto') || req.protocol || 'https';
    const host = req.header('x-forwarded-host') || req.get('host') || 'localhost:3000';
    res.json({
      ok: true,
      xApiKey: adminStore.getXApiKey(),
      baseUrl: `${proto}://${host}`,
      headerName: 'X-API-Key',
      endpoints: {
        bootstrap: '/api/v1/android/bootstrap',
        topics: '/api/v1/android/topics',
        channels: '/api/v1/android/channels?topic=bein_sport',
        bein: '/api/v1/android/bein',
        streams: '/api/v1/android/channel/{channelId}/streams',
      },
    });
  });

  app.post('/api/admin/api-key/regenerate', requireAdmin, (_req, res) => {
    const xApiKey = adminStore.regenerateXApiKey();
    res.json({ ok: true, xApiKey });
  });

  app.post('/api/admin/cache/clear', requireAdmin, (_req, res) => {
    dramaLiveService.clearCaches();
    fastStreamScanner.clear();
    clearOfficialPlayerCache();
    upstreamConnectionManager.clearDnsCache();
    res.json({ ok: true, message: 'تم مسح الذاكرة المؤقتة بنجاح' });
  });

  app.get('/api/uploads/:filename', (req, res) => {
    const filename = String(req.params.filename || '').trim();
    const resolved = adminStore.getUploadedLogoPath(filename);
    if (!resolved) {
      res.status(404).end();
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    const mime =
      ext === '.png'
        ? 'image/png'
        : ext === '.jpg'
          ? 'image/jpeg'
          : ext === '.webp'
            ? 'image/webp'
            : ext === '.gif'
              ? 'image/gif'
              : 'application/octet-stream';
    res.setHeader('Content-Type', mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(resolved);
  });

  app.get('/api/stream/proxy', handleStreamProxy);
  app.get('/api/logo', handleLogoProxy);

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MEMI TV server listening on http://0.0.0.0:${PORT}`);
    silentCrawler.startScheduler();
    beinRepairEngine.startScheduler();
    autoStreamOrchestrator.startAll();
  });
}

void createApp();
