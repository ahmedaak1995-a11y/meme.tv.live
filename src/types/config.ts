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
  | 'sweep'
  | 'neon-ring'
  | 'cinematic-fade';

export type WatermarkDisplayMode = 'always' | 'interval' | 'timed';

export type WatermarkTransition = 'fade' | 'slide' | 'zoom' | 'blur';

export type OverlayTextStyle = 'badge' | 'ticker' | 'lower-third' | 'floating' | 'banner';

export type OverlayTextAnimation =
  | 'none'
  | 'marquee'
  | 'marquee-ltr'
  | 'pulse'
  | 'glow'
  | 'bounce'
  | 'shimmer'
  | 'wave';

export type OverlayTextPosition =
  | 'top-right'
  | 'top-left'
  | 'bottom-right'
  | 'bottom-left'
  | 'top-bar'
  | 'bottom-bar'
  | 'center'
  | 'custom';

export type VideoFitMode = 'contain' | 'cover' | 'fill';

export interface OverlayTextCue {
  id: string;
  text: string;
  startDelaySec: number; // 0 - 3600
  durationSec: number; // 1 - 600
  gapSec: number; // 0 - 1800
  repeatCount: number; // 0 = unlimited, 1 - 50
}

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

export interface ChannelOverrideEntry {
  channelId: string;
  name?: string;
  logoUrl?: string;
  preferredEngine?: PlayerEngineId;
  updatedAt?: string;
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
  watermarkScale?: number; // 0.35 - 3.2 free scale multiplier
  watermarkAnimation: WatermarkAnimation;
  watermarkShowLabel: boolean;
  watermarkGlassBox?: boolean; // false = clean transparent floating logo (ideal after bg removal)
  watermarkDisplayMode?: WatermarkDisplayMode; // 'always' | 'interval' | 'timed'
  watermarkInitialDelaySec?: number; // 0 - 300s
  watermarkVisibleSec?: number; // 1 - 300s
  watermarkHiddenSec?: number; // 0 - 600s
  watermarkRepeatCount?: number; // 0 = unlimited, 1 - 50
  watermarkTransition?: WatermarkTransition; // 'fade' | 'slide' | 'zoom' | 'blur'

  // Broadcast Player Text Overlay + Multiple Timed Cues
  overlayTextEnabled?: boolean;
  overlayText?: string;
  overlayTextStyle?: OverlayTextStyle;
  overlayTextAnimation?: OverlayTextAnimation;
  overlayTextPosition?: OverlayTextPosition;
  overlayTextX?: number; // 4 - 96 %
  overlayTextY?: number; // 4 - 96 %
  overlayTextSize?: number; // 10 - 44 px
  overlayTextColor?: string; // hex #RRGGBB
  overlayTextBgColor?: string; // hex #RRGGBB
  overlayTextBgOpacity?: number; // 0 - 1
  overlayTextOpacity?: number; // 0.15 - 1
  overlayTextBold?: boolean;
  overlayTextDirection?: 'rtl' | 'ltr';
  overlayTextDisplayMode?: WatermarkDisplayMode;
  overlayTextInitialDelaySec?: number; // 0 - 300
  overlayTextVisibleSec?: number; // 1 - 300
  overlayTextHiddenSec?: number; // 0 - 600
  overlayTextRepeatCount?: number; // 0 = unlimited, 1 - 50
  overlayTextTransition?: WatermarkTransition;
  overlayTextSpeedSec?: number; // 6 - 60s marquee duration
  overlayTextCues?: OverlayTextCue[]; // optional multi-slot scheduled texts

  // Full Player Controls Suite (Desktop / Tablet / Mobile / Smart TV / Fullscreen)
  defaultEngine: PlayerEngineId;
  smartAbrEnabled: boolean;
  maxQualityCap: QualityCapOption;
  autoFailoverEnabled: boolean;
  lockPlayingStream: boolean;
  watchdogEnabled?: boolean;
  fastScanEnabled?: boolean;
  prefetchOnHoverEnabled?: boolean;
  autoPlayOnSelect: boolean;
  defaultMuted: boolean;
  defaultVideoFit?: VideoFitMode;
  showPlayerTopBar?: boolean;
  showPlayerEngineBar?: boolean;
  showPlayerDock?: boolean;
  showPlayerBottomControls?: boolean;
  allowFullscreen?: boolean;
  allowPiP?: boolean;
  allowFitToggle?: boolean;
  allowVolumeControl?: boolean;
  autoHideControlsSec?: number; // 0 = always visible, 2 - 30s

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

  // Admin-added channels, extra backup servers & per-channel overrides (rename, icon, best player)
  customChannels: CustomChannelEntry[];
  extraServers: Record<string, ExtraServerEntry[]>;
  channelOverrides?: Record<string, ChannelOverrideEntry>;
}

export interface AdminSiteConfig extends PublicSiteConfig {
  adminUsername: string;
  firecrawlConfigured: boolean;
  xApiKey: string;
  updatedAt: string;
}

export interface BeinRepairChannelReport {
  channelId: string;
  name: string;
  totalServers: number;
  healthyServers: number;
  repairedCount: number;
  fastestLatencyMs: number;
  recommendedEngine: PlayerEngineId;
  fastestFormat: string;
  status: 'ready' | 'fallback' | 'empty';
}

export interface BeinRepairSummary {
  running: boolean;
  lastRunAt: string | null;
  totalChannels: number;
  readyChannels: number;
  fallbackChannels: number;
  repairedServersTotal: number;
  avgFastestLatencyMs: number;
  durationMs: number;
  channels: BeinRepairChannelReport[];
  lastError: string | null;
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
