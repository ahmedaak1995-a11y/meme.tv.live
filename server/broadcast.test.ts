import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyResolutionTag,
  extractAllEmbedStreamCandidates,
  parseChannelSources,
  parseHlsMasterVariants,
} from './dramaliveService';
import { assertSafePublicUrl, rewriteM3u8Playlist, rewriteMpdManifest } from './proxy';
import {
  formatResolutionBadge,
  getCompatibleEngines,
  getNextFallbackEngine,
  resolveInitialEngine,
} from '../src/utils/playerEngines';
import type { StreamSource } from '../src/types/broadcast';
import {
  adminStore,
  isSafeAssetOrUrl,
  mapExtraServerToStreamSource,
} from './adminStore';
import { getAccentPalette } from '../src/utils/accentTheme';

test('parseChannelSources parses primary JSON ClearKey DASH source and backup HLS sources', () => {
  const primaryJson = JSON.stringify({
    url: 'https://cdn.example.com/live/manifest.mpd',
    mediatype: 'dash',
    description: 'FHD',
    drm: {
      clearkey: 'AAECAwQFBgcICQoLDA0ODw:EBESExQVFhcYGRobHB0eHw',
    },
  });
  const backup = 'https://backup.example.com/live/index.m3u8 -- CustomAgent/1.0 -;- https://youtu.be/dQw4w9WgXcQ';

  const sources = parseChannelSources(primaryJson, '', backup, 'tv');
  assert.equal(sources.length, 3);
  assert.deepEqual(
    sources.map((s) => s.format),
    ['iframe', 'hls', 'dash']
  );

  const dashSource = sources.find((s) => s.format === 'dash');
  assert.ok(dashSource);
  assert.equal(dashSource.tag, 'FHD');
  assert.ok(dashSource.clearKey?.kidHex);
  assert.ok(dashSource.clearKey?.keyHex);
  assert.ok(dashSource.proxiedUrl.includes('ck=1'));

  const hlsSource = sources.find((s) => s.format === 'hls');
  assert.ok(hlsSource);
  assert.equal(hlsSource.headers['User-Agent'], 'CustomAgent/1.0');

  const iframeSource = sources.find((s) => s.format === 'iframe');
  assert.ok(iframeSource);
  assert.ok(iframeSource.url.includes('youtube.com/embed/dQw4w9WgXcQ'));
});

test('parseChannelSources treats radio stream without .m3u8 as audio', () => {
  const sources = parseChannelSources('https://radio.example.com:8000/stream', '', '', 'radio');
  assert.equal(sources.length, 1);
  assert.equal(sources[0].format, 'audio');
  assert.equal(sources[0].tag, 'FM');
});

test('classifyResolutionTag and parseHlsMasterVariants detect 4K, FHD, HD, and SD qualities', () => {
  assert.equal(classifyResolutionTag(2160), '4K');
  assert.equal(classifyResolutionTag(1080), 'FHD');
  assert.equal(classifyResolutionTag(720), 'HD');
  assert.equal(classifyResolutionTag(480), 'SD');

  const master = [
    '#EXTM3U',
    '#EXT-X-STREAM-INF:BANDWIDTH=12000000,RESOLUTION=3840x2160',
    '4k/index.m3u8',
    '#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080',
    '1080p/index.m3u8',
    '#EXT-X-STREAM-INF:BANDWIDTH=2500000,RESOLUTION=1280x720',
    '720p/index.m3u8',
    '#EXT-X-STREAM-INF:BANDWIDTH=900000,RESOLUTION=854x480',
    '480p/index.m3u8',
  ].join('\n');

  const variants = parseHlsMasterVariants(
    master,
    'https://cdn.example.com/live/master.m3u8',
    { 'User-Agent': 'Test' },
    false
  );
  assert.equal(variants.length, 4);
  assert.deepEqual(
    variants.map((v) => v.tag),
    ['4K', 'FHD', 'HD', 'SD']
  );
  assert.ok(variants[0].proxiedUrl.includes('/api/stream/proxy?url='));
});

test('extractAllEmbedStreamCandidates extracts player config and inline HLS/DASH URLs', () => {
  const html = `
    <script>
      var playerConfig = { file: "https://cdn1.example.com/stream/bein1.m3u8?token=xyz" };
      var backup = "https://cdn2.example.com/dash/bein1.mpd";
    </script>
  `;
  const urls = extractAllEmbedStreamCandidates(html);
  assert.deepEqual(urls, [
    'https://cdn1.example.com/stream/bein1.m3u8?token=xyz',
    'https://cdn2.example.com/dash/bein1.mpd',
  ]);
});

