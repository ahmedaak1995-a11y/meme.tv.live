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
  detectSafeImageExtension,
  isSafeAssetOrUrl,
  mapExtraServerToStreamSource,
} from './adminStore';
import { getAccentPalette, getSiteTemplate, SITE_TEMPLATES } from '../src/utils/accentTheme';
import { evaluateOverlayCues, evaluateWatermarkSchedule } from '../src/utils/watermarkSchedule';
import {
  detectCornerBackgroundColor,
  removeBackgroundFromPixels,
} from '../src/utils/bgRemover';
import {
  chooseBestEngineForSources,
  optimizeChannelsBestPlayers,
} from './playerOptimizer';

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

test('detectSafeImageExtension accepts PNG/JPEG/GIF/WebP magic bytes and rejects SVG/HTML', () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
  const gif = Buffer.from('GIF89a\x01\x00\x01\x00\x80\x00', 'binary');
  const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')]);
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  const html = Buffer.from('<!doctype html><html><body>xss</body></html>');

  assert.equal(detectSafeImageExtension(png), 'png');
  assert.equal(detectSafeImageExtension(jpg), 'jpg');
  assert.equal(detectSafeImageExtension(gif), 'gif');
  assert.equal(detectSafeImageExtension(webp), 'webp');
  assert.equal(detectSafeImageExtension(svg), null);
  assert.equal(detectSafeImageExtension(html), null);
});

test('getSiteTemplate returns all 5 templates and falls back safely to android-tv', () => {
  const ids = Object.keys(SITE_TEMPLATES);
  assert.equal(ids.length, 5);
  assert.equal(getSiteTemplate('tod-cinema').defaultAccent, 'emerald');
  assert.equal(getSiteTemplate('stadium-gold').defaultAccent, 'amber');
  assert.equal(getSiteTemplate('apple-glass').defaultAccent, 'cyan');
  assert.equal(getSiteTemplate('neon-arena').defaultAccent, 'rose');
  assert.equal(getSiteTemplate(undefined).id, 'android-tv');
});

test('adminStore.updateConfig clamps and persists new template, watermark, copyright, and stream-lock fields', () => {
  const prev = adminStore.getPublicConfig();
  try {
    const updated = adminStore.updateConfig({
      siteTemplate: 'stadium-gold',
      copyrightText: '© 2027 ميمي - MEMI · جميع الحقوق محفوظة',
      watermarkPosition: 'custom',
      watermarkX: 150, // should clamp to 96
      watermarkY: -5, // should clamp to 4
      watermarkAnimation: 'sweep',
      watermarkShowLabel: false,
      motionEnabled: true,
      lockPlayingStream: true,
      autoPlayOnSelect: true,
    });
    assert.equal(updated.siteTemplate, 'stadium-gold');
    assert.equal(updated.copyrightText, '© 2027 ميمي - MEMI · جميع الحقوق محفوظة');
    assert.equal(updated.watermarkPosition, 'custom');
    assert.equal(updated.watermarkX, 96);
    assert.equal(updated.watermarkY, 4);
    assert.equal(updated.watermarkAnimation, 'sweep');
    assert.equal(updated.watermarkShowLabel, false);
    assert.equal(updated.motionEnabled, true);
    assert.equal(updated.lockPlayingStream, true);
    assert.equal(updated.autoPlayOnSelect, true);
  } finally {
    adminStore.updateConfig({
      siteTemplate: prev.siteTemplate,
      copyrightText: prev.copyrightText,
      watermarkPosition: prev.watermarkPosition,
      watermarkX: prev.watermarkX,
      watermarkY: prev.watermarkY,
      watermarkAnimation: prev.watermarkAnimation,
      watermarkShowLabel: prev.watermarkShowLabel,
      motionEnabled: prev.motionEnabled,
      lockPlayingStream: prev.lockPlayingStream,
      autoPlayOnSelect: prev.autoPlayOnSelect,
    });
  }
});

