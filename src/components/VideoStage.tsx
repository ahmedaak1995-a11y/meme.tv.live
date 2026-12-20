import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import shaka from 'shaka-player';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  Radio,
  RefreshCw,
  Scaling,
  SlidersHorizontal,
  Star,
  Tv,
  Volume2,
  VolumeX,
  Wifi,
  ArrowRight,
} from 'lucide-react';
import type {
  BroadcastChannel,
  PlayerEngineId,
  StreamSource,
} from '../types/broadcast';
import type {
  OverlayTextPosition,
  PublicSiteConfig,
  VideoFitMode,
  WatermarkPosition,
  WatermarkSize,
} from '../types/config';
import { getAccentPalette, getSiteTemplate } from '../utils/accentTheme';
import { engineBenchmarker } from '../utils/engineBenchmarker';
import {
  ENGINE_LABELS,
  formatResolutionBadge,
  getCompatibleEngines,
  getNextFallbackEngine,
  resolveInitialEngine,
  type ConcretePlayerEngine,
} from '../utils/playerEngines';
import {
  computeBufferAheadSec,
  createInitialWatchdogState,
  evaluatePlaybackWatchdog,
  pickFastestBackupSourceIndex,
} from '../utils/streamWatchdog';
import { getPlatformProfile } from '../utils/platformAdapter';
import {
  computeNextSmoothQualityStep,
  pickFastStartLevelIndex,
} from '../utils/qualityRamp';
import { evaluateOverlayCues, evaluateWatermarkSchedule } from '../utils/watermarkSchedule';

interface QualityOption {
  id: number;
  label: string;
  tag: string;
  height?: number;
}

