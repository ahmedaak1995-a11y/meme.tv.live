import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { dramaLiveService, setEmbedFallbackScraper } from './server/dramaliveService.ts';
import { adminStore } from './server/adminStore.ts';
import { firecrawlScrapeEmbedUrls, silentCrawler } from './server/firecrawlCrawler.ts';
import { handleLogoProxy, handleStreamProxy } from './server/proxy.ts';
import type { BroadcastKind } from './src/types/broadcast.ts';
import type { CustomChannelEntry, ExtraServerEntry, PublicSiteConfig } from './src/types/config.ts';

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
      const [tvTopics, radioTopics, status] = await Promise.all([
        dramaLiveService.getTopics('tv', fgCode, lang, force),
        dramaLiveService.getTopics('radio', fgCode, lang, force),
        dramaLiveService.getStatus(fgCode),
      ]);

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

      const topics = await dramaLiveService.getTopics(type, fgCode, lang, refresh);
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

      const channels = [...customForTopic, ...upstream];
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
        channels: [...customMatches, ...upstream],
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

      if (!refresh) {
        const indexed = silentCrawler.getIndexedStreams(channelId);
        if (indexed && indexed.length > 0) {
          const extra = adminStore.getExtraServersForChannel(channelId);
          const seenUrls = new Set(indexed.map((s) => s.url));
          const merged = [
            ...extra.filter((s) => !seenUrls.has(s.url)),
            ...indexed,
          ];
          res.json({
            sources: merged,
            updatedAt: new Date().toISOString(),
            cached: true,
          });
          return;
        }
      }

      const payload = await dramaLiveService.getChannelStreams(channelId, type, fgCode, lang, refresh);
      res.json(payload);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'تعذر جلب سيرفرات القناة',
      });
    }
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

  app.post('/api/admin/cache/clear', requireAdmin, (_req, res) => {
    dramaLiveService.clearCaches();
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
  });
}

void createApp();