test('evaluateWatermarkSchedule handles always, interval cycles, initial delay, and timed repeat caps', () => {
  const always = evaluateWatermarkSchedule(
    { enabled: true, displayMode: 'always', initialDelaySec: 5, visibleSec: 2, hiddenSec: 2, repeatCount: 1 },
    999999
  );
  assert.equal(always.visible, true);
  assert.equal(always.phase, 'always');

  const disabled = evaluateWatermarkSchedule(
    { enabled: false, displayMode: 'always', initialDelaySec: 0, visibleSec: 5, hiddenSec: 5, repeatCount: 0 },
    0
  );
  assert.equal(disabled.visible, false);
  assert.equal(disabled.phase, 'disabled');

  const sched = {
    enabled: true,
    displayMode: 'timed' as const,
    initialDelaySec: 2,
    visibleSec: 5,
    hiddenSec: 4,
    repeatCount: 2,
  };
  assert.equal(evaluateWatermarkSchedule(sched, 500).phase, 'delay');
  assert.equal(evaluateWatermarkSchedule(sched, 500).visible, false);
  assert.equal(evaluateWatermarkSchedule(sched, 2500).visible, true);
  assert.equal(evaluateWatermarkSchedule(sched, 2500).cycleIndex, 1);
  assert.equal(evaluateWatermarkSchedule(sched, 7500).visible, false);
  assert.equal(evaluateWatermarkSchedule(sched, 7500).phase, 'hidden');
  assert.equal(evaluateWatermarkSchedule(sched, 11500).visible, true);
  assert.equal(evaluateWatermarkSchedule(sched, 11500).cycleIndex, 2);
  assert.equal(evaluateWatermarkSchedule(sched, 16500).visible, false);
  assert.equal(evaluateWatermarkSchedule(sched, 16500).phase, 'done');
  assert.equal(evaluateWatermarkSchedule(sched, 16500).nextTransitionMs, null);
});

test('removeBackgroundFromPixels clears contiguous white background while preserving enclosed white center', () => {
  // 5x5 RGBA image: white border, dark ring at coords (1..3,1..3), white center pixel (2,2)
  const w = 5;
  const h = 5;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const idx = (y * w + x) * 4;
      const isRing = x >= 1 && x <= 3 && y >= 1 && y <= 3 && !(x === 2 && y === 2);
      if (isRing) {
        data[idx] = 20;
        data[idx + 1] = 24;
        data[idx + 2] = 40;
        data[idx + 3] = 255;
      } else {
        data[idx] = 255;
        data[idx + 1] = 255;
        data[idx + 2] = 255;
        data[idx + 3] = 255;
      }
    }
  }

  const corner = detectCornerBackgroundColor(data, w, h);
  assert.deepEqual(corner, { r: 255, g: 255, b: 255 });

  const { removedPixels } = removeBackgroundFromPixels(data, w, h, {
    tolerance: 30,
    feather: 10,
    contiguousOnly: true,
  });
  // 16 outer border pixels cleared; dark ring (8) + enclosed white center (1) preserved
  assert.equal(removedPixels, 16);
  assert.equal(data[(0 * w + 0) * 4 + 3], 0);
  assert.equal(data[(2 * w + 2) * 4 + 3], 255);
  assert.equal(data[(1 * w + 1) * 4 + 3], 255);
});

test('adminStore.updateConfig clamps new watermark timer, scale, transition, and glassBox fields', () => {
  const prev = adminStore.getPublicConfig();
  try {
    const updated = adminStore.updateConfig({
      watermarkScale: 9.5, // clamps to 3.2
      watermarkGlassBox: false,
      watermarkDisplayMode: 'interval',
      watermarkInitialDelaySec: -10, // clamps to 0
      watermarkVisibleSec: 0, // clamps to 1
      watermarkHiddenSec: 9999, // clamps to 600
      watermarkRepeatCount: 99, // clamps to 50
      watermarkTransition: 'blur',
      watermarkAnimation: 'neon-ring',
    });
    assert.equal(updated.watermarkScale, 3.2);
    assert.equal(updated.watermarkGlassBox, false);
    assert.equal(updated.watermarkDisplayMode, 'interval');
    assert.equal(updated.watermarkInitialDelaySec, 0);
    assert.equal(updated.watermarkVisibleSec, 1);
    assert.equal(updated.watermarkHiddenSec, 600);
    assert.equal(updated.watermarkRepeatCount, 50);
    assert.equal(updated.watermarkTransition, 'blur');
    assert.equal(updated.watermarkAnimation, 'neon-ring');
  } finally {
    adminStore.updateConfig({
      watermarkScale: prev.watermarkScale,
      watermarkGlassBox: prev.watermarkGlassBox,
      watermarkDisplayMode: prev.watermarkDisplayMode,
      watermarkInitialDelaySec: prev.watermarkInitialDelaySec,
      watermarkVisibleSec: prev.watermarkVisibleSec,
      watermarkHiddenSec: prev.watermarkHiddenSec,
      watermarkRepeatCount: prev.watermarkRepeatCount,
      watermarkTransition: prev.watermarkTransition,
      watermarkAnimation: prev.watermarkAnimation,
    });
  }
});

