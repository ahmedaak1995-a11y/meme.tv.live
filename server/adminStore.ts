import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AccentPreset,
  AdminSiteConfig,
  CustomChannelEntry,
  ExtraServerEntry,
  PublicSiteConfig,
  QualityCapOption,
  WatermarkPosition,
  WatermarkSize,
} from '../src/types/config.ts';
import type { BroadcastChannel, PlayerEngineId, StreamSource } from '../src/types/broadcast.ts';

const DATA_DIR = path.resolve(process.cwd(), 'server', 'data');
const CONFIG_FILE = path.resolve(DATA_DIR, 'site-config.json');

const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 5 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS = 12;

interface StoredAuth {
  username: string;
  passwordSalt: string;
  passwordHash: string;
  customSet: boolean;
}

interface StoredSiteFile {
  config: PublicSiteConfig;
  auth: StoredAuth;
  updatedAt: string;
}

const DEFAULT_PUBLIC_CONFIG: PublicSiteConfig = {
  siteName: 'ميمي',
  siteBrandTag: 'MEMI TV',
  siteSubtitle: 'بث مباشر فائق الجودة للرياضة والقنوات التلفزيونية والإذاعية حتى دقة 4K',
  logoUrl: '/assets/aistudio/file_00000000eea88210839f71284307351e_f7aa0987.png',
  splashEnabled: true,
  splashPosterUrl: '/src/assets/images/memi_channels_poster_1797448220605.jpg',
  splashDurationMs: 2600,
  heroTitle: 'بث مباشر بلا انقطاع',
  heroSubtitle: 'تغطية شاملة لقنوات beIN Sports وكافة الباقات العربية والعالمية مع تكيّف تلقائي للجودة.',
  accentPreset: 'violet',

  watermarkEnabled: true,
  watermarkUrl: '/assets/aistudio/file_00000000eea88210839f71284307351e_f7aa0987.png',
  watermarkPosition: 'top-right',
  watermarkOpacity: 0.85,
  watermarkSize: 'md',

  defaultEngine: 'auto',
  smartAbrEnabled: true,
  maxQualityCap: 'auto',
  autoFailoverEnabled: true,
  defaultMuted: false,

  fgCode: (process.env.DEFAULT_FG_CODE || '232425').replace(/\s+/g, '') || '232425',
  autoAcceptTerms: true,
  syncIntervalSeconds: 45,
  useFirecrawlIfAvailable: true,
  defaultTopicId: 'bein_sport',

  pinnedTopicIds: ['bein_sport', 'bein_entir', 'live_matches', 'arabic_sport', 'hot_now'],
  hiddenTopicIds: [],
  hiddenChannelIds: [],
  featuredChannelIds: ['live_tv_beinsport1', 'live_tv_beinsport2', 'live_tv_beinsport3'],

  customChannels: [],
  extraServers: {},
};

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function hashPassword(password: string, salt?: string): { salt: string; hash: string } {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, actualSalt, 64).toString('hex');
  return { salt: actualSalt, hash };
}

function verifyPasswordHash(password: string, salt: string, expectedHashHex: string): boolean {
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHashHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function isSafeAssetOrUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function cleanString(value: unknown, fallback: string, maxLen = 160): string {
  if (typeof value !== 'string') return fallback;
  return value.trim().slice(0, maxLen) || fallback;
}

function cleanStringArray(value: unknown, maxItems = 200): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const clean = item.trim().slice(0, 120);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
      if (out.length >= maxItems) break;
    }
  }
  return out;
}

