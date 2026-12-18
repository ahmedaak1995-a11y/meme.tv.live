import type { PlayerEngineId, StreamSource } from '../types/broadcast';

export type ConcretePlayerEngine = Exclude<PlayerEngineId, 'auto'>;

export interface PlayerEngineMeta {
  id: ConcretePlayerEngine;
  label: string;
  shortLabel: string;
}

export const ENGINE_LABELS: Record<PlayerEngineId, string> = {
  auto: 'تلقائي',
  clappr: 'Clappr الرسمي',
  hlsjs: 'HLS.js',
  shaka: 'Shaka Player',
  html5: 'HTML5 مباشر',
  webplayer: 'مشغل الويب',
  embed: 'إطار مضمّن',
};

export function getCompatibleEngines(
  source: StreamSource | null,
  isRadioOrAudio: boolean
): ConcretePlayerEngine[] {
  if (!source) return [];

  if (source.format === 'iframe') {
    const engines: ConcretePlayerEngine[] = ['embed'];
    if (source.officialPlayerUrl) {
      engines.push('webplayer');
    }
    return engines;
  }

  if (isRadioOrAudio || source.format === 'audio') {
    const engines: ConcretePlayerEngine[] = ['html5'];
    if (source.url.toLowerCase().includes('.m3u8')) {
      engines.push('hlsjs', 'clappr');
    }
    if (source.officialPlayerUrl) {
      engines.push('webplayer');
    }
    return engines;
  }

  if (source.format === 'dash') {
    const engines: ConcretePlayerEngine[] = ['shaka', 'clappr'];
    if (source.officialPlayerUrl) {
      engines.push('webplayer');
    }
    return engines;
  }

  if (source.format === 'hls') {
    const engines: ConcretePlayerEngine[] = ['hlsjs', 'clappr', 'shaka', 'html5'];
    if (source.officialPlayerUrl) {
      engines.push('webplayer');
    }
    return engines;
  }

  // direct video stream
  const engines: ConcretePlayerEngine[] = ['html5', 'clappr', 'shaka'];
  if (source.officialPlayerUrl) {
    engines.push('webplayer');
  }
  return engines;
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
  return { tag: 'AUTO', label: 'تلقائي' };
}