test('evaluateOverlayCues sequences multiple independent timed messages accurately', () => {
  const cues = [
    { id: 'c1', text: 'الأولى', startDelaySec: 1, durationSec: 4, gapSec: 10, repeatCount: 1 },
    { id: 'c2', text: 'الثانية', startDelaySec: 6, durationSec: 5, gapSec: 10, repeatCount: 1 },
  ];
  assert.equal(evaluateOverlayCues([], 1000).visible, false);
  const t0 = evaluateOverlayCues(cues, 200);
  assert.equal(t0.visible, false);
  assert.equal(t0.nextTransitionMs, 800);

  const t1 = evaluateOverlayCues(cues, 2000);
  assert.equal(t1.visible, true);
  assert.equal(t1.text, 'الأولى');
  assert.equal(t1.activeCueId, 'c1');

  const tGap = evaluateOverlayCues(cues, 5500);
  assert.equal(tGap.visible, false);

  const t2 = evaluateOverlayCues(cues, 7000);
  assert.equal(t2.visible, true);
  assert.equal(t2.text, 'الثانية');
  assert.equal(t2.activeCueId, 'c2');

  const tDone = evaluateOverlayCues(cues, 20000);
  assert.equal(tDone.visible, false);
  assert.equal(tDone.nextTransitionMs, null);
});

