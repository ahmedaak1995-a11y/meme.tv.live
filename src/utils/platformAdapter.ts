export type PlatformOS =
  | 'ios'
  | 'ipados'
  | 'android'
  | 'android-tv'
  | 'tizen'
  | 'webos'
  | 'windows'
  | 'macos'
  | 'linux'
  | 'chromeos'
  | 'unknown';

export type PlatformBrowser =
  | 'safari'
  | 'chrome'
  | 'edge'
  | 'firefox'
  | 'samsung'
  | 'opera'
  | 'webview'
  | 'unknown';

export type PlatformDevice = 'tv' | 'mobile' | 'tablet' | 'desktop';

export interface PlatformDetectInput {
  userAgent: string;
  platform?: string;
  maxTouchPoints?: number;
  screenWidth?: number;
  screenHeight?: number;
}

export interface PlatformProfile {
  os: PlatformOS;
  browser: PlatformBrowser;
  device: PlatformDevice;
  isTouch: boolean;
  needsInlineVideo: boolean;
  preferNativeHls: boolean;
  supportsBackdropBlur: boolean;
  viewportUnit: '100dvh' | '100svh' | '100vh';
}

/**
 * Pure detector identifying OS, browser engine, and device class from standard navigator signals.
 */
export function detectPlatformProfile(input: PlatformDetectInput): PlatformProfile {
  const ua = (input.userAgent || '').trim();
  const uaLower = ua.toLowerCase();
  const plat = (input.platform || '').toLowerCase();
  const touchPoints = input.maxTouchPoints ?? 0;
  const sw = input.screenWidth ?? 1440;
  const sh = input.screenHeight ?? 900;
  const minDim = Math.min(sw, sh);

  // 1. Detect Smart TV OSes first (since many embed Android/Linux/Chrome tokens)
  const isTizen = uaLower.includes('tizen');
  const isWebOS = uaLower.includes('web0s') || uaLower.includes('webos') || uaLower.includes('netcast');
  const isAndroidTv =
    uaLower.includes('android tv') ||
    uaLower.includes('smart-tv') ||
    uaLower.includes('smarttv') ||
    uaLower.includes('googletv') ||
    uaLower.includes('shield android') ||
    uaLower.includes('bravia') ||
    uaLower.includes('mibox') ||
    uaLower.includes('aftb') ||
    uaLower.includes('aftm') ||
    uaLower.includes('aftt') ||
    uaLower.includes('afts') ||
    (uaLower.includes('android') && (uaLower.includes('tv') || uaLower.includes('hbbtv')));

  let os: PlatformOS = 'unknown';
  if (isTizen) {
    os = 'tizen';
  } else if (isWebOS) {
    os = 'webos';
  } else if (isAndroidTv) {
    os = 'android-tv';
  } else if (/ipad/.test(uaLower) || (plat.includes('mac') && touchPoints > 1)) {
    os = 'ipados';
  } else if (/iphone|ipod/.test(uaLower)) {
    os = 'ios';
  } else if (uaLower.includes('android')) {
    os = 'android';
  } else if (uaLower.includes('cros')) {
    os = 'chromeos';
  } else if (uaLower.includes('windows') || plat.includes('win')) {
    os = 'windows';
  } else if (uaLower.includes('mac os x') || plat.includes('mac')) {
    os = 'macos';
  } else if (uaLower.includes('linux') || plat.includes('linux')) {
    os = 'linux';
  }

  // 2. Detect Browser Engine
  let browser: PlatformBrowser = 'unknown';
  if (uaLower.includes('samsungbrowser')) {
    browser = 'samsung';
  } else if (uaLower.includes('edg/') || uaLower.includes('edga/') || uaLower.includes('edgios/')) {
    browser = 'edge';
  } else if (uaLower.includes('opr/') || uaLower.includes('opera')) {
    browser = 'opera';
  } else if (uaLower.includes('firefox/') || uaLower.includes('fxios/')) {
    browser = 'firefox';
  } else if (uaLower.includes('; wv)') || (os === 'ios' && !uaLower.includes('safari/'))) {
    browser = 'webview';
  } else if (uaLower.includes('chrome/') || uaLower.includes('crios/') || uaLower.includes('chromium')) {
    browser = 'chrome';
  } else if (uaLower.includes('safari/')) {
    browser = 'safari';
  }

  // 3. Detect Device Form Factor
  let device: PlatformDevice = 'desktop';
  if (os === 'tizen' || os === 'webos' || os === 'android-tv' || uaLower.includes('crkey')) {
    device = 'tv';
  } else if (os === 'ios' || (os === 'android' && (uaLower.includes('mobile') || minDim < 600))) {
    device = 'mobile';
  } else if (os === 'ipados' || (os === 'android' && !uaLower.includes('mobile'))) {
    device = 'tablet';
  } else if (touchPoints > 1 && sw <= 1024) {
    device = sw < 640 ? 'mobile' : 'tablet';
  }

  const isTouch =
    device === 'mobile' ||
    device === 'tablet' ||
    (touchPoints > 0 && device !== 'tv');
  const needsInlineVideo = os === 'ios' || os === 'ipados' || browser === 'safari';
  const preferNativeHls = os === 'ios' || (browser === 'safari' && os === 'ipados');
  const supportsBackdropBlur = device !== 'tv' && browser !== 'webview';
  const viewportUnit: '100dvh' | '100svh' | '100vh' =
    os === 'ios' || os === 'ipados'
      ? '100dvh'
      : device === 'mobile'
        ? '100dvh'
        : '100vh';

  return {
    os,
    browser,
    device,
    isTouch,
    needsInlineVideo,
    preferNativeHls,
    supportsBackdropBlur,
    viewportUnit,
  };
}

let cachedProfile: PlatformProfile | null = null;
let cleanupViewportListener: (() => void) | null = null;

export function getPlatformProfile(): PlatformProfile {
  if (cachedProfile) return cachedProfile;
  if (typeof navigator === 'undefined') {
    return detectPlatformProfile({ userAgent: '' });
  }
  cachedProfile = detectPlatformProfile({
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    maxTouchPoints: navigator.maxTouchPoints,
    screenWidth: typeof window !== 'undefined' ? window.innerWidth : 1440,
    screenHeight: typeof window !== 'undefined' ? window.innerHeight : 900,
  });
  return cachedProfile;
}

/**
 * Silently detects browser/OS/device once on startup, applies adaptive data-attributes
 * and viewport height CSS variables to <html>, with zero visible UI or console logs.
 */
export function initSilentPlatformAdapter(): PlatformProfile {
  const profile = getPlatformProfile();
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return profile;
  }

  const root = document.documentElement;
  root.dataset.os = profile.os;
  root.dataset.browser = profile.browser;
  root.dataset.device = profile.device;
  root.dataset.touch = profile.isTouch ? 'true' : 'false';
  root.dataset.backdrop = profile.supportsBackdropBlur ? 'full' : 'solid';
  root.dataset.inlineVideo = profile.needsInlineVideo ? 'true' : 'false';

  const updateViewportMetrics = () => {
    const vh = window.innerHeight * 0.01;
    root.style.setProperty('--app-vh', `${vh.toFixed(3)}px`);
  };

  updateViewportMetrics();
  if (cleanupViewportListener) {
    cleanupViewportListener();
  }
  window.addEventListener('resize', updateViewportMetrics, { passive: true });
  window.addEventListener('orientationchange', updateViewportMetrics, { passive: true });
  cleanupViewportListener = () => {
    window.removeEventListener('resize', updateViewportMetrics);
    window.removeEventListener('orientationchange', updateViewportMetrics);
  };

  return profile;
}
