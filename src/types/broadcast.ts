export type BroadcastKind = 'tv' | 'radio';

export type PlayerEngineId =
  | 'auto'
  | 'clappr'
  | 'hlsjs'
  | 'shaka'
  | 'html5'
  | 'webplayer'
  | 'embed';

export interface BroadcastTopic {
  id: string;
  name: string;
  iconUrl: string;
}

export interface StreamClearKey {
  kidHex: string;
  keyHex: string;
}

export interface StreamQualityVariant {
  id: string;
  label: string;
  tag: string;
  height?: number;
  bandwidth?: number;
  url: string;
  proxiedUrl: string;
}

export interface StreamSource {
  id: string;
  label: string;
  tag?: string;
  qualityTag?: string;
  format: 'hls' | 'dash' | 'audio' | 'iframe' | 'direct';
  url: string;
  proxiedUrl: string;
  headers: Record<string, string>;
  acceptSSL: boolean;
  clearKey?: StreamClearKey;
  isPrimary?: boolean;
  status?: 'verified' | 'embed' | 'backup';
  officialPlayerUrl?: string;
  qualityVariants?: StreamQualityVariant[];
  latencyMs?: number;
  probeHealthy?: boolean;
  probedAt?: string;
  originHost?: string;
  isIndependentHost?: boolean;
  compatibleEngines?: PlayerEngineId[];
  recommendedEngine?: PlayerEngineId;
  engineLatencyEstimates?: Record<string, number>;
}

export interface BroadcastChannel {
  id: string;
  name: string;
  topicId: string;
  type: BroadcastKind;
  logoUrl: string;
  rawUrl: string;
  agent: string;
  backupRaw: string;
  sources: StreamSource[];
  preferredEngine?: PlayerEngineId;
}

export interface ChannelStreamsPayload {
  channel?: BroadcastChannel;
  sources: StreamSource[];
  officialPlayerUrl?: string | null;
  primarySourceIndex?: number;
  updatedAt: string;
  cached?: boolean;
}

export interface SyncStatus {
  fgCode: string;
  activated: boolean;
  termsBypassed: boolean;
  liveServerUrl: string;
  tvTopicsCount: number;
  radioTopicsCount: number;
  lastSyncedAt: string;
  syncIntervalSeconds: number;
  settingsAgeSeconds: number;
}