test('adminStore.updateConfig validates overlayText, multi-cue list caps, hex colors, and full player controls', () => {
  const prev = adminStore.getPublicConfig();
  try {
    const manyCues = Array.from({ length: 12 }, (_, i) => ({
      id: `cue_${i}`,
      text: `msg ${i}`,
      startDelaySec: -5,
      durationSec: 0,
      gapSec: 9999,
      repeatCount: 80,
    }));
    const updated = adminStore.updateConfig({
      watermarkScale: 0.1, // clamps to 0.35
      overlayTextEnabled: true,
      overlayText: 'مرحباً بكم في ميمي',
      overlayTextStyle: 'lower-third',
      overlayTextAnimation: 'wave',
      overlayTextPosition: 'custom',
      overlayTextX: 200,
      overlayTextY: -3,
      overlayTextSize: 99,
      overlayTextColor: 'invalid-color',
      overlayTextBgColor: '#112233',
      overlayTextBgOpacity: 2,
      overlayTextOpacity: 0,
      overlayTextSpeedSec: 2,
      overlayTextCues: manyCues,
      defaultVideoFit: 'fill',
      showPlayerTopBar: false,
      showPlayerEngineBar: true,
      showPlayerDock: false,
      showPlayerBottomControls: true,
      allowFullscreen: false,
      allowPiP: false,
      allowFitToggle: false,
      allowVolumeControl: false,
      autoHideControlsSec: 99,
    });
    assert.equal(updated.watermarkScale, 0.35);
    assert.equal(updated.overlayTextEnabled, true);
    assert.equal(updated.overlayTextStyle, 'lower-third');
    assert.equal(updated.overlayTextAnimation, 'wave');
    assert.equal(updated.overlayTextPosition, 'custom');
    assert.equal(updated.overlayTextX, 96);
    assert.equal(updated.overlayTextY, 4);
    assert.equal(updated.overlayTextSize, 44);
    assert.equal(updated.overlayTextColor, '#ffffff');
    assert.equal(updated.overlayTextBgColor, '#112233');
    assert.equal(updated.overlayTextBgOpacity, 1);
    assert.equal(updated.overlayTextOpacity, 0.15);
    assert.equal(updated.overlayTextSpeedSec, 6);
    assert.equal(updated.overlayTextCues?.length, 8);
    assert.equal(updated.overlayTextCues?.[0].startDelaySec, 0);
    assert.equal(updated.overlayTextCues?.[0].durationSec, 1);
    assert.equal(updated.overlayTextCues?.[0].gapSec, 1800);
    assert.equal(updated.overlayTextCues?.[0].repeatCount, 50);
    assert.equal(updated.defaultVideoFit, 'fill');
    assert.equal(updated.showPlayerTopBar, false);
    assert.equal(updated.showPlayerDock, false);
    assert.equal(updated.allowFullscreen, false);
    assert.equal(updated.allowPiP, false);
    assert.equal(updated.allowFitToggle, false);
    assert.equal(updated.allowVolumeControl, false);
    assert.equal(updated.autoHideControlsSec, 30);
  } finally {
    adminStore.updateConfig({
      watermarkScale: prev.watermarkScale,
      overlayTextEnabled: prev.overlayTextEnabled,
      overlayText: prev.overlayText,
      overlayTextStyle: prev.overlayTextStyle,
      overlayTextAnimation: prev.overlayTextAnimation,
      overlayTextPosition: prev.overlayTextPosition,
      overlayTextX: prev.overlayTextX,
      overlayTextY: prev.overlayTextY,
      overlayTextSize: prev.overlayTextSize,
      overlayTextColor: prev.overlayTextColor,
      overlayTextBgColor: prev.overlayTextBgColor,
      overlayTextBgOpacity: prev.overlayTextBgOpacity,
      overlayTextOpacity: prev.overlayTextOpacity,
      overlayTextSpeedSec: prev.overlayTextSpeedSec,
      overlayTextCues: prev.overlayTextCues,
      defaultVideoFit: prev.defaultVideoFit,
      showPlayerTopBar: prev.showPlayerTopBar,
      showPlayerEngineBar: prev.showPlayerEngineBar,
      showPlayerDock: prev.showPlayerDock,
      showPlayerBottomControls: prev.showPlayerBottomControls,
      allowFullscreen: prev.allowFullscreen,
      allowPiP: prev.allowPiP,
      allowFitToggle: prev.allowFitToggle,
      allowVolumeControl: prev.allowVolumeControl,
      autoHideControlsSec: prev.autoHideControlsSec,
    });
  }
});

test('chooseBestEngineForSources selects optimal engine per stream format and DRM', () => {
  const dashClearKey: StreamSource = {
    id: 'd1',
    label: 'DASH CK',
    format: 'dash',
    url: 'https://cdn.example.com/a.mpd',
    proxiedUrl: '/api/stream/proxy?url=a',
    headers: {},
    acceptSSL: true,
    clearKey: { kidHex: '00112233445566778899aabbccddeeff', keyHex: 'ffeeddccbbaa99887766554433221100' },
    status: 'verified',
  };
  assert.equal(chooseBestEngineForSources([dashClearKey], 'tv').engine, 'shaka');

  const hlsSrc: StreamSource = {
    id: 'h1',
    label: 'HLS',
    format: 'hls',
    url: 'https://cdn.example.com/live.m3u8',
    proxiedUrl: '/api/stream/proxy?url=h',
    headers: {},
    acceptSSL: true,
    status: 'verified',
  };
  assert.equal(chooseBestEngineForSources([hlsSrc], 'tv').engine, 'hlsjs');

  const radioSrc: StreamSource = {
    id: 'r1',
    label: 'MP3',
    format: 'audio',
    url: 'https://cdn.example.com/radio.mp3',
    proxiedUrl: '/api/stream/proxy?url=r',
    headers: {},
    acceptSSL: true,
    status: 'verified',
  };
  assert.equal(chooseBestEngineForSources([radioSrc], 'radio').engine, 'html5');

  const iframeSrc: StreamSource = {
    id: 'i1',
    label: 'Embed',
    format: 'iframe',
    url: 'https://embed.example.com/p',
    proxiedUrl: 'https://embed.example.com/p',
    headers: {},
    acceptSSL: true,
    status: 'embed',
  };
  assert.equal(chooseBestEngineForSources([iframeSrc], 'tv').engine, 'embed');

  const batch = optimizeChannelsBestPlayers([
    { channelId: 'ch_ck', type: 'tv', sources: [dashClearKey] },
    { channelId: 'ch_hls', type: 'tv', sources: [hlsSrc] },
    { channelId: 'ch_rad', type: 'radio', sources: [radioSrc] },
  ]);
  assert.equal(batch.summary.totalEvaluated, 3);
  assert.equal(batch.assignments.ch_ck, 'shaka');
  assert.equal(batch.assignments.ch_hls, 'hlsjs');
  assert.equal(batch.assignments.ch_rad, 'html5');
});

