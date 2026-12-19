import type { BroadcastKind, PlayerEngineId, StreamSource } from '../src/types/broadcast.ts';

export interface PlayerOptimizationResult {
  channelId: string;
  preferredEngine: PlayerEngineId;
  reason: string;
  primaryFormat: string;
  sourcesCount: number;
  hasClearKey: boolean;
}

export interface PlayerOptimizationSummary {
  totalEvaluated: number;
  updatedCount: number;
  countsByEngine: Record<string, number>;
  results: PlayerOptimizationResult[];
  ranAt: string;
}

/**
 * Pure heuristic selecting the most reliable, lowest-latency playback engine
 * for a channel based on its resolved stream sources and type.
 */
export function chooseBestEngineForSources(
  sources: StreamSource[],
  type: BroadcastKind = 'tv'
): { engine: PlayerEngineId; reason: string; primaryFormat: string; hasClearKey: boolean } {
  if (!sources || sources.length === 0) {
    return {
      engine: type === 'radio' ? 'html5' : 'auto',
      reason: 'لا توجد سيرفرات مفهرسة حالياً — وضع تلقائي',
      primaryFormat: 'unknown',
      hasClearKey: false,
    };
  }

  // Prefer verified non-iframe sources first, then any non-iframe source
  const nonIframe = sources.filter((s) => s.format !== 'iframe');
  const verifiedDirect = nonIframe.filter((s) => s.status === 'verified');
  const primaryPool = verifiedDirect.length > 0 ? verifiedDirect : nonIframe;

  // Check if any source has ClearKey DRM DASH
  const clearKeyDash = primaryPool.find((s) => s.format === 'dash' && s.clearKey?.kidHex && s.clearKey?.keyHex);
  if (clearKeyDash) {
    return {
      engine: 'shaka',
      reason: 'بث DASH مشفّر بـ ClearKey — Shaka Player الأفضل لفك التشفير',
      primaryFormat: 'dash',
      hasClearKey: true,
    };
  }

  // Radio or pure audio stream
  const audioSource = primaryPool.find((s) => s.format === 'audio');
  if (type === 'radio' || (primaryPool.length > 0 && primaryPool.every((s) => s.format === 'audio'))) {
    const hlsAudio = primaryPool.find((s) => s.format === 'hls' || s.url.toLowerCase().includes('.m3u8'));
    if (hlsAudio) {
      return {
        engine: 'hlsjs',
        reason: 'إذاعة ببث HLS — HLS.js يضمن أقل انقطاع',
        primaryFormat: 'hls',
        hasClearKey: false,
      };
    }
    return {
      engine: 'html5',
      reason: 'بث صوتي مباشر — HTML5 الأخف والأسرع',
      primaryFormat: audioSource?.format || 'audio',
      hasClearKey: false,
    };
  }

  // Standard HLS stream (prefer HLS.js for ABR + fast segment switching)
  const hlsSource = primaryPool.find((s) => s.format === 'hls');
  if (hlsSource) {
    return {
      engine: 'hlsjs',
      reason: 'بث HLS متكيّف — HLS.js يوفر استقرار وجودة تلقائية ذكية',
      primaryFormat: 'hls',
      hasClearKey: false,
    };
  }

  // Unencrypted DASH stream (Shaka handles MPD cleanly)
  const dashSource = primaryPool.find((s) => s.format === 'dash');
  if (dashSource) {
    return {
      engine: 'shaka',
      reason: 'بث DASH مباشر — Shaka Player الأنسب لقراءة MPD',
      primaryFormat: 'dash',
      hasClearKey: false,
    };
  }

  // Direct MP4 / TS / Video
  const directSource = primaryPool.find((s) => s.format === 'direct');
  if (directSource) {
    return {
      engine: 'html5',
      reason: 'بث فيديو مباشر — HTML5 الأسرع تشغيلاً',
      primaryFormat: 'direct',
      hasClearKey: false,
    };
  }

  // Iframe-only fallback
  const iframeWithOfficial = sources.find((s) => Boolean(s.officialPlayerUrl));
  if (iframeWithOfficial) {
    return {
      engine: 'webplayer',
      reason: 'يتوفر مشغل ويب رسمي — webplayer الأكثر توافقاً',
      primaryFormat: 'iframe',
      hasClearKey: false,
    };
  }

  return {
    engine: 'embed',
    reason: 'سيرفر إطار مضمّن فقط — embed للعرض المباشر',
    primaryFormat: 'iframe',
    hasClearKey: false,
  };
}

/**
 * Evaluate a list of channels with their sources and return optimal engine map + summary stats.
 */
export function optimizeChannelsBestPlayers(
  entries: Array<{ channelId: string; type?: BroadcastKind; sources: StreamSource[] }>,
  existingOverrides?: Record<string, { preferredEngine?: PlayerEngineId }>
): {
  assignments: Record<string, PlayerEngineId>;
  summary: PlayerOptimizationSummary;
} {
  const assignments: Record<string, PlayerEngineId> = {};
  const countsByEngine: Record<string, number> = {};
  const results: PlayerOptimizationResult[] = [];
  let updatedCount = 0;

  for (const item of entries) {
    const channelId = item.channelId.trim();
    if (!channelId) continue;
    const type: BroadcastKind = item.type === 'radio' ? 'radio' : 'tv';
    const picked = chooseBestEngineForSources(item.sources || [], type);
    assignments[channelId] = picked.engine;
    countsByEngine[picked.engine] = (countsByEngine[picked.engine] || 0) + 1;

    if (existingOverrides?.[channelId]?.preferredEngine !== picked.engine) {
      updatedCount += 1;
    }

    results.push({
      channelId,
      preferredEngine: picked.engine,
      reason: picked.reason,
      primaryFormat: picked.primaryFormat,
      sourcesCount: item.sources?.length || 0,
      hasClearKey: picked.hasClearKey,
    });
  }

  return {
    assignments,
    summary: {
      totalEvaluated: results.length,
      updatedCount,
      countsByEngine,
      results,
      ranAt: new Date().toISOString(),
    },
  };
}
