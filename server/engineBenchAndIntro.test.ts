import assert from 'node:assert/strict';
import test from 'node:test';
import { engineBenchmarker } from '../src/utils/engineBenchmarker.ts';
import { enrichSourcesWithDiversityAndEngines } from './fastStreamScanner.ts';
import type { StreamSource } from '../src/types/broadcast.ts';

test('engineBenchmarker ranks engines by lowest measured startup latency and demotes failed engines', () => {
  engineBenchmarker.clear();
  const url = 'https://live.example.com/bein1/master.m3u8';

  engineBenchmarker.recordStartup(url, 'hlsjs', 780);
  engineBenchmarker.recordStartup(url, 'shaka', 240);
  engineBenchmarker.recordStartup(url, 'clappr', 490);

  const ranked = engineBenchmarker.rankEnginesBySpeed(url, ['hlsjs', 'clappr', 'shaka', 'html5']);
  assert.equal(ranked[0], 'shaka');
  assert.equal(ranked[1], 'clappr');
  assert.equal(ranked[2], 'hlsjs');

  // Record a failure on shaka -> it should automatically drop behind healthy working engines
  engineBenchmarker.recordFailure(url, 'shaka');
  const afterFail = engineBenchmarker.pickFastestEngine(url, ['hlsjs', 'clappr', 'shaka']);
  assert.equal(afterFail, 'clappr');
});

test('enrichSourcesWithDiversityAndEngines populates engineLatencyEstimates for every compatible engine', () => {
  const source: StreamSource = {
    id: 's1',
    label: 'Server 1',
    url: 'https://cdn.example.com/stream.m3u8',
    proxiedUrl: '/api/stream/proxy?url=x',
    format: 'hls',
    qualityTag: 'FHD',
    isPrimary: true,
    status: 'verified',
    headers: {},
    acceptSSL: false,
    latencyMs: 120,
    probeHealthy: true,
  };

  const [enriched] = enrichSourcesWithDiversityAndEngines([source], false);
  assert.ok(enriched.engineLatencyEstimates);
  assert.ok((enriched.engineLatencyEstimates?.hlsjs ?? 0) > 120);
  assert.ok((enriched.engineLatencyEstimates?.shaka ?? 0) > 120);
  assert.ok((enriched.engineLatencyEstimates?.clappr ?? 0) > 120);
  assert.ok((enriched.engineLatencyEstimates?.html5 ?? 0) > 120);
  assert.equal(enriched.compatibleEngines?.[0], enriched.recommendedEngine);
});