test('playerEngines compatibility and cascade failover handle HLS, DASH, and Audio properly', () => {
  const hlsSource: StreamSource = {
    id: 's1',
    label: 'HLS',
    format: 'hls',
    url: 'https://cdn.example.com/1.m3u8',
    proxiedUrl: '/api/stream/proxy?url=1',
    headers: {},
    acceptSSL: false,
    officialPlayerUrl: 'https://player.example.com/#abc',
  };
  assert.deepEqual(getCompatibleEngines(hlsSource, false), [
    'hlsjs',
    'clappr',
    'shaka',
    'html5',
    'webplayer',
  ]);
  assert.equal(resolveInitialEngine('auto', hlsSource, false), 'hlsjs');
  assert.equal(resolveInitialEngine('shaka', hlsSource, false), 'shaka');
  assert.equal(getNextFallbackEngine(hlsSource, false, ['hlsjs']), 'clappr');
  assert.equal(getNextFallbackEngine(hlsSource, false, ['hlsjs', 'clappr']), 'shaka');
  assert.equal(getNextFallbackEngine(hlsSource, false, ['hlsjs', 'clappr', 'shaka']), 'html5');
  assert.equal(
    getNextFallbackEngine(hlsSource, false, ['hlsjs', 'clappr', 'shaka', 'html5']),
    null
  );

  const dashSource: StreamSource = { ...hlsSource, format: 'dash' };
  assert.equal(resolveInitialEngine('auto', dashSource, false), 'shaka');
  assert.equal(getNextFallbackEngine(dashSource, false, ['shaka']), 'clappr');

  assert.equal(formatResolutionBadge(2160).tag, '4K');
  assert.equal(formatResolutionBadge(1080).tag, 'FHD');
  assert.equal(formatResolutionBadge(720).tag, 'HD');
  assert.equal(formatResolutionBadge(480).tag, 'SD');
});

test('assertSafePublicUrl blocks private/internal addresses and invalid schemes', async () => {
  await assert.rejects(() => assertSafePublicUrl('http://127.0.0.1/secret'));
  await assert.rejects(() => assertSafePublicUrl('http://localhost:3000/api'));
  await assert.rejects(() => assertSafePublicUrl('http://169.254.169.254/latest/meta-data/'));
  await assert.rejects(() => assertSafePublicUrl('http://10.0.0.5/stream.m3u8'));
  await assert.rejects(() => assertSafePublicUrl('file:///etc/passwd'));

  const ok = await assertSafePublicUrl('https://1.1.1.1/stream.m3u8');
  assert.equal(ok.hostname, '1.1.1.1');
});

test('rewriteM3u8Playlist rewrites segment lines and URI attributes preserving auth tokens', () => {
  const playlist = [
    '#EXTM3U',
    '#EXT-X-KEY:METHOD=AES-128,URI="key.bin"',
    '#EXTINF:6.0,',
    'seg1.ts',
  ].join('\n');

  const out = rewriteM3u8Playlist(
    playlist,
    'https://cdn.example.com/hls/master.m3u8?token=abc123',
    undefined,
    false
  );

  assert.ok(out.includes('URI="/api/stream/proxy?url=https%3A%2F%2Fcdn.example.com%2Fhls%2Fkey.bin%3Ftoken%3Dabc123"'));
  assert.ok(out.includes('/api/stream/proxy?url=https%3A%2F%2Fcdn.example.com%2Fhls%2Fseg1.ts%3Ftoken%3Dabc123'));
});

test('rewriteMpdManifest injects BaseURL and swaps DRM blocks for ClearKey', () => {
  const mpd = `<MPD><Period><AdaptationSet><ContentProtection value="cenc" schemeIdUri="urn:mpeg:dash:mp4protection:2011"/><ContentProtection schemeIdUri="urn:uuid:edef8ba9-79d6-4ace-a3c8-27dcd51d21ed"/></AdaptationSet></Period></MPD>`;
  const out = rewriteMpdManifest(mpd, 'https://cdn.example.com/dash/stream.mpd', true);
  assert.ok(out.includes('<BaseURL>https://cdn.example.com/dash/</BaseURL>'));
  assert.ok(!out.includes('edef8ba9-79d6-4ace-a3c8-27dcd51d21ed'));
  assert.ok(out.includes('e2719d58-a985-b3c9-781a-b030af78d30e'));
});

