import assert from 'node:assert/strict';
import test from 'node:test';
import type { StreamSource } from '../src/types/broadcast.ts';
import {
  isLikelyHtmlEmbedUrl,
  repairAndRankBeinSources,
  selectFastestCompatibleEngine,
} from './beinRepairEngine.ts';
import { adminStore } from './adminStore.ts';

function makeSource(overrides: Partial<StreamSource> & Pick<StreamSource, 'id' | 'url'>): StreamSource {
  return {
    label: overrides.id,
    proxiedUrl: '',
    format: 'hls',
    qualityTag: 'HD',
    isPrimary: false,
    status: 'verified',
    headers: {},
    acceptSSL: false,
    ...overrides,
  };
}

test('isLikelyHtmlEmbedUrl identifies HTML/player pages accurately', () => {
  assert.equal(isLikelyHtmlEmbedUrl('https://cdn.example.com/player/v3/web.html?id=1'), true);
  assert.equal(isLikelyHtmlEmbedUrl('https://example.com/pages/bein1.php'), true);
  assert.equal(isLikelyHtmlEmbedUrl('https://www.youtube.com/watch?v=abc'), true);
  assert.equal(isLikelyHtmlEmbedUrl('https://live.example.com/bein1/index.m3u8'), false);
  assert.equal(isLikelyHtmlEmbedUrl('https://live.example.com/bein1/manifest.mpd'), false);
});

test('repairAndRankBeinSources deduplicates, fixes mislabeled HTML, adds proxy URL, and ranks fastest first', () => {
  const input: StreamSource[] = [
    makeSource({ id: 'bad_proto', url: 'ftp://invalid.example.com/stream.m3u8', qualityTag: 'SD' }),
    makeSource({ id: 'mislabeled_html', url: 'https://embed.example.com/pages/bein1.html' }),
    makeSource({
      id: 'slow_hls',
      url: 'https://slow.example.com/live/bein1.m3u8',
      probeHealthy: true,
      latencyMs: 920,
    }),
    makeSource({
      id: 'fast_hls',
      url: 'https://fast.example.com/live/bein1.m3u8',
      qualityTag: 'FHD',
      probeHealthy: true,
      latencyMs: 140,
    }),
    makeSource({
      id: 'dup_fast',
      url: 'https://fast.example.com/live/bein1.m3u8',
      qualityTag: 'FHD',
      probeHealthy: true,
      latencyMs: 120,
    }),
  ];

  const { sources, repairedCount } = repairAndRankBeinSources(input);

  assert.equal(sources.length, 3);
  assert.ok(repairedCount >= 4);
  assert.equal(sources[0].id, 'fast_hls');
  assert.ok(sources[0].proxiedUrl.startsWith('/api/stream/proxy?'));

  const htmlItem = sources.find((s) => s.id === 'mislabeled_html');
  assert.ok(htmlItem);
  assert.equal(htmlItem.format, 'iframe');
  assert.equal(htmlItem.status, 'embed');
  assert.equal(htmlItem.proxiedUrl, htmlItem.url);
});

test('selectFastestCompatibleEngine chooses optimal engine based on fastest server format', () => {
  assert.equal(
    selectFastestCompatibleEngine([makeSource({ id: '1', url: 'https://a.example/live.m3u8', isPrimary: true })]),
    'hlsjs'
  );
  assert.equal(
    selectFastestCompatibleEngine([makeSource({ id: '2', url: 'https://a.example/live.mpd', format: 'dash' })]),
    'shaka'
  );
  assert.equal(
    selectFastestCompatibleEngine([
      makeSource({ id: '3', url: 'https://a.example/player.html', format: 'iframe', status: 'embed' }),
    ]),
    'embed'
  );
});

test('adminStore maintains persistent cryptographic X-API-Key verification', () => {
  const key = adminStore.getXApiKey();
  assert.match(key, /^memi_ak_[a-f0-9]{48}$/);
  assert.equal(adminStore.verifyXApiKey(key), true);
  assert.equal(adminStore.verifyXApiKey('memi_ak_wrong_key'), false);
  assert.equal(adminStore.verifyXApiKey(''), false);
  assert.equal(adminStore.getAdminConfig().xApiKey, key);
});
