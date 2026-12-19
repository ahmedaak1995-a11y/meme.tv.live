import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampProbeTimeout,
  rankSourcesByLatency,
  type ProbeResult,
} from './fastStreamScanner';
import {
  computeBufferAheadSec,
  createInitialWatchdogState,
  evaluatePlaybackWatchdog,
  pickFastestBackupSourceIndex,
} from '../src/utils/streamWatchdog';
import { detectPlatformProfile } from '../src/utils/platformAdapter';
import { guaranteeChannelFastPlay } from './fastPlayGuarantor';
import { findNextFocusableInDirection } from '../src/utils/tvRemote';
import type { StreamSource } from '../src/types/broadcast';

function makeSource(id: string, overrides: Partial<StreamSource> = {}): StreamSource {
  return {
    id,
    label: `سيرفر ${id}`,
    format: 'hls',
    url: `https://cdn.example.com/${id}.m3u8`,
    proxiedUrl: `/api/stream/proxy?url=https://cdn.example.com/${id}.m3u8`,
    headers: {},
    acceptSSL: false,
    status: 'verified',
    ...overrides,
  };
}

test('clampProbeTimeout enforces tight sub-second safe boundaries', () => {
  assert.equal(clampProbeTimeout(50), 250);
  assert.equal(clampProbeTimeout(820), 820);
  assert.equal(clampProbeTimeout(99999), 2500);
  assert.equal(clampProbeTimeout(Number.NaN), 820);
});

test('rankSourcesByLatency orders healthy fastest server first and demotes unhealthy', () => {
  const sSlow = makeSource('slow', { tag: 'HD' });
  const sFast = makeSource('fast', { tag: 'FHD' });
  const sDead = makeSource('dead', { tag: '4K' });
  const sUnknown = makeSource('unknown', { tag: 'SD' });

  const probes = new Map<string, ProbeResult>([
    [sSlow.url, { latencyMs: 640, healthy: true, probedAt: '2026-12-19T00:00:00Z' }],
    [sFast.url, { latencyMs: 140, healthy: true, probedAt: '2026-12-19T00:00:00Z' }],
    [sDead.url, { latencyMs: 820, healthy: false, probedAt: '2026-12-19T00:00:00Z' }],
  ]);

  const ranked = rankSourcesByLatency([sSlow, sDead, sUnknown, sFast], probes);
  assert.deepEqual(
    ranked.map((s) => s.id),
    ['fast', 'slow', 'unknown', 'dead']
  );
  assert.equal(ranked[0].isPrimary, true);
  assert.equal(ranked[0].latencyMs, 140);
  assert.equal(ranked[0].probeHealthy, true);
  assert.equal(ranked[3].probeHealthy, false);
  assert.ok(ranked[0].label.startsWith('سيرفر 1 · '));
});

test('evaluatePlaybackWatchdog never interrupts advancing or paused playback', () => {
  let state = createInitialWatchdogState(1000);
  const d1 = evaluatePlaybackWatchdog(state, 1.5, false, true, 2000, { enabled: true });
  assert.equal(d1.action, 'healthy');
  state = d1.nextState;

  const dPaused = evaluatePlaybackWatchdog(state, 1.5, true, true, 25000, { enabled: true });
  assert.equal(dPaused.action, 'healthy');

  const dAdvancing = evaluatePlaybackWatchdog(state, 2.5, false, true, 3000, { enabled: true });
  assert.equal(dAdvancing.action, 'healthy');
  assert.equal(dAdvancing.nextState.stallEvents, 0);
});

test('evaluatePlaybackWatchdog recovers once then triggers silent failover on sustained freeze', () => {
  let state = createInitialWatchdogState(0);
  // Healthy initial play
  state = evaluatePlaybackWatchdog(state, 1.0, false, true, 1000, { enabled: true }).nextState;

  // Still frozen at 1.0 after 2.8s -> first action must be soft recover
  const rec = evaluatePlaybackWatchdog(state, 1.0, false, true, 3800, {
    enabled: true,
    recoverThresholdMs: 2600,
    failoverThresholdMs: 5200,
    cooldownMs: 1500,
  });
  assert.equal(rec.action, 'recover');
  state = rec.nextState;

  // Inside cooldown -> wait quietly
  const duringCooldown = evaluatePlaybackWatchdog(state, 1.0, false, true, 4500, {
    enabled: true,
    recoverThresholdMs: 2600,
    failoverThresholdMs: 5200,
    cooldownMs: 1500,
  });
  assert.equal(duringCooldown.action, 'healthy');

  // After cooldown and past failoverThresholdMs -> silent failover
  const fail = evaluatePlaybackWatchdog(state, 1.0, false, true, 6400, {
    enabled: true,
    recoverThresholdMs: 2600,
    failoverThresholdMs: 5200,
    cooldownMs: 1500,
  });
  assert.equal(fail.action, 'failover');
});

