import type { PlayerEngineId, StreamSource } from '../types/broadcast';

export type ConcretePlayerEngine = Exclude<PlayerEngineId, 'auto'>;

export interface PlayerEngineMeta {
  id: ConcretePlayerEngine;
  label: string;
  shortLabel: string;
  capabilityNote: string;
}

export interface PlaybackPlanStep {
  sourceIndex: number;
  source: StreamSource;
  engine: ConcretePlayerEngine;
  score: number;
}

export const ENGINE_META: Record<ConcretePlayerEngine, PlayerEngineMeta> = {
  hlsjs: {
    id: 'hlsjs',
    label: 'HLS التكيّفي',
    shortLabel: 'HLS',
    capabilityNote: 'أسرع تشغيل تلقائي لبث M3U8 مع تدرّج الجودة',
  },
  shaka: {
    id: 'shaka',
    label: 'Shaka DRM',
    shortLabel: 'Shaka',
    capabilityNote: 'متخصص لبث DASH وفك تشفير ClearKey',
  },
  clappr: {
    id: 'clappr',
    label: 'Clappr الموحّد',
    shortLabel: 'Clappr',
    capabilityNote: 'مشغل ويب متكامل احتياطي لبث HLS و DASH',
  },
  html5: {
    id: 'html5',
    label: 'المشغل الأصلي',
    shortLabel: 'Native',
    capabilityNote: 'تشغيل مباشر بأقل استهلاك للبطارية والمعالج',
  },
  webplayer: {
    id: 'webplayer',
    label: 'مشغل المصدر',
    shortLabel: 'Source',
    capabilityNote: 'المشغل الرسمي المستخرج من المصدر الرئيسي',
  },
  embed: {
    id: 'embed',
    label: 'إطار مضمّن',
    shortLabel: 'Embed',
    capabilityNote: 'تضمين مباشر للسيرفرات المحمية',
  },
};

export const ENGINE_LABELS: Record<PlayerEngineId, string> = {
  auto: 'تلقائي سريع',
  clappr: 'Clappr',
  hlsjs: 'HLS.js',
  shaka: 'Shaka',
  html5: 'Native',
  webplayer: 'المصدر',
  embed: 'Embed',
};

export function supportsNativeHlsInBrowser(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const v = document.createElement('video');
    return Boolean(
      v.canPlayType('application/vnd.apple.mpegurl') ||
        v.canPlayType('application/x-mpegURL')
    );
  } catch {
    return false;
  }
}

export function supportsManagedMediaSource(): boolean {
  if (typeof window === 'undefined') return true;
  return Boolean(
    window.MediaSource ||
      (window as unknown as { ManagedMediaSource?: unknown }).ManagedMediaSource
  );
}

/**
 * Computes every genuinely compatible engine for a given stream source in strict
 * reliability & startup-speed order based on format, DRM, audio/video mode, and browser support.
 */
export function getCompatibleEngines(
  source: StreamSource | null,
  isRadioOrAudio: boolean
): ConcretePlayerEngine[] {
  if (!source) return [];

  const format = (source.format || '').toLowerCase();
  const urlLower = (source.url || '').toLowerCase();
  const hasClearKey = Boolean(source.clearKey?.kidHex && source.clearKey?.keyHex);
  const hasOfficial = Boolean(source.officialPlayerUrl);
  const hasMse = supportsManagedMediaSource();
  const hasNativeHls = supportsNativeHlsInBrowser();

  if (format === 'iframe') {
    const engines: ConcretePlayerEngine[] = ['embed'];
    if (hasOfficial) engines.push('webplayer');
    return engines;
  }

  if (isRadioOrAudio || format === 'audio') {
    const engines: ConcretePlayerEngine[] = [];
    if (urlLower.includes('.m3u8') || format === 'hls') {
      if (hasMse) engines.push('hlsjs');
      engines.push('html5', 'clappr');
    } else {
      engines.push('html5');
      if (hasMse) engines.push('clappr');
    }
    if (hasOfficial) engines.push('webplayer');
    return Array.from(new Set(engines));
  }

  if (format === 'dash' || urlLower.includes('.mpd')) {
    const engines: ConcretePlayerEngine[] = [];
    if (hasMse) {
      engines.push('shaka', 'clappr');
    } else if (hasOfficial) {
      engines.push('webplayer');
    }
    if (hasClearKey && !engines.includes('shaka') && hasMse) {
      engines.unshift('shaka');
    }
    if (hasOfficial && !engines.includes('webplayer')) engines.push('webplayer');
    engines.push('embed');
    return Array.from(new Set(engines));
  }

  if (format === 'hls' || urlLower.includes('.m3u8')) {
    const engines: ConcretePlayerEngine[] = [];
    if (hasMse) {
      engines.push('hlsjs', 'clappr', 'shaka', 'html5');
    } else if (hasNativeHls) {
      engines.push('html5', 'hlsjs', 'clappr', 'shaka');
    } else {
      engines.push('html5', 'hlsjs');
    }
    if (hasOfficial) engines.push('webplayer');
    return Array.from(new Set(engines));
  }

  // Direct MP4 / TS / Video
  const engines: ConcretePlayerEngine[] = ['html5'];
  if (hasMse) engines.push('clappr', 'shaka');
  if (hasOfficial) engines.push('webplayer');
  return Array.from(new Set(engines));
}

