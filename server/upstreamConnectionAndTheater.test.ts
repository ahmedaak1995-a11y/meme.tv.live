import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  isBeinSportsChannelName,
  mergePreservingHealthyServers,
} from './beinRepairEngine.ts';
import { upstreamConnectionManager } from './upstreamConnectionManager.ts';

test('upstreamConnectionManager routes around tripped circuit-breaker mirrors automatically', async () => {
  upstreamConnectionManager.clearAll();

  const brokenMirror = 'https://broken-mirror.example.com/api/gs';
  const healthyMirror = 'https://healthy-mirror.example.com/api/gs';

  // Trip circuit on brokenMirror via 3 failures
  upstreamConnectionManager.recordFailure(brokenMirror, 'Upstream HTTP 503', 'main');
  upstreamConnectionManager.recordFailure(brokenMirror, 'Upstream HTTP 503', 'main');
  upstreamConnectionManager.recordFailure(brokenMirror, 'Upstream HTTP 503', 'main');

  assert.equal(upstreamConnectionManager.isCircuitOpen(brokenMirror), true);

  const ordered = upstreamConnectionManager.selectOrderedCandidates(
    [brokenMirror, healthyMirror],
    'main'
  );
  assert.equal(ordered[0], healthyMirror);

  const visited: string[] = [];
  const res = await upstreamConnectionManager.runWithMirrorFailover(
    [brokenMirror, healthyMirror],
    'main',
    async (url) => {
      visited.push(url);
      return { ok: true, from: url };
    }
  );

  assert.equal(res.ok, true);
  assert.equal(visited[0], healthyMirror);
});

test('upstreamConnectionManager coalesces concurrent single-flight requests', async () => {
  upstreamConnectionManager.clearAll();

  let executionCount = 0;
  const runJob = () =>
    upstreamConnectionManager.executeSingleFlight('gs:single-flight-test', async () => {
      executionCount += 1;
      await new Promise((r) => setTimeout(r, 35));
      return 'payload-ok';
    });

  const [a, b, c] = await Promise.all([runJob(), runJob(), runJob()]);
  assert.equal(a, 'payload-ok');
  assert.equal(b, 'payload-ok');
  assert.equal(c, 'payload-ok');
  assert.equal(executionCount, 1);

  const telemetry = upstreamConnectionManager.getTelemetry();
  assert.equal(telemetry.coalescedRequests, 2);
});

test('upstreamConnectionManager DNS lookup cache still rejects loopback and private SSRF targets', async () => {
  upstreamConnectionManager.clearAll();
  const blockPrivate = (ip: string) =>
    ip.startsWith('127.') || ip.startsWith('10.') || ip.startsWith('169.254.');

  await assert.rejects(() => upstreamConnectionManager.lookupPublicDnsCached('127.0.0.1', blockPrivate));
  await assert.rejects(() => upstreamConnectionManager.lookupPublicDnsCached('169.254.169.254', blockPrivate));
  await assert.rejects(() => upstreamConnectionManager.lookupPublicDnsCached('10.0.0.5', blockPrivate));
});

