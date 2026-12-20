import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';

export interface UpstreamMirrorHealth {
  origin: string;
  role: 'main' | 'live' | 'redirect' | 'player';
  successCount: number;
  failureCount: number;
  consecutiveFailures: number;
  ewmaLatencyMs: number;
  circuitOpenUntil: number;
  lastError: string | null;
  lastCheckedAt: string | null;
}

export interface UpstreamConnectionTelemetry {
  activeMirrors: number;
  healthyMirrors: number;
  circuitOpenCount: number;
  dnsCacheSize: number;
  dnsCacheHits: number;
  dnsCacheMisses: number;
  coalescedRequests: number;
  prewarmedHosts: number;
  avgUpstreamLatencyMs: number;
  mirrors: UpstreamMirrorHealth[];
}

interface DnsCacheEntry {
  addresses: Array<{ address: string; family: number }>;
  expiresAt: number;
}

const DNS_TTL_MS = 10 * 60 * 1000;
const DNS_MAX_ENTRIES = 512;
const CIRCUIT_OPEN_MS = 15_000;
const CIRCUIT_FAILURE_THRESHOLD = 3;
const PREWARM_COOLDOWN_MS = 120_000;

export const upstreamHttpsAgent = new https.Agent({
  keepAlive: true,
  maxSockets: 96,
  maxFreeSockets: 24,
  keepAliveMsecs: 20_000,
});

export const upstreamHttpAgent = new http.Agent({
  keepAlive: true,
  maxSockets: 96,
  maxFreeSockets: 24,
  keepAliveMsecs: 20_000,
});

function normalizeOrigin(rawUrl: string): string {
  try {
    return new URL(rawUrl).origin.toLowerCase();
  } catch {
    return rawUrl.trim().toLowerCase();
  }
}

