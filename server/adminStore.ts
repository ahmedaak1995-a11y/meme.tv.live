import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AccentPreset,
  AdminSiteConfig,
  ChannelOverrideEntry,
  CustomChannelEntry,
  ExtraServerEntry,
  OverlayTextAnimation,
  OverlayTextCue,
  OverlayTextPosition,
  OverlayTextStyle,
  PublicSiteConfig,
  QualityCapOption,
  SiteTemplateId,
  VideoFitMode,
  WatermarkAnimation,
  WatermarkDisplayMode,
  WatermarkPosition,
  WatermarkSize,
  WatermarkTransition,
} from '../src/types/config.ts';
import type { BroadcastChannel, PlayerEngineId, StreamSource } from '../src/types/broadcast.ts';

const DATA_DIR = path.resolve(process.cwd(), 'server', 'data');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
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
  xApiKey?: string;
  updatedAt: string;
}

function generatePersistentApiKey(): string {
  return `memi_ak_${crypto.randomBytes(24).toString('hex')}`;
}

const DEFAULT_PUBLIC_CONFIG: PublicSiteConfig = {
  siteName: 'ميمي',
  siteBrandTag: 'MEMI TV',
  siteSubtitle: 'بث مباشر فائق الجودة للرياضة والقنوات التلفزيونية والإذاعية حتى دقة 4K',
  copyrightText: '© 2027 ميمي - MEMI · جميع الحقوق محفوظة',
  logoUrl: '/assets/aistudio/file_00000000eea88210839f71284307351e_f7aa0987.png',
  splashEnabled: false,
  splashPosterUrl: '/src/assets/images/memi_channels_poster_1797448220605.jpg',
  splashDurationMs: 2600,
  heroTitle: 'بث مباشر بلا انقطاع',
  heroSubtitle: 'تغطية شاملة لقنوات beIN Sports وكافة الباقات العربية والعالمية مع تكيّف تلقائي للجودة.',
  siteTemplate: 'tod-cinema',
  accentPreset: 'violet',
  motionEnabled: true,

  watermarkEnabled: false,
  watermarkUrl: '/assets/aistudio/file_00000000eea88210839f71284307351e_f7aa0987.png',
  watermarkPosition: 'top-right',
  watermarkX: 93,
  watermarkY: 8,
  watermarkOpacity: 0.9,
  watermarkSize: 'md',
  watermarkScale: 1,
  watermarkAnimation: 'shine',
  watermarkShowLabel: true,
  watermarkGlassBox: true,
  watermarkDisplayMode: 'always',
  watermarkInitialDelaySec: 0,
  watermarkVisibleSec: 12,
  watermarkHiddenSec: 18,
  watermarkRepeatCount: 0,
  watermarkTransition: 'fade',

  overlayTextEnabled: false,
  overlayText: 'مرحباً بكم في بث ميمي - MEMI TV المباشر',
  overlayTextStyle: 'ticker',
  overlayTextAnimation: 'marquee',
  overlayTextPosition: 'bottom-bar',
  overlayTextX: 50,
  overlayTextY: 86,
  overlayTextSize: 16,
  overlayTextColor: '#ffffff',
  overlayTextBgColor: '#090a14',
  overlayTextBgOpacity: 0.72,
  overlayTextOpacity: 0.96,
  overlayTextBold: true,
  overlayTextDirection: 'rtl',
  overlayTextDisplayMode: 'always',
  overlayTextInitialDelaySec: 0,
  overlayTextVisibleSec: 12,
  overlayTextHiddenSec: 18,
  overlayTextRepeatCount: 0,
  overlayTextTransition: 'fade',
  overlayTextSpeedSec: 18,
  overlayTextCues: [],

  defaultEngine: 'auto',
  smartAbrEnabled: true,
  maxQualityCap: 'auto',
  autoFailoverEnabled: true,
  lockPlayingStream: true,
  watchdogEnabled: true,
  fastScanEnabled: true,
  prefetchOnHoverEnabled: true,
  autoPlayOnSelect: true,
  defaultMuted: false,
  defaultVideoFit: 'contain',
  showPlayerTopBar: true,
  showPlayerEngineBar: true,
  showPlayerDock: true,
  showPlayerBottomControls: true,
  allowFullscreen: true,
  allowPiP: true,
  allowFitToggle: true,
  allowVolumeControl: true,
  autoHideControlsSec: 4,

  fgCode: (process.env.DEFAULT_FG_CODE || '232425').replace(/\s+/g, '') || '232425',
  autoAcceptTerms: true,
  syncIntervalSeconds: 20,
  useFirecrawlIfAvailable: true,
  defaultTopicId: 'bein_sport',

  pinnedTopicIds: ['bein_sport', 'bein_entir', 'arabic_sport', 'hot_now'],
  hiddenTopicIds: [],
  hiddenChannelIds: [],
  featuredChannelIds: ['live_tv_beinsport1', 'live_tv_beinsport2', 'live_tv_beinsport3'],

  customChannels: [],
  extraServers: {},
  channelOverrides: {},
};

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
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
  'center',
  'custom',
]);
const VALID_SIZES = new Set<WatermarkSize>(['sm', 'md', 'lg']);
const VALID_ANIMATIONS = new Set<WatermarkAnimation>([
  'none',
  'pulse',
  'float',
  'shine',
  'glow',
  'bounce',
  'tv-bug',
  'sweep',
  'neon-ring',
  'cinematic-fade',
]);
const VALID_WM_MODES = new Set<WatermarkDisplayMode>(['always', 'interval', 'timed']);
const VALID_WM_TRANSITIONS = new Set<WatermarkTransition>(['fade', 'slide', 'zoom', 'blur']);
const VALID_OVERLAY_STYLES = new Set<OverlayTextStyle>([
  'badge',
  'ticker',
  'lower-third',
  'floating',
  'banner',
]);
const VALID_OVERLAY_ANIMS = new Set<OverlayTextAnimation>([
  'none',
  'marquee',
  'marquee-ltr',
  'pulse',
  'glow',
  'bounce',
  'shimmer',
  'wave',
]);
const VALID_OVERLAY_POSITIONS = new Set<OverlayTextPosition>([
  'top-right',
  'top-left',
  'bottom-right',
  'bottom-left',
  'top-bar',
  'bottom-bar',
  'center',
  'custom',
]);
const VALID_VIDEO_FITS = new Set<VideoFitMode>(['contain', 'cover', 'fill']);