test('beinRepairEngine preserves previously healthy backup servers and matches beIN Sports names', () => {
  assert.equal(isBeinSportsChannelName('beIN Sports HD 1', 'bein1'), true);
  assert.equal(isBeinSportsChannelName('بي ان سبورت 2', 'ch_2'), true);
  assert.equal(isBeinSportsChannelName('Al Kass One', 'alkass1'), false);

  const merged = mergePreservingHealthyServers(
    [
      {
        id: 'fresh_1',
        label: 'سيرفر 1',
        format: 'hls',
        url: 'https://cdn-fresh.example.net/live.m3u8',
        proxiedUrl: '/api/stream/proxy?url=https%3A%2F%2Fcdn-fresh.example.net%2Flive.m3u8',
        headers: {},
        acceptSSL: false,
        status: 'verified',
        probeHealthy: true,
      },
    ],
    [
      {
        id: 'prev_healthy',
        label: 'سيرفر احتياطي يعمل',
        format: 'hls',
        url: 'https://cdn-backup.example.org/live.m3u8',
        proxiedUrl: '/api/stream/proxy?url=https%3A%2F%2Fcdn-backup.example.org%2Flive.m3u8',
        headers: {},
        acceptSSL: false,
        status: 'verified',
        probeHealthy: true,
      },
      {
        id: 'prev_dead',
        label: 'سيرفر متوقف',
        format: 'hls',
        url: 'https://cdn-dead.example.org/live.m3u8',
        proxiedUrl: '/api/stream/proxy?url=https%3A%2F%2Fcdn-dead.example.org%2Flive.m3u8',
        headers: {},
        acceptSSL: false,
        status: 'backup',
        probeHealthy: false,
      },
    ]
  );

  assert.equal(merged.length, 2);
  assert.ok(merged.some((s) => s.url === 'https://cdn-fresh.example.net/live.m3u8'));
  assert.ok(merged.some((s) => s.url === 'https://cdn-backup.example.org/live.m3u8'));
  assert.ok(!merged.some((s) => s.url === 'https://cdn-dead.example.org/live.m3u8'));
});

test('VideoStage includes immersive theater mode header button with auto-hide controls and upgraded official player', () => {
  const stageSrc = fs.readFileSync(path.resolve(process.cwd(), 'src', 'components', 'VideoStage.tsx'), 'utf8');
  assert.match(stageSrc, /data-theater-toggle="true"/);
  assert.match(stageSrc, /data-stage-header="true"/);
  assert.match(stageSrc, /toggleTheaterMode/);
  assert.match(stageSrc, /showControlsNow \? 'opacity-100' : 'opacity-0 pointer-events-none'/);
  assert.match(stageSrc, /showQuickOptions/);

  const playerHtml = fs.readFileSync(path.resolve(process.cwd(), 'public', 'official-player.html'), 'utf8');
  assert.match(playerHtml, /hls\.js@1\.7\.5/);
  assert.match(playerHtml, /player:activity/);
});

test('compatibility player orchestration ranks independent healthy HLS/DASH/ClearKey/iframe engines accurately', async () => {
  const {
    getCompatibleEngines,
    resolveInitialEngine,
    getNextFallbackEngine,
    buildPlaybackCompatibilityPlan,
  } = await import('../src/utils/playerEngines.ts');

  const hlsSource = {
    id: 's_hls',
    label: 'سيرفر 1',
    format: 'hls' as const,
    url: 'https://cdn-a.example.com/live.m3u8',
    proxiedUrl: '/api/stream/proxy?url=https%3A%2F%2Fcdn-a.example.com%2Flive.m3u8',
    headers: {},
    acceptSSL: false,
    status: 'verified' as const,
    probeHealthy: true,
    isIndependentHost: true,
    latencyMs: 42,
    officialPlayerUrl: 'https://player.example.com/embed',
  };

  const dashDrmSource = {
    id: 's_dash',
    label: 'سيرفر 2',
    format: 'dash' as const,
    url: 'https://cdn-b.example.com/live.mpd',
    proxiedUrl: '/api/stream/proxy?url=https%3A%2F%2Fcdn-b.example.com%2Flive.mpd',
    headers: {},
    acceptSSL: false,
    status: 'verified' as const,
    probeHealthy: true,
    isIndependentHost: true,
    latencyMs: 95,
    clearKey: {
      kidHex: '0123456789abcdef0123456789abcdef',
      keyHex: 'fedcba9876543210fedcba9876543210',
    },
  };

  const iframeSource = {
    id: 's_iframe',
    label: 'سيرفر 3',
    format: 'iframe' as const,
    url: 'https://embed.example.com/frame.html',
    proxiedUrl: 'https://embed.example.com/frame.html',
    headers: {},
    acceptSSL: false,
    status: 'embed' as const,
    officialPlayerUrl: 'https://player.example.com/official',
  };

  assert.equal(resolveInitialEngine('auto', hlsSource, false), 'hlsjs');
  assert.equal(resolveInitialEngine('auto', dashDrmSource, false), 'shaka');
  assert.equal(resolveInitialEngine('auto', iframeSource, false), 'embed');
  assert.ok(getCompatibleEngines(iframeSource, false).includes('webplayer'));
  assert.ok(getCompatibleEngines(hlsSource, false).includes('clappr'));
  assert.equal(getNextFallbackEngine(hlsSource, false, ['hlsjs']), 'clappr');

  const plan = buildPlaybackCompatibilityPlan([iframeSource, dashDrmSource, hlsSource], false, 'auto');
  assert.equal(plan[0].source.id, 's_hls');
  assert.equal(plan[0].engine, 'hlsjs');
});

