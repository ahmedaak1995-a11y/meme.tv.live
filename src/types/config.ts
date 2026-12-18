import type { PlayerEngineId, StreamSource } from './broadcast';

export type WatermarkPosition =
  | 'top-right'
  | 'top-left'
  | 'bottom-right'
  | 'bottom-left'
  | 'center'
  | 'custom';

export type WatermarkSize = 'sm' | 'md' | 'lg';

export type WatermarkAnimation =
  | 'none'
  | 'pulse'
  | 'float'
  | 'shine'
  | 'glow'
  | 'bounce'
  | 'tv-bug'
  | 'sweep';

export type SiteTemplateId =
  | 'android-tv'
  | 'tod-cinema'
  | 'apple-glass'
  | 'stadium-gold'
  | 'neon-arena';

export type AccentPreset = 'violet' | 'emerald' | 'amber' | 'cyan' | 'rose';

export type QualityCapOption = 'auto' | '2160' | '1080' | '720' | '480';

export interface ExtraServerEntry {
  id: string;
  label: string;
  url: string;
  format: 'hls' | 'dash' | 'audio' | 'iframe';
  qualityTag: string;
  referer?: string;
  userAgent?: string;
  kidHex?: string;
  keyHex?: string;
}

export interface CustomChannelEntry {
  id: string;
  name: string;
  topicId: string;
  type: 'tv' | 'radio';
  logoUrl: string;
  featured?: boolean;
  servers: ExtraServerEntry[];
}

export interface PublicSiteConfig {
  siteName: string;
  siteBrandTag: string;
  siteSubtitle: string;
  copyrightText: string;
  logoUrl: string;
  splashEnabled: boolean;
  splashPosterUrl: string;
  splashDurationMs: number;
  heroTitle: string;
  heroSubtitle: string;
  siteTemplate: SiteTemplateId;
  accentPreset: AccentPreset;
  motionEnabled: boolean;

  // Player watermark logo (always visible across all engines, uploadable + free drag + animated packs)
  watermarkEnabled: boolean;
  watermarkUrl: string;
  watermarkPosition: WatermarkPosition;
  watermarkX: number; // 0-100 % when custom
  watermarkY: number; // 0-100 % when custom
  watermarkOpacity: number;
  watermarkSize: WatermarkSize;
  watermarkAnimation: WatermarkAnimation;
  watermarkShowLabel: boolean;

  // Playback & smart adaptive quality + stream stability lock
  defaultEngine: PlayerEngineId;
  smartAbrEnabled: boolean;
  maxQualityCap: QualityCapOption;
  autoFailoverEnabled: boolean;
  lockPlayingStream: boolean;
  autoPlayOnSelect: boolean;
  defaultMuted: boolean;

  // Source & silent auto-sync
  fgCode: string;
  autoAcceptTerms: boolean;
  syncIntervalSeconds: number;
  useFirecrawlIfAvailable: boolean;
  defaultTopicId: string;

  // Curation / deletion controls
  pinnedTopicIds: string[];
  hiddenTopicIds: string[];
  hiddenChannelIds: string[];
  featuredChannelIds: string[];

  // Admin-added channels & extra backup servers
  customChannels: CustomChannelEntry[];
  extraServers: Record<string, ExtraServerEntry[]>;
}

export interface AdminSiteConfig extends PublicSiteConfig {
  adminUsername: string;
  firecrawlConfigured: boolean;
  updatedAt: string;
}

export interface CrawlerSnapshot {
  running: boolean;
  phase: 'idle' | 'settings' | 'topics' | 'channels' | 'servers' | 'done' | 'error';
  fgCode: string;
  startedAt: string | null;
  finishedAt: string | null;
  lastSuccessAt: string | null;
  tvTopicsCount: number;
  radioTopicsCount: number;
  channelsIndexed: number;
  channelsWithServers: number;
  totalServersResolved: number;
  verifiedServersCount: number;
  firecrawlHits: number;
  errorsCount: number;
  lastError: string | null;
  recentLogs: Array<{ ts: string; message: string }>;
  firecrawlConfigured: boolean;
}

export type StreamSourceWithAdmin = StreamSource & {
  isCustom?: boolean;
};
