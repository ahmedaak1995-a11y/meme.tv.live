import type { ConcretePlayerEngine } from './playerEngines';

interface EnginePerfRecord {
  avgStartupMs: number;
  samples: number;
  failures: number;
  lastFailedAt: number;
  lastSuccessAt: number;
}

const STORAGE_KEY = 'memi_engine_bench_v1';
const FAILURE_COOLDOWN_MS = 90_000;
const MAX_RECORDS = 240;

const DEFAULT_ENGINE_RANK: Record<ConcretePlayerEngine, number> = {
  hlsjs: 10,
  shaka: 20,
  html5: 30,
  clappr: 40,
  embed: 60,
  webplayer: 70,
};

function normalizeServerKey(url: string): string {
  if (!url) return 'default';
  try {
    const parsed = new URL(url);
    return `${parsed.hostname.toLowerCase()}${parsed.pathname}`.slice(0, 160);
  } catch {
    return url.slice(0, 160);
  }
}

function makeKey(serverUrl: string, engine: ConcretePlayerEngine): string {
  return `${normalizeServerKey(serverUrl)}::${engine}`;
}

class EngineBenchmarker {
  private records = new Map<string, EnginePerfRecord>();
  private hydrated = false;

  private hydrate(): void {
    if (this.hydrated) return;
    this.hydrated = true;
    if (typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Record<string, EnginePerfRecord>;
      if (!parsed || typeof parsed !== 'object') return;
      for (const [k, v] of Object.entries(parsed)) {
        if (v && typeof v.avgStartupMs === 'number') {
          this.records.set(k, v);
        }
      }
    } catch {
      // ignore storage errors
    }
  }

  private persist(): void {
    if (typeof window === 'undefined') return;
    try {
      // Keep memory & localStorage bounded
      if (this.records.size > MAX_RECORDS) {
        const sorted = Array.from(this.records.entries()).sort(
          (a, b) => Math.max(b[1].lastSuccessAt, b[1].lastFailedAt) - Math.max(a[1].lastSuccessAt, a[1].lastFailedAt)
        );
        this.records = new Map(sorted.slice(0, MAX_RECORDS));
      }
      const obj: Record<string, EnginePerfRecord> = {};
      for (const [k, v] of this.records.entries()) {
        obj[k] = v;
      }
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
    } catch {
      // ignore storage quota errors
    }
  }

  recordStartup(serverUrl: string, engine: ConcretePlayerEngine, startupMs: number): void {
    this.hydrate();
    const clamped = Math.max(50, Math.min(20_000, Math.round(startupMs)));
    const key = makeKey(serverUrl, engine);
    const prev = this.records.get(key);
    const nextAvg = prev
      ? Math.round(prev.avgStartupMs * 0.55 + clamped * 0.45)
      : clamped;
    this.records.set(key, {
      avgStartupMs: nextAvg,
      samples: (prev?.samples || 0) + 1,
      failures: 0,
      lastFailedAt: prev?.lastFailedAt || 0,
      lastSuccessAt: Date.now(),
    });
    this.persist();
  }

  recordFailure(serverUrl: string, engine: ConcretePlayerEngine): void {
    this.hydrate();
    const key = makeKey(serverUrl, engine);
    const prev = this.records.get(key);
    this.records.set(key, {
      avgStartupMs: prev?.avgStartupMs || 8000,
      samples: prev?.samples || 0,
      failures: (prev?.failures || 0) + 1,
      lastFailedAt: Date.now(),
      lastSuccessAt: prev?.lastSuccessAt || 0,
    });
    this.persist();
  }

  getEstimatedMs(serverUrl: string, engine: ConcretePlayerEngine): number | null {
    this.hydrate();
    const rec = this.records.get(makeKey(serverUrl, engine));
    if (!rec || rec.samples === 0) return null;
    return rec.avgStartupMs;
  }

  /**
   * Returns ALL compatible working engines ordered strictly by fastest measured startup latency,
   * while pushing recently failed engines to the end (keeping them as fallback only).
   */
  rankEnginesBySpeed(
    serverUrl: string,
    engines: ConcretePlayerEngine[],
    nowMs = Date.now()
  ): ConcretePlayerEngine[] {
    this.hydrate();
    const unique = Array.from(new Set(engines));
    if (unique.length <= 1) return unique;

    return unique.sort((a, b) => {
      const score = (eng: ConcretePlayerEngine): number => {
        const rec = this.records.get(makeKey(serverUrl, eng));
        const defaultBias = DEFAULT_ENGINE_RANK[eng] ?? 50;
        if (!rec) return 2500 + defaultBias * 10;

        const inCooldown = rec.failures > 0 && nowMs - rec.lastFailedAt < FAILURE_COOLDOWN_MS;
        if (inCooldown) {
          return 25_000 + rec.failures * 2000 + defaultBias;
        }
        return rec.avgStartupMs + Math.min(rec.failures, 3) * 800;
      };
      return score(a) - score(b);
    });
  }

  pickFastestEngine(
    serverUrl: string,
    engines: ConcretePlayerEngine[],
    excluded: ConcretePlayerEngine[] = [],
    nowMs = Date.now()
  ): ConcretePlayerEngine | null {
    const excludedSet = new Set(excluded);
    const remaining = engines.filter((e) => !excludedSet.has(e));
    if (remaining.length === 0) return null;
    return this.rankEnginesBySpeed(serverUrl, remaining, nowMs)[0] || null;
  }

  clear(): void {
    this.records.clear();
    this.hydrated = true;
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(STORAGE_KEY);
      } catch {
        // ignore
      }
    }
  }
}

export const engineBenchmarker = new EngineBenchmarker();