test('UI components contain zero blur/violet/neon visual distortions and include full Android app + API wiring', () => {
  const cleanFiles = [
    'src/components/VideoStage.tsx',
    'src/components/AdminPanel.tsx',
    'src/components/ChannelCard.tsx',
    'src/components/AndroidTvHome.tsx',
    'src/components/ErrorBoundary.tsx',
    'src/components/SportsIntro.tsx',
    'src/components/FgCodeModal.tsx',
    'src/components/SplashScreen.tsx',
  ];

  for (const relPath of cleanFiles) {
    const content = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
    assert.doesNotMatch(content, /backdrop-blur/, `${relPath} should not use backdrop-blur`);
    assert.doesNotMatch(content, /violet-/, `${relPath} should not use violet- tokens`);
    assert.doesNotMatch(content, /drop-shadow/, `${relPath} should not use drop-shadow`);
  }

  const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
  assert.match(serverSrc, /\/api\/v1\/android\/search/);

  const androidPlayerKt = fs.readFileSync(
    path.resolve(process.cwd(), 'android-tv-apk/app/src/main/java/tv/memi/app/ui/PlayerScreen.kt'),
    'utf8'
  );
  assert.match(androidPlayerKt, /CLEARKEY_UUID/);
  assert.match(androidPlayerKt, /WindowInsetsCompat\.Type\.systemBars/);
  assert.match(androidPlayerKt, /officialPlayerUrl/);
  assert.match(androidPlayerKt, /siteLogoUrl/);
  assert.match(androidPlayerKt, /LayoutDirection\.Ltr/);
  assert.match(androidPlayerKt, /Alignment\.TopEnd/);

  const androidHomeKt = fs.readFileSync(
    path.resolve(process.cwd(), 'android-tv-apk/app/src/main/java/tv/memi/app/ui/HomeScreen.kt'),
    'utf8'
  );
  assert.match(androidHomeKt, /FAVORITES/);
  assert.match(androidHomeKt, /Icons\.Rounded\.Search/);

  const adminStoreSrc = fs.readFileSync(path.resolve(process.cwd(), 'server', 'adminStore.ts'), 'utf8');
  assert.match(adminStoreSrc, /watermarkEnabled:\s*true/);
  assert.match(adminStoreSrc, /watermarkPosition:\s*'top-right'/);

  const stageSrc = fs.readFileSync(path.resolve(process.cwd(), 'src', 'components', 'VideoStage.tsx'), 'utf8');
  assert.match(stageSrc, /siteConfig\?\.watermarkEnabled \?\? true/);

  const tvHomeSrc = fs.readFileSync(path.resolve(process.cwd(), 'src', 'components', 'AndroidTvHome.tsx'), 'utf8');
  assert.match(tvHomeSrc, /scrollHorizontalRail/);
  assert.match(tvHomeSrc, /data-tv-card="true"/);

  const dramaliveSrc = fs.readFileSync(path.resolve(process.cwd(), 'server', 'dramaliveService.ts'), 'utf8');
  assert.match(dramaliveSrc, /return verified;/);
});