function isTransientHttpStatus(status: number): boolean {
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

class UpstreamConnectionManager {
  private mirrors = new Map<string, UpstreamMirrorHealth>();
  private inFlight = new Map<string, Promise<unknown>>();
  private dnsCache = new Map<string, DnsCacheEntry>();
  private prewarmedOrigins = new Map<string, number>();

  private dnsCacheHits = 0;
  private dnsCacheMisses = 0;
  private coalescedRequests = 0;

  registerMirror(
    rawUrl: string,
    role: UpstreamMirrorHealth['role'] = 'live'
  ): void {
    const origin = normalizeOrigin(rawUrl);
    if (!origin || !origin.startsWith('http')) return;
    if (!this.mirrors.has(origin)) {
      this.mirrors.set(origin, {
        origin,
        role,
        successCount: 0,
        failureCount: 0,
        consecutiveFailures: 0,
        ewmaLatencyMs: 280,
        circuitOpenUntil: 0,
        lastError: null,
        lastCheckedAt: null,
      });
    }
  }

  recordSuccess(rawUrl: string, latencyMs: number, role: UpstreamMirrorHealth['role'] = 'live'): void {
    const origin = normalizeOrigin(rawUrl);
    if (!origin) return;
    this.registerMirror(origin, role);
    const entry = this.mirrors.get(origin);
    if (!entry) return;
    const boundedLatency = Math.max(10, Math.min(15_000, Math.round(latencyMs)));
    entry.successCount += 1;
    entry.consecutiveFailures = 0;
    entry.circuitOpenUntil = 0;
    entry.lastError = null;
    entry.lastCheckedAt = new Date().toISOString();
    entry.ewmaLatencyMs =
      entry.successCount === 1
        ? boundedLatency
        : Math.round(entry.ewmaLatencyMs * 0.65 + boundedLatency * 0.35);
  }

  recordFailure(
    rawUrl: string,
    errorMessage: string,
    role: UpstreamMirrorHealth['role'] = 'live'
  ): void {
    const origin = normalizeOrigin(rawUrl);
    if (!origin) return;
    this.registerMirror(origin, role);
    const entry = this.mirrors.get(origin);
    if (!entry) return;
    entry.failureCount += 1;
    entry.consecutiveFailures += 1;
    entry.lastError = errorMessage;
    entry.lastCheckedAt = new Date().toISOString();
    if (entry.consecutiveFailures >= CIRCUIT_FAILURE_THRESHOLD) {
      entry.circuitOpenUntil = Date.now() + CIRCUIT_OPEN_MS;
    }
  }

  isCircuitOpen(rawUrl: string, now = Date.now()): boolean {
    const entry = this.mirrors.get(normalizeOrigin(rawUrl));
    if (!entry) return false;
    return entry.circuitOpenUntil > now;
  }

  /**
   * Orders candidate URLs by circuit status (closed first), then lowest EWMA latency.
   * Always guarantees at least one half-open candidate if all circuits are temporarily open.
   */
  selectOrderedCandidates(
    candidateUrls: string[],
    role: UpstreamMirrorHealth['role'] = 'live'
  ): string[] {
    const unique: string[] = [];
    const seen = new Set<string>();
    for (const raw of candidateUrls) {
      const clean = (raw || '').trim();
      if (!clean || !clean.startsWith('http') || seen.has(clean)) continue;
      seen.add(clean);
      this.registerMirror(clean, role);
      unique.push(clean);
    }

    const now = Date.now();
    const scoreUrl = (url: string, idx: number): number => {
      const entry = this.mirrors.get(normalizeOrigin(url));
      if (!entry) return 300 + idx;
      const openPenalty = entry.circuitOpenUntil > now ? 100_000 : 0;
      const failPenalty = entry.consecutiveFailures * 400;
      return openPenalty + failPenalty + entry.ewmaLatencyMs + idx * 15;
    };

    return unique
      .map((url, idx) => ({ url, score: scoreUrl(url, idx) }))
      .sort((a, b) => a.score - b.score)
      .map((item) => item.url);
  }

  /**
   * Coalesces concurrent identical requests (same key) into a single upstream flight
   * to maximize connection speed and prevent 429/503 upstream throttling.
   */
  async executeSingleFlight<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const existing = this.inFlight.get(key) as Promise<T> | undefined;
    if (existing) {
      this.coalescedRequests += 1;
      return existing;
    }

    const promise = fn().finally(() => {
      this.inFlight.delete(key);
    });
    this.inFlight.set(key, promise);
    return promise;
  }

  /**
   * Executes an operation across ordered upstream mirror candidates with a fast
   * transient jitter retry when temporary socket/HTTP errors happen.
   */
  async runWithMirrorFailover<T>(
    candidateUrls: string[],
    role: UpstreamMirrorHealth['role'],
    worker: (url: string, attempt: number) => Promise<T>
  ): Promise<T> {
    const ordered = this.selectOrderedCandidates(candidateUrls, role);
    if (ordered.length === 0) {
      throw new Error('لا توجد خوادم مصدر صالحة');
    }

    let lastError: unknown = null;
    for (let i = 0; i < ordered.length; i++) {
      const targetUrl = ordered[i];
      const maxAttempts = i === 0 ? 2 : 1;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const started = Date.now();
        try {
          const result = await worker(targetUrl, attempt);
          this.recordSuccess(targetUrl, Date.now() - started, role);
          return result;
        } catch (err) {
          lastError = err;
          const msg = err instanceof Error ? err.message : 'Upstream connection failed';
          const statusMatch = msg.match(/Upstream HTTP (\d+)/i);
          const statusCode = statusMatch ? Number.parseInt(statusMatch[1], 10) : 0;
          const transient =
            statusCode === 0 || isTransientHttpStatus(statusCode) || /abort|timeout|reset|socket/i.test(msg);

          this.recordFailure(targetUrl, msg, role);
          if (attempt < maxAttempts && transient) {
            await new Promise((r) => setTimeout(r, 140 + Math.floor(Math.random() * 110)));
            continue;
          }
          break;
        }
      }
    }

    throw lastError instanceof Error ? lastError : new Error('تعذر الاتصال بالمصدر الرئيسي');
  }

  /**
   * Cached public DNS resolver that strictly enforces SSRF safety checks on every lookup.
   */
  async lookupPublicDnsCached(
    hostname: string,
    isBlockedIp: (ip: string) => boolean
  ): Promise<Array<{ address: string; family: number }>> {
    const cleanHost = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
    if (!cleanHost) {
      throw new Error('اسم الخادم فارغ');
    }

    if (net.isIP(cleanHost) !== 0) {
      if (isBlockedIp(cleanHost)) {
        throw new Error('عنوان IP غير مسموح');
      }
      return [{ address: cleanHost, family: net.isIP(cleanHost) }];
    }

    const now = Date.now();
    const cached = this.dnsCache.get(cleanHost);
    if (cached && cached.expiresAt > now && cached.addresses.length > 0) {
      for (const rec of cached.addresses) {
        if (isBlockedIp(rec.address)) {
          this.dnsCache.delete(cleanHost);
          throw new Error('عنوان الخادم يشير إلى شبكة خاصة محظورة');
        }
      }
      this.dnsCacheHits += 1;
      return cached.addresses;
    }

    this.dnsCacheMisses += 1;
    const records = await dns.lookup(cleanHost, { all: true, verbatim: true });
    if (!records || records.length === 0) {
      throw new Error('تعذر حل عنوان الخادم');
    }
    for (const rec of records) {
      if (isBlockedIp(rec.address)) {
        throw new Error('عنوان الخادم يشير إلى شبكة خاصة محظورة');
      }
    }

    if (this.dnsCache.size >= DNS_MAX_ENTRIES) {
      const oldestKey = this.dnsCache.keys().next().value;
      if (oldestKey) this.dnsCache.delete(oldestKey);
    }
    this.dnsCache.set(cleanHost, {
      addresses: records.map((r) => ({ address: r.address, family: r.family })),
      expiresAt: now + DNS_TTL_MS,
    });
    return records;
  }

  /**
   * Pre-warms DNS + TCP/TLS keep-alive sockets to top streaming CDN origins asynchronously
   * so channel switching & initial video frames load immediately without TLS handshake lag.
   */
  async prewarmStreamOrigins(urls: string[], maxHosts = 5): Promise<number> {
    const now = Date.now();
    const targets: URL[] = [];
    const seenOrigin = new Set<string>();

    for (const raw of urls) {
      if (!raw || !raw.startsWith('http')) continue;
      try {
        const parsed = new URL(raw);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
        const origin = parsed.origin.toLowerCase();
        if (seenOrigin.has(origin)) continue;
        const lastWarm = this.prewarmedOrigins.get(origin) || 0;
        if (now - lastWarm < PREWARM_COOLDOWN_MS) continue;
        seenOrigin.add(origin);
        targets.push(parsed);
        if (targets.length >= maxHosts) break;
      } catch {
        // skip invalid URL
      }
    }

    if (targets.length === 0) return 0;

    let warmed = 0;
    await Promise.allSettled(
      targets.map(async (target) => {
        const origin = target.origin.toLowerCase();
        this.prewarmedOrigins.set(origin, now);
        try {
          await dns.lookup(target.hostname, { all: true, verbatim: true });
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 750);
          try {
            const started = Date.now();
            await fetch(target.toString(), {
              method: 'HEAD',
              redirect: 'manual',
              signal: controller.signal,
            });
            this.recordSuccess(target.origin, Date.now() - started, 'player');
            warmed += 1;
          } finally {
            clearTimeout(timer);
          }
        } catch {
          // Best-effort prewarm; do not penalize mirror circuit for HEAD rejections
        }
      })
    );

    return warmed;
  }

  pruneCaches(): number {
    const now = Date.now();
    let removed = 0;
    for (const [host, entry] of this.dnsCache.entries()) {
      if (entry.expiresAt <= now) {
        this.dnsCache.delete(host);
        removed += 1;
      }
    }
    for (const [origin, ts] of this.prewarmedOrigins.entries()) {
      if (now - ts > PREWARM_COOLDOWN_MS * 2) {
        this.prewarmedOrigins.delete(origin);
        removed += 1;
      }
    }
    return removed;
  }

  clearDnsCache(): void {
    this.dnsCache.clear();
  }

  clearAll(): void {
    this.dnsCache.clear();
    this.prewarmedOrigins.clear();
    this.mirrors.clear();
    this.inFlight.clear();
    this.dnsCacheHits = 0;
    this.dnsCacheMisses = 0;
    this.coalescedRequests = 0;
  }

  getTelemetry(): UpstreamConnectionTelemetry {
    const now = Date.now();
    const list = Array.from(this.mirrors.values()).map((m) => ({ ...m }));
    const openCount = list.filter((m) => m.circuitOpenUntil > now).length;
    const healthyCount = list.filter((m) => m.circuitOpenUntil <= now && m.failureCount === 0 || m.consecutiveFailures === 0).length;
    const latencies = list.filter((m) => m.successCount > 0).map((m) => m.ewmaLatencyMs);
    const avgLatency =
      latencies.length > 0
        ? Math.round(latencies.reduce((sum, v) => sum + v, 0) / latencies.length)
        : 0;

    return {
      activeMirrors: list.length,
      healthyMirrors: healthyCount,
      circuitOpenCount: openCount,
      dnsCacheSize: this.dnsCache.size,
      dnsCacheHits: this.dnsCacheHits,
      dnsCacheMisses: this.dnsCacheMisses,
      coalescedRequests: this.coalescedRequests,
      prewarmedHosts: this.prewarmedOrigins.size,
      avgUpstreamLatencyMs: avgLatency,
      mirrors: list,
    };
  }
}

export const upstreamConnectionManager = new UpstreamConnectionManager();