test('rewriteM3u8Playlist marks disguised .js media segments with seg=1 and keeps sub-playlists unflagged', () => {
  const playlist = [
    '#EXTM3U',
    '#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080',
    'sub/index.html',
    '#EXTINF:5.76,',
    'k9x_1797586707-1797587084.js',
  ].join('\n');

  const out = rewriteM3u8Playlist(
    playlist,
    'https://pro6.example.com/pages/abc/index.html',
    undefined,
    true
  );

  const lines = out.split('\n');
  assert.ok(lines[2].includes('sub%2Findex.html') && !lines[2].includes('seg=1'));
  assert.ok(lines[4].includes('k9x_1797586707-1797587084.js') && lines[4].includes('seg=1'));
});

test('parseChannelSources detects mediatype=hls even on non-.m3u8 URLs', () => {
  const raw = JSON.stringify({
    url: 'https://cdn.example.com/pages/abc/index.html',
    mediatype: 'hls',
    description: '4K',
  });
  const sources = parseChannelSources(raw, '', '', 'tv');
  assert.equal(sources.length, 1);
  assert.equal(sources[0].format, 'hls');
  assert.equal(sources[0].qualityTag, '4K');
});

test('isSafeAssetOrUrl permits local paths and http(s) URLs while rejecting unsafe schemes', () => {
  assert.equal(isSafeAssetOrUrl('/assets/logo.png'), true);
  assert.equal(isSafeAssetOrUrl('https://cdn.example.com/stream.m3u8'), true);
  assert.equal(isSafeAssetOrUrl('http://example.com/logo.jpg'), true);
  assert.equal(isSafeAssetOrUrl(''), true);
  assert.equal(isSafeAssetOrUrl('//evil.com/x.png'), false);
  assert.equal(isSafeAssetOrUrl('javascript:alert(1)'), false);
  assert.equal(isSafeAssetOrUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeAssetOrUrl('vbscript:msgbox(1)'), false);
});

test('mapExtraServerToStreamSource maps custom HLS/DASH ClearKey servers cleanly', () => {
  const hls = mapExtraServerToStreamSource(
    {
      id: 'bk1',
      label: 'سيرفر احتياطي HD',
      url: 'https://cdn.example.com/live/index.m3u8',
      format: 'hls',
      qualityTag: 'FHD',
      referer: 'https://ref.example.com/',
    },
    0
  );
  assert.equal(hls.format, 'hls');
  assert.equal(hls.qualityTag, 'FHD');
  assert.equal(hls.status, 'verified');
  assert.ok(hls.proxiedUrl.startsWith('/api/stream/proxy?url='));
  assert.equal(hls.headers.Referer, 'https://ref.example.com/');

  const embed = mapExtraServerToStreamSource(
    {
      id: 'emb1',
      label: 'Embed',
      url: 'https://player.example.com/embed/1',
      format: 'iframe',
      qualityTag: 'HD',
    },
    1
  );
  assert.equal(embed.status, 'embed');
  assert.equal(embed.proxiedUrl, 'https://player.example.com/embed/1');
});

test('adminStore verifies default meme/meme credentials and signs/revokes session tokens', () => {
  const ip = `test-ip-${Date.now()}`;
  const bad = adminStore.verifyCredentials('meme', 'wrong', ip);
  assert.equal(bad.ok, false);

  const ok = adminStore.verifyCredentials('meme', 'meme', ip);
  assert.equal(ok.ok, true);

  const token = adminStore.createSessionToken();
  assert.equal(adminStore.verifySessionToken(token).valid, true);
  assert.equal(adminStore.verifySessionToken(`${token}tampered`).valid, false);

  adminStore.revokeToken(token);
  assert.equal(adminStore.verifySessionToken(token).valid, false);
});

test('getAccentPalette returns requested preset and falls back safely to violet', () => {
  assert.equal(getAccentPalette('emerald').id, 'emerald');
  assert.equal(getAccentPalette('amber').id, 'amber');
  assert.equal(getAccentPalette(undefined).id, 'violet');
});

