import type { PlayerEngineId, StreamSource } from '../types/broadcast';
import { engineBenchmarker } from './engineBenchmarker';
import { getCompatibleEngines, type ConcretePlayerEngine } from './playerEngines';

export interface AutoSelectionResult {
  sourceIndex: number;
  source: StreamSource | null;
  engine: ConcretePlayerEngine | null;
  score: number;
  reason: string;
}

function scoreServerCandidate(
  source: StreamSource,
  failedHosts: Set<string>
): number {
  let score = 0;

  // 1. Health status dominates selection
  if (source.probeHealthy === true) score += 1200;
  else if (source.probeHealthy === undefined) score += 450;
  else score -= 900;

  // 2. Source reliability tier
  if (source.status === 'verified') score += 520;
  else if (source.status === 'embed') score += 260;
  else if (source.status === 'backup') score -= 180;

  // 3. Stream format reliability & fast startup
  if (source.format === 'hls') score += 220;
  else if (source.format === 'audio') score += 180;
  else if (source.format === 'dash') score += 160;
  else if (source.format === 'direct') score += 150;
  else if (source.format === 'iframe') score += 90;

  // 4. Real latency reward (lower latency = higher score)
  if (typeof source.latencyMs === 'number' && Number.isFinite(source.latencyMs) && source.latencyMs > 0) {
    score += Math.max(0, 420 - Math.round(source.latencyMs / 3));
  }

  // 5. Host independence bonus / penalty when failing over
  const host = source.originHost?.toLowerCase() || '';
  if (source.isIndependentHost) score += 90;
  if (host && failedHosts.has(host)) score -= 500;

  return score;
}

export function pickBestEngineForSource(
  source: StreamSource | null,
  isRadioOrAudio: boolean,
  excludedEngines: Set<ConcretePlayerEngine> = new Set()
): ConcretePlayerEngine | null {
  if (!source) return null;

  const compatibleLocal = getCompatibleEngines(source, isRadioOrAudio);
  const serverList = (source.compatibleEngines || []).filter(
    (eng): eng is ConcretePlayerEngine => eng !== 'auto'
  );
  const candidates = Array.from(new Set<ConcretePlayerEngine>([...serverList, ...compatibleLocal]))
    .filter((eng) => !excludedEngines.has(eng));

  if (candidates.length === 0) return null;

  // Rank all working engines by REAL measured startup latency first
  const benchRanked = engineBenchmarker.rankEnginesBySpeed(source.url, candidates);
  const firstEst = engineBenchmarker.getEstimatedMs(source.url, benchRanked[0]);
  if (firstEst !== null) {
    return benchRanked[0];
  }

  // Otherwise use server-estimated latency ranking if provided
  if (source.engineLatencyEstimates) {
    const estSorted = [...benchRanked].sort(
      (a, b) =>
        (source.engineLatencyEstimates?.[a] ?? Number.POSITIVE_INFINITY) -
        (source.engineLatencyEstimates?.[b] ?? Number.POSITIVE_INFINITY)
    );
    if (estSorted.length > 0) return estSorted[0];
  }

  if (
    source.recommendedEngine &&
    source.recommendedEngine !== 'auto' &&
    benchRanked.includes(source.recommendedEngine as ConcretePlayerEngine)
  ) {
    return source.recommendedEngine as ConcretePlayerEngine;
  }

  // Prioritize native adaptive engines first for fastest startup & zero interruption
  const priorityOrder: ConcretePlayerEngine[] = isRadioOrAudio
    ? ['html5', 'hlsjs', 'clappr', 'webplayer', 'embed']
    : source.format === 'dash'
      ? ['shaka', 'clappr', 'webplayer', 'embed']
      : source.format === 'iframe'
        ? ['embed', 'webplayer']
        : ['hlsjs', 'clappr', 'shaka', 'html5', 'webplayer', 'embed'];

  for (const eng of priorityOrder) {
    if (benchRanked.includes(eng)) return eng;
  }

  return benchRanked[0];
}

/**
 * Automatically selects the fastest reachable server and its best compatible player engine
 * for a channel so viewers never have to manually hunt through servers or players.
 */
export function selectFastestServerAndEngine(
  sources: StreamSource[],
  isRadioOrAudio = false,
  options?: {
    failedIndices?: Set<number>;
    preferredEngine?: PlayerEngineId;
  }
): AutoSelectionResult {
  if (!Array.isArray(sources) || sources.length === 0) {
    return { sourceIndex: 0, source: null, engine: null, score: 0, reason: 'لا توجد سيرفرات متاحة' };
  }

  const failedIndices = options?.failedIndices || new Set<number>();
  const failedHosts = new Set<string>();
  for (const idx of failedIndices) {
    const h = sources[idx]?.originHost?.toLowerCase();
    if (h) failedHosts.add(h);
  }

  let bestIndex = -1;
  let bestScore = Number.NEGATIVE_INFINITY;

  for (let i = 0; i < sources.length; i += 1) {
    if (failedIndices.has(i)) continue;
    const score = scoreServerCandidate(sources[i], failedHosts);
    if (score > bestScore) {
      bestScore = score;
      bestIndex = i;
    }
  }

  if (bestIndex === -1) {
    bestIndex = 0;
    bestScore = scoreServerCandidate(sources[0], new Set());
  }

  const chosen = sources[bestIndex];
  const preferred = options?.preferredEngine;
  let engine = pickBestEngineForSource(chosen, isRadioOrAudio);
  if (preferred && preferred !== 'auto') {
    const allCompat = getCompatibleEngines(chosen, isRadioOrAudio);
    if (allCompat.includes(preferred)) {
      engine = preferred;
    }
  }

  const latencyLabel =
    typeof chosen.latencyMs === 'number' && chosen.latencyMs > 0 ? `${chosen.latencyMs}ms` : chosen.format.toUpperCase();
  const hostNote = chosen.isIndependentHost ? ' · مستقل' : '';

  return {
    sourceIndex: bestIndex,
    source: chosen,
    engine,
    score: bestScore,
    reason: `تم اختيار أسرع سيرفر تلقائياً (${latencyLabel}${hostNote})`,
  };
}