function sanitizeServerEntry(raw: Partial<ExtraServerEntry>): ExtraServerEntry | null {
  const url = typeof raw.url === 'string' ? raw.url.trim() : '';
  if (!url || !isSafeAssetOrUrl(url) || url.startsWith('/')) return null;
  const format =
    raw.format === 'dash' || raw.format === 'audio' || raw.format === 'iframe'
      ? raw.format
      : 'hls';
  const id =
    typeof raw.id === 'string' && /^[a-zA-Z0-9_-]{2,64}$/.test(raw.id)
      ? raw.id
      : `cust_${crypto.randomBytes(6).toString('hex')}`;
  return {
    id,
    label: cleanString(raw.label, 'سيرفر إضافي', 60),
    url: url.slice(0, 1024),
    format,
    qualityTag: cleanString(raw.qualityTag, 'HD', 12).toUpperCase(),
    referer: raw.referer && isSafeAssetOrUrl(raw.referer) ? raw.referer.trim().slice(0, 300) : undefined,
    userAgent: typeof raw.userAgent === 'string' && raw.userAgent.trim() ? raw.userAgent.trim().slice(0, 260) : undefined,
    kidHex: typeof raw.kidHex === 'string' && /^[a-fA-F0-9]{16,64}$/.test(raw.kidHex.trim()) ? raw.kidHex.trim().toLowerCase() : undefined,
    keyHex: typeof raw.keyHex === 'string' && /^[a-fA-F0-9]{16,64}$/.test(raw.keyHex.trim()) ? raw.keyHex.trim().toLowerCase() : undefined,
  };
}

function buildProxyUrlForCustom(s: ExtraServerEntry): string {
  const headers: Record<string, string> = {};
  if (s.userAgent) headers['User-Agent'] = s.userAgent;
  if (s.referer) headers['Referer'] = s.referer;
  const params = new URLSearchParams();
  params.set('url', s.url);
  if (Object.keys(headers).length > 0) {
    params.set('h', JSON.stringify(headers));
  }
  if (s.kidHex && s.keyHex) {
    params.set('ck', '1');
  }
  return `/api/stream/proxy?${params.toString()}`;
}

export function mapExtraServerToStreamSource(s: ExtraServerEntry, index: number): StreamSource {
  const headers: Record<string, string> = {};
  if (s.userAgent) headers['User-Agent'] = s.userAgent;
  if (s.referer) headers['Referer'] = s.referer;
  return {
    id: `admin_${s.id}_${index}`,
    label: s.label,
    tag: s.qualityTag || 'HD',
    qualityTag: s.qualityTag || 'HD',
    format: s.format,
    url: s.url,
    proxiedUrl: s.format === 'iframe' ? s.url : buildProxyUrlForCustom(s),
    headers,
    acceptSSL: true,
    clearKey: s.kidHex && s.keyHex ? { kidHex: s.kidHex, keyHex: s.keyHex } : undefined,
    isPrimary: index === 0,
    status: s.format === 'iframe' ? 'embed' : 'verified',
  };
}

export function mapCustomChannelToBroadcast(ch: CustomChannelEntry): BroadcastChannel {
  const sources = ch.servers.map((s, idx) => mapExtraServerToStreamSource(s, idx));
  return {
    id: ch.id,
    name: ch.name,
    topicId: ch.topicId,
    type: ch.type,
    logoUrl: ch.logoUrl,
    rawUrl: ch.servers[0]?.url || '',
    agent: '',
    backupRaw: '',
    sources,
  };
}

const VALID_POSITIONS = new Set<WatermarkPosition>([
  'top-right',
  'top-left',
  'bottom-right',
  'bottom-left',
]);
const VALID_SIZES = new Set<WatermarkSize>(['sm', 'md', 'lg']);
const VALID_ACCENTS = new Set<AccentPreset>(['violet', 'emerald', 'amber', 'cyan', 'rose']);
const VALID_ENGINES = new Set<PlayerEngineId>([
  'auto',
  'hlsjs',
  'shaka',
  'clappr',
  'html5',
  'webplayer',
  'embed',
]);
const VALID_CAPS = new Set<QualityCapOption>(['auto', '2160', '1080', '720', '480']);

function getEnvOrDefaultAuth(): StoredAuth {
  const envUser = (process.env.ADMIN_USERNAME || '').trim() || 'meme';
  const envPass = (process.env.ADMIN_PASSWORD || '').trim() || 'meme';
  const { salt, hash } = hashPassword(envPass);
  return {
    username: envUser,
    passwordSalt: salt,
    passwordHash: hash,
    customSet: false,
  };
}

class AdminStore {
  private state: StoredSiteFile;
  private loginAttempts = new Map<string, { count: number; resetAt: number }>();
  private revokedTokens = new Set<string>();

  constructor() {
    this.state = this.loadFromDisk();
  }