export function resolveInitialEngine(
  preferred: PlayerEngineId,
  source: StreamSource | null,
  isRadioOrAudio: boolean
): ConcretePlayerEngine | null {
  const compatible = getCompatibleEngines(source, isRadioOrAudio);
  if (compatible.length === 0) return null;
  if (preferred !== 'auto' && compatible.includes(preferred)) {
    return preferred;
  }
  return compatible[0];
}

export function getNextFallbackEngine(
  source: StreamSource | null,
  isRadioOrAudio: boolean,
  triedEngines: ConcretePlayerEngine[],
  allowWebPlayerFallback = false
): ConcretePlayerEngine | null {
  const compatible = getCompatibleEngines(source, isRadioOrAudio).filter((eng) =>
    allowWebPlayerFallback ? true : eng !== 'webplayer'
  );
  const triedSet = new Set(triedEngines);
  for (const eng of compatible) {
    if (!triedSet.has(eng)) {
      return eng;
    }
  }
  return null;
}

/**
 * Generates a ranked compatibility failover plan across all available servers and their
 * compatible engines so playback switching is deterministic, fast, and seamless.
 */
export function buildPlaybackCompatibilityPlan(
  sources: StreamSource[],
  isRadioOrAudio: boolean,
  preferredEngine: PlayerEngineId = 'auto'
): PlaybackPlanStep[] {
  const steps: PlaybackPlanStep[] = [];

  sources.forEach((source, sourceIndex) => {
    const engines = getCompatibleEngines(source, isRadioOrAudio);
    const orderedEngines = [...engines];

    if (preferredEngine !== 'auto') {
      const idx = orderedEngines.indexOf(preferredEngine);
      if (idx > 0) {
        orderedEngines.splice(idx, 1);
        orderedEngines.unshift(preferredEngine);
      }
    } else if (
      source.recommendedEngine &&
      source.recommendedEngine !== 'auto' &&
      orderedEngines.includes(source.recommendedEngine as ConcretePlayerEngine)
    ) {
      const rec = source.recommendedEngine as ConcretePlayerEngine;
      const idx = orderedEngines.indexOf(rec);
      if (idx > 0) {
        orderedEngines.splice(idx, 1);
        orderedEngines.unshift(rec);
      }
    }

    const baseServerScore =
      (source.probeHealthy === true ? 1200 : source.probeHealthy === undefined ? 500 : -600) +
      (source.status === 'verified' ? 400 : source.status === 'embed' ? 200 : 0) +
      (source.isIndependentHost ? 120 : 0) +
      (typeof source.latencyMs === 'number' && source.latencyMs > 0
        ? Math.max(0, 350 - Math.round(source.latencyMs / 3))
        : 100);

    orderedEngines.forEach((engine, engOrder) => {
      steps.push({
        sourceIndex,
        source,
        engine,
        score: baseServerScore - engOrder * 40,
      });
    });
  });

  return steps.sort((a, b) => b.score - a.score);
}

export function formatResolutionBadge(height?: number, bandwidth?: number): {
  tag: string;
  label: string;
} {
  if (height && height > 0) {
    if (height >= 2000) return { tag: '4K', label: `4K · ${height}p` };
    if (height >= 1000) return { tag: 'FHD', label: `FHD · ${height}p` };
    if (height >= 700) return { tag: 'HD', label: `HD · ${height}p` };
    if (height >= 450) return { tag: 'SD', label: `SD · ${height}p` };
    return { tag: 'SD', label: `${height}p` };
  }
  if (bandwidth && bandwidth > 0) {
    if (bandwidth >= 10_000_000) return { tag: '4K', label: '4K' };
    if (bandwidth >= 3_800_000) return { tag: 'FHD', label: 'FHD 1080p' };
    if (bandwidth >= 1_600_000) return { tag: 'HD', label: 'HD 720p' };
    return { tag: 'SD', label: 'SD' };
  }
  return { tag: 'HD', label: 'تلقائي' };
}