function cleanHexColor(val: unknown, fallback: string): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed.toLowerCase() : fallback;
}

function sanitizeOverlayCues(raw: unknown): OverlayTextCue[] {
  if (!Array.isArray(raw)) return [];
  const out: OverlayTextCue[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<OverlayTextCue>;
    const text = typeof obj.text === 'string' ? obj.text.trim().slice(0, 220) : '';
    if (!text) continue;
    const id =
      typeof obj.id === 'string' && /^[a-zA-Z0-9_-]{2,40}$/.test(obj.id)
        ? obj.id
        : `cue_${crypto.randomBytes(4).toString('hex')}`;
    out.push({
      id,
      text,
      startDelaySec:
        typeof obj.startDelaySec === 'number' && Number.isFinite(obj.startDelaySec)
          ? Math.max(0, Math.min(3600, Math.round(obj.startDelaySec)))
          : 0,
      durationSec:
        typeof obj.durationSec === 'number' && Number.isFinite(obj.durationSec)
          ? Math.max(1, Math.min(600, Math.round(obj.durationSec)))
          : 10,
      gapSec:
        typeof obj.gapSec === 'number' && Number.isFinite(obj.gapSec)
          ? Math.max(0, Math.min(1800, Math.round(obj.gapSec)))
          : 20,
      repeatCount:
        typeof obj.repeatCount === 'number' && Number.isFinite(obj.repeatCount)
          ? Math.max(0, Math.min(50, Math.round(obj.repeatCount)))
          : 0,
    });
    if (out.length >= 8) break;
  }
  return out;
}
const VALID_TEMPLATES = new Set<SiteTemplateId>([
  'android-tv',
  'tod-cinema',
  'apple-glass',
  'stadium-gold',
  'neon-arena',
]);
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

const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const SAFE_UPLOAD_NAME_RE = /^wm_[a-f0-9]{16}\.(png|jpg|webp|gif)$/;

