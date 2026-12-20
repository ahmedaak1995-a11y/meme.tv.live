import assert from 'node:assert/strict';
import test from 'node:test';
import type { StreamSource } from '../src/types/broadcast.ts';
import {
  pickBestEngineForSource,
  selectFastestServerAndEngine,
} from '../src/utils/autoServerSelector.ts';
import { AUTOMATION_INTERVALS_MS } from './autoStreamOrchestrator.ts';

function makeSrc(overrides: Partial<StreamSource> & Pick<StreamSource, 'id' | 'url'>): StreamSource {
  return {
    label: overrides.id,
    proxiedUrl: `/api/stream/proxy?url=${encodeURIComponent(overrides.url)}`,
    format: 'hls',
    qualityTag: 'HD',
    isPrimary: false,
    status: 'verified',
    headers: {},
    acceptSSL: false,
    ...overrides,
  };
}

test('selectFastestServerAndEngine automatically picks lowest-latency healthy independent server and optimal engine', () => {
  const sources: StreamSource[] = [
    makeSrc({
      id: 'slow_hls',
      url: 'https://slow.cdn.com/1.m3u8',
      originHost: 'slow.cdn.com',
      isIndependentHost: true,
      probeHealthy: true,
      latencyMs: 620,
      format: 'hls',
    }),
    makeSrc({
      id: 'dead_hls',
      url: 'https://dead.cdn.com/1.m3u8',
      originHost: 'dead.cdn.com',
      isIndependentHost: true,
      probeHealthy: false,
      latencyMs: 90,
      format: 'hls',
    }),
    makeSrc({
      id: 'fast_hls',
      url: 'https://fast.cdn.com/1.m3u8',
      originHost: 'fast.cdn.com',
      isIndependentHost: true,
      probeHealthy: true,
      latencyMs: 110,
      format: 'hls',
      recommendedEngine: 'hlsjs',
      compatibleEngines: ['hlsjs', 'clappr', 'shaka', 'html5'],
    }),
  ];

  const picked = selectFastestServerAndEngine(sources, false);
  assert.equal(picked.sourceIndex, 2);
  assert.equal(picked.source?.id, 'fast_hls');
  assert.equal(picked.engine, 'hlsjs');
  assert.ok(picked.reason.includes('110ms'));
});

test('selectFastestServerAndEngine skips failed hosts and selects best engine for fallback DASH/Embed server', () => {
  const sources: StreamSource[] = [
    makeSrc({
      id: 'failed_cdn',
      url: 'https://cdn1.com/1.m3u8',
      originHost: 'cdn1.com',
      isIndependentHost: true,
      probeHealthy: true,
      latencyMs: 100,
    }),
    makeSrc({
      id: 'same_host_alias',
      url: 'https://cdn1.com/2.m3u8',
      originHost: 'cdn1.com',
      isIndependentHost: false,
      probeHealthy: true,
      latencyMs: 120,
    }),
    makeSrc({
      id: 'backup_dash',
      url: 'https://cdn2.org/live.mpd',
      originHost: 'cdn2.org',
      isIndependentHost: true,
      probeHealthy: true,
      latencyMs: 190,
      format: 'dash',
      compatibleEngines: ['shaka', 'clappr'],
    }),
  ];

  const picked = selectFastestServerAndEngine(sources, false, {
    failedIndices: new Set([0]),
  });
  assert.equal(picked.sourceIndex, 2);
  assert.equal(picked.engine, 'shaka');
});

test('pickBestEngineForSource chooses html5 for pure radio streams and embed for iframe sources', () => {
  assert.equal(
    pickBestEngineForSource(
      makeSrc({ id: 'rad', url: 'https://radio.example/stream.mp3', format: 'audio' }),
      true
    ),
    'html5'
  );
  assert.equal(
    pickBestEngineForSource(
      makeSrc({ id: 'emb', url: 'https://embed.example/player.html', format: 'iframe', status: 'embed' }),
      false
    ),
    'embed'
  );
});

test('AUTOMATION_INTERVALS_MS runs best-player and fast-play automation continuously every <= 20s', () => {
  assert.ok(AUTOMATION_INTERVALS_MS.bestPlayerMs <= 20_000);
  assert.ok(AUTOMATION_INTERVALS_MS.fastServerRefreshMs <= 20_000);
  assert.ok(AUTOMATION_INTERVALS_MS.fastPlayGuaranteeMs <= 20_000);
  assert.ok(AUTOMATION_INTERVALS_MS.cacheCleanupMs > 0);
});
