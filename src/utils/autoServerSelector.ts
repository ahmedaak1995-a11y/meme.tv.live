import type { PlayerEngineId, StreamSource } from '../types/broadcast';
import { engineBenchmarker } from './engineBenchmarker';
import {
  buildPlaybackCompatibilityPlan,
  getCompatibleEngines,
  type ConcretePlayerEngine,
} from './playerEngines';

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
  if (source.probeHealthy === true) score += 1300;
  else if (source.probeHealthy === undefined) score += 500;
  else score -= 950;

  // 2. Source reliability tier
  if (source.status === 'verified') score += 520;
  else if (source.status === 'embed') score += 260;
  else if (source.status === 'backup') score -= 180;

  // 3. Stream format reliability & fast startup
  if (source.format === 'hls') score += 240;
  else if (source.format === 'audio') score += 190;
  else if (source.format === 'dash') score += 180;
  else if (source.format === 'direct') score += 160;
  else if (source.format === 'iframe') score += 80;

  // 4. Real latency reward (lower latency = higher score)
  if (typeof source.latencyMs === 'number' && Number.isFinite(source.latencyMs) && source.latencyMs > 0) {
    score += Math.max(0, 440 - Math.round(source.latencyMs / 3));
  }

  // 5. Host independence bonus / penalty when failing over
  const host = source.originHost?.toLowerCase() || '';
  if (source.isIndependentHost) score += 110;
  if (host && failedHosts.has(host)) score -= 550;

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
  const candidates = Array.from(new Set<ConcretePlayerEngine>([...compatibleLocal, ...serverList]))
    .filter((eng) => compatibleLocal.includes(eng) && !excludedEngines.has(eng));

  const pool =
    candidates.length > 0
      ? candidates
      : compatibleLocal.filter((eng) => !excludedEngines.has(eng));

  if (pool.length === 0) return null;

  // Rank all compatible working engines by REAL measured startup latency first
  const benchRanked = engineBenchmarker.rankEnginesBySpeed(source.url, pool);
  const firstEst = engineBenchmarker.getEstimatedMs(source.url, benchRanked[0]);
  if (firstEst !== null) {
    return benchRanked[0];
  }

  // Use server-estimated latency ranking if provided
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

  return benchRanked[0];
}

/**
 * Automatically selects the fastest reachable server and its best compatible player engine
 * using the unified compatibility plan so streams open fast without manual configuration.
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
    const plan = buildPlaybackCompatibilityPlan(sources, isRadioOrAudio, options?.preferredEngine);
    if (plan.length > 0) {
      const top = plan[0];
      return {
        sourceIndex: top.sourceIndex,
        source: top.source,
        engine: top.engine,
        score: top.score,
        reason: 'اختيار توافقي تلقائي',
      };
    }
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

  return {
    sourceIndex: bestIndex,
    source: chosen,
    engine,
    score: bestScore,
    reason:
      typeof chosen.latencyMs === 'number' && chosen.latencyMs > 0
        ? `تشغيل توافقي تلقائي (${chosen.latencyMs}ms)`
        : 'تشغيل توافقي تلقائي بأسرع سيرفر',
  };
}