interface NetworkInformationLike {
  downlink?: number;
  effectiveType?: string;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

interface VideoStageProps {
  channel: BroadcastChannel | null;
  sources: StreamSource[];
  activeSourceIndex: number;
  loadingStreams: boolean;
  isFavorite: boolean;
  dockChannels?: BroadcastChannel[];
  hasPrevChannel?: boolean;
  hasNextChannel?: boolean;
  onPrevChannel?: () => void;
  onNextChannel?: () => void;
  onSelectChannel?: (channel: BroadcastChannel) => void;
  onSelectSource: (index: number) => void;
  onRefreshStreams: () => void;
  onToggleFavorite: (channelId: string) => void;
  onFatalStreamError?: () => void;
  onBackToHome?: () => void;
  officialPlayerUrl?: string | null;
  siteConfig?: PublicSiteConfig;
}

const DEFAULT_WATERMARK_LOGO = '/assets/aistudio/file_00000000eea88210839f71284307351e_f7aa0987.png';
const ABR_STEP_HEIGHTS = [2160, 1080, 720, 480, 360] as const;

function parseConfiguredCapHeight(cap?: string): number {
  if (!cap || cap === 'auto') return 0;
  const parsed = Number.parseInt(cap, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function getWatermarkPositionClass(pos: WatermarkPosition): string {
  switch (pos) {
    case 'top-left':
      return 'top-3 left-3 sm:top-4 sm:left-4';
    case 'bottom-right':
      return 'bottom-14 right-3 sm:bottom-16 sm:right-4';
    case 'bottom-left':
      return 'bottom-14 left-3 sm:bottom-16 sm:left-4';
    case 'center':
      return 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2';
    case 'custom':
      return '';
    case 'top-right':
    default:
      return 'top-3 right-3 sm:top-4 sm:right-4';
  }
}

function getWatermarkSizeClass(size: WatermarkSize): string {
  switch (size) {
    case 'sm':
      return 'h-7 w-7 sm:h-8 sm:w-8 md:h-9 md:w-9';
    case 'lg':
      return 'h-11 w-11 sm:h-14 sm:w-14 md:h-16 md:w-16';
    case 'md':
    default:
      return 'h-9 w-9 sm:h-11 sm:w-11 md:h-12 md:w-12';
  }
}

function getWatermarkTransformOrigin(pos: WatermarkPosition): string {
  switch (pos) {
    case 'top-left':
      return 'top left';
    case 'bottom-right':
      return 'bottom right';
    case 'bottom-left':
      return 'bottom left';
    case 'center':
    case 'custom':
      return 'center center';
    case 'top-right':
    default:
      return 'top right';
  }
}

function getOverlayTextPositionClass(pos: OverlayTextPosition): string {
  switch (pos) {
    case 'top-right':
      return 'top-3 right-3 sm:top-4 sm:right-4 max-w-[85%]';
    case 'top-left':
      return 'top-3 left-3 sm:top-4 sm:left-4 max-w-[85%]';
    case 'bottom-right':
      return 'bottom-14 right-3 sm:bottom-16 sm:right-4 max-w-[85%]';
    case 'bottom-left':
      return 'bottom-14 left-3 sm:bottom-16 sm:left-4 max-w-[85%]';
    case 'top-bar':
      return 'top-2 inset-x-3 sm:inset-x-4';
    case 'center':
      return 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 max-w-[88%]';
    case 'custom':
      return 'max-w-[90%]';
    case 'bottom-bar':
    default:
      return 'bottom-14 inset-x-3 sm:bottom-16 sm:inset-x-4';
  }
}

function hexToRgba(hex: string | undefined, alpha: number): string {
  const safeHex = hex && /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#0b0e18';
  const r = Number.parseInt(safeHex.slice(1, 3), 16);
  const g = Number.parseInt(safeHex.slice(3, 5), 16);
  const b = Number.parseInt(safeHex.slice(5, 7), 16);
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

function downlinkToCapHeight(downlinkMbps: number): number {
  if (downlinkMbps < 1.2) return 360;
  if (downlinkMbps < 2.6) return 480;
  if (downlinkMbps < 5.5) return 720;
  if (downlinkMbps < 12) return 1080;
  return 0;
}

function DockLogo({ ch }: { ch: BroadcastChannel }) {
  const [failed, setFailed] = useState(false);
  if (ch.logoUrl && !failed) {
    return (
      <img
        src={ch.logoUrl}
        alt={ch.name}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="max-h-10 max-w-[78%] object-contain"
      />
    );
  }
  return ch.type === 'radio' ? (
    <Radio className="h-6 w-6 opacity-75" />
  ) : (
    <Tv className="h-6 w-6 opacity-75" />
  );
}

const POSTER_BACKDROP_URL = '/src/assets/images/memi_channels_poster_1797448220605.jpg';

function buildClientProxyUrl(
  targetUrl: string,
  headers: Record<string, string>,
  acceptSSL: boolean
): string {
  const params = new URLSearchParams();
  params.set('url', targetUrl);
  if (Object.keys(headers).length > 0) {
    params.set('h', JSON.stringify(headers));
  }
  if (acceptSSL) {
    params.set('ssl', '1');
  }
  return `/api/stream/proxy?${params.toString()}`;
}

function buildOfficialWrapperSrc(
  source: StreamSource,
  muted: boolean,
  volume: number,
  reloadNonce: number
): string {
  const params = new URLSearchParams();
  params.set('src', source.proxiedUrl);
  params.set('direct', source.url);
  params.set('format', source.format);
  params.set('raw', source.url);
  if (Object.keys(source.headers).length > 0) {
    params.set('h', JSON.stringify(source.headers));
  }
  if (source.acceptSSL) {
    params.set('ssl', '1');
  }
  if (source.clearKey) {
    params.set('kid', source.clearKey.kidHex);
    params.set('key', source.clearKey.keyHex);
  }
  params.set('muted', muted ? '1' : '0');
  params.set('vol', String(volume));
  params.set('r', String(reloadNonce));
  return `/official-player.html?${params.toString()}`;
}

function formatFriendlyError(rawReason: string): string {
  const lower = rawReason.toLowerCase();
  if (lower.includes('6007') || lower.includes('6001') || lower.includes('key') || lower.includes('drm')) {
    return 'المتصفح لم يتمكن من فك تشفير هذا البث محلياً، جرّب مشغل الويب أو سيرفراً آخر.';
  }
  if (lower.includes('1001') || lower.includes('403') || lower.includes('manifest')) {
    return 'هذا السيرفر غير متاح حالياً من المصدر، اختر سيرفراً أو مشغلاً آخر.';
  }
  if (lower.includes('json') || lower.startsWith('{')) {
    return 'تعذر تشغيل هذا السيرفر، جرّب سيرفراً أو مشغلاً آخر.';
  }
  return 'تعذر تشغيل البث حالياً، اختر سيرفراً أو مشغلاً آخر.';
}

function getShortServerTag(src: StreamSource): string {
  if (src.tag && src.tag.length <= 6) {
    return src.tag.toUpperCase();
  }
  if (src.qualityTag && ['4K', 'FHD', 'HD', 'SD', 'LOW'].includes(src.qualityTag)) {
    return src.qualityTag;
  }
  if (src.format === 'dash') return src.clearKey ? 'M+' : 'DASH';
  if (src.format === 'iframe') return 'WEB';
  if (src.format === 'audio') return 'FM';
  return 'HLS';
}

export function VideoStage({
  channel,
  sources,
  activeSourceIndex,
  loadingStreams,
  isFavorite,
  dockChannels = [],
  hasPrevChannel = false,
  hasNextChannel = false,
  onPrevChannel,
  onNextChannel,
  onSelectChannel,
  onSelectSource,
  onRefreshStreams,
  onToggleFavorite,
  onFatalStreamError,
  onBackToHome,
  officialPlayerUrl = null,
  siteConfig,
}: VideoStageProps) {
  const stageShellRef = useRef<HTMLElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const officialFrameRef = useRef<HTMLIFrameElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const shakaRef = useRef<shaka.Player | null>(null);
  const activeDockCardRef = useRef<HTMLButtonElement | null>(null);
  const dockScrollRef = useRef<HTMLDivElement | null>(null);
  const autoRenewedChannelRef = useRef<string | null>(null);

  const smartAbrEnabled = siteConfig?.smartAbrEnabled ?? true;
  const autoFailoverEnabled = siteConfig?.autoFailoverEnabled ?? true;
  const watchdogEnabled = siteConfig?.watchdogEnabled ?? true;
  const autoPlayOnSelect = siteConfig?.autoPlayOnSelect ?? true;
  const configuredCapHeight = parseConfiguredCapHeight(siteConfig?.maxQualityCap);
  const accent = getAccentPalette(siteConfig?.accentPreset);
  const template = getSiteTemplate(siteConfig?.siteTemplate);

  const [preferredEngine, setPreferredEngine] = useState<PlayerEngineId>(
    siteConfig?.defaultEngine || 'auto'
  );
  const [activeEngine, setActiveEngine] = useState<ConcretePlayerEngine>('hlsjs');
  const triedEnginesRef = useRef<ConcretePlayerEngine[]>([]);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [isMuted, setIsMuted] = useState(siteConfig?.defaultMuted ?? false);
  const [volume, setVolume] = useState(0.9);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [videoFit, setVideoFit] = useState<VideoFitMode>(siteConfig?.defaultVideoFit || 'contain');
  const [controlsVisible, setControlsVisible] = useState(true);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [isFatalError, setIsFatalError] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [backdropFailed, setBackdropFailed] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);
  const [watermarkFailed, setWatermarkFailed] = useState(false);
  const [wmScheduledVisible, setWmScheduledVisible] = useState(true);
  const [overlayTextState, setOverlayTextState] = useState<{ visible: boolean; text: string }>({
    visible: false,
    text: '',
  });
  const [qualities, setQualities] = useState<QualityOption[]>([]);
  const [selectedQuality, setSelectedQuality] = useState<number>(-1);
  const [liveResolutionHeight, setLiveResolutionHeight] = useState<number>(0);
  const [adaptiveCapHeight, setAdaptiveCapHeight] = useState<number>(0);
  const [abrNotice, setAbrNotice] = useState<string | null>(null);

  const goodSamplesRef = useRef<number>(0);
  const stallCountRef = useRef<number>(0);
  const failedIndicesRef = useRef<Set<number>>(new Set());
  const lastThroughputMbpsRef = useRef<number>(0);
  const lastCapChangeRef = useRef<number>(0);
  const appliedDefaultEngineRef = useRef<PlayerEngineId | undefined>(undefined);
  const hideControlsTimerRef = useRef<number | null>(null);

  const showTopBar = siteConfig?.showPlayerTopBar ?? true;
  const showEngineBar = siteConfig?.showPlayerEngineBar ?? true;
  const showDock = siteConfig?.showPlayerDock ?? true;
  const showBottomControls = siteConfig?.showPlayerBottomControls ?? true;
  const allowFullscreen = siteConfig?.allowFullscreen ?? true;
  const allowPiP = siteConfig?.allowPiP ?? true;
  const allowFitToggle = siteConfig?.allowFitToggle ?? true;
  const allowVolumeControl = siteConfig?.allowVolumeControl ?? true;
  const autoHideSec = Math.max(0, Math.min(30, siteConfig?.autoHideControlsSec ?? 5));

  const cycleVideoFit = useCallback(() => {
    setVideoFit((prev) => (prev === 'contain' ? 'cover' : prev === 'cover' ? 'fill' : 'contain'));
  }, []);

  const revealControlsTemporarily = useCallback(() => {
    setControlsVisible(true);
    if (hideControlsTimerRef.current !== null) {
      window.clearTimeout(hideControlsTimerRef.current);
      hideControlsTimerRef.current = null;
    }
    if (autoHideSec > 0) {
      hideControlsTimerRef.current = window.setTimeout(() => {
        setControlsVisible(false);
      }, autoHideSec * 1000);
    }
  }, [autoHideSec]);

  useEffect(() => {
    if (autoHideSec === 0) {
      setControlsVisible(true);
      if (hideControlsTimerRef.current !== null) {
        window.clearTimeout(hideControlsTimerRef.current);
        hideControlsTimerRef.current = null;
      }
      return;
    }
    revealControlsTemporarily();
    return () => {
      if (hideControlsTimerRef.current !== null) {
        window.clearTimeout(hideControlsTimerRef.current);
        hideControlsTimerRef.current = null;
      }
    };
  }, [autoHideSec, isFullscreen, channel?.id, revealControlsTemporarily]);

  useEffect(() => {
    if (siteConfig?.defaultVideoFit) {
      setVideoFit(siteConfig.defaultVideoFit);
    }
  }, [siteConfig?.defaultVideoFit]);

  useEffect(() => {
    if (siteConfig?.defaultEngine && appliedDefaultEngineRef.current !== siteConfig.defaultEngine) {
      appliedDefaultEngineRef.current = siteConfig.defaultEngine;
      setPreferredEngine(siteConfig.defaultEngine);
    }
  }, [siteConfig?.defaultEngine]);

  useEffect(() => {
    setWatermarkFailed(false);
  }, [siteConfig?.watermarkUrl, siteConfig?.logoUrl]);

  // Deterministic Watermark Timer / Schedule (works across ALL player engines & fullscreen)
  useEffect(() => {
    const params = {
      enabled: siteConfig?.watermarkEnabled ?? false,
      displayMode: siteConfig?.watermarkDisplayMode || 'always',
      initialDelaySec: siteConfig?.watermarkInitialDelaySec ?? 0,
      visibleSec: siteConfig?.watermarkVisibleSec ?? 12,
      hiddenSec: siteConfig?.watermarkHiddenSec ?? 18,
      repeatCount: siteConfig?.watermarkRepeatCount ?? 0,
    };

    if (!params.enabled) {
      setWmScheduledVisible(false);
      return;
    }
    if (params.displayMode === 'always') {
      setWmScheduledVisible(true);
      return;
    }

    const startedAt = Date.now();
    let timerId: number | null = null;
    let cancelled = false;

    const tick = () => {
      if (cancelled) return;
      const state = evaluateWatermarkSchedule(params, Date.now() - startedAt);
      setWmScheduledVisible(state.visible);
      if (state.nextTransitionMs !== null) {
        timerId = window.setTimeout(tick, Math.max(25, state.nextTransitionMs));
      }
    };

    tick();
    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [
    channel?.id,
    siteConfig?.watermarkEnabled,
    siteConfig?.watermarkDisplayMode,
    siteConfig?.watermarkInitialDelaySec,
    siteConfig?.watermarkVisibleSec,
    siteConfig?.watermarkHiddenSec,
    siteConfig?.watermarkRepeatCount,
  ]);

  // Deterministic Broadcast Text Overlay & Multi-Cue Scheduler (works across ALL engines & fullscreen)
  useEffect(() => {
    const enabled = Boolean(siteConfig?.overlayTextEnabled);
    const primaryText = (siteConfig?.overlayText || '').trim();
    const validCues = Array.isArray(siteConfig?.overlayTextCues)
      ? siteConfig.overlayTextCues.filter((c) => c && c.text.trim().length > 0)
      : [];

    if (!enabled || (!primaryText && validCues.length === 0)) {
      setOverlayTextState({ visible: false, text: '' });
      return;
    }

    const useCues = validCues.length > 0;
    const primaryParams = {
      enabled: true,
      displayMode: siteConfig?.overlayTextDisplayMode || 'always',
      initialDelaySec: siteConfig?.overlayTextInitialDelaySec ?? 0,
      visibleSec: siteConfig?.overlayTextVisibleSec ?? 12,
      hiddenSec: siteConfig?.overlayTextHiddenSec ?? 18,
      repeatCount: siteConfig?.overlayTextRepeatCount ?? 0,
    };

    if (!useCues && primaryParams.displayMode === 'always') {
      setOverlayTextState({ visible: true, text: primaryText });
      return;
    }

    const startedAt = Date.now();
    let timerId: number | null = null;
    let cancelled = false;

    const tick = () => {
      if (cancelled) return;
      const elapsed = Date.now() - startedAt;
      if (useCues) {
        const cueState = evaluateOverlayCues(validCues, elapsed);
        setOverlayTextState({ visible: cueState.visible, text: cueState.text });
        if (cueState.nextTransitionMs !== null) {
          timerId = window.setTimeout(tick, Math.max(25, cueState.nextTransitionMs));
        }
      } else {
        const st = evaluateWatermarkSchedule(primaryParams, elapsed);
        setOverlayTextState({ visible: st.visible, text: primaryText });
        if (st.nextTransitionMs !== null) {
          timerId = window.setTimeout(tick, Math.max(25, st.nextTransitionMs));
        }
      }
    };

    tick();
    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [
    channel?.id,
    siteConfig?.overlayTextEnabled,
    siteConfig?.overlayText,
    siteConfig?.overlayTextDisplayMode,
    siteConfig?.overlayTextInitialDelaySec,
    siteConfig?.overlayTextVisibleSec,
    siteConfig?.overlayTextHiddenSec,
    siteConfig?.overlayTextRepeatCount,
    siteConfig?.overlayTextCues,
  ]);

  useEffect(() => {
    if (!abrNotice) return;
    const timer = window.setTimeout(() => setAbrNotice(null), 4500);
    return () => window.clearTimeout(timer);
  }, [abrNotice]);

  const activeSource = sources[activeSourceIndex] || null;
  const activeSourceRef = useRef<StreamSource | null>(activeSource);
  activeSourceRef.current = activeSource;

  const effectiveCapHeight = useMemo(() => {
    if (!smartAbrEnabled) return configuredCapHeight;
    if (configuredCapHeight > 0 && adaptiveCapHeight > 0) {
      return Math.min(configuredCapHeight, adaptiveCapHeight);
    }
    return adaptiveCapHeight || configuredCapHeight;
  }, [smartAbrEnabled, configuredCapHeight, adaptiveCapHeight]);

  const applyQualityCapToEngines = useCallback((capHeight: number) => {
    // 1. HLS.js autoLevelCapping (never stops playback, adjusts seamlessly at segment boundary)
    const hls = hlsRef.current;
    if (hls && Array.isArray(hls.levels) && hls.levels.length > 0) {
      if (capHeight <= 0) {
        hls.autoLevelCapping = -1;
      } else {
        let bestIdx = -1;
        let bestH = 0;
        hls.levels.forEach((lvl, idx) => {
          const h = lvl.height || 0;
          if (h > 0 && h <= capHeight && h >= bestH) {
            bestH = h;
            bestIdx = idx;
          }
        });
        if (bestIdx === -1) {
          let minH = Number.POSITIVE_INFINITY;
          hls.levels.forEach((lvl, idx) => {
            const h = lvl.height || 0;
            if (h > 0 && h < minH) {
              minH = h;
              bestIdx = idx;
            }
          });
        }
        if (bestIdx >= 0) {
          hls.autoLevelCapping = bestIdx;
          if (hls.currentLevel > bestIdx) {
            hls.nextLevel = bestIdx;
          }
        }
      }
    }

    // 2. Shaka Player ABR height restriction
    const shakaPlayer = shakaRef.current;
    if (shakaPlayer) {
      try {
        shakaPlayer.configure({
          restrictions: {
            maxHeight: capHeight > 0 ? capHeight : Number.POSITIVE_INFINITY,
          },
        });
      } catch {
        // ignore if unsupported
      }
    }

    // 3. Clappr/HLS.js wrapper iframe
    if (officialFrameRef.current?.contentWindow) {
      officialFrameRef.current.contentWindow.postMessage(
        { type: 'cmd:qualityCap', maxHeight: capHeight },
        window.location.origin
      );
    }
  }, []);

  const stepDownQuality = useCallback(
    (reason: string, targetHeight?: number) => {
      if (!smartAbrEnabled || selectedQuality !== -1) return;
      const now = Date.now();
      if (now - lastCapChangeRef.current < 4500) return;

      setAdaptiveCapHeight((prev) => {
        let next = targetHeight || 0;
        if (!next) {
          const currentBase = prev > 0 ? prev : liveResolutionHeight || 1080;
          const lower = ABR_STEP_HEIGHTS.find((h) => h < currentBase);
          next = lower || 360;
        }
        if (prev === next) return prev;
        lastCapChangeRef.current = now;
        goodSamplesRef.current = 0;
        setAbrNotice(`تم خفض الجودة تلقائياً إلى ${next}p (${reason})`);
        return next;
      });
    },
    [smartAbrEnabled, selectedQuality, liveResolutionHeight]
  );

  useEffect(() => {
    if (selectedQuality === -1) {
      applyQualityCapToEngines(effectiveCapHeight);
    }
  }, [effectiveCapHeight, selectedQuality, applyQualityCapToEngines]);

  // Monitor browser Network Information API (downlink changes on mobile/slow Wi-Fi)
  useEffect(() => {
    if (!smartAbrEnabled) {
      setAdaptiveCapHeight(0);
      setAbrNotice(null);
      return;
    }
    const nav = navigator as Navigator & { connection?: NetworkInformationLike };
    const conn = nav.connection;
    if (!conn) return;

    const evaluateConnection = () => {
      if (typeof conn.downlink !== 'number' || !Number.isFinite(conn.downlink)) return;
      const cap = downlinkToCapHeight(conn.downlink);
      if (cap > 0) {
        setAdaptiveCapHeight((prev) => {
          if (prev === cap) return prev;
          setAbrNotice(`تكيّف تلقائي مع سرعة الشبكة · سقف ${cap}p`);
          return cap;
        });
      } else {
        setAdaptiveCapHeight(0);
        setAbrNotice(null);
      }
    };

    evaluateConnection();
    conn.addEventListener?.('change', evaluateConnection);
    return () => {
      conn.removeEventListener?.('change', evaluateConnection);
    };
  }, [smartAbrEnabled]);

  // Stable key so upgrading inline -> verified source with same URL won't reload active stream
  const activeStreamKey = activeSource
    ? `${activeSource.url}::${activeSource.format}::${activeSource.clearKey?.kidHex || ''}`
    : '';

  const isRadioOrAudio =
    channel?.type === 'radio' || activeSource?.format === 'audio';

  const engineStartTsRef = useRef<number>(Date.now());

  const compatibleEngines = useMemo<ConcretePlayerEngine[]>(() => {
    const local = getCompatibleEngines(activeSource, isRadioOrAudio);
    const serverProvided = (activeSource?.compatibleEngines || []).filter(
      (eng): eng is ConcretePlayerEngine => eng !== 'auto'
    );
    const merged = Array.from(new Set<ConcretePlayerEngine>([...serverProvided, ...local]));
    if (!activeSource?.url) return merged;
    return engineBenchmarker.rankEnginesBySpeed(activeSource.url, merged);
  }, [activeSource, isRadioOrAudio]);

  // Determine initial engine whenever channel, stream identity, or preferredEngine changes
  useEffect(() => {
    // Auto mode picks the fastest benchmarked working engine for THIS server
    const fastestBenchmarked =
      preferredEngine === 'auto' && activeSource?.url
        ? engineBenchmarker.pickFastestEngine(activeSource.url, compatibleEngines)
        : null;
    const serverRecommended =
      activeSource?.recommendedEngine && activeSource.recommendedEngine !== 'auto'
        ? activeSource.recommendedEngine
        : undefined;
    const hasMeasuredSpeed =
      fastestBenchmarked && activeSource?.url
        ? engineBenchmarker.getEstimatedMs(activeSource.url, fastestBenchmarked) !== null
        : false;
    const channelOptimal =
      preferredEngine === 'auto'
        ? hasMeasuredSpeed && fastestBenchmarked
          ? fastestBenchmarked
          : serverRecommended ||
            (channel?.preferredEngine && channel.preferredEngine !== 'auto'
              ? channel.preferredEngine
              : fastestBenchmarked || preferredEngine)
        : preferredEngine;
    const initial = resolveInitialEngine(channelOptimal, activeSource, isRadioOrAudio);
    engineStartTsRef.current = Date.now();
    if (initial) {
      setActiveEngine(initial);
      triedEnginesRef.current = [initial];
    } else {
      triedEnginesRef.current = [];
    }
    setQualities([]);
    setSelectedQuality(-1);
    setLiveResolutionHeight(0);
    setStreamError(null);
    setIsFatalError(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel?.id, channel?.preferredEngine, activeStreamKey, preferredEngine, isRadioOrAudio]);

  useEffect(() => {
    setLogoFailed(false);
    setStreamError(null);
    setIsFatalError(false);
    autoRenewedChannelRef.current = null;
    setPreferredEngine(siteConfig?.defaultEngine || 'auto');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel?.id]);

  // Keep active channel centered inside the horizontal dock without scrolling the outer page
  useEffect(() => {
    const container = dockScrollRef.current;
    const card = activeDockCardRef.current;
    if (!container || !card) return;
    const cardLeft = card.offsetLeft;
    const targetLeft = cardLeft - (container.clientWidth - card.clientWidth) / 2;
    container.scrollTo({
      left: targetLeft,
      behavior: 'smooth',
    });
  }, [channel?.id]);

  const effectiveOfficialPlayerUrl = activeSource?.officialPlayerUrl || officialPlayerUrl || null;
  const useClapprEngine = Boolean(channel && activeSource && activeEngine === 'clappr');
  const useWebPlayerEngine = Boolean(
    channel && activeEngine === 'webplayer' && effectiveOfficialPlayerUrl
  );
  const useEmbedEngine = Boolean(channel && activeSource && activeEngine === 'embed');
  const useIframeSurface = useClapprEngine || useWebPlayerEngine || useEmbedEngine;

  const tryFailoverOrError = useCallback(
    (reason: string) => {
      const src = activeSourceRef.current;
      // Record failure so this slow/broken engine is automatically deprioritized for this server
      if (src?.url && activeEngine) {
        engineBenchmarker.recordFailure(src.url, activeEngine);
      }

      // 1. In auto mode, automatically rotate through ALL remaining compatible working engines
      // ordered by fastest startup latency FIRST (before switching servers)
      if (preferredEngine === 'auto' && src) {
        const fastestNext = src.url
          ? engineBenchmarker.pickFastestEngine(
              src.url,
              compatibleEngines,
              triedEnginesRef.current
            )
          : getNextFallbackEngine(src, isRadioOrAudio, triedEnginesRef.current, true);
        if (fastestNext) {
          triedEnginesRef.current = [...triedEnginesRef.current, fastestNext];
          engineStartTsRef.current = Date.now();
          setIsFatalError(false);
          setStreamError(`تحويل تلقائي سريع إلى مشغل ${ENGINE_LABELS[fastestNext]}...`);
          setActiveEngine(fastestNext);
          return;
        }
      }

      // 2. Silently pick the fastest healthy untried backup server (when autoFailoverEnabled is on)
      if (autoFailoverEnabled) {
        failedIndicesRef.current.add(activeSourceIndex);
        const nextBestIdx = pickFastestBackupSourceIndex(
          sources,
          activeSourceIndex,
          failedIndicesRef.current
        );
        if (nextBestIdx >= 0) {
          setIsFatalError(false);
          setStreamError(null);
          setIsBuffering(true);
          onSelectSource(nextBestIdx);
          return;
        }
      }

      if (
        autoFailoverEnabled &&
        channel?.id &&
        onFatalStreamError &&
        autoRenewedChannelRef.current !== channel.id
      ) {
        autoRenewedChannelRef.current = channel.id;
        failedIndicesRef.current.clear();
        setIsFatalError(false);
        setStreamError(null);
        setIsBuffering(true);
        onFatalStreamError();
      } else {
        setIsBuffering(false);
        setIsFatalError(true);
        setStreamError(formatFriendlyError(reason));
      }
    },
    [
      activeEngine,
      compatibleEngines,
      preferredEngine,
      isRadioOrAudio,
      autoFailoverEnabled,
      activeSourceIndex,
      sources,
      onSelectSource,
      channel?.id,
      onFatalStreamError,
    ]
  );

  // Reset failed server memory whenever the user switches to a different channel
  useEffect(() => {
    failedIndicesRef.current.clear();
  }, [channel?.id]);

  useEffect(() => {
    const video = videoRef.current;
    if (video) {
      video.muted = isMuted;
      video.volume = volume;
    }
    if (useClapprEngine && officialFrameRef.current?.contentWindow) {
      officialFrameRef.current.contentWindow.postMessage(
        { type: 'cmd:mute', muted: isMuted },
        window.location.origin
      );
      if (!isMuted) {
        officialFrameRef.current.contentWindow.postMessage(
          { type: 'cmd:volume', volume },
          window.location.origin
        );
      }
    }
  }, [isMuted, volume, useClapprEngine]);

  useEffect(() => {
    if (useClapprEngine && officialFrameRef.current?.contentWindow) {
      officialFrameRef.current.contentWindow.postMessage(
        { type: 'cmd:fit', fit: videoFit },
        window.location.origin
      );
    }
  }, [videoFit, useClapprEngine]);

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  // Listen for Clappr wrapper events
  useEffect(() => {
    if (!useClapprEngine) return;

    setStreamError(null);
    setIsFatalError(false);
    setIsBuffering(true);

    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || !event.data || typeof event.data !== 'object') {
        return;
      }
      const msg = event.data as {
        type?: string;
        reason?: string;
        levels?: Array<{ id: number; height?: number; label: string }>;
      };
      if (msg.type === 'player:ready') {
        setIsBuffering(false);
        officialFrameRef.current?.contentWindow?.postMessage(
          { type: 'cmd:fit', fit: videoFit },
          window.location.origin
        );
        if (effectiveCapHeight > 0) {
          officialFrameRef.current?.contentWindow?.postMessage(
            { type: 'cmd:qualityCap', maxHeight: effectiveCapHeight },
            window.location.origin
          );
        }
      } else if (msg.type === 'player:playing') {
        setIsPlaying(true);
        setIsBuffering(false);
        setStreamError(null);
        setIsFatalError(false);
        stallCountRef.current = 0;
      } else if (msg.type === 'player:paused') {
        setIsPlaying(false);
      } else if (msg.type === 'player:buffering') {
        setIsBuffering(true);
        stallCountRef.current += 1;
        if (stallCountRef.current >= 2) {
          stepDownQuality('تقطّع في الشبكة');
        }
      } else if (msg.type === 'player:levels' && Array.isArray(msg.levels)) {
        const mapped = msg.levels.map((lvl) => {
          const badge = formatResolutionBadge(lvl.height);
          return {
            id: lvl.id,
            tag: badge.tag,
            label: badge.label,
            height: lvl.height,
          };
        });
        setQualities(mapped);
        if (mapped[0]?.height) {
          setLiveResolutionHeight(mapped[0].height);
        }
      } else if (msg.type === 'player:engine-fallback') {
        if (!triedEnginesRef.current.includes('hlsjs')) {
          triedEnginesRef.current = [...triedEnginesRef.current, 'hlsjs'];
        }
        setActiveEngine('hlsjs');
      } else if (msg.type === 'player:disconnected') {
        tryFailoverOrError(msg.reason || 'انقطاع البث');
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [useClapprEngine, activeStreamKey, reloadNonce, videoFit, tryFailoverOrError]);

  const officialIframeSrc = useMemo(() => {
    if (!useClapprEngine || !activeSource) return '';
    return buildOfficialWrapperSrc(activeSource, isMuted, volume, reloadNonce);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [useClapprEngine, activeStreamKey, reloadNonce]);

  // Fast Native Engines: HLS.js, Shaka Player, HTML5 Direct
  useEffect(() => {
    const video = videoRef.current;
    const source = activeSourceRef.current;

    const cleanupEngines = async () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      if (shakaRef.current) {
        try {
          await shakaRef.current.destroy();
        } catch {
          // ignore
        }
        shakaRef.current = null;
      }
      if (video) {
        video.removeAttribute('src');
        video.load();
      }
    };

    if (
      !video ||
      !source ||
      useIframeSurface ||
      (activeEngine !== 'hlsjs' && activeEngine !== 'shaka' && activeEngine !== 'html5')
    ) {
      void cleanupEngines();
      if (!useIframeSurface) {
        setIsBuffering(false);
        setStreamError(null);
        setIsFatalError(false);
      }
      return;
    }

    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let stallTimer: ReturnType<typeof setTimeout> | null = null;
    let hasPlayed = false;

    setStreamError(null);
    setIsFatalError(false);
    setIsBuffering(true);
    setIsPlaying(false);
    setQualities([]);
    setSelectedQuality(-1);
    setLiveResolutionHeight(0);

    const clearWatchTimers = () => {
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      if (stallTimer) {
        clearTimeout(stallTimer);
        stallTimer = null;
      }
    };

    const syncVideoResolution = () => {
      if (video.videoHeight > 0) {
        setLiveResolutionHeight(video.videoHeight);
      }
    };

    const onVideoPlaying = () => {
      if (!hasPlayed && activeSource?.url && activeEngine) {
        const elapsed = Date.now() - engineStartTsRef.current;
        if (elapsed >= 50 && elapsed <= 20_000) {
          engineBenchmarker.recordStartup(activeSource.url, activeEngine, elapsed);
        }
      }
      hasPlayed = true;
      clearWatchTimers();
      setIsBuffering(false);
      setStreamError(null);
      setIsFatalError(false);
      syncVideoResolution();
    };

    const onVideoWaiting = () => {
      if (cancelled || video.paused) return;
      stallCountRef.current += 1;
      if (stallCountRef.current >= 2 && smartAbrEnabled) {
        stepDownQuality('بطء الإنترنت');
      }
      if (stallTimer) clearTimeout(stallTimer);
      stallTimer = setTimeout(() => {
        if (cancelled || video.paused) return;
        if (smartAbrEnabled) {
          stepDownQuality('تأخر تحميل البث');
        }
        if (hlsRef.current) {
          hlsRef.current.startLoad();
        }
        stallTimer = setTimeout(() => {
          if (!cancelled && !video.paused && video.readyState < 3) {
            tryFailoverOrError('توقف البث');
          }
        }, 5500);
      }, 4500);
    };

    video.addEventListener('playing', onVideoPlaying);
    video.addEventListener('loadedmetadata', syncVideoResolution);
    video.addEventListener('resize', syncVideoResolution);
    video.addEventListener('waiting', onVideoWaiting);

    // Silent anti-freeze & throughput-drop watchdog: checks real progress, bitrate, buffer & dropped frames every 850ms
    lastThroughputMbpsRef.current = 0;
    let watchdogState = createInitialWatchdogState(Date.now());
    const watchdogInterval = window.setInterval(() => {
      if (cancelled || !watchdogEnabled || !autoPlayOnSelect) return;
      let throughputMbps = lastThroughputMbpsRef.current;
      if (shakaRef.current && typeof shakaRef.current.getStats === 'function') {
        try {
          const estBps = shakaRef.current.getStats().estimatedBandwidth;
          if (typeof estBps === 'number' && Number.isFinite(estBps) && estBps > 0) {
            throughputMbps = estBps / 1_000_000;
          }
        } catch {
          // ignore transient stats errors
        }
      }
      const bufferAheadSec = computeBufferAheadSec(video.buffered, video.currentTime);
      let droppedFrames: number | undefined;
      let totalFrames: number | undefined;
      if (typeof video.getVideoPlaybackQuality === 'function') {
        try {
          const q = video.getVideoPlaybackQuality();
          droppedFrames = q.droppedVideoFrames;
          totalFrames = q.totalVideoFrames;
        } catch {
          // ignore unsupported browser API
        }
      }

      const decision = evaluatePlaybackWatchdog(
        watchdogState,
        video.currentTime,
        video.paused,
        hasPlayed,
        Date.now(),
        {
          enabled: watchdogEnabled,
          recoverThresholdMs: 2000,
          failoverThresholdMs: 4000,
          initialStartupFailoverMs: 5500,
          cooldownMs: 1800,
          lowRateThresholdMbps: isRadioOrAudio ? 0.06 : 0.95,
          lowRateFailoverTicks: 2,
          minBufferAheadSec: 1.1,
          maxDroppedFrameRatio: 0.35,
        },
        {
          throughputMbps: throughputMbps > 0 ? throughputMbps : undefined,
          bufferAheadSec,
          droppedFrames,
          totalFrames,
          isRadio: isRadioOrAudio,
        }
      );
      watchdogState = decision.nextState;
      if (decision.action === 'recover') {
        if (smartAbrEnabled) {
          stepDownQuality('تثبيت البث تلقائياً');
        }
        if (hlsRef.current) {
          hlsRef.current.startLoad();
        }
      } else if (decision.action === 'failover') {
        lastThroughputMbpsRef.current = 0;
        tryFailoverOrError(decision.reason || 'انتقال صامت تلقائي');
      }
    }, 850);

    const startPlayback = async () => {
      await cleanupEngines();
      if (cancelled) return;

      const attemptPlay = () => {
        if (!autoPlayOnSelect) {
          setIsBuffering(false);
          return;
        }
        video.play().catch(() => {
          setIsBuffering(false);
        });
      };

      if (activeEngine === 'shaka') {
        try {
          shaka.polyfill.installAll();
          if (!shaka.Player.isBrowserSupported()) {
            tryFailoverOrError('المتصفح لا يدعم Shaka Player');
            return;
          }

          const player = new shaka.Player();
          await player.attach(video);
          if (cancelled) {
            await player.destroy();
            return;
          }
          shakaRef.current = player;

          const shakaConfig: Record<string, unknown> = {
            abr: {
              enabled: true,
              // Start light for instant playback, then smoothly escalate to HD/FHD/4K
              defaultBandwidthEstimate: smartAbrEnabled ? 900_000 : 12_000_000,
              switchInterval: 1.8,
              bandwidthUpgradeTarget: 0.78,
              bandwidthDowngradeTarget: 0.92,
            },
            streaming: {
              bufferingGoal: 12,
              rebufferingGoal: 1.2,
              retryParameters: {
                maxAttempts: 4,
                baseDelay: 350,
                backoffFactor: 1.4,
              },
            },
          };

          if (source.clearKey) {
            shakaConfig.drm = {
              clearKeys: {
                [source.clearKey.kidHex]: source.clearKey.keyHex,
              },
              preferredKeySystems: ['org.w3.clearkey'],
            };
          }

          player.configure(shakaConfig);

          const networking = player.getNetworkingEngine();
          if (networking) {
            networking.registerRequestFilter((type, request) => {
              // Critical: never proxy local ClearKey data:/blob: license URIs
              if (type === shaka.net.NetworkingEngine.RequestType.LICENSE) {
                return;
              }
              request.uris = request.uris.map((uri) => {
                if (
                  !uri ||
                  uri.startsWith('data:') ||
                  uri.startsWith('blob:') ||
                  uri.includes('/api/stream/proxy')
                ) {
                  return uri;
                }
                let target = uri;
                const originPrefix = `${window.location.origin}/`;
                if (uri.startsWith(originPrefix)) {
                  let rel = uri.slice(originPrefix.length);
                  if (rel.startsWith('api/stream/')) {
                    rel = rel.slice('api/stream/'.length);
                  }
                  try {
                    target = new URL(rel, source.url).toString();
                  } catch {
                    target = uri;
                  }
                }
                return buildClientProxyUrl(target, source.headers, source.acceptSSL);
              });
            });
          }

          player.addEventListener('error', (event) => {
            if (cancelled) return;
            const detail = (event as unknown as { detail?: { code?: number } }).detail;
            tryFailoverOrError(`Shaka ${detail?.code || ''}`.trim());
          });

          await player.load(source.proxiedUrl);
          if (!cancelled) {
            const tracks = player.getVariantTracks();
            const seenHeights = new Map<number, number>();
            tracks.forEach((tr) => {
              if (tr.height && !seenHeights.has(tr.height)) {
                seenHeights.set(tr.height, tr.id);
              }
            });
            const sortedOpts = Array.from(seenHeights.entries())
              .sort((a, b) => b[0] - a[0])
              .map(([height, id]) => {
                const badge = formatResolutionBadge(height);
                return { id, tag: badge.tag, label: badge.label, height };
              });
            setQualities(sortedOpts);
            if (sortedOpts[0]?.height) {
              setLiveResolutionHeight(sortedOpts[0].height);
            }
            setIsBuffering(false);
            attemptPlay();
          }
        } catch (err) {
          if (!cancelled) {
            const code = (err as { code?: number } | null)?.code;
            tryFailoverOrError(code ? `Shaka ${code}` : 'Shaka');
          }
        }
        return;
      }

      if (activeEngine === 'hlsjs') {
        const plat = getPlatformProfile();
        if (plat.preferNativeHls && video.canPlayType('application/vnd.apple.mpegurl')) {
          video.src = source.proxiedUrl;
          video.load();
          attemptPlay();
          return;
        }
        if (Hls.isSupported()) {
          const hls = new Hls({
            enableWorker: true,
            lowLatencyMode: true,
            backBufferLength: 16,
            maxBufferLength: 18,
            maxMaxBufferLength: 45,
            maxBufferHole: 0.5,
            highBufferWatchdogPeriod: 2,
            nudgeMaxRetry: 4,
            abrEwmaDefaultEstimate: smartAbrEnabled ? 900_000 : 14_000_000,
            abrBandWidthFactor: 0.88,
            abrBandWidthUpFactor: 0.76,
            manifestLoadingTimeOut: 7000,
            manifestLoadingMaxRetry: 3,
            manifestLoadingRetryDelay: 350,
            levelLoadingTimeOut: 7000,
            levelLoadingMaxRetry: 3,
            levelLoadingRetryDelay: 350,
            fragLoadingTimeOut: 9000,
            fragLoadingMaxRetry: 4,
            fragLoadingRetryDelay: 350,
            startFragPrefetch: true,
            capLevelToPlayerSize: false,
          });
          hlsRef.current = hls;

          let mediaRecoveryTries = 0;
          let networkRecoveryTries = 0;
          let triedDirectHttps = false;

          hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
            if (cancelled) return;
            const seenHeights = new Map<number, number>();
            (data.levels || []).forEach((lvl, idx) => {
              if (lvl.height && !seenHeights.has(lvl.height)) {
                seenHeights.set(lvl.height, idx);
              }
            });
            const sortedOpts = Array.from(seenHeights.entries())
              .sort((a, b) => b[0] - a[0])
              .map(([height, id]) => {
                const badge = formatResolutionBadge(height);
                return { id, tag: badge.tag, label: badge.label, height };
              });
            setQualities(sortedOpts);

            // Progressive low-to-high fast start: open immediately on the lightweight rung,
            // then seamlessly step up to HD/FHD/4K via nextLevel as buffer & throughput confirm
            if (sortedOpts.length > 0) {
              if (smartAbrEnabled && selectedQuality === -1) {
                const startLevels = (data.levels || []).map((lvl, idx) => ({
                  index: idx,
                  height: lvl.height || 0,
                  bitrate: lvl.bitrate || 0,
                }));
                const fastIdx = pickFastStartLevelIndex(startLevels);
                if (fastIdx >= 0) {
                  hls.startLevel = fastIdx;
                  const chosen = data.levels?.[fastIdx];
                  if (chosen?.height) {
                    setLiveResolutionHeight(chosen.height);
                  }
                }
              } else {
                hls.startLevel = sortedOpts[0].id;
                if (sortedOpts[0].height) {
                  setLiveResolutionHeight(sortedOpts[0].height);
                }
              }
            }
            setIsBuffering(false);
            attemptPlay();
          });

          hls.on(Hls.Events.LEVEL_SWITCHED, (_evt, data) => {
            if (cancelled) return;
            const lvl = hls.levels[data.level];
            if (lvl?.height) {
              setLiveResolutionHeight(lvl.height);
            }
          });

          hls.on(Hls.Events.FRAG_BUFFERED, () => {
            if (!cancelled) {
              networkRecoveryTries = 0;
              mediaRecoveryTries = 0;
              stallCountRef.current = 0;
              clearWatchTimers();
              setIsBuffering(false);
              setStreamError(null);
              setIsFatalError(false);
            }
          });

          hls.on(Hls.Events.FRAG_LOADED, (_evt, data) => {
            if (cancelled) return;
            const stats = data?.frag?.stats;
            const loadedBytes = stats?.loaded || 0;
            const loadingMs = stats?.loading
              ? Math.max(1, stats.loading.end - stats.loading.start)
              : 0;
            if (loadedBytes > 12_000 && loadingMs > 15) {
              const mbps = (loadedBytes * 8) / (loadingMs * 1000);
              lastThroughputMbpsRef.current = mbps;
              if (!smartAbrEnabled || selectedQuality !== -1) return;

              const levelInfos = (hls.levels || []).map((lvl, idx) => ({
                index: idx,
                height: lvl.height || 0,
                bitrate: lvl.bitrate || 0,
              }));
              const bufAhead = computeBufferAheadSec(video.buffered, video.currentTime);
              const currentLevelIdx =
                hls.nextLevel >= 0 ? hls.nextLevel : hls.currentLevel >= 0 ? hls.currentLevel : 0;

              if (mbps >= 1.4 && bufAhead >= 2.5) {
                goodSamplesRef.current += 1;
              } else {
                goodSamplesRef.current = 0;
              }

              const step = computeNextSmoothQualityStep({
                levels: levelInfos,
                currentIndex: currentLevelIdx,
                throughputMbps: mbps,
                bufferAheadSec: bufAhead,
                stableSamples: goodSamplesRef.current,
                maxAllowedHeight: configuredCapHeight,
              });

              if (step.direction === 'up' && step.targetIndex !== currentLevelIdx) {
                // Non-interrupting seamless segment-boundary upgrade
                hls.nextLevel = step.targetIndex;
                goodSamplesRef.current = 0;
                if (adaptiveCapHeight > 0 && step.targetHeight > adaptiveCapHeight) {
                  setAdaptiveCapHeight(0);
                }
                setAbrNotice(step.reason);
              } else if (step.direction === 'down' && step.targetIndex !== currentLevelIdx) {
                // Non-interrupting seamless segment-boundary downgrade to prevent buffering
                hls.nextLevel = step.targetIndex;
                goodSamplesRef.current = 0;
                if (step.targetHeight > 0) {
                  setAdaptiveCapHeight(step.targetHeight);
                }
                setAbrNotice(step.reason);
              } else if (mbps < 1.1) {
                stepDownQuality('سرعة شبكة منخفضة', 360);
              } else if (mbps > 7.5 && goodSamplesRef.current >= 5 && adaptiveCapHeight > 0) {
                goodSamplesRef.current = 0;
                setAdaptiveCapHeight(0);
                setAbrNotice(null);
              }
            }
          });

          hls.on(Hls.Events.ERROR, (_event, data) => {
            if (cancelled || !data.fatal) return;

            if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRecoveryTries < 4) {
              mediaRecoveryTries += 1;
              if (mediaRecoveryTries === 2) {
                hls.swapAudioCodec();
              }
              hls.recoverMediaError();
              return;
            }

            if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
              if (
                !hasPlayed &&
                !triedDirectHttps &&
                source.url.startsWith('https://')
              ) {
                triedDirectHttps = true;
                networkRecoveryTries = 0;
                hls.loadSource(source.url);
                return;
              }

              if (networkRecoveryTries < 5) {
                networkRecoveryTries += 1;
                const delay = Math.min(5000, 900 * networkRecoveryTries);
                setIsBuffering(true);
                retryTimer = setTimeout(() => {
                  if (!cancelled && hlsRef.current) {
                    hlsRef.current.startLoad();
                  }
                }, delay);
                return;
              }
            }

            tryFailoverOrError(data.details || 'انقطاع البث');
          });

          hls.loadSource(source.proxiedUrl);
          hls.attachMedia(video);
        } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
          video.src = source.proxiedUrl;
          video.load();
          attemptPlay();
        } else {
          tryFailoverOrError('المتصفح لا يدعم HLS.js');
        }
        return;
      }

      // HTML5 Direct
      video.src = source.proxiedUrl;
      video.load();
      attemptPlay();
    };

    void startPlayback();

    return () => {
      cancelled = true;
      clearWatchTimers();
      window.clearInterval(watchdogInterval);
      video.removeEventListener('playing', onVideoPlaying);
      video.removeEventListener('loadedmetadata', syncVideoResolution);
      video.removeEventListener('resize', syncVideoResolution);
      video.removeEventListener('waiting', onVideoWaiting);
      void cleanupEngines();
    };
  }, [channel?.id, activeStreamKey, reloadNonce, activeEngine, useIframeSurface, autoPlayOnSelect, watchdogEnabled, tryFailoverOrError]);

  const togglePlay = useCallback(() => {
    if (useClapprEngine && officialFrameRef.current?.contentWindow) {
      officialFrameRef.current.contentWindow.postMessage(
        { type: isPlaying ? 'cmd:pause' : 'cmd:play' },
        window.location.origin
      );
      return;
    }
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play().catch(() => undefined);
    } else {
      video.pause();
    }
  }, [useClapprEngine, isPlaying]);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => !prev);
  }, []);

  const togglePiP = useCallback(() => {
    const video = videoRef.current;
    if (!video || !document.pictureInPictureEnabled) return;
    if (document.pictureInPictureElement) {
      document.exitPictureInPicture().catch(() => undefined);
    } else {
      video.requestPictureInPicture().catch(() => undefined);
    }
  }, []);

  const toggleFullscreen = useCallback(() => {
    const el = stageShellRef.current;
    const video = videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (!document.fullscreenElement) {
      if (el?.requestFullscreen) {
        el.requestFullscreen().catch(() => {
          video?.webkitEnterFullscreen?.();
        });
      } else {
        video?.webkitEnterFullscreen?.();
      }
    } else {
      document.exitFullscreen?.().catch(() => undefined);
    }
  }, []);

  const handleQualityChange = useCallback(
    (qualityId: number) => {
      setSelectedQuality(qualityId);
      if (useClapprEngine && officialFrameRef.current?.contentWindow) {
        officialFrameRef.current.contentWindow.postMessage(
          { type: 'cmd:quality', levelId: qualityId },
          window.location.origin
        );
      } else if (hlsRef.current) {
        hlsRef.current.currentLevel = qualityId;
      } else if (shakaRef.current) {
        if (qualityId === -1) {
          shakaRef.current.configure({ abr: { enabled: true } });
        } else {
          const track = shakaRef.current.getVariantTracks().find((t) => t.id === qualityId);
          if (track) {
            shakaRef.current.configure({ abr: { enabled: false } });
            shakaRef.current.selectVariantTrack(track, true);
            if (track.height) setLiveResolutionHeight(track.height);
          }
        }
      }
    },
    [useClapprEngine]
  );

  const handleSelectEngine = useCallback((engine: PlayerEngineId) => {
    setPreferredEngine(engine);
    setStreamError(null);
    setIsFatalError(false);
    if (engine !== 'auto') {
      setActiveEngine(engine);
      triedEnginesRef.current = [engine];
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.key === 'f' || e.key === 'F') {
        if (!allowFullscreen) return;
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key === 'm' || e.key === 'M') {
        if (!allowVolumeControl) return;
        e.preventDefault();
        toggleMute();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        setReloadNonce((n) => n + 1);
      } else if (e.key === ' ' && target?.tagName !== 'BUTTON') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'PageUp' && onPrevChannel) {
        e.preventDefault();
        onPrevChannel();
      } else if (e.key === 'PageDown' && onNextChannel) {
        e.preventDefault();
        onNextChannel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleFullscreen, toggleMute, togglePlay, onPrevChannel, onNextChannel, allowFullscreen, allowVolumeControl]);

  const liveBadge = useMemo(() => {
    if (liveResolutionHeight > 0) {
      return formatResolutionBadge(liveResolutionHeight).tag;
    }
    if (activeSource?.qualityTag) return activeSource.qualityTag;
    return '';
  }, [liveResolutionHeight, activeSource?.qualityTag]);

  const showControlsNow = autoHideSec === 0 || controlsVisible || !isPlaying;

  return (
    <section
      ref={stageShellRef}
      id="broadcast-stage"
      onPointerMove={revealControlsTemporarily}
      onPointerDown={revealControlsTemporarily}
      className={`overflow-hidden ${template.stageBg} border-y sm:border ${template.borderClass} ${
        isFullscreen ? 'flex h-screen w-screen flex-col' : 'sm:rounded-lg'
      }`}
    >
      {/* Flat Top Control Strip: Back + Channel Title + Quick Tools */}
      {showTopBar && (
      <div className={`flex flex-wrap items-center justify-between gap-2 ${template.surfaceBg} px-3 py-2 border-b ${template.borderClass}`}>
        <div className="flex min-w-0 items-center gap-2">
          {onBackToHome && (
            <button
              type="button"
              onClick={onBackToHome}
              aria-label="العودة للرئيسية"
              className="flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-white/[0.08] bg-[#161922] px-3 text-xs font-medium text-slate-100 hover:bg-[#1E222E] transition-colors"
            >
              <ArrowRight className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">الرئيسية</span>
            </button>
          )}
          <button
            type="button"
            onClick={onRefreshStreams}
            disabled={!channel}
            aria-label="تحديث السيرفرات"
            title="تحديث السيرفرات من المصدر"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-white/[0.08] bg-[#161922] text-slate-200 hover:bg-[#1E222E] hover:text-white disabled:opacity-40 transition-colors"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loadingStreams ? `animate-spin ${accent.text}` : ''}`}
            />
          </button>

          {channel && (
            <div className="flex items-center gap-2 px-1 text-xs min-w-0">
              <span className="max-w-[200px] sm:max-w-[300px] truncate font-display text-sm font-bold text-white">
                {channel.name}
              </span>
              <span className="text-slate-600 hidden sm:inline" aria-hidden="true">·</span>
              <span className="text-[11px] text-slate-400 font-mono-num hidden sm:inline">
                {sources.length > 0 ? `${sources.length} سيرفر` : 'جارٍ الفحص'}
              </span>
            </div>
          )}
        </div>

        {/* Left Side (RTL) / Second Row on Mobile: Active Channel Title, Resolution & Actions */}
        <div className="flex w-full items-center justify-between gap-2 lg:w-auto lg:justify-end shrink-0 border-t border-white/6 pt-1.5 lg:border-t-0 lg:pt-0">
          {channel ? (
            <div className="flex items-center gap-2 px-1 text-xs min-w-0">
              <span className="max-w-[180px] truncate font-bold text-white">
                {channel.name}
              </span>
              {liveBadge && (
                <>
                  <span className="text-slate-500" aria-hidden="true">·</span>
                  <span className="font-mono-num font-bold text-amber-400 shrink-0">{liveBadge}</span>
                </>
              )}
            </div>
          ) : (
            <div className="lg:hidden" />
          )}

          <div className="flex items-center gap-1.5 shrink-0">
            {onPrevChannel && (
              <button
                type="button"
                onClick={onPrevChannel}
                disabled={!hasPrevChannel}
                aria-label="القناة السابقة"
                className="hidden sm:flex h-9 w-9 lg:h-10 lg:w-10 items-center justify-center rounded-xl bg-white/6 text-slate-200 hover:bg-white/15 disabled:opacity-30"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            )}

            {onNextChannel && (
              <button
                type="button"
                onClick={onNextChannel}
                disabled={!hasNextChannel}
                aria-label="القناة التالية"
                className="hidden sm:flex h-9 w-9 lg:h-10 lg:w-10 items-center justify-center rounded-xl bg-white/6 text-slate-200 hover:bg-white/15 disabled:opacity-30"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            )}

            {channel && (
              <button
                type="button"
                onClick={() => onToggleFavorite(channel.id)}
                aria-label={isFavorite ? 'إزالة من المفضلة' : 'إضافة للمفضلة'}
                className={`flex h-9 w-9 lg:h-10 lg:w-10 items-center justify-center rounded-xl transition-colors ${
                  isFavorite
                    ? 'bg-amber-500/20 text-amber-400'
                    : 'bg-white/6 text-slate-300 hover:bg-white/15 hover:text-white'
                }`}
              >
                <Star className={`h-4 w-4 ${isFavorite ? 'fill-amber-400' : ''}`} />
              </button>
            )}

            {allowFitToggle && (
              <button
                type="button"
                onClick={cycleVideoFit}
                aria-label={
                  videoFit === 'contain'
                    ? 'عرض قياسي'
                    : videoFit === 'cover'
                      ? 'ملء الإطار'
                      : 'تمدد كامل'
                }
                title={
                  videoFit === 'contain'
                    ? 'تغيير إلى ملء الإطار'
                    : videoFit === 'cover'
                      ? 'تغيير إلى تمدد كامل'
                      : 'تغيير إلى عرض قياسي'
                }
                className={`flex h-9 w-9 lg:h-10 lg:w-10 items-center justify-center rounded-xl transition-colors ${
                  videoFit !== 'contain'
                    ? 'bg-violet-500/25 text-violet-300'
                    : 'bg-white/6 text-slate-200 hover:bg-white/15 hover:text-white'
                }`}
              >
                <Scaling className="h-4 w-4" />
              </button>
            )}

            {allowFullscreen && (
              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label={isFullscreen ? 'إنهاء ملء الشاشة' : 'ملء الشاشة'}
                className="flex h-9 w-9 lg:h-10 lg:w-10 items-center justify-center rounded-xl bg-white/6 text-slate-200 hover:bg-white/15 hover:text-white"
              >
                {isFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
              </button>
            )}
          </div>
        </div>
      </div>
      )}

      {/* Player Engine & Main Source Official Player Bar */}
      {showEngineBar && channel && activeSource && (
        <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0D0F14] px-3 py-2 border-b border-white/[0.08]">
          <div className="flex min-w-0 items-center gap-1.5 overflow-x-auto py-0.5 scrollbar-none">
            <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-medium text-slate-400">
              <Cpu className="h-3.5 w-3.5 text-blue-400" />
              <span>المشغلات ({compatibleEngines.length}):</span>
            </span>

            <button
              type="button"
              onClick={() => handleSelectEngine('auto')}
              className={`shrink-0 whitespace-nowrap rounded-md px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                preferredEngine === 'auto'
                  ? 'bg-blue-600 text-white'
                  : 'border border-white/[0.08] bg-[#161922] text-slate-300 hover:bg-[#1E222E] hover:text-white'
              }`}
            >
              تلقائي ({ENGINE_LABELS[activeEngine]})
            </button>

            {effectiveOfficialPlayerUrl && (
              <button
                type="button"
                onClick={() => handleSelectEngine('webplayer')}
                className={`shrink-0 whitespace-nowrap rounded-md px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                  activeEngine === 'webplayer'
                    ? 'bg-emerald-600 text-white'
                    : 'border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                }`}
              >
                المشغل الرئيسي من المصدر
              </button>
            )}

            {compatibleEngines
              .filter((eng) => eng !== 'webplayer')
              .map((eng) => {
                const isManuallySelected = preferredEngine === eng;
                const isRunning = activeEngine === eng;
                const measuredMs = activeSource?.url
                  ? engineBenchmarker.getEstimatedMs(activeSource.url, eng)
                  : null;
                const estMs = measuredMs ?? activeSource?.engineLatencyEstimates?.[eng] ?? null;
                return (
                  <button
                    key={eng}
                    type="button"
                    onClick={() => handleSelectEngine(eng)}
                    className={`shrink-0 whitespace-nowrap rounded-md px-2.5 py-1.5 text-[11px] font-medium transition-colors inline-flex items-center gap-1.5 ${
                      isManuallySelected
                        ? 'bg-blue-600 text-white'
                        : isRunning
                          ? 'border border-blue-500/50 bg-blue-500/15 text-blue-200'
                          : 'border border-white/[0.08] bg-[#161922] text-slate-300 hover:bg-[#1E222E] hover:text-white'
                    }`}
                  >
                    <span>{ENGINE_LABELS[eng]}</span>
                    {estMs !== null && (
                      <span className="font-mono-num text-[10px] opacity-80">{estMs}ms</span>
                    )}
                  </button>
                );
              })}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {smartAbrEnabled && (
              <span
                title={abrNotice || 'ميزة خفض ورفع الجودة تلقائياً لتجنب التقطّع'}
                className={`hidden sm:inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-bold ${
                  adaptiveCapHeight > 0
                    ? 'border-amber-400/40 bg-amber-500/15 text-amber-300'
                    : 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300'
                }`}
              >
                <Wifi className="h-3 w-3" />
                <span>{adaptiveCapHeight > 0 ? `تكيّف ${adaptiveCapHeight}p` : 'ABR ذكي'}</span>
              </span>
            )}
            {qualities.length > 0 && (
              <div className="flex items-center gap-1.5">
                <SlidersHorizontal className={`h-3.5 w-3.5 ${accent.text}`} />
                <label className="sr-only" htmlFor="stage-quality-select">
                  الجودة
                </label>
                <select
                  id="stage-quality-select"
                  value={selectedQuality}
                  onChange={(e) => handleQualityChange(Number.parseInt(e.target.value, 10))}
                  aria-label="الجودة"
                  className="cursor-pointer rounded-lg border border-white/12 bg-[#161829] px-2.5 py-1.5 text-[11px] font-semibold font-mono-num text-white focus:border-violet-400 focus:outline-none"
                >
                  <option value={-1}>تلقائي ذكي (تصاعد من الضعيف إلى HD/4K)</option>
                  {qualities.map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Cinema Broadcast Viewport */}
      <div
        className={`relative w-full overflow-hidden bg-black ${
          isFullscreen ? 'flex-1 min-h-0' : 'aspect-video'
        }`}
      >
        {(!channel || isRadioOrAudio || isFatalError) && !backdropFailed && (
          <img
            src={POSTER_BACKDROP_URL}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setBackdropFailed(true)}
            className="absolute inset-0 h-full w-full object-cover opacity-35"
          />
        )}

        <video
          ref={videoRef}
          playsInline
          autoPlay
          onClick={togglePlay}
          onPlay={() => {
            setIsPlaying(true);
            setIsBuffering(false);
          }}
          onPause={() => setIsPlaying(false)}
          onWaiting={() => setIsBuffering(true)}
          onCanPlay={() => setIsBuffering(false)}
          onError={() => {
            if (activeSource && activeEngine === 'html5') {
              tryFailoverOrError('تعذر تشغيل البث');
            }
          }}
          className={`relative z-10 h-full w-full cursor-pointer ${
            videoFit === 'cover'
              ? 'object-cover'
              : videoFit === 'fill'
                ? 'object-fill'
                : 'object-contain'
          } ${
            !channel || isRadioOrAudio || useIframeSurface || isFatalError
              ? 'opacity-0 pointer-events-none'
              : 'opacity-100'
          }`}
        />

        {/* Integrated Clappr Player */}
        {channel && useClapprEngine && officialIframeSrc && !isFatalError && (
          <iframe
            ref={officialFrameRef}
            key={`official_${activeStreamKey}_${reloadNonce}`}
            src={officialIframeSrc}
            title={channel.name}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            className="absolute inset-0 z-20 h-full w-full border-0 bg-black"
          />
        )}

        {/* Main Source Official Web Player */}
        {channel && useWebPlayerEngine && effectiveOfficialPlayerUrl && !isFatalError && (
          <iframe
            key={`webplayer_${channel.id}_${activeStreamKey}_${reloadNonce}`}
            src={effectiveOfficialPlayerUrl}
            title={channel.name}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            referrerPolicy="no-referrer"
            className="absolute inset-0 z-20 h-full w-full border-0 bg-black"
          />
        )}

        {/* Direct Web / YouTube Embed */}
        {channel && useEmbedEngine && activeSource && !isFatalError && (
          <iframe
            key={`embed_${activeStreamKey}_${reloadNonce}`}
            src={activeSource.url}
            title={channel.name}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            referrerPolicy="no-referrer"
            className="relative z-20 h-full w-full border-0 bg-black"
          />
        )}

        {/* Persistent Site Watermark Logo Overlay (Unified across ALL engines + Fullscreen + Timer + Free Scale 0.35-3.2 + Glass/Transparent) */}
        {(siteConfig?.watermarkEnabled ?? false) && !watermarkFailed && (() => {
          const isCustomPos = siteConfig?.watermarkPosition === 'custom';
          const wmScale = Math.max(0.35, Math.min(3.2, siteConfig?.watermarkScale ?? 1));
          const wmOpacity = wmScheduledVisible ? (siteConfig?.watermarkOpacity ?? 0.9) : 0;
          const useGlassBox = siteConfig?.watermarkGlassBox ?? true;
          const wmTransition = siteConfig?.watermarkTransition || 'fade';
          const baseTransform = isCustomPos ? 'translate(-50%, -50%) ' : '';
          return (
            <div
              data-player-watermark="true"
              data-wm-visible={wmScheduledVisible ? 'true' : 'false'}
              aria-hidden={!wmScheduledVisible}
              style={{
                opacity: wmOpacity,
                transform: `${baseTransform}scale(${wmScale})`,
                transformOrigin: getWatermarkTransformOrigin(
                  siteConfig?.watermarkPosition || 'top-right'
                ),
                ...(isCustomPos
                  ? {
                      left: `${Math.max(4, Math.min(96, siteConfig?.watermarkX ?? 93))}%`,
                      top: `${Math.max(4, Math.min(96, siteConfig?.watermarkY ?? 8))}%`,
                    }
                  : undefined),
              }}
              className={`pointer-events-none select-none absolute z-40 wm-transition-base wm-transition-${wmTransition} ${
                wmScheduledVisible ? 'wm-shown' : 'wm-hidden'
              } ${getWatermarkPositionClass(siteConfig?.watermarkPosition || 'top-right')}`}
            >
              <div
                className={`relative flex items-center gap-2 p-1 sm:p-1.5 wm-anim-${
                  siteConfig?.watermarkAnimation || 'shine'
                } ${
                  useGlassBox
                    ? 'rounded-xl bg-black/38 backdrop-blur-[3px] border border-white/15 shadow-lg shadow-black/50'
                    : 'rounded-xl bg-transparent drop-shadow-[0_4px_12px_rgba(0,0,0,0.85)]'
                }`}
              >
                <img
                  src={siteConfig?.watermarkUrl || siteConfig?.logoUrl || DEFAULT_WATERMARK_LOGO}
                  alt={siteConfig?.siteName || 'ميمي'}
                  referrerPolicy="no-referrer"
                  onError={() => setWatermarkFailed(true)}
                  className={`${getWatermarkSizeClass(
                    siteConfig?.watermarkSize || 'md'
                  )} ${useGlassBox ? 'rounded-lg' : ''} object-contain shrink-0`}
                />
                {(siteConfig?.watermarkShowLabel ?? true) && (
                  <span
                    dir="ltr"
                    className="hidden sm:inline font-display text-[11px] font-extrabold tracking-wide text-white/95 pl-1 drop-shadow whitespace-nowrap"
                  >
                    {siteConfig?.siteBrandTag || 'MEMI'}
                  </span>
                )}
              </div>
            </div>
          );
        })()}

        {/* Broadcast Player Text Overlay + Multi-Cue Timed Messages (Unified across ALL engines + Fullscreen) */}
        {siteConfig?.overlayTextEnabled && overlayTextState.text && (() => {
          const textPos = siteConfig.overlayTextPosition || 'bottom-bar';
          const textStyle = siteConfig.overlayTextStyle || 'badge';
          const textAnim = siteConfig.overlayTextAnimation || 'marquee';
          const textTrans = siteConfig.overlayTextTransition || 'slide';
          const textDir = siteConfig.overlayTextDirection === 'ltr' ? 'ltr' : 'rtl';
          const fontSize = Math.max(10, Math.min(44, siteConfig.overlayTextSize ?? 15));
          const bgOpacity = Math.max(0, Math.min(1, siteConfig.overlayTextBgOpacity ?? 0.72));
          const fgOpacity = Math.max(0.15, Math.min(1, siteConfig.overlayTextOpacity ?? 0.96));
          const speedSec = Math.max(6, Math.min(60, siteConfig.overlayTextSpeedSec ?? 18));
          const isMarquee = textAnim === 'marquee' || textAnim === 'marquee-ltr';
          const isCustomPos = textPos === 'custom';
          const boxStyleClass =
            textStyle === 'ticker'
              ? 'w-full rounded-lg border-y border-white/15 px-3 py-1.5 backdrop-blur-sm overflow-hidden'
              : textStyle === 'lower-third'
                ? `rounded-xl ${textDir === 'rtl' ? 'border-r-4' : 'border-l-4'} ${accent.border} px-4 py-2 backdrop-blur-md shadow-xl shadow-black/50`
                : textStyle === 'banner'
                  ? 'w-full rounded-xl border border-white/15 px-4 py-2 backdrop-blur-md text-center shadow-xl shadow-black/50'
                  : textStyle === 'floating'
                    ? 'px-3 py-1 drop-shadow-[0_3px_10px_rgba(0,0,0,0.9)]'
                    : 'rounded-xl border border-white/15 px-3.5 py-1.5 backdrop-blur-sm shadow-lg shadow-black/50 overflow-hidden';

          return (
            <div
              data-player-overlay-text="true"
              data-text-visible={overlayTextState.visible ? 'true' : 'false'}
              aria-hidden={!overlayTextState.visible}
              dir={textDir}
              style={{
                opacity: overlayTextState.visible ? fgOpacity : 0,
                ...(isCustomPos
                  ? {
                      left: `${Math.max(4, Math.min(96, siteConfig.overlayTextX ?? 50))}%`,
                      top: `${Math.max(4, Math.min(96, siteConfig.overlayTextY ?? 86))}%`,
                      transform: 'translate(-50%, -50%)',
                    }
                  : undefined),
              }}
              className={`pointer-events-none select-none absolute z-40 wm-transition-base wm-transition-${textTrans} ${
                overlayTextState.visible ? 'wm-shown' : 'wm-hidden'
              } ${getOverlayTextPositionClass(textPos)}`}
            >
              <div
                style={{
                  backgroundColor:
                    textStyle === 'floating' ? 'transparent' : hexToRgba(siteConfig.overlayTextBgColor, bgOpacity),
                  color: siteConfig.overlayTextColor || '#ffffff',
                  fontSize: `${fontSize}px`,
                  fontWeight: siteConfig.overlayTextBold ?? true ? 800 : 500,
                  ['--marquee-speed' as string]: `${speedSec}s`,
                }}
                className={`${boxStyleClass} ${isMarquee ? 'overflow-hidden' : ''}`}
              >
                <div
                  className={`txt-anim-${textAnim} ${
                    isMarquee ? 'inline-block whitespace-nowrap' : 'leading-snug'
                  }`}
                >
                  {overlayTextState.text}
                </div>
              </div>
            </div>
          );
        })()}

        {/* Adaptive Quality Toast Notice (compact, non-blocking) */}
        {abrNotice && smartAbrEnabled && channel && (
          <div
            className={`pointer-events-none absolute top-3 z-40 max-w-[60%] rounded-lg bg-black/65 border border-amber-400/30 px-2.5 py-1 text-[10px] sm:text-xs font-semibold text-amber-200 backdrop-blur-sm ${
              siteConfig?.watermarkPosition === 'top-left' ? 'right-3' : 'left-3'
            }`}
          >
            {abrNotice}
          </div>
        )}

        {/* Radio Visual Stage */}
        {channel && isRadioOrAudio && !useIframeSurface && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center p-6 text-center bg-gradient-to-t from-black/85 via-black/45 to-black/55">
            <div className="mb-3 flex h-20 w-20 items-center justify-center rounded-2xl bg-[#141524]/90 border border-white/10">
              {channel.logoUrl && !logoFailed ? (
                <img
                  src={channel.logoUrl}
                  alt={channel.name}
                  referrerPolicy="no-referrer"
                  onError={() => setLogoFailed(true)}
                  className="h-14 w-14 object-contain"
                />
              ) : (
                <Radio className="h-9 w-9 text-violet-400" />
              )}
            </div>
            <h2 className="font-display text-lg font-bold text-white sm:text-2xl">
              {channel.name}
            </h2>
            <p className="mt-1 text-xs sm:text-sm text-violet-300">
              {isPlaying ? 'البث الإذاعي يعمل الآن' : 'اضغط تشغيل للاستماع'}
            </p>
          </div>
        )}

        {/* Empty Standby */}
        {!channel && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center p-6 text-center bg-black/45">
            <Tv className="mb-3 h-10 w-10 text-violet-400" />
            <h2 className="font-display text-lg font-bold text-white sm:text-xl">
              اختر قناة للمشاهدة
            </h2>
          </div>
        )}

        {/* Buffering Indicator */}
        {channel &&
          (loadingStreams || (isBuffering && !useClapprEngine && !useWebPlayerEngine)) &&
          !useEmbedEngine &&
          !isFatalError && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/45">
              <div className="flex items-center gap-2 rounded-xl bg-[#0D0E17]/95 border border-white/10 px-4 py-2 text-xs font-semibold text-white">
                <RefreshCw className="h-4 w-4 animate-spin text-violet-400" />
                <span>جارٍ تحميل البث بأعلى دقة...</span>
              </div>
            </div>
          )}

        {/* Clean Recovery / Error Alert */}
        {streamError && (
          <div
            className={`${
              isFatalError
                ? 'absolute inset-0 z-30 flex items-center justify-center bg-black/75 p-4'
                : 'absolute inset-x-3 top-3 z-30'
            }`}
          >
            <div
              className={`flex items-center justify-between gap-3 rounded-xl bg-[#11121F]/95 border border-white/15 px-4 py-3 text-xs text-slate-100 ${
                isFatalError ? 'max-w-md w-full flex-col text-center py-6 gap-4' : ''
              }`}
            >
              <div className={`flex items-center gap-2 min-w-0 ${isFatalError ? 'flex-col' : ''}`}>
                <AlertTriangle
                  className={`${isFatalError ? 'h-8 w-8' : 'h-4 w-4'} shrink-0 text-amber-400`}
                />
                <span className={isFatalError ? 'text-sm font-semibold leading-relaxed' : 'truncate'}>
                  {streamError}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {activeSource?.officialPlayerUrl && activeEngine !== 'webplayer' && (
                  <button
                    type="button"
                    onClick={() => handleSelectEngine('webplayer')}
                    className="rounded-lg border border-white/15 bg-white/8 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/15"
                  >
                    تشغيل بمشغل الويب
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setReloadNonce((n) => n + 1)}
                  className="rounded-lg bg-violet-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-violet-500"
                >
                  إعادة المحاولة
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Native Video Bottom Controls (with Auto-Hide + Admin Control Flags) */}
        {showBottomControls && channel && !useIframeSurface && !isFatalError && (
          <div
            className={`absolute inset-x-0 bottom-0 z-30 flex items-center justify-between gap-2 bg-gradient-to-t from-black/95 via-black/60 to-transparent px-3 pb-2.5 pt-8 sm:px-4 transition-opacity duration-300 ${
              showControlsNow ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
          >
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={togglePlay}
                aria-label={isPlaying ? 'إيقاف' : 'تشغيل'}
                className={`flex h-10 w-10 items-center justify-center rounded-xl ${accent.solidBg} text-white ${accent.solidHover} transition-colors`}
              >
                {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              </button>

              <span className="hidden sm:inline-flex items-center gap-1.5 px-2 text-xs font-bold text-white">
                <span className="h-2 w-2 rounded-full bg-rose-500" aria-hidden="true" />
                <span>مباشر</span>
              </span>

              {allowVolumeControl && (
                <>
                  <button
                    type="button"
                    onClick={toggleMute}
                    aria-label={isMuted ? 'إلغاء الكتم' : 'كتم'}
                    className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20"
                  >
                    {isMuted || volume === 0 ? (
                      <VolumeX className="h-4 w-4" />
                    ) : (
                      <Volume2 className="h-4 w-4" />
                    )}
                  </button>

                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={isMuted ? 0 : volume}
                    onChange={(e) => {
                      const v = Number.parseFloat(e.target.value);
                      setVolume(v);
                      setIsMuted(v === 0);
                    }}
                    aria-label="الصوت"
                    className="hidden w-20 accent-violet-400 sm:block"
                  />
                </>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {qualities.length > 1 && (
                <label className="flex h-10 items-center gap-1.5 rounded-xl bg-white/10 px-2.5 text-xs text-white">
                  <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-violet-400" />
                  <select
                    value={selectedQuality}
                    onChange={(e) => handleQualityChange(Number.parseInt(e.target.value, 10))}
                    aria-label="الجودة"
                    className="cursor-pointer bg-transparent text-xs font-mono-num text-white focus:outline-none"
                  >
                    <option value={-1} className="bg-[#121321] text-white">
                      أعلى دقة
                    </option>
                    {qualities.map((q) => (
                      <option key={q.id} value={q.id} className="bg-[#121321] text-white">
                        {q.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {allowFitToggle && (
                <button
                  type="button"
                  onClick={cycleVideoFit}
                  aria-label="تغيير أبعاد الفيديو"
                  title={`الوضع الحالي: ${videoFit}`}
                  className="hidden sm:flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20"
                >
                  <Scaling className="h-4 w-4" />
                </button>
              )}

              {allowPiP && !isRadioOrAudio && document.pictureInPictureEnabled && (
                <button
                  type="button"
                  onClick={togglePiP}
                  aria-label="صورة داخل صورة"
                  title="صورة داخل صورة"
                  className="hidden sm:flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20"
                >
                  <PictureInPicture2 className="h-4 w-4" />
                </button>
              )}

              {allowFullscreen && (
                <button
                  type="button"
                  onClick={toggleFullscreen}
                  aria-label={isFullscreen ? 'إنهاء ملء الشاشة' : 'ملء الشاشة'}
                  className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20"
                >
                  {isFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Unified Floating Control Strip for Iframe/Embed/Clappr Engines (everywhere & fullscreen) */}
        {showBottomControls && channel && useIframeSurface && !isFatalError && (
          <div
            data-unified-controls="true"
            className={`absolute bottom-2.5 left-1/2 -translate-x-1/2 z-40 flex items-center gap-1 rounded-2xl border border-white/15 bg-black/70 px-2 py-1.5 backdrop-blur-md shadow-xl transition-opacity duration-300 ${
              showControlsNow ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
          >
            {onPrevChannel && (
              <button
                type="button"
                onClick={onPrevChannel}
                disabled={!hasPrevChannel}
                aria-label="القناة السابقة"
                className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20 disabled:opacity-30"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            )}
            {useClapprEngine && allowVolumeControl && (
              <button
                type="button"
                onClick={toggleMute}
                aria-label={isMuted ? 'إلغاء الكتم' : 'كتم'}
                className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20"
              >
                {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
            )}
            {allowFitToggle && (
              <button
                type="button"
                onClick={cycleVideoFit}
                aria-label="تغيير أبعاد العرض"
                className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20"
              >
                <Scaling className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              aria-label="إعادة تحميل البث"
              className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
            {allowFullscreen && (
              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label={isFullscreen ? 'إنهاء ملء الشاشة' : 'ملء الشاشة'}
                className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20"
              >
                {isFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
              </button>
            )}
            {onNextChannel && (
              <button
                type="button"
                onClick={onNextChannel}
                disabled={!hasNextChannel}
                aria-label="القناة التالية"
                className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20 disabled:opacity-30"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Integrated Flat Server Switcher Panel Inside the Player Shell */}
      {channel && !isFullscreen && (
        <div className="border-t border-white/[0.08] bg-[#111318] px-3 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <span className="text-xs font-semibold text-slate-200">
              سيرفرات البث المتاحة
            </span>
            <span className="text-[11px] font-mono-num text-slate-400">
              {loadingStreams
                ? 'جارٍ التحديث...'
                : `${sources.length} سيرفر · ${new Set(sources.map((s) => s.originHost).filter(Boolean)).size || sources.length} مستقل`}
            </span>
          </div>

          {sources.length === 0 ? (
            <p className="text-xs text-slate-400 py-1">
              {loadingStreams ? 'جارٍ جلب السيرفرات من المصدر الرئيسي...' : 'لا توجد سيرفرات إضافية حالياً.'}
            </p>
          ) : (
            <div className="flex items-center gap-2 overflow-x-auto pb-0.5 scrollbar-none">
              {sources.map((src, idx) => {
                const selected = idx === activeSourceIndex;
                const tag = getShortServerTag(src);
                const enginesCount =
                  (src.compatibleEngines && src.compatibleEngines.length) ||
                  getCompatibleEngines(src, isRadioOrAudio).length;
                const statusDot =
                  src.status === 'verified' || src.probeHealthy
                    ? 'bg-emerald-400'
                    : src.status === 'embed'
                      ? 'bg-blue-400'
                      : 'bg-slate-500';
                return (
                  <button
                    key={`${src.id}_${idx}`}
                    type="button"
                    data-server-btn="true"
                    title={`${src.label}${src.originHost ? ` · ${src.originHost}` : ''} · ${enginesCount} مشغل`}
                    onClick={() => onSelectSource(idx)}
                    className={`flex shrink-0 items-center gap-2 rounded-md border px-3 py-2 text-right transition-colors min-w-[128px] ${
                      selected
                        ? 'border-blue-500 bg-blue-600/20 text-white'
                        : 'border-white/[0.08] bg-[#161922] text-slate-300 hover:border-white/[0.2] hover:bg-[#1E222E]'
                    }`}
                  >
                    <span
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded font-mono-num text-[11px] font-semibold ${
                        selected ? 'bg-blue-600 text-white' : 'bg-[#0D0F14] text-slate-300'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <div className="min-w-0 flex flex-col">
                      <span className="truncate text-[11px] font-semibold leading-tight flex items-center gap-1">
                        <span>{tag}</span>
                        {src.isIndependentHost && (
                          <span className="rounded bg-emerald-500/15 px-1 text-[9px] text-emerald-300">
                            مستقل
                          </span>
                        )}
                      </span>
                      <span className="flex items-center gap-1 text-[10px] text-slate-400 font-mono-num leading-tight">
                        <span className={`h-1.5 w-1.5 rounded-full ${statusDot}`} aria-hidden="true" />
                        {typeof src.latencyMs === 'number' && src.latencyMs > 0
                          ? `${src.latencyMs}ms`
                          : src.format.toUpperCase()}
                        <span>· {enginesCount} مشغل</span>
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Smart TV Horizontal Quick Channel Zap Dock */}
      {showDock && dockChannels.length > 0 && onSelectChannel && (
        <div className="border-t border-white/[0.08] bg-[#0D0F14] px-3 py-3">
          <div
            ref={dockScrollRef}
            className="flex items-stretch gap-2.5 overflow-x-auto pb-0.5 scrollbar-none"
          >
            {dockChannels.slice(0, 40).map((ch) => {
              const selected = channel?.id === ch.id;
              return (
                <button
                  key={`dock_${ch.topicId}_${ch.id}`}
                  ref={selected ? activeDockCardRef : null}
                  type="button"
                  data-dock-card="true"
                  onClick={() => onSelectChannel(ch)}
                  className={`flex w-28 sm:w-32 shrink-0 flex-col overflow-hidden rounded-xl border transition-all duration-150 text-center focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 focus-visible:scale-[1.03] ${
                    selected
                      ? 'border-violet-400 bg-violet-600/20 text-white ring-1 ring-violet-400/60 shadow-md shadow-violet-950/60'
                      : 'border-white/8 bg-[#121320] text-slate-200 hover:border-white/25 hover:bg-[#191B2D]'
                  }`}
                >
                  <div className="flex h-14 w-full items-center justify-center bg-gradient-to-b from-white/[0.04] to-transparent p-2">
                    <DockLogo ch={ch} />
                  </div>
                  <div className="px-2 py-1.5">
                    <span
                      className={`block truncate text-[11px] font-bold ${
                        selected ? 'text-violet-200' : 'text-slate-200'
                      }`}
                    >
                      {ch.name}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