export function detectSafeImageExtension(buffer: Buffer): 'png' | 'jpg' | 'webp' | 'gif' | null {
  if (buffer.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpg';
  }
  // GIF: GIF87a or GIF89a
  if (
    buffer[0] === 0x47 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x38 &&
    (buffer[4] === 0x37 || buffer[4] === 0x39) &&
    buffer[5] === 0x61
  ) {
    return 'gif';
  }
  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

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
        const existingKey =
          typeof parsed.xApiKey === 'string' && parsed.xApiKey.trim().length >= 16
            ? parsed.xApiKey.trim()
            : '';
        const xApiKey = existingKey || generatePersistentApiKey();
        const loaded: StoredSiteFile = {
          config: mergedConfig,
          auth,
          xApiKey,
          updatedAt: parsed.updatedAt || new Date().toISOString(),
        };
        if (!existingKey) {
          this.persistSync(loaded);
        }
        return loaded;
      }
    } catch {
      // Fallback to defaults if file corrupt
    }

    const initial: StoredSiteFile = {
      config: { ...DEFAULT_PUBLIC_CONFIG },
      auth: getEnvOrDefaultAuth(),
      xApiKey: generatePersistentApiKey(),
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

  getXApiKey(): string {
    if (!this.state.xApiKey || this.state.xApiKey.trim().length < 16) {
      this.state.xApiKey = generatePersistentApiKey();
      this.state.updatedAt = new Date().toISOString();
      this.persistSync(this.state);
    }
    return this.state.xApiKey;
  }

  verifyXApiKey(candidate: string | undefined | null): boolean {
    if (!candidate || typeof candidate !== 'string') return false;
    const expected = this.getXApiKey();
    const a = Buffer.from(candidate.trim(), 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  regenerateXApiKey(): string {
    const nextKey = generatePersistentApiKey();
    this.state = {
      ...this.state,
      xApiKey: nextKey,
      updatedAt: new Date().toISOString(),
    };
    this.persistSync(this.state);
    return nextKey;
  }

  getAdminConfig(): AdminSiteConfig {
    return {
      ...this.state.config,
      adminUsername: this.getEffectiveUsername(),
      firecrawlConfigured: Boolean((process.env.FIRECRAWL_API_KEY || '').trim()),
      xApiKey: this.getXApiKey(),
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
      .map((c) => this.applyOverrideToChannel(mapCustomChannelToBroadcast(c)));
  }

  getCustomChannelById(channelId: string): BroadcastChannel | null {
    const found = this.state.config.customChannels.find((c) => c.id === channelId);
    return found ? this.applyOverrideToChannel(mapCustomChannelToBroadcast(found)) : null;
  }

  getChannelOverride(channelId: string): ChannelOverrideEntry | undefined {
    return this.state.config.channelOverrides?.[channelId];
  }

  applyOverrideToChannel(ch: BroadcastChannel): BroadcastChannel {
    const ov = this.state.config.channelOverrides?.[ch.id];
    if (!ov) return ch;
    return {
      ...ch,
      name: ov.name && ov.name.trim() ? ov.name.trim() : ch.name,
      logoUrl: ov.logoUrl !== undefined && ov.logoUrl.trim() ? ov.logoUrl.trim() : ch.logoUrl,
      preferredEngine: ov.preferredEngine || ch.preferredEngine,
    };
  }

  applyOverridesToChannels(list: BroadcastChannel[]): BroadcastChannel[] {
    const map = this.state.config.channelOverrides;
    if (!map || Object.keys(map).length === 0) return list;
    return list.map((ch) => this.applyOverrideToChannel(ch));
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
      copyrightText:
        patch.copyrightText !== undefined
          ? cleanString(patch.copyrightText, cur.copyrightText || '© 2027 ميمي - MEMI · جميع الحقوق محفوظة', 140)
          : cur.copyrightText || '© 2027 ميمي - MEMI · جميع الحقوق محفوظة',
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
      siteTemplate:
        patch.siteTemplate && VALID_TEMPLATES.has(patch.siteTemplate)
          ? patch.siteTemplate
          : cur.siteTemplate || 'android-tv',
      accentPreset:
        patch.accentPreset && VALID_ACCENTS.has(patch.accentPreset) ? patch.accentPreset : cur.accentPreset,
      motionEnabled: patch.motionEnabled !== undefined ? Boolean(patch.motionEnabled) : (cur.motionEnabled ?? true),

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
      watermarkX:
        typeof patch.watermarkX === 'number' && Number.isFinite(patch.watermarkX)
          ? Math.max(4, Math.min(96, Number(patch.watermarkX.toFixed(1))))
          : (cur.watermarkX ?? 93),
      watermarkY:
        typeof patch.watermarkY === 'number' && Number.isFinite(patch.watermarkY)
          ? Math.max(4, Math.min(96, Number(patch.watermarkY.toFixed(1))))
          : (cur.watermarkY ?? 8),
      watermarkOpacity:
        typeof patch.watermarkOpacity === 'number' && Number.isFinite(patch.watermarkOpacity)
          ? Math.max(0.15, Math.min(1, Number(patch.watermarkOpacity.toFixed(2))))
          : cur.watermarkOpacity,
      watermarkSize:
        patch.watermarkSize && VALID_SIZES.has(patch.watermarkSize) ? patch.watermarkSize : cur.watermarkSize,
      watermarkScale:
        typeof patch.watermarkScale === 'number' && Number.isFinite(patch.watermarkScale)
          ? Math.max(0.35, Math.min(3.2, Number(patch.watermarkScale.toFixed(2))))
          : (cur.watermarkScale ?? 1),
      watermarkAnimation:
        patch.watermarkAnimation && VALID_ANIMATIONS.has(patch.watermarkAnimation)
          ? patch.watermarkAnimation
          : (cur.watermarkAnimation || 'shine'),
      watermarkShowLabel:
        patch.watermarkShowLabel !== undefined ? Boolean(patch.watermarkShowLabel) : (cur.watermarkShowLabel ?? true),
      watermarkGlassBox:
        patch.watermarkGlassBox !== undefined ? Boolean(patch.watermarkGlassBox) : (cur.watermarkGlassBox ?? true),
      watermarkDisplayMode:
        patch.watermarkDisplayMode && VALID_WM_MODES.has(patch.watermarkDisplayMode)
          ? patch.watermarkDisplayMode
          : (cur.watermarkDisplayMode || 'always'),
      watermarkInitialDelaySec:
        typeof patch.watermarkInitialDelaySec === 'number' && Number.isFinite(patch.watermarkInitialDelaySec)
          ? Math.max(0, Math.min(300, Math.round(patch.watermarkInitialDelaySec)))
          : (cur.watermarkInitialDelaySec ?? 0),
      watermarkVisibleSec:
        typeof patch.watermarkVisibleSec === 'number' && Number.isFinite(patch.watermarkVisibleSec)
          ? Math.max(1, Math.min(300, Math.round(patch.watermarkVisibleSec)))
          : (cur.watermarkVisibleSec ?? 12),
      watermarkHiddenSec:
        typeof patch.watermarkHiddenSec === 'number' && Number.isFinite(patch.watermarkHiddenSec)
          ? Math.max(0, Math.min(600, Math.round(patch.watermarkHiddenSec)))
          : (cur.watermarkHiddenSec ?? 18),
      watermarkRepeatCount:
        typeof patch.watermarkRepeatCount === 'number' && Number.isFinite(patch.watermarkRepeatCount)
          ? Math.max(0, Math.min(50, Math.round(patch.watermarkRepeatCount)))
          : (cur.watermarkRepeatCount ?? 0),
      watermarkTransition:
        patch.watermarkTransition && VALID_WM_TRANSITIONS.has(patch.watermarkTransition)
          ? patch.watermarkTransition
          : (cur.watermarkTransition || 'fade'),

      overlayTextEnabled:
        patch.overlayTextEnabled !== undefined ? Boolean(patch.overlayTextEnabled) : (cur.overlayTextEnabled ?? false),
      overlayText:
        patch.overlayText !== undefined
          ? patch.overlayText.trim().slice(0, 300)
          : (cur.overlayText || ''),
      overlayTextStyle:
        patch.overlayTextStyle && VALID_OVERLAY_STYLES.has(patch.overlayTextStyle)
          ? patch.overlayTextStyle
          : (cur.overlayTextStyle || 'ticker'),
      overlayTextAnimation:
        patch.overlayTextAnimation && VALID_OVERLAY_ANIMS.has(patch.overlayTextAnimation)
          ? patch.overlayTextAnimation
          : (cur.overlayTextAnimation || 'marquee'),
      overlayTextPosition:
        patch.overlayTextPosition && VALID_OVERLAY_POSITIONS.has(patch.overlayTextPosition)
          ? patch.overlayTextPosition
          : (cur.overlayTextPosition || 'bottom-bar'),
      overlayTextX:
        typeof patch.overlayTextX === 'number' && Number.isFinite(patch.overlayTextX)
          ? Math.max(4, Math.min(96, Number(patch.overlayTextX.toFixed(1))))
          : (cur.overlayTextX ?? 50),
      overlayTextY:
        typeof patch.overlayTextY === 'number' && Number.isFinite(patch.overlayTextY)
          ? Math.max(4, Math.min(96, Number(patch.overlayTextY.toFixed(1))))
          : (cur.overlayTextY ?? 86),
      overlayTextSize:
        typeof patch.overlayTextSize === 'number' && Number.isFinite(patch.overlayTextSize)
          ? Math.max(10, Math.min(44, Math.round(patch.overlayTextSize)))
          : (cur.overlayTextSize ?? 16),
      overlayTextColor: cleanHexColor(patch.overlayTextColor, cur.overlayTextColor || '#ffffff'),
      overlayTextBgColor: cleanHexColor(patch.overlayTextBgColor, cur.overlayTextBgColor || '#090a14'),
      overlayTextBgOpacity:
        typeof patch.overlayTextBgOpacity === 'number' && Number.isFinite(patch.overlayTextBgOpacity)
          ? Math.max(0, Math.min(1, Number(patch.overlayTextBgOpacity.toFixed(2))))
          : (cur.overlayTextBgOpacity ?? 0.72),
      overlayTextOpacity:
        typeof patch.overlayTextOpacity === 'number' && Number.isFinite(patch.overlayTextOpacity)
          ? Math.max(0.15, Math.min(1, Number(patch.overlayTextOpacity.toFixed(2))))
          : (cur.overlayTextOpacity ?? 0.96),
      overlayTextBold:
        patch.overlayTextBold !== undefined ? Boolean(patch.overlayTextBold) : (cur.overlayTextBold ?? true),
      overlayTextDirection:
        patch.overlayTextDirection === 'ltr' || patch.overlayTextDirection === 'rtl'
          ? patch.overlayTextDirection
          : (cur.overlayTextDirection || 'rtl'),
      overlayTextDisplayMode:
        patch.overlayTextDisplayMode && VALID_WM_MODES.has(patch.overlayTextDisplayMode)
          ? patch.overlayTextDisplayMode
          : (cur.overlayTextDisplayMode || 'always'),
      overlayTextInitialDelaySec:
        typeof patch.overlayTextInitialDelaySec === 'number' && Number.isFinite(patch.overlayTextInitialDelaySec)
          ? Math.max(0, Math.min(300, Math.round(patch.overlayTextInitialDelaySec)))
          : (cur.overlayTextInitialDelaySec ?? 0),
      overlayTextVisibleSec:
        typeof patch.overlayTextVisibleSec === 'number' && Number.isFinite(patch.overlayTextVisibleSec)
          ? Math.max(1, Math.min(300, Math.round(patch.overlayTextVisibleSec)))
          : (cur.overlayTextVisibleSec ?? 12),
      overlayTextHiddenSec:
        typeof patch.overlayTextHiddenSec === 'number' && Number.isFinite(patch.overlayTextHiddenSec)
          ? Math.max(0, Math.min(600, Math.round(patch.overlayTextHiddenSec)))
          : (cur.overlayTextHiddenSec ?? 18),
      overlayTextRepeatCount:
        typeof patch.overlayTextRepeatCount === 'number' && Number.isFinite(patch.overlayTextRepeatCount)
          ? Math.max(0, Math.min(50, Math.round(patch.overlayTextRepeatCount)))
          : (cur.overlayTextRepeatCount ?? 0),
      overlayTextTransition:
        patch.overlayTextTransition && VALID_WM_TRANSITIONS.has(patch.overlayTextTransition)
          ? patch.overlayTextTransition
          : (cur.overlayTextTransition || 'fade'),
      overlayTextSpeedSec:
        typeof patch.overlayTextSpeedSec === 'number' && Number.isFinite(patch.overlayTextSpeedSec)
          ? Math.max(6, Math.min(60, Math.round(patch.overlayTextSpeedSec)))
          : (cur.overlayTextSpeedSec ?? 18),
      overlayTextCues:
        patch.overlayTextCues !== undefined ? sanitizeOverlayCues(patch.overlayTextCues) : (cur.overlayTextCues || []),

      defaultEngine:
        patch.defaultEngine && VALID_ENGINES.has(patch.defaultEngine) ? patch.defaultEngine : cur.defaultEngine,
      smartAbrEnabled:
        patch.smartAbrEnabled !== undefined ? Boolean(patch.smartAbrEnabled) : cur.smartAbrEnabled,
      maxQualityCap:
        patch.maxQualityCap && VALID_CAPS.has(patch.maxQualityCap) ? patch.maxQualityCap : cur.maxQualityCap,
      autoFailoverEnabled:
        patch.autoFailoverEnabled !== undefined ? Boolean(patch.autoFailoverEnabled) : cur.autoFailoverEnabled,
      lockPlayingStream:
        patch.lockPlayingStream !== undefined ? Boolean(patch.lockPlayingStream) : (cur.lockPlayingStream ?? true),
      watchdogEnabled:
        patch.watchdogEnabled !== undefined ? Boolean(patch.watchdogEnabled) : (cur.watchdogEnabled ?? true),
      fastScanEnabled:
        patch.fastScanEnabled !== undefined ? Boolean(patch.fastScanEnabled) : (cur.fastScanEnabled ?? true),
      prefetchOnHoverEnabled:
        patch.prefetchOnHoverEnabled !== undefined
          ? Boolean(patch.prefetchOnHoverEnabled)
          : (cur.prefetchOnHoverEnabled ?? true),
      autoPlayOnSelect:
        patch.autoPlayOnSelect !== undefined ? Boolean(patch.autoPlayOnSelect) : (cur.autoPlayOnSelect ?? true),
      defaultMuted: patch.defaultMuted !== undefined ? Boolean(patch.defaultMuted) : cur.defaultMuted,
      defaultVideoFit:
        patch.defaultVideoFit && VALID_VIDEO_FITS.has(patch.defaultVideoFit)
          ? patch.defaultVideoFit
          : (cur.defaultVideoFit || 'contain'),
      showPlayerTopBar:
        patch.showPlayerTopBar !== undefined ? Boolean(patch.showPlayerTopBar) : (cur.showPlayerTopBar ?? true),
      showPlayerEngineBar:
        patch.showPlayerEngineBar !== undefined ? Boolean(patch.showPlayerEngineBar) : (cur.showPlayerEngineBar ?? true),
      showPlayerDock:
        patch.showPlayerDock !== undefined ? Boolean(patch.showPlayerDock) : (cur.showPlayerDock ?? true),
      showPlayerBottomControls:
        patch.showPlayerBottomControls !== undefined ? Boolean(patch.showPlayerBottomControls) : (cur.showPlayerBottomControls ?? true),
      allowFullscreen:
        patch.allowFullscreen !== undefined ? Boolean(patch.allowFullscreen) : (cur.allowFullscreen ?? true),
      allowPiP:
        patch.allowPiP !== undefined ? Boolean(patch.allowPiP) : (cur.allowPiP ?? true),
      allowFitToggle:
        patch.allowFitToggle !== undefined ? Boolean(patch.allowFitToggle) : (cur.allowFitToggle ?? true),
      allowVolumeControl:
        patch.allowVolumeControl !== undefined ? Boolean(patch.allowVolumeControl) : (cur.allowVolumeControl ?? true),
      autoHideControlsSec:
        typeof patch.autoHideControlsSec === 'number' && Number.isFinite(patch.autoHideControlsSec)
          ? Math.max(0, Math.min(30, Math.round(patch.autoHideControlsSec)))
          : (cur.autoHideControlsSec ?? 4),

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

  setChannelOverride(
    channelId: string,
    patch: Partial<ChannelOverrideEntry>
  ): ChannelOverrideEntry {
    const cleanId = String(channelId || '').trim().slice(0, 120);
    if (!cleanId || !/^[a-zA-Z0-9._-]{2,120}$/.test(cleanId)) {
      throw new Error('معرف القناة غير صالح');
    }
    const currentMap = { ...(this.state.config.channelOverrides || {}) };
    const existing = currentMap[cleanId] || { channelId: cleanId };

    const nextName =
      patch.name !== undefined ? cleanString(patch.name, '', 120) : existing.name;
    let nextLogo = existing.logoUrl;
    if (patch.logoUrl !== undefined) {
      const trimmed = String(patch.logoUrl || '').trim();
      if (!trimmed) {
        nextLogo = '';
      } else if (trimmed.startsWith('data:')) {
        throw new Error('يجب رفع الصورة أولاً بدلاً من تخزين رابط base64');
      } else if (isSafeAssetOrUrl(trimmed)) {
        nextLogo = trimmed.slice(0, 1024);
      } else {
        throw new Error('رابط أيقونة القناة غير صالح');
      }
    }
    const nextEngine =
      patch.preferredEngine !== undefined
        ? VALID_ENGINES.has(patch.preferredEngine)
          ? patch.preferredEngine
          : undefined
        : existing.preferredEngine;

    const entry: ChannelOverrideEntry = {
      channelId: cleanId,
      ...(nextName ? { name: nextName } : {}),
      ...(nextLogo !== undefined && nextLogo !== '' ? { logoUrl: nextLogo } : {}),
      ...(nextEngine ? { preferredEngine: nextEngine } : {}),
      updatedAt: new Date().toISOString(),
    };

    if (!entry.name && !entry.logoUrl && !entry.preferredEngine) {
      delete currentMap[cleanId];
    } else {
      currentMap[cleanId] = entry;
    }

    this.state = {
      ...this.state,
      config: {
        ...this.state.config,
        channelOverrides: currentMap,
      },
      updatedAt: new Date().toISOString(),
    };
    this.persistSync(this.state);
    return entry;
  }

  deleteChannelOverride(channelId: string): boolean {
    const cleanId = String(channelId || '').trim();
    const currentMap = { ...(this.state.config.channelOverrides || {}) };
    if (!(cleanId in currentMap)) return false;
    delete currentMap[cleanId];
    this.state = {
      ...this.state,
      config: {
        ...this.state.config,
        channelOverrides: currentMap,
      },
      updatedAt: new Date().toISOString(),
    };
    this.persistSync(this.state);
    return true;
  }

  applyBulkPreferredEngines(assignments: Record<string, PlayerEngineId>): Record<string, ChannelOverrideEntry> {
    const currentMap = { ...(this.state.config.channelOverrides || {}) };
    const now = new Date().toISOString();
    for (const [rawId, engine] of Object.entries(assignments)) {
      const cleanId = rawId.trim().slice(0, 120);
      if (!cleanId || !/^[a-zA-Z0-9._-]{2,120}$/.test(cleanId)) continue;
      if (!VALID_ENGINES.has(engine)) continue;
      const existing = currentMap[cleanId] || { channelId: cleanId };
      currentMap[cleanId] = {
        ...existing,
        channelId: cleanId,
        preferredEngine: engine,
        updatedAt: now,
      };
    }
    this.state = {
      ...this.state,
      config: {
        ...this.state.config,
        channelOverrides: currentMap,
      },
      updatedAt: now,
    };
    this.persistSync(this.state);
    return currentMap;
  }

  replaceAllCustomChannels(channels: CustomChannelEntry[]): void {
    const valid: CustomChannelEntry[] = [];
    for (const ch of channels.slice(0, 150)) {
      try {
        const name = cleanString(ch.name, '', 80);
        const servers = (Array.isArray(ch.servers) ? ch.servers : [])
          .map((s) => sanitizeServerEntry(s))
          .filter((s): s is ExtraServerEntry => s !== null);
        if (!name || servers.length === 0) continue;
        const id =
          typeof ch.id === 'string' && /^[a-zA-Z0-9_-]{2,80}$/.test(ch.id)
            ? ch.id
            : `custom_ch_${crypto.randomBytes(5).toString('hex')}`;
        valid.push({
          id,
          name,
          topicId: cleanString(ch.topicId, 'bein_sport', 80),
          type: ch.type === 'radio' ? 'radio' : 'tv',
          logoUrl: ch.logoUrl && isSafeAssetOrUrl(ch.logoUrl) ? ch.logoUrl.trim().slice(0, 1024) : '',
          featured: Boolean(ch.featured),
          servers,
        });
      } catch {
        // skip malformed entry
      }
    }
    this.state = {
      ...this.state,
      config: {
        ...this.state.config,
        customChannels: valid,
      },
      updatedAt: new Date().toISOString(),
    };
    this.persistSync(this.state);
  }

  replaceAllChannelOverrides(overrides: Record<string, ChannelOverrideEntry>): void {
    const nextMap: Record<string, ChannelOverrideEntry> = {};
    for (const [rawId, entry] of Object.entries(overrides || {})) {
      const cleanId = rawId.trim().slice(0, 120);
      if (!cleanId || !/^[a-zA-Z0-9._-]{2,120}$/.test(cleanId)) continue;
      if (!entry || typeof entry !== 'object') continue;
      const name = entry.name ? cleanString(entry.name, '', 120) : undefined;
      const logoUrl =
        entry.logoUrl && !entry.logoUrl.startsWith('data:') && isSafeAssetOrUrl(entry.logoUrl)
          ? entry.logoUrl.trim().slice(0, 1024)
          : undefined;
      const preferredEngine =
        entry.preferredEngine && VALID_ENGINES.has(entry.preferredEngine)
          ? entry.preferredEngine
          : undefined;
      if (!name && !logoUrl && !preferredEngine) continue;
      nextMap[cleanId] = {
        channelId: cleanId,
        ...(name ? { name } : {}),
        ...(logoUrl ? { logoUrl } : {}),
        ...(preferredEngine ? { preferredEngine } : {}),
        updatedAt: entry.updatedAt || new Date().toISOString(),
      };
    }
    this.state = {
      ...this.state,
      config: {
        ...this.state.config,
        channelOverrides: nextMap,
      },
      updatedAt: new Date().toISOString(),
    };
    this.persistSync(this.state);
  }

  replaceAllExtraServers(extraServers: Record<string, ExtraServerEntry[]>): void {
    const nextMap: Record<string, ExtraServerEntry[]> = {};
    for (const [rawId, list] of Object.entries(extraServers || {})) {
      const cleanId = rawId.trim().slice(0, 120);
      if (!cleanId || !/^[a-zA-Z0-9._-]{2,120}$/.test(cleanId)) continue;
      if (!Array.isArray(list)) continue;
      const valid = list
        .slice(0, 20)
        .map((s) => sanitizeServerEntry(s))
        .filter((s): s is ExtraServerEntry => s !== null);
      if (valid.length > 0) {
        nextMap[cleanId] = valid;
      }
    }
    this.state = {
      ...this.state,
      config: {
        ...this.state.config,
        extraServers: nextMap,
      },
      updatedAt: new Date().toISOString(),
    };
    this.persistSync(this.state);
  }

  saveUploadedLogo(dataUrlOrBase64: string): { url: string; filename: string; sizeBytes: number } {
    const raw = dataUrlOrBase64.trim();
    if (!raw) throw new Error('ملف الصورة فارغ');
    const commaIdx = raw.indexOf(',');
    const base64Payload = raw.startsWith('data:') && commaIdx !== -1 ? raw.slice(commaIdx + 1) : raw;
    if (!/^[A-Za-z0-9+/=\s]+$/.test(base64Payload)) {
      throw new Error('صيغة بيانات الصورة غير صالحة');
    }
    const buf = Buffer.from(base64Payload.replace(/\s+/g, ''), 'base64');
    if (buf.length === 0 || buf.length > MAX_LOGO_BYTES) {
      throw new Error('حجم الصورة يجب أن يكون أقل من 2 ميجابايت');
    }
    const ext = detectSafeImageExtension(buf);
    if (!ext) {
      throw new Error('يُسمح فقط بصور PNG أو JPG أو WebP أو GIF');
    }
    ensureDataDir();
    const filename = `wm_${crypto.randomBytes(8).toString('hex')}.${ext}`;
    const fullPath = path.resolve(UPLOADS_DIR, filename);
    if (!fullPath.startsWith(UPLOADS_DIR + path.sep)) {
      throw new Error('مسار التخزين غير صالح');
    }
    const tmpPath = `${fullPath}.tmp`;
    fs.writeFileSync(tmpPath, buf);
    fs.renameSync(tmpPath, fullPath);
    return {
      url: `/api/uploads/${filename}`,
      filename,
      sizeBytes: buf.length,
    };
  }

  getUploadedLogoPath(filename: string): string | null {
    const clean = path.basename(String(filename || '').trim());
    if (!SAFE_UPLOAD_NAME_RE.test(clean)) return null;
    const resolved = path.resolve(UPLOADS_DIR, clean);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep)) return null;
    if (!fs.existsSync(resolved)) return null;
    return resolved;
  }
}

export const adminStore = new AdminStore();