test('adminStore channel overrides rename, set icon URL, assign best player, and reject base64', () => {
  const id = 'test_override_ch_1';
  try {
    const saved = adminStore.setChannelOverride(id, {
      name: 'بي إن سبورت 1 HD',
      logoUrl: '/api/uploads/wm_1234567890abcdef.png',
      preferredEngine: 'shaka',
    });
    assert.equal(saved.channelId, id);
    assert.equal(saved.name, 'بي إن سبورت 1 HD');
    assert.equal(saved.preferredEngine, 'shaka');

    const applied = adminStore.applyOverrideToChannel({
      id,
      name: 'Old Name',
      topicId: 'bein_sport',
      type: 'tv',
      logoUrl: 'https://old.example/logo.png',
      rawUrl: '',
      agent: '',
      backupRaw: '',
      sources: [],
    });
    assert.equal(applied.name, 'بي إن سبورت 1 HD');
    assert.equal(applied.logoUrl, '/api/uploads/wm_1234567890abcdef.png');
    assert.equal(applied.preferredEngine, 'shaka');

    assert.throws(() =>
      adminStore.setChannelOverride(id, { logoUrl: 'data:image/png;base64,iVBORw0KGgo=' })
    );

    assert.equal(adminStore.deleteChannelOverride(id), true);
    assert.equal(adminStore.getChannelOverride(id), undefined);
  } finally {
    adminStore.deleteChannelOverride(id);
  }
});

test('adminStore.replaceAllExtraServers validates URLs, preserves DRM ClearKey fields, and skips invalid entries', () => {
  const original = { ...(adminStore.getPublicConfig().extraServers || {}) };
  try {
    adminStore.replaceAllExtraServers({
      live_tv_test_cloud: [
        {
          id: 'srv_ok_1',
          label: 'سيرفر سحابي 1',
          url: 'https://cdn.example.com/live/stream.mpd',
          format: 'dash',
          qualityTag: 'FHD',
          kidHex: '0123456789abcdef0123456789abcdef',
          keyHex: 'fedcba9876543210fedcba9876543210',
        },
        {
          id: 'srv_bad_js',
          label: 'خطر',
          url: 'javascript:alert(1)',
          format: 'hls',
          qualityTag: 'SD',
        },
      ],
      'invalid id!': [
        {
          id: 'srv_skip',
          label: 'تخطي',
          url: 'https://cdn.example.com/skip.m3u8',
          format: 'hls',
          qualityTag: 'HD',
        },
      ],
    });
    const extra = adminStore.getPublicConfig().extraServers;
    assert.ok(extra.live_tv_test_cloud);
    assert.equal(extra.live_tv_test_cloud.length, 1);
    assert.equal(extra.live_tv_test_cloud[0].kidHex, '0123456789abcdef0123456789abcdef');
    assert.equal(extra.live_tv_test_cloud[0].keyHex, 'fedcba9876543210fedcba9876543210');
    assert.equal(extra['invalid id!'], undefined);
  } finally {
    adminStore.replaceAllExtraServers(original);
  }
});