test('pickFastestBackupSourceIndex selects fastest healthy untried backup server', () => {
  const sources = [
    makeSource('a', { probeHealthy: true, latencyMs: 120 }),
    makeSource('b', { probeHealthy: false, latencyMs: 90 }),
    makeSource('c', { probeHealthy: true, latencyMs: 420 }),
    makeSource('d', { probeHealthy: true, latencyMs: 190 }),
  ];

  // Current is 0 ('a'), skip dead 'b', pick fastest healthy 'd' (index 3)
  assert.equal(pickFastestBackupSourceIndex(sources, 0, new Set([0])), 3);
  // Once 'd' also fails, pick 'c' (index 2)
  assert.equal(pickFastestBackupSourceIndex(sources, 3, new Set([0, 3])), 2);
  // Once only dead 'b' remains, return 1 as last resort if untried, else -1
  assert.equal(pickFastestBackupSourceIndex(sources, 2, new Set([0, 2, 3])), 1);
  assert.equal(pickFastestBackupSourceIndex(sources, 1, new Set([0, 1, 2, 3])), -1);
});

test('computeBufferAheadSec computes remaining contiguous buffer accurately', () => {
  const ranges = {
    length: 2,
    start: (i: number) => (i === 0 ? 0 : 12),
    end: (i: number) => (i === 0 ? 8.5 : 20),
  };
  assert.equal(computeBufferAheadSec(ranges, 3.5), 5);
  assert.equal(computeBufferAheadSec(ranges, 14), 6);
  assert.equal(computeBufferAheadSec(ranges, 10), 0);
  assert.equal(computeBufferAheadSec(null, 2), 0);
  assert.equal(computeBufferAheadSec({ length: 0, start: () => 0, end: () => 0 }, 2), 0);
});

test('evaluatePlaybackWatchdog silently fails over on sustained throughput drop or starving buffer', () => {
  let state = createInitialWatchdogState(0);
  // Healthy advancing playback with strong throughput
  const ok = evaluatePlaybackWatchdog(
    state,
    2.0,
    false,
    true,
    2000,
    { enabled: true },
    { throughputMbps: 4.2, bufferAheadSec: 8 }
  );
  assert.equal(ok.action, 'healthy');
  state = ok.nextState;

  // First low throughput tick with healthy buffer -> soft recover
  const low1 = evaluatePlaybackWatchdog(
    state,
    3.0,
    false,
    true,
    3000,
    { enabled: true, cooldownMs: 1200 },
    { throughputMbps: 0.45, bufferAheadSec: 5.0 }
  );
  assert.equal(low1.action, 'recover');
  state = low1.nextState;

  // Second low throughput tick after cooldown -> silent failover
  const low2 = evaluatePlaybackWatchdog(
    state,
    4.0,
    false,
    true,
    4500,
    { enabled: true, cooldownMs: 1200 },
    { throughputMbps: 0.35, bufferAheadSec: 4.0 }
  );
  assert.equal(low2.action, 'failover');

  // Immediate failover on first low-rate tick when buffer is starving (< 1.1s)
  let starvedState = createInitialWatchdogState(0);
  starvedState = evaluatePlaybackWatchdog(
    starvedState,
    2.0,
    false,
    true,
    2000,
    { enabled: true },
    { throughputMbps: 3.5, bufferAheadSec: 4 }
  ).nextState;
  const starvedFail = evaluatePlaybackWatchdog(
    starvedState,
    2.8,
    false,
    true,
    3000,
    { enabled: true },
    { throughputMbps: 0.3, bufferAheadSec: 0.6 }
  );
  assert.equal(starvedFail.action, 'failover');
});

test('evaluatePlaybackWatchdog triggers silent failover on severe dropped-frame spike', () => {
  let state = createInitialWatchdogState(0);
  state = evaluatePlaybackWatchdog(state, 1.5, false, true, 2000, { enabled: true }).nextState;

  const drop = evaluatePlaybackWatchdog(
    state,
    2.5,
    false,
    true,
    3000,
    { enabled: true, maxDroppedFrameRatio: 0.35 },
    { droppedFrames: 18, totalFrames: 40 }
  );
  assert.equal(drop.action, 'failover');
});