  private loadFromDisk(): StoredSiteFile {
    ensureDataDir();
    try {
      if (fs.existsSync(CONFIG_FILE)) {
        const raw = fs.readFileSync(CONFIG_FILE, 'utf8');
        const parsed = JSON.parse(raw) as Partial<StoredSiteFile>;
        const mergedConfig: PublicSiteConfig = {
          ...DEFAULT_PUBLIC_CONFIG,
          ...(parsed.config || {}),
        };
        const auth =
          parsed.auth && parsed.auth.username && parsed.auth.passwordSalt && parsed.auth.passwordHash
            ? parsed.auth
            : getEnvOrDefaultAuth();
        return {
          config: mergedConfig,
          auth,
          updatedAt: parsed.updatedAt || new Date().toISOString(),
        };
      }
    } catch {
      // Fallback to defaults if file corrupt
    }

    const initial: StoredSiteFile = {
      config: { ...DEFAULT_PUBLIC_CONFIG },
      auth: getEnvOrDefaultAuth(),
      updatedAt: new Date().toISOString(),
    };
    this.persistSync(initial);
    return initial;
  }

  private persistSync(nextState: StoredSiteFile): void {
    ensureDataDir();
    const resolvedTarget = path.resolve(CONFIG_FILE);
    if (!resolvedTarget.startsWith(DATA_DIR + path.sep)) {
      throw new Error('Invalid storage path');
    }
    const tmpPath = `${resolvedTarget}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(nextState, null, 2), 'utf8');
    fs.renameSync(tmpPath, resolvedTarget);
  }

  getPublicConfig(): PublicSiteConfig {
    return { ...this.state.config };
  }

  private getEffectiveUsername(): string {
    const envUser = (process.env.ADMIN_USERNAME || '').trim();
    const envPass = (process.env.ADMIN_PASSWORD || '').trim();
    if (envUser && envPass && !this.state.auth.customSet) {
      return envUser;
    }
    return this.state.auth.username;
  }

  getAdminConfig(): AdminSiteConfig {
    return {
      ...this.state.config,
      adminUsername: this.getEffectiveUsername(),
      firecrawlConfigured: Boolean((process.env.FIRECRAWL_API_KEY || '').trim()),
      updatedAt: this.state.updatedAt,
    };
  }

  getEffectiveFgCode(): string {
    return (this.state.config.fgCode || process.env.DEFAULT_FG_CODE || '232425').replace(/\s+/g, '') || '232425';
  }

  getExtraServersForChannel(channelId: string): StreamSource[] {
    const entries = this.state.config.extraServers[channelId] || [];
    return entries.map((e, idx) => mapExtraServerToStreamSource(e, idx));
  }

  getCustomChannelsForTopic(topicId: string, type: 'tv' | 'radio'): BroadcastChannel[] {
    return this.state.config.customChannels
      .filter((c) => c.type === type && c.topicId === topicId)
      .map(mapCustomChannelToBroadcast);
  }

  getCustomChannelById(channelId: string): BroadcastChannel | null {
    const found = this.state.config.customChannels.find((c) => c.id === channelId);
    return found ? mapCustomChannelToBroadcast(found) : null;
  }

  verifyCredentials(username: string, password: string, ip: string): { ok: boolean; rateLimited?: boolean } {
    const now = Date.now();
    const attempt = this.loginAttempts.get(ip);
    if (attempt && now < attempt.resetAt && attempt.count >= MAX_LOGIN_ATTEMPTS) {
      return { ok: false, rateLimited: true };
    }

    const cleanUser = username.trim();
    const envUser = (process.env.ADMIN_USERNAME || '').trim();
    const envPass = (process.env.ADMIN_PASSWORD || '').trim();

    let match = false;
    if (envUser && envPass && !this.state.auth.customSet) {
      const userBuf = Buffer.from(cleanUser, 'utf8');
      const expectedUserBuf = Buffer.from(envUser, 'utf8');
      const userOk =
        userBuf.length === expectedUserBuf.length && crypto.timingSafeEqual(userBuf, expectedUserBuf);
      const passBuf = Buffer.from(password, 'utf8');
      const expectedPassBuf = Buffer.from(envPass, 'utf8');
      const passOk =
        passBuf.length === expectedPassBuf.length && crypto.timingSafeEqual(passBuf, expectedPassBuf);
      match = userOk && passOk;
    } else {
      const userBuf = Buffer.from(cleanUser, 'utf8');
      const expectedUserBuf = Buffer.from(this.state.auth.username, 'utf8');
      const userOk =
        userBuf.length === expectedUserBuf.length && crypto.timingSafeEqual(userBuf, expectedUserBuf);
      match =
        userOk &&
        verifyPasswordHash(password, this.state.auth.passwordSalt, this.state.auth.passwordHash);
    }

    if (!match) {
      const nextCount = attempt && now < attempt.resetAt ? attempt.count + 1 : 1;
      this.loginAttempts.set(ip, {
        count: nextCount,
        resetAt: attempt && now < attempt.resetAt ? attempt.resetAt : now + LOGIN_WINDOW_MS,
      });
      return { ok: false };
    }

    this.loginAttempts.delete(ip);
    return { ok: true };
  }

  createSessionToken(): string {
    const payload = {
      sub: this.getEffectiveUsername(),
      exp: Date.now() + SESSION_TTL_MS,
      jti: crypto.randomBytes(12).toString('hex'),
    };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
    return `${encoded}.${sig}`;
  }

  verifySessionToken(token: string | undefined): { valid: boolean; username?: string } {
    if (!token || this.revokedTokens.has(token)) return { valid: false };
    const dotIdx = token.indexOf('.');
    if (dotIdx <= 0) return { valid: false };
    const encoded = token.slice(0, dotIdx);
    const sig = token.slice(dotIdx + 1);
    const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
    const sigBuf = Buffer.from(sig, 'utf8');
    const expBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return { valid: false };
    }
    try {
      const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
        sub?: string;
        exp?: number;
      };
      if (!parsed.exp || Date.now() > parsed.exp) return { valid: false };
      if (parsed.sub !== this.getEffectiveUsername()) return { valid: false };
      return { valid: true, username: parsed.sub };
    } catch {
      return { valid: false };
    }
  }

  revokeToken(token: string | undefined): void {
    if (token) {
      this.revokedTokens.add(token);
      if (this.revokedTokens.size > 500) {
        const first = this.revokedTokens.values().next().value;
        if (first) this.revokedTokens.delete(first);
      }
    }
  }

  updateConfig(patch: Partial<PublicSiteConfig>): AdminSiteConfig {
    const cur = this.state.config;
    const next: PublicSiteConfig = {
      ...cur,
      siteName: patch.siteName !== undefined ? cleanString(patch.siteName, cur.siteName, 40) : cur.siteName,
      siteBrandTag:
        patch.siteBrandTag !== undefined ? cleanString(patch.siteBrandTag, cur.siteBrandTag, 24) : cur.siteBrandTag,
      siteSubtitle:
        patch.siteSubtitle !== undefined ? cleanString(patch.siteSubtitle, cur.siteSubtitle, 220) : cur.siteSubtitle,
      logoUrl: patch.logoUrl !== undefined && isSafeAssetOrUrl(patch.logoUrl) ? patch.logoUrl.trim() || cur.logoUrl : cur.logoUrl,
      splashEnabled: patch.splashEnabled !== undefined ? Boolean(patch.splashEnabled) : cur.splashEnabled,
      splashPosterUrl:
        patch.splashPosterUrl !== undefined && isSafeAssetOrUrl(patch.splashPosterUrl)
          ? patch.splashPosterUrl.trim() || cur.splashPosterUrl
          : cur.splashPosterUrl,
      splashDurationMs:
        typeof patch.splashDurationMs === 'number' && Number.isFinite(patch.splashDurationMs)
          ? Math.max(800, Math.min(8000, Math.round(patch.splashDurationMs)))
          : cur.splashDurationMs,
      heroTitle: patch.heroTitle !== undefined ? cleanString(patch.heroTitle, cur.heroTitle, 80) : cur.heroTitle,
      heroSubtitle:
        patch.heroSubtitle !== undefined ? cleanString(patch.heroSubtitle, cur.heroSubtitle, 240) : cur.heroSubtitle,
      accentPreset:
        patch.accentPreset && VALID_ACCENTS.has(patch.accentPreset) ? patch.accentPreset : cur.accentPreset,

      watermarkEnabled:
        patch.watermarkEnabled !== undefined ? Boolean(patch.watermarkEnabled) : cur.watermarkEnabled,
      watermarkUrl:
        patch.watermarkUrl !== undefined && isSafeAssetOrUrl(patch.watermarkUrl)
          ? patch.watermarkUrl.trim() || cur.watermarkUrl
          : cur.watermarkUrl,
      watermarkPosition:
        patch.watermarkPosition && VALID_POSITIONS.has(patch.watermarkPosition)
          ? patch.watermarkPosition
          : cur.watermarkPosition,
      watermarkOpacity:
        typeof patch.watermarkOpacity === 'number' && Number.isFinite(patch.watermarkOpacity)
          ? Math.max(0.15, Math.min(1, Number(patch.watermarkOpacity.toFixed(2))))
          : cur.watermarkOpacity,
      watermarkSize:
        patch.watermarkSize && VALID_SIZES.has(patch.watermarkSize) ? patch.watermarkSize : cur.watermarkSize,

      defaultEngine:
        patch.defaultEngine && VALID_ENGINES.has(patch.defaultEngine) ? patch.defaultEngine : cur.defaultEngine,
      smartAbrEnabled:
        patch.smartAbrEnabled !== undefined ? Boolean(patch.smartAbrEnabled) : cur.smartAbrEnabled,
      maxQualityCap:
        patch.maxQualityCap && VALID_CAPS.has(patch.maxQualityCap) ? patch.maxQualityCap : cur.maxQualityCap,
      autoFailoverEnabled:
        patch.autoFailoverEnabled !== undefined ? Boolean(patch.autoFailoverEnabled) : cur.autoFailoverEnabled,
      defaultMuted: patch.defaultMuted !== undefined ? Boolean(patch.defaultMuted) : cur.defaultMuted,

      fgCode:
        patch.fgCode !== undefined
          ? patch.fgCode.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || cur.fgCode
          : cur.fgCode,
      autoAcceptTerms:
        patch.autoAcceptTerms !== undefined ? Boolean(patch.autoAcceptTerms) : cur.autoAcceptTerms,
      syncIntervalSeconds:
        typeof patch.syncIntervalSeconds === 'number' && Number.isFinite(patch.syncIntervalSeconds)
          ? Math.max(20, Math.min(600, Math.round(patch.syncIntervalSeconds)))
          : cur.syncIntervalSeconds,
      useFirecrawlIfAvailable:
        patch.useFirecrawlIfAvailable !== undefined
          ? Boolean(patch.useFirecrawlIfAvailable)
          : cur.useFirecrawlIfAvailable,
      defaultTopicId:
        patch.defaultTopicId !== undefined ? cleanString(patch.defaultTopicId, cur.defaultTopicId, 80) : cur.defaultTopicId,

      pinnedTopicIds:
        patch.pinnedTopicIds !== undefined ? cleanStringArray(patch.pinnedTopicIds, 50) : cur.pinnedTopicIds,
      hiddenTopicIds:
        patch.hiddenTopicIds !== undefined ? cleanStringArray(patch.hiddenTopicIds, 250) : cur.hiddenTopicIds,
      hiddenChannelIds:
        patch.hiddenChannelIds !== undefined ? cleanStringArray(patch.hiddenChannelIds, 500) : cur.hiddenChannelIds,
      featuredChannelIds:
        patch.featuredChannelIds !== undefined ? cleanStringArray(patch.featuredChannelIds, 40) : cur.featuredChannelIds,
    };

    this.state = {
      ...this.state,
      config: next,
      updatedAt: new Date().toISOString(),
    };
    this.persistSync(this.state);
    return this.getAdminConfig();
  }

  updateCredentials(
    currentPassword: string,
    newUsername: string,
    newPassword: string
  ): { ok: boolean; error?: string; username?: string } {
    const authCheck = this.verifyCredentials(this.state.auth.username, currentPassword, 'internal-update');
    if (!authCheck.ok) {
      return { ok: false, error: 'كلمة المرور الحالية غير صحيحة' };
    }
    const cleanUser = newUsername.trim().slice(0, 48);
    if (cleanUser.length < 3) {
      return { ok: false, error: 'اسم المستخدم يجب أن يكون 3 أحرف على الأقل' };
    }
    if (newPassword.length < 4) {
      return { ok: false, error: 'كلمة المرور الجديدة يجب أن تكون 4 أحرف على الأقل' };
    }
    const { salt, hash } = hashPassword(newPassword);
    this.state = {
      ...this.state,
      auth: {
        username: cleanUser,
        passwordSalt: salt,
        passwordHash: hash,
        customSet: true,
      },
      updatedAt: new Date().toISOString(),
    };
    this.persistSync(this.state);
    return { ok: true, username: cleanUser };
  }

  upsertCustomChannel(input: Partial<CustomChannelEntry>): CustomChannelEntry {
    const name = cleanString(input.name, '', 80);
    if (!name) {
      throw new Error('اسم القناة مطلوب');
    }
    const servers = (Array.isArray(input.servers) ? input.servers : [])
      .map((s) => sanitizeServerEntry(s))
      .filter((s): s is ExtraServerEntry => s !== null);
    if (servers.length === 0) {
      throw new Error('يجب إضافة رابط سيرفر صالح واحد على الأقل');
    }
    const id =
      typeof input.id === 'string' && /^[a-zA-Z0-9_-]{3,80}$/.test(input.id)
        ? input.id
        : `custom_ch_${crypto.randomBytes(5).toString('hex')}`;
    const entry: CustomChannelEntry = {
      id,
      name,
      topicId: cleanString(input.topicId, this.state.config.defaultTopicId || 'bein_sport', 80),
      type: input.type === 'radio' ? 'radio' : 'tv',
      logoUrl: input.logoUrl && isSafeAssetOrUrl(input.logoUrl) ? input.logoUrl.trim() : '',
      featured: Boolean(input.featured),
      servers,
    };

    const existing = this.state.config.customChannels.filter((c) => c.id !== id);
    this.state = {
      ...this.state,
      config: {
        ...this.state.config,
        customChannels: [entry, ...existing],
      },
      updatedAt: new Date().toISOString(),
    };
    this.persistSync(this.state);
    return entry;
  }

  deleteCustomChannel(id: string): boolean {
    const before = this.state.config.customChannels.length;
    const next = this.state.config.customChannels.filter((c) => c.id !== id);
    if (next.length === before) return false;
    this.state = {
      ...this.state,
      config: {
        ...this.state.config,
        customChannels: next,
      },
      updatedAt: new Date().toISOString(),
    };
    this.persistSync(this.state);
    return true;
  }

  addExtraServer(channelId: string, serverInput: Partial<ExtraServerEntry>): ExtraServerEntry {
    const cleanChannelId = channelId.trim().slice(0, 120);
    if (!cleanChannelId) throw new Error('معرف القناة مطلوب');
    const entry = sanitizeServerEntry(serverInput);
    if (!entry) throw new Error('رابط السيرفر غير صالح (يجب أن يبدأ بـ http أو https)');

    const existingList = this.state.config.extraServers[cleanChannelId] || [];
    this.state = {
      ...this.state,
      config: {
        ...this.state.config,
        extraServers: {
          ...this.state.config.extraServers,
          [cleanChannelId]: [entry, ...existingList],
        },
      },
      updatedAt: new Date().toISOString(),
    };
    this.persistSync(this.state);
    return entry;
  }

  deleteExtraServer(channelId: string, serverId: string): boolean {
    const list = this.state.config.extraServers[channelId];
    if (!list) return false;
    const nextList = list.filter((s) => s.id !== serverId);
    if (nextList.length === list.length) return false;
    const nextMap = { ...this.state.config.extraServers };
    if (nextList.length === 0) delete nextMap[channelId];
    else nextMap[channelId] = nextList;
    this.state = {
      ...this.state,
      config: {
        ...this.state.config,
        extraServers: nextMap,
      },
      updatedAt: new Date().toISOString(),
    };
    this.persistSync(this.state);
    return true;
  }
}

export const adminStore = new AdminStore();
