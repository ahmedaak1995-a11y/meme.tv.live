import assert from 'node:assert/strict';
import test from 'node:test';
import type { StreamSource } from '../src/types/broadcast.ts';
import {
  enrichSourcesWithDiversityAndEngines,
  extractOriginHost,
} from './fastStreamScanner.ts';
import {
  computeNextSmoothQualityStep,
  pickFastStartLevelIndex,
} from '../src/utils/qualityRamp.ts';
import { pickFastestBackupSourceIndex } from '../src/utils/streamWatchdog.ts';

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

test('extractOriginHost strips www and normalizes hostname', () => {
  assert.equal(extractOriginHost('https://www.CDN1.example.com/live/1.m3u8'), 'cdn1.example.com');
  assert.equal(extractOriginHost('not-a-url'), '');
});

test('enrichSourcesWithDiversityAndEngines promotes independent hosts and populates all working engines per server', () => {
  const input: StreamSource[] = [
    makeSrc({ id: 'a1', url: 'https://cdn1.example.com/s1.m3u8', format: 'hls', latencyMs: 120, probeHealthy: true }),
    makeSrc({ id: 'a2', url: 'https://cdn1.example.com/s2.m3u8', format: 'hls', latencyMs: 140, probeHealthy: true }),
    makeSrc({ id: 'b1', url: 'https://cdn2.other.net/s1.mpd', format: 'dash', latencyMs: 180, probeHealthy: true }),
    makeSrc({
      id: 'c1',
      url: 'https://embed.third.org/player.html',
      format: 'iframe',
      status: 'embed',
      officialPlayerUrl: 'https://embed.third.org/official.html',
      latencyMs: 250,
      probeHealthy: true,
    }),
  ];

  const enriched = enrichSourcesWithDiversityAndEngines(input, false);

  // Independent hosts (a1, b1, c1) must be promoted ahead of duplicate-host backup (a2)
  assert.deepEqual(
    enriched.map((s) => s.id),
    ['a1', 'b1', 'c1', 'a2']
  );
  assert.equal(enriched[0].isIndependentHost, true);
  assert.equal(enriched[3].isIndependentHost, false);
  assert.ok(enriched[0].compatibleEngines?.includes('hlsjs'));
  assert.ok(enriched[0].compatibleEngines?.includes('clappr'));
  assert.ok(enriched[0].compatibleEngines?.includes('shaka'));
  assert.ok(enriched[0].compatibleEngines?.includes('html5'));
  assert.ok(enriched[1].compatibleEngines?.includes('shaka'));
  assert.ok(enriched[1].compatibleEngines?.includes('clappr'));
  assert.deepEqual(enriched[2].compatibleEngines, ['embed', 'webplayer']);
});

test('pickFastestBackupSourceIndex prefers independent healthy host over same-host alias', () => {
  const sources: StreamSource[] = [
    makeSrc({
      id: 's0',
      url: 'https://cdn1.example.com/1.m3u8',
      originHost: 'cdn1.example.com',
      isIndependentHost: true,
      probeHealthy: true,
      latencyMs: 100,
    }),
    makeSrc({
      id: 's1',
      url: 'https://cdn1.example.com/2.m3u8',
      originHost: 'cdn1.example.com',
      isIndependentHost: false,
      probeHealthy: true,
      latencyMs: 110,
    }),
    makeSrc({
      id: 's2',
      url: 'https://cdn2.other.net/1.m3u8',
      originHost: 'cdn2.other.net',
      isIndependentHost: true,
      probeHealthy: true,
      latencyMs: 180,
    }),
  ];

  assert.equal(pickFastestBackupSourceIndex(sources, 0, new Set()), 2);
});

test('pickFastStartLevelIndex selects fast lightweight rung for instant opening', () => {
  const levels = [
    { index: 0, height: 1080, bitrate: 5_000_000 },
    { index: 1, height: 720, bitrate: 2_500_000 },
    { index: 2, height: 360, bitrate: 750_000 },
    { index: 3, height: 480, bitrate: 1_200_000 },
  ];
  assert.equal(pickFastStartLevelIndex(levels), 2);
});

test('computeNextSmoothQualityStep ramps up one rung at a time and steps down safely on low throughput', () => {
  const levels = [
    { index: 0, height: 360, bitrate: 700_000 },
    { index: 1, height: 480, bitrate: 1_200_000 },
    { index: 2, height: 720, bitrate: 2_400_000 },
    { index: 3, height: 1080, bitrate: 4_800_000 },
  ];

  // Strong throughput & healthy buffer -> step up ONE rung from 360p to 480p
  const up = computeNextSmoothQualityStep({
    levels,
    currentIndex: 0,
    throughputMbps: 9.0,
    bufferAheadSec: 5.0,
    stableSamples: 3,
  });
  assert.equal(up.direction, 'up');
  assert.equal(up.targetIndex, 1);
  assert.equal(up.targetHeight, 480);

  // Weak throughput / dropping buffer -> step down ONE rung from 720p to 480p
  const down = computeNextSmoothQualityStep({
    levels,
    currentIndex: 2,
    throughputMbps: 1.5,
    bufferAheadSec: 1.2,
    stableSamples: 0,
  });
  assert.equal(down.direction, 'down');
  assert.equal(down.targetIndex, 1);
  assert.equal(down.targetHeight, 480);

  // Respect maxAllowedHeight cap (e.g. 720p cap prevents jump to 1080p)
  const capped = computeNextSmoothQualityStep({
    levels,
    currentIndex: 2,
    throughputMbps: 15.0,
    bufferAheadSec: 8.0,
    stableSamples: 5,
    maxAllowedHeight: 720,
  });
  assert.equal(capped.direction, 'hold');
  assert.equal(capped.targetIndex, 2);
});