test('detectPlatformProfile accurately classifies major OS, browser, and device profiles', () => {
  const iphoneSafari = detectPlatformProfile({
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
    platform: 'iPhone',
    maxTouchPoints: 5,
    screenWidth: 390,
    screenHeight: 844,
  });
  assert.equal(iphoneSafari.os, 'ios');
  assert.equal(iphoneSafari.browser, 'safari');
  assert.equal(iphoneSafari.device, 'mobile');
  assert.equal(iphoneSafari.preferNativeHls, true);
  assert.equal(iphoneSafari.needsInlineVideo, true);

  const ipadDesktopUa = detectPlatformProfile({
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
    platform: 'MacIntel',
    maxTouchPoints: 5,
    screenWidth: 1024,
    screenHeight: 1366,
  });
  assert.equal(ipadDesktopUa.os, 'ipados');
  assert.equal(ipadDesktopUa.device, 'tablet');

  const androidChrome = detectPlatformProfile({
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
    maxTouchPoints: 5,
    screenWidth: 412,
    screenHeight: 915,
  });
  assert.equal(androidChrome.os, 'android');
  assert.equal(androidChrome.browser, 'chrome');
  assert.equal(androidChrome.device, 'mobile');

  const androidTv = detectPlatformProfile({
    userAgent:
      'Mozilla/5.0 (Linux; Android 11; SHIELD Android TV Build/RQ1A.210105.003) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/110.0.0.0 Safari/537.36',
    screenWidth: 1920,
    screenHeight: 1080,
  });
  assert.equal(androidTv.os, 'android-tv');
  assert.equal(androidTv.device, 'tv');
  assert.equal(androidTv.supportsBackdropBlur, false);

  const tizenTv = detectPlatformProfile({
    userAgent:
      'Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.5) AppleWebKit/537.36 (KHTML, like Gecko) 85.0.4183.93/6.5 TV Safari/537.36',
  });
  assert.equal(tizenTv.os, 'tizen');
  assert.equal(tizenTv.device, 'tv');

  const webosTv = detectPlatformProfile({
    userAgent:
      'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/87.0.4280.88 Safari/537.36 WebAppManager',
  });
  assert.equal(webosTv.os, 'webos');
  assert.equal(webosTv.device, 'tv');

  const winEdge = detectPlatformProfile({
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 Edg/124.0.0.0',
    platform: 'Win32',
    maxTouchPoints: 0,
  });
  assert.equal(winEdge.os, 'windows');
  assert.equal(winEdge.browser, 'edge');
  assert.equal(winEdge.device, 'desktop');

  const macFirefox = detectPlatformProfile({
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.4; rv:125.0) Gecko/20100101 Firefox/125.0',
    platform: 'MacIntel',
    maxTouchPoints: 0,
  });
  assert.equal(macFirefox.os, 'macos');
  assert.equal(macFirefox.browser, 'firefox');
  assert.equal(macFirefox.device, 'desktop');
});

test('guaranteeChannelFastPlay ranks fastest healthy source first and chooses optimal player engine', async () => {
  const result = await guaranteeChannelFastPlay(
    {
      channelId: 'ch_test_fast',
      name: 'قناة اختبار سريعة',
      type: 'tv',
      sources: [
        makeSource('slow', { url: 'https://example.com/slow.m3u8', format: 'hls', status: 'verified' }),
        makeSource('dead', { url: 'https://example.com/dead.m3u8', format: 'hls', status: 'verified' }),
        makeSource('fast_dash', {
          url: 'https://example.com/fast.mpd',
          format: 'dash',
          status: 'verified',
          clearKey: { kidHex: '0123456789abcdef0123456789abcdef', keyHex: 'fedcba9876543210fedcba9876543210' },
        }),
      ],
    },
    {
      timeoutMs: 800,
      probeFn: async (src) => {
        if (src.id === 'slow') return { latencyMs: 420, healthy: true, probedAt: '2026-12-19T00:00:00Z' };
        if (src.id === 'dead') return { latencyMs: 800, healthy: false, probedAt: '2026-12-19T00:00:00Z' };
        return { latencyMs: 95, healthy: true, probedAt: '2026-12-19T00:00:00Z' };
      },
    }
  );

  assert.equal(result.readyOnFirstClick, true);
  assert.equal(result.healthyCount, 2);
  assert.equal(result.rankedSources[0].id, 'fast_dash');
  assert.equal(result.firstLatencyMs, 95);
  assert.equal(result.preferredEngine, 'shaka');
});

test('guaranteeChannelFastPlay gracefully handles empty source lists', async () => {
  const empty = await guaranteeChannelFastPlay({
    channelId: 'ch_empty',
    name: 'فارغة',
    type: 'radio',
    sources: [],
  });
  assert.equal(empty.readyOnFirstClick, false);
  assert.equal(empty.healthyCount, 0);
  assert.equal(empty.preferredEngine, 'html5');
});

test('findNextFocusableInDirection selects aligned spatial neighbor for TV D-pad', () => {
  const origin = { left: 100, top: 100, right: 200, bottom: 160, width: 100, height: 60 };
  const candidates = [
    { id: 'right_aligned', rect: { left: 230, top: 105, right: 330, bottom: 165, width: 100, height: 60 } },
    { id: 'right_diagonal', rect: { left: 220, top: 260, right: 320, bottom: 320, width: 100, height: 60 } },
    { id: 'down_aligned', rect: { left: 105, top: 200, right: 205, bottom: 260, width: 100, height: 60 } },
    { id: 'left_aligned', rect: { left: 0, top: 100, right: 80, bottom: 160, width: 80, height: 60 } },
  ];

  assert.equal(findNextFocusableInDirection(origin, candidates, 'right'), 'right_aligned');
  assert.equal(findNextFocusableInDirection(origin, candidates, 'down'), 'down_aligned');
  assert.equal(findNextFocusableInDirection(origin, candidates, 'left'), 'left_aligned');
  assert.equal(findNextFocusableInDirection(origin, candidates, 'up'), null);
});

