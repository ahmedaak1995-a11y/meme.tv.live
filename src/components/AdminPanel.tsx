import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Activity,
  ArrowRight,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  Database,
  Eye,
  EyeOff,
  Image as ImageIcon,
  KeyRound,
  Layers,
  Lock,
  LogOut,
  Palette,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Server,
  Shield,
  SlidersHorizontal,
  Smartphone,
  Star,
  Trash2,
  Trophy,
  Tv,
  Upload,
  Wifi,
  X,
  Zap,
} from 'lucide-react';
import type { BroadcastChannel, BroadcastTopic, PlayerEngineId } from '../types/broadcast';
import type {
  AccentPreset,
  AdminSiteConfig,
  BeinRepairSummary,
  ChannelOverrideEntry,
  CrawlerSnapshot,
  CustomChannelEntry,
  ExtraServerEntry,
  OverlayTextPosition,
  OverlayTextStyle,
  PublicSiteConfig,
  QualityCapOption,
  SiteTemplateId,
  VideoFitMode,
  WatermarkDisplayMode,
  WatermarkPosition,
  WatermarkSize,
} from '../types/config';
import { ACCENT_PALETTES, SITE_TEMPLATES } from '../utils/accentTheme';
import { hexToRgb, processImageRemoveBackground } from '../utils/bgRemover';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  ADMIN_EMAIL,
  FIREBASE_PROJECT_ID,
  FIRESTORE_DATABASE_ID,
  auth,
} from '../firebase';
import {
  deleteChannelOverrideFromCloud,
  deleteCustomChannelFromCloud,
  isAuthorizedAdminUser,
  loadPublicConfigFromCloud,
  signInAdminWithGoogle,
  signOutCloud,
  syncAllAdminDataToCloud,
  syncExtraServersForChannelToCloud,
  syncSingleChannelOverrideToCloud,
} from '../services/firestoreSync';

interface AdminPanelProps {
  onExit: () => void;
  onConfigUpdated: (config: PublicSiteConfig) => void;
}

type AdminTab = 'overview' | 'player' | 'appearance' | 'curation' | 'android';

const TAB_ITEMS: Array<{ id: AdminTab; label: string; icon: React.ReactNode }> = [
  { id: 'overview', label: 'القيادة والمصدر', icon: <Activity className="h-4 w-4" /> },
  { id: 'player', label: 'المشغلات والتوافق', icon: <Wifi className="h-4 w-4" /> },
  { id: 'appearance', label: 'المظهر والشعار', icon: <Palette className="h-4 w-4" /> },
  { id: 'curation', label: 'القنوات والسيرفرات', icon: <Layers className="h-4 w-4" /> },
  { id: 'android', label: 'تطبيق الأندرويد والأمان', icon: <Smartphone className="h-4 w-4" /> },
];

const ENGINE_OPTIONS: Array<{ id: PlayerEngineId; label: string }> = [
  { id: 'auto', label: 'تلقائي سريع (موصى به)' },
  { id: 'hlsjs', label: 'HLS.js التكيّفي' },
  { id: 'shaka', label: 'Shaka DRM' },
  { id: 'clappr', label: 'Clappr الموحّد' },
  { id: 'html5', label: 'Native HTML5' },
  { id: 'webplayer', label: 'مشغل المصدر الرسمي' },
  { id: 'embed', label: 'إطار مضمّن' },
];

const POSITION_OPTIONS: Array<{ id: WatermarkPosition; label: string }> = [
  { id: 'top-right', label: 'أعلى اليمين' },
  { id: 'top-left', label: 'أعلى اليسار' },
  { id: 'bottom-right', label: 'أسفل اليمين' },
  { id: 'bottom-left', label: 'أسفل اليسار' },
  { id: 'center', label: 'المنتصف' },
  { id: 'custom', label: 'موضع حر (X / Y)' },
];

const OVERLAY_STYLE_OPTIONS: Array<{ id: OverlayTextStyle; label: string }> = [
  { id: 'badge', label: 'بطاقة نظيفة' },
  { id: 'ticker', label: 'شريط متحرك' },
  { id: 'lower-third', label: 'شريط بث سفلي' },
  { id: 'banner', label: 'لافتة كاملة' },
  { id: 'floating', label: 'نص شفاف مباشر' },
];

const OVERLAY_POS_OPTIONS: Array<{ id: OverlayTextPosition; label: string }> = [
  { id: 'bottom-bar', label: 'شريط سفلي' },
  { id: 'top-bar', label: 'شريط علوي' },
  { id: 'top-right', label: 'أعلى اليمين' },
  { id: 'top-left', label: 'أعلى اليسار' },
  { id: 'bottom-right', label: 'أسفل اليمين' },
  { id: 'bottom-left', label: 'أسفل اليسار' },
  { id: 'center', label: 'المنتصف' },
];

const VIDEO_FIT_OPTIONS: Array<{ id: VideoFitMode; label: string }> = [
  { id: 'contain', label: 'قياسي بدون قص' },
  { id: 'cover', label: 'ملء الشاشة' },
  { id: 'fill', label: 'تمدد كامل' },
];

const CARD_CLS = 'rounded-xl border border-white/[0.08] bg-[#12151C] p-4 sm:p-5';
const INPUT_CLS =
  'w-full rounded-lg border border-white/[0.1] bg-[#0B0D12] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none';
const BTN_PRIMARY =
  'inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50 transition-colors';
const BTN_SECONDARY =
  'inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#181C26] px-3.5 py-2 text-xs font-medium text-slate-100 hover:bg-[#222836] disabled:opacity-50 transition-colors';

function ToggleRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-3 rounded-lg border border-white/[0.07] bg-[#0B0D12] px-3.5 py-2.5 cursor-pointer hover:border-white/[0.15]">
      <div className="min-w-0">
        <div className="text-xs font-medium text-slate-100">{label}</div>
        {hint && <div className="text-[11px] text-slate-400 mt-0.5">{hint}</div>}
      </div>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 shrink-0 accent-blue-500"
      />
    </label>
  );
}

export function AdminPanel({ onExit, onConfigUpdated }: AdminPanelProps) {
  const [token, setToken] = useState<string | null>(null);
  const [username, setUsername] = useState('meme');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  const [tab, setTab] = useState<AdminTab>('overview');
  const [config, setConfig] = useState<AdminSiteConfig | null>(null);
  const [crawler, setCrawler] = useState<CrawlerSnapshot | null>(null);
  const [topics, setTopics] = useState<BroadcastTopic[]>([]);
  const [browseTopicId, setBrowseTopicId] = useState('bein_sport');
  const [browseChannels, setBrowseChannels] = useState<BroadcastChannel[]>([]);
  const [loadingChannels, setLoadingChannels] = useState(false);

  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [optimizingPlayers, setOptimizingPlayers] = useState(false);
  const [runningFastScan, setRunningFastScan] = useState(false);
  const [runningAutomation, setRunningAutomation] = useState(false);
  const [repairingBein, setRepairingBein] = useState(false);
  const [guaranteeingFastPlay, setGuaranteeingFastPlay] = useState(false);

  const [beinSummary, setBeinSummary] = useState<BeinRepairSummary | null>(null);
  const [automationStatus, setAutomationStatus] = useState<{
    active: boolean;
    intervalsSec: {
      bestPlayer: number;
      fastServers: number;
      fastPlayGuarantee: number;
      cacheCleanup: number;
      beinAccelerator: number;
    };
    bestPlayer: { cycles: number; totalEvaluated: number; updatedCount: number };
    fastServers: { cycles: number; healthyServers: number; avgLatencyMs: number };
    fastPlayGuarantee: { cycles: number; totalChannels: number; guaranteedCount: number; avgFirstLatencyMs: number };
    cacheCleanup: { cycles: number; totalPrunedEntries: number };
  } | null>(null);

  const [apiKeyInfo, setApiKeyInfo] = useState<{
    xApiKey: string;
    baseUrl: string;
    headerName: string;
    endpoints: Record<string, string>;
  } | null>(null);
  const [testingApiKey, setTestingApiKey] = useState(false);
  const [apiTestResult, setApiTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [copiedField, setCopiedField] = useState<'key' | 'url' | 'cli' | null>(null);
  const [regeneratingKey, setRegeneratingKey] = useState(false);

  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudLastSyncAt, setCloudLastSyncAt] = useState<string | null>(null);

  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Channel quick editor state
  const [editingChannel, setEditingChannel] = useState<BroadcastChannel | null>(null);
  const [editChName, setEditChName] = useState('');
  const [editChLogoUrl, setEditChLogoUrl] = useState('');
  const [editChEngine, setEditChEngine] = useState<PlayerEngineId>('auto');
  const [savingChOverride, setSavingChOverride] = useState(false);
  const [uploadingChIcon, setUploadingChIcon] = useState(false);
  const [channelSearchFilter, setChannelSearchFilter] = useState('');

  // Custom channel form
  const [chName, setChName] = useState('');
  const [chTopicId, setChTopicId] = useState('bein_sport');
  const [chType, setChType] = useState<'tv' | 'radio'>('tv');
  const [chLogoUrl, setChLogoUrl] = useState('');
  const [chFeatured, setChFeatured] = useState(true);
  const [chServerLabel, setChServerLabel] = useState('سيرفر رئيسي');
  const [chServerUrl, setChServerUrl] = useState('');
  const [chServerFormat, setChServerFormat] = useState<'hls' | 'dash' | 'audio' | 'iframe'>('hls');
  const [chServerTag, setChServerTag] = useState('FHD');

  // Extra server form
  const [extraChannelId, setExtraChannelId] = useState('');
  const [extraLabel, setExtraLabel] = useState('سيرفر احتياطي');
  const [extraUrl, setExtraUrl] = useState('');
  const [extraFormat, setExtraFormat] = useState<'hls' | 'dash' | 'audio' | 'iframe'>('hls');
  const [extraTag, setExtraTag] = useState('HD');

  // Credentials form
  const [currentPassword, setCurrentPassword] = useState('');
  const [newUsername, setNewUsername] = useState('meme');
  const [newPassword, setNewPassword] = useState('');

  const showToast = useCallback((kind: 'ok' | 'err', text: string) => {
    setNotice({ kind, text });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  const authHeaders = useCallback(
    (tk: string) => ({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tk}`,
    }),
    []
  );

  const loadTopicsList = useCallback(async () => {
    try {
      const res = await fetch('/api/topics?type=tv&lang=ar');
      if (res.ok) {
        const data = (await res.json()) as { topics: BroadcastTopic[] };
        setTopics((data.topics || []).filter((t) => t.id !== 'live_matches'));
      }
    } catch {
      // ignore transient error
    }
  }, []);

  const refreshCrawler = useCallback(
    async (tk: string) => {
      try {
        const res = await fetch('/api/admin/crawler/status', { headers: authHeaders(tk) });
        if (res.ok) {
          const data = (await res.json()) as { crawler: CrawlerSnapshot };
          setCrawler(data.crawler);
        }
      } catch {
        // ignore
      }
    },
    [authHeaders]
  );

  const loadChannelsForCuration = useCallback(async (topicId: string) => {
    if (!topicId) return;
    setLoadingChannels(true);
    try {
      const res = await fetch(`/api/channels?topic=${encodeURIComponent(topicId)}&type=tv&lang=ar`);
      if (res.ok) {
        const data = (await res.json()) as { channels: BroadcastChannel[] };
        setBrowseChannels(data.channels || []);
      }
    } catch {
      // ignore
    } finally {
      setLoadingChannels(false);
    }
  }, []);

  const refreshBeinStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/automation/status', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as {
          bein?: BeinRepairSummary;
          automation?: typeof automationStatus;
        };
        if (data.bein) setBeinSummary(data.bein);
        if (data.automation) setAutomationStatus(data.automation);
      }
    } catch {
      // ignore
    }
  }, []);

  const loadApiKeyInfo = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/admin/api-key', {
        headers: authHeaders(token),
        cache: 'no-store',
      });
      if (res.ok) {
        const data = (await res.json()) as {
          xApiKey?: string;
          baseUrl?: string;
          headerName?: string;
          endpoints?: Record<string, string>;
        };
        if (data.xApiKey) {
          setApiKeyInfo({
            xApiKey: data.xApiKey,
            baseUrl: data.baseUrl || window.location.origin,
            headerName: data.headerName || 'X-API-Key',
            endpoints: data.endpoints || {
              bootstrap: '/api/v1/android/bootstrap',
              topics: '/api/v1/android/topics',
              channels: '/api/v1/android/channels?topic=bein_sport',
              bein: '/api/v1/android/bein',
              streams: '/api/v1/android/channel/{channelId}/streams',
            },
          });
        }
      }
    } catch {
      // ignore
    }
  }, [token, authHeaders]);

  useEffect(() => {
    if (!token) return;
    void refreshCrawler(token);
    void loadTopicsList();
    void refreshBeinStatus();
    void loadApiKeyInfo();
    const t = window.setInterval(() => {
      void refreshCrawler(token);
      void refreshBeinStatus();
    }, 8000);
    return () => window.clearInterval(t);
  }, [token, refreshCrawler, loadTopicsList, refreshBeinStatus, loadApiKeyInfo]);

  useEffect(() => {
    if (token && tab === 'curation' && browseTopicId) {
      void loadChannelsForCuration(browseTopicId);
    }
  }, [token, tab, browseTopicId, loadChannelsForCuration]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => setCloudUser(user));
    return () => unsub();
  }, []);

  const cloudIsVerifiedAdmin = isAuthorizedAdminUser(cloudUser);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoggingIn(true);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const data = (await res.json()) as {
        token?: string;
        admin?: AdminSiteConfig;
        crawler?: CrawlerSnapshot;
        error?: string;
      };
      if (!res.ok || !data.token || !data.admin) {
        setLoginError(data.error || 'بيانات الدخول غير صحيحة');
        return;
      }
      setToken(data.token);
      setConfig(data.admin);
      setNewUsername(data.admin.adminUsername || username);
      setCrawler(data.crawler || null);
      setPassword('');
    } catch {
      setLoginError('تعذر الاتصال بالخادم');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    if (token) {
      await fetch('/api/admin/logout', { method: 'POST', headers: authHeaders(token) }).catch(() => {});
    }
    setToken(null);
    setConfig(null);
    setCrawler(null);
    setPassword('');
  };

  const handleSaveConfig = async (patch?: Partial<PublicSiteConfig>) => {
    if (!token || !config) return;
    setSaving(true);
    try {
      const payload = patch || {
        siteName: config.siteName,
        siteBrandTag: config.siteBrandTag,
        siteSubtitle: config.siteSubtitle,
        copyrightText: config.copyrightText,
        logoUrl: config.logoUrl,
        splashEnabled: config.splashEnabled,
        splashPosterUrl: config.splashPosterUrl,
        splashDurationMs: config.splashDurationMs,
        heroTitle: config.heroTitle,
        heroSubtitle: config.heroSubtitle,
        siteTemplate: config.siteTemplate,
        accentPreset: config.accentPreset,
        motionEnabled: config.motionEnabled,
        watermarkEnabled: config.watermarkEnabled,
        watermarkUrl: config.watermarkUrl,
        watermarkPosition: config.watermarkPosition,
        watermarkX: config.watermarkX,
        watermarkY: config.watermarkY,
        watermarkOpacity: config.watermarkOpacity,
        watermarkSize: config.watermarkSize,
        watermarkScale: config.watermarkScale ?? 1,
        watermarkAnimation: 'none',
        watermarkShowLabel: config.watermarkShowLabel,
        watermarkGlassBox: config.watermarkGlassBox ?? false,
        watermarkDisplayMode: config.watermarkDisplayMode || 'always',
        watermarkInitialDelaySec: config.watermarkInitialDelaySec ?? 0,
        watermarkVisibleSec: config.watermarkVisibleSec ?? 12,
        watermarkHiddenSec: config.watermarkHiddenSec ?? 18,
        watermarkRepeatCount: config.watermarkRepeatCount ?? 0,
        watermarkTransition: config.watermarkTransition || 'fade',
        overlayTextEnabled: Boolean(config.overlayTextEnabled),
        overlayText: config.overlayText || '',
        overlayTextStyle: config.overlayTextStyle || 'badge',
        overlayTextAnimation: config.overlayTextAnimation || 'marquee',
        overlayTextPosition: config.overlayTextPosition || 'bottom-bar',
        overlayTextSize: config.overlayTextSize ?? 15,
        overlayTextColor: config.overlayTextColor || '#ffffff',
        overlayTextBgColor: config.overlayTextBgColor || '#0B0D12',
        overlayTextBgOpacity: config.overlayTextBgOpacity ?? 0.85,
        overlayTextOpacity: config.overlayTextOpacity ?? 0.96,
        overlayTextBold: config.overlayTextBold ?? true,
        overlayTextDirection: config.overlayTextDirection || 'rtl',
        overlayTextSpeedSec: config.overlayTextSpeedSec ?? 18,
        defaultEngine: config.defaultEngine,
        smartAbrEnabled: config.smartAbrEnabled,
        maxQualityCap: config.maxQualityCap,
        autoFailoverEnabled: config.autoFailoverEnabled,
        lockPlayingStream: config.lockPlayingStream,
        watchdogEnabled: config.watchdogEnabled ?? true,
        fastScanEnabled: config.fastScanEnabled ?? true,
        prefetchOnHoverEnabled: config.prefetchOnHoverEnabled ?? true,
        autoPlayOnSelect: config.autoPlayOnSelect,
        defaultMuted: config.defaultMuted,
        defaultVideoFit: config.defaultVideoFit || 'contain',
        showPlayerTopBar: config.showPlayerTopBar ?? true,
        showPlayerEngineBar: config.showPlayerEngineBar ?? true,
        showPlayerDock: config.showPlayerDock ?? true,
        showPlayerBottomControls: config.showPlayerBottomControls ?? true,
        allowFullscreen: config.allowFullscreen ?? true,
        allowPiP: config.allowPiP ?? true,
        allowFitToggle: config.allowFitToggle ?? true,
        allowVolumeControl: config.allowVolumeControl ?? true,
        autoHideControlsSec: config.autoHideControlsSec ?? 5,
        fgCode: config.fgCode,
        autoAcceptTerms: config.autoAcceptTerms,
        syncIntervalSeconds: config.syncIntervalSeconds,
        useFirecrawlIfAvailable: config.useFirecrawlIfAvailable,
        defaultTopicId: config.defaultTopicId,
        pinnedTopicIds: config.pinnedTopicIds,
        hiddenTopicIds: config.hiddenTopicIds,
        hiddenChannelIds: config.hiddenChannelIds,
        featuredChannelIds: config.featuredChannelIds,
      };
      const res = await fetch('/api/admin/config', {
        method: 'PUT',
        headers: authHeaders(token),
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { config?: AdminSiteConfig; error?: string };
      if (!res.ok || !data.config) {
        showToast('err', data.error || 'تعذر حفظ الإعدادات');
        return;
      }
      setConfig(data.config);
      onConfigUpdated(data.config);
      if (isAuthorizedAdminUser(auth.currentUser)) {
        void syncAllAdminDataToCloud(data.config, beinSummary)
          .then((r) => setCloudLastSyncAt(r.updatedAt))
          .catch(() => {});
      }
      showToast('ok', 'تم حفظ الإعدادات وتطبيقها فوراً على المنصة');
    } catch {
      showToast('err', 'حدث خطأ أثناء الحفظ');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadCleanWatermark = async (e: ChangeEvent<HTMLInputElement>, autoCleanBg: boolean) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !token || !config) return;
    if (file.size > 2 * 1024 * 1024) {
      showToast('err', 'الحد الأقصى لحجم الصورة 2 ميجابايت');
      return;
    }
    setUploadingLogo(true);
    try {
      const rawUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('read_failed'));
        reader.readAsDataURL(file);
      });
      let uploadPayload = rawUrl;
      if (autoCleanBg) {
        const res = await processImageRemoveBackground(rawUrl, {
          tolerance: 26,
          feather: 10,
          contiguousOnly: true,
          targetColor: hexToRgb('#ffffff') || undefined,
        }).catch(() => null);
        if (res?.dataUrl) uploadPayload = res.dataUrl;
      }
      const res = await fetch('/api/admin/upload-logo', {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({ dataUrl: uploadPayload }),
      });
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        showToast('err', data.error || 'تعذر رفع الشعار');
        return;
      }
      const patch: Partial<PublicSiteConfig> = {
        watermarkUrl: data.url,
        watermarkEnabled: true,
        watermarkGlassBox: !autoCleanBg,
      };
      setConfig({ ...config, ...patch });
      await handleSaveConfig(patch);
    } catch {
      showToast('err', 'تعذر معالجة ورفع الشعار');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleRunCrawler = async () => {
    if (!token) return;
    const res = await fetch('/api/admin/crawler/run', { method: 'POST', headers: authHeaders(token) });
    if (res.ok) {
      const data = (await res.json()) as { crawler?: CrawlerSnapshot };
      if (data.crawler) setCrawler(data.crawler);
      showToast('ok', 'بدأ الزحف الصامت لجلب كل الباقات والسيرفرات');
    }
  };

  const handleRunFastScan = async () => {
    if (!token || runningFastScan) return;
    setRunningFastScan(true);
    try {
      const res = await fetch('/api/admin/fast-scan', { method: 'POST', headers: authHeaders(token) });
      const data = (await res.json()) as { fastScan?: { healthySources: number; avgLatencyMs: number } };
      if (data.fastScan) {
        showToast('ok', `تم فحص وترتيب ${data.fastScan.healthySources} سيرفر سليم`);
      }
    } finally {
      setRunningFastScan(false);
    }
  };

  const handleRunBeinRepair = async () => {
    if (!token || repairingBein) return;
    setRepairingBein(true);
    try {
      const res = await fetch('/api/admin/bein/repair', { method: 'POST', headers: authHeaders(token) });
      const data = (await res.json()) as { summary?: BeinRepairSummary; config?: AdminSiteConfig };
      if (res.ok && data.summary) {
        setBeinSummary(data.summary);
        if (data.config) {
          setConfig(data.config);
          onConfigUpdated(data.config);
        }
        showToast('ok', `تم إصلاح وتسريع ${data.summary.readyChannels}/${data.summary.totalChannels} قناة beIN`);
      }
    } finally {
      setRepairingBein(false);
    }
  };

  const handleRunFastPlayGuarantee = async () => {
    if (!token || guaranteeingFastPlay) return;
    setGuaranteeingFastPlay(true);
    try {
      const res = await fetch('/api/admin/fast-play-guarantee', {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({ topicId: browseTopicId || 'bein_sport', limit: 24 }),
      });
      const data = (await res.json()) as {
        summary?: { guaranteedCount: number; totalChannels: number };
        config?: AdminSiteConfig;
      };
      if (res.ok && data.summary && data.config) {
        setConfig(data.config);
        onConfigUpdated(data.config);
        showToast('ok', `تم تأمين التشغيل الفوري لـ ${data.summary.guaranteedCount}/${data.summary.totalChannels} قناة`);
      }
    } finally {
      setGuaranteeingFastPlay(false);
    }
  };

  const handleRunFullAutomation = async () => {
    if (!token || runningAutomation) return;
    setRunningAutomation(true);
    try {
      const res = await fetch('/api/admin/automation/run', { method: 'POST', headers: authHeaders(token) });
      const data = (await res.json()) as { bein?: BeinRepairSummary; automation?: typeof automationStatus };
      if (res.ok) {
        if (data.bein) setBeinSummary(data.bein);
        if (data.automation) setAutomationStatus(data.automation);
        showToast('ok', 'تم تشغيل دورة التحديث التلقائي وتنظيف الكاش');
      }
    } finally {
      setRunningAutomation(false);
    }
  };

  const handleClearCache = async () => {
    if (!token) return;
    const res = await fetch('/api/admin/cache/clear', { method: 'POST', headers: authHeaders(token) });
    if (res.ok) showToast('ok', 'تم مسح الكاش المؤقت بنجاح');
  };

  const handleRunBestPlayerOptimizer = async () => {
    if (!token || optimizingPlayers) return;
    setOptimizingPlayers(true);
    try {
      const res = await fetch('/api/admin/optimize-players', {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({ topicId: browseTopicId || 'bein_sport', fetchTopicIfEmpty: true }),
      });
      const data = (await res.json()) as {
        summary?: { totalEvaluated: number };
        config?: AdminSiteConfig;
      };
      if (res.ok && data.config && data.summary) {
        setConfig(data.config);
        onConfigUpdated(data.config);
        showToast('ok', `تم ضبط أفضل مشغل متوافق لـ ${data.summary.totalEvaluated} قناة`);
      }
    } finally {
      setOptimizingPlayers(false);
    }
  };

  const handleCopyText = async (text: string, field: 'key' | 'url' | 'cli') => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      showToast('ok', 'تم النسخ إلى الحافظة بنجاح');
      window.setTimeout(() => setCopiedField((p) => (p === field ? null : p)), 2200);
    } catch {
      showToast('err', 'تعذر النسخ التلقائي');
    }
  };

  const handleTestApiKey = async () => {
    const key = apiKeyInfo?.xApiKey || config?.xApiKey;
    if (!key) return;
    setTestingApiKey(true);
    setApiTestResult(null);
    try {
      const res = await fetch('/api/v1/android/bootstrap', {
        headers: { 'X-API-Key': key },
        cache: 'no-store',
      });
      if (!res.ok) {
        setApiTestResult({ ok: false, text: `فشل الاختبار (HTTP ${res.status})` });
        return;
      }
      const data = (await res.json()) as { tvTopics?: unknown[]; beinChannels?: unknown[] };
      setApiTestResult({
        ok: true,
        text: `متصل بنجاح · ${data.tvTopics?.length ?? 0} باقة · ${data.beinChannels?.length ?? 0} قناة beIN`,
      });
      showToast('ok', 'كود X-API-Key يعمل بنجاح مع تطبيق الأندرويد');
    } catch {
      setApiTestResult({ ok: false, text: 'تعذر الوصول إلى خادم API الأندرويد' });
    } finally {
      setTestingApiKey(false);
    }
  };

  const handleRegenerateApiKey = async () => {
    if (!token || regeneratingKey) return;
    setRegeneratingKey(true);
    try {
      const res = await fetch('/api/admin/api-key/regenerate', {
        method: 'POST',
        headers: authHeaders(token),
      });
      const data = (await res.json()) as { xApiKey?: string };
      if (res.ok && data.xApiKey) {
        setApiKeyInfo((prev) => (prev ? { ...prev, xApiKey: data.xApiKey! } : null));
        setConfig((prev) => (prev ? { ...prev, xApiKey: data.xApiKey! } : prev));
        setApiTestResult(null);
        showToast('ok', 'تم توليد كود X-API-Key جديد');
      }
    } finally {
      setRegeneratingKey(false);
    }
  };

  const handleCloudSignIn = async () => {
    setCloudBusy(true);
    try {
      const user = await signInAdminWithGoogle();
      setCloudUser(user);
      if (isAuthorizedAdminUser(user) && config) {
        const res = await syncAllAdminDataToCloud(config, beinSummary);
        setCloudLastSyncAt(res.updatedAt);
        showToast('ok', 'تم ربط ومزامنة Firebase Firestore بنجاح');
      } else if (!isAuthorizedAdminUser(user)) {
        showToast('err', `حساب المسؤول المعتمد هو ${ADMIN_EMAIL}`);
      }
    } catch {
      showToast('err', 'تعذر تسجيل الدخول عبر Google');
    } finally {
      setCloudBusy(false);
    }
  };

  const handleCloudPushAll = async () => {
    if (!config) return;
    setCloudBusy(true);
    try {
      const res = await syncAllAdminDataToCloud(config, beinSummary);
      setCloudLastSyncAt(res.updatedAt);
      showToast('ok', 'تم رفع جميع الإعدادات والتعديلات إلى Firestore');
    } catch {
      showToast('err', 'تعذر المزامنة مع Firestore');
    } finally {
      setCloudBusy(false);
    }
  };

  const handleCloudPullAll = async () => {
    if (!token) return;
    setCloudBusy(true);
    try {
      const snap = await loadPublicConfigFromCloud();
      if (!snap || !snap.configPatch) {
        showToast('err', 'لا توجد نسخة محفوظة في السحابة بعد');
        return;
      }
      const res = await fetch('/api/admin/config', {
        method: 'PUT',
        headers: authHeaders(token),
        body: JSON.stringify(snap.configPatch),
      });
      const data = (await res.json()) as { config?: AdminSiteConfig };
      if (res.ok && data.config) {
        const merged: AdminSiteConfig = {
          ...data.config,
          channelOverrides: { ...(data.config.channelOverrides || {}), ...snap.channelOverrides },
          customChannels: snap.customChannels.length > 0 ? snap.customChannels : data.config.customChannels,
          extraServers: { ...(data.config.extraServers || {}), ...snap.extraServers },
        };
        setConfig(merged);
        onConfigUpdated(merged);
        showToast('ok', 'تم استيراد الإعدادات من السحابة وتطبيقها');
      }
    } finally {
      setCloudBusy(false);
    }
  };

  const openEditChannel = (ch: BroadcastChannel) => {
    const ov = config?.channelOverrides?.[ch.id];
    setEditingChannel(ch);
    setEditChName(ov?.name || ch.name);
    setEditChLogoUrl(ov?.logoUrl !== undefined ? ov.logoUrl : ch.logoUrl || '');
    setEditChEngine(ov?.preferredEngine || ch.preferredEngine || 'auto');
  };

  const handleUploadChannelIcon = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !token) return;
    setUploadingChIcon(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('read_failed'));
        reader.readAsDataURL(file);
      });
      const res = await fetch('/api/admin/upload-logo', {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({ dataUrl }),
      });
      const data = (await res.json()) as { url?: string };
      if (res.ok && data.url) {
        setEditChLogoUrl(data.url);
        showToast('ok', 'تم رفع الشعار — اضغط حفظ التعديل');
      }
    } finally {
      setUploadingChIcon(false);
    }
  };

  const handleSaveChannelOverride = async () => {
    if (!token || !editingChannel) return;
    setSavingChOverride(true);
    try {
      const res = await fetch(`/api/admin/channel-override/${encodeURIComponent(editingChannel.id)}`, {
        method: 'PUT',
        headers: authHeaders(token),
        body: JSON.stringify({
          name: editChName.trim(),
          logoUrl: editChLogoUrl.trim(),
          preferredEngine: editChEngine,
        }),
      });
      const data = (await res.json()) as { override?: ChannelOverrideEntry; config?: AdminSiteConfig };
      if (res.ok && data.config && data.override) {
        setConfig(data.config);
        onConfigUpdated(data.config);
        if (isAuthorizedAdminUser(auth.currentUser)) {
          void syncSingleChannelOverrideToCloud(data.override);
        }
        setBrowseChannels((prev) =>
          prev.map((ch) =>
            ch.id === editingChannel.id
              ? {
                  ...ch,
                  name: data.override?.name || ch.name,
                  logoUrl: data.override?.logoUrl || ch.logoUrl,
                  preferredEngine: data.override?.preferredEngine || ch.preferredEngine,
                }
              : ch
          )
        );
        showToast('ok', 'تم حفظ تعديل القناة');
        setEditingChannel(null);
      }
    } finally {
      setSavingChOverride(false);
    }
  };

  const handleResetChannelOverride = async (channelId: string) => {
    if (!token) return;
    setSavingChOverride(true);
    try {
      const res = await fetch(`/api/admin/channel-override/${encodeURIComponent(channelId)}`, {
        method: 'DELETE',
        headers: authHeaders(token),
      });
      const data = (await res.json()) as { config?: AdminSiteConfig };
      if (res.ok && data.config) {
        setConfig(data.config);
        onConfigUpdated(data.config);
        if (isAuthorizedAdminUser(auth.currentUser)) {
          void deleteChannelOverrideFromCloud(channelId);
        }
        showToast('ok', 'تمت إعادة القناة للوضع الافتراضي');
        setEditingChannel(null);
      }
    } finally {
      setSavingChOverride(false);
    }
  };

  const handleAddCustomChannel = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !chName.trim() || !chServerUrl.trim()) {
      showToast('err', 'أدخل اسم القناة ورابط البث');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/admin/channels', {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({
          name: chName.trim(),
          topicId: chTopicId.trim() || 'bein_sport',
          type: chType,
          logoUrl: chLogoUrl.trim(),
          featured: chFeatured,
          servers: [
            {
              id: `srv_${Date.now()}`,
              label: chServerLabel.trim() || 'سيرفر رئيسي',
              url: chServerUrl.trim(),
              format: chServerFormat,
              qualityTag: chServerTag.trim().toUpperCase() || 'HD',
            },
          ],
        }),
      });
      const data = (await res.json()) as { config?: AdminSiteConfig };
      if (res.ok && data.config) {
        setConfig(data.config);
        onConfigUpdated(data.config);
        setChName('');
        setChLogoUrl('');
        setChServerUrl('');
        showToast('ok', 'تمت إضافة القناة بنجاح');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCustomChannel = async (id: string) => {
    if (!token) return;
    const res = await fetch(`/api/admin/channels/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: authHeaders(token),
    });
    const data = (await res.json()) as { config?: AdminSiteConfig };
    if (res.ok && data.config) {
      setConfig(data.config);
      onConfigUpdated(data.config);
      if (isAuthorizedAdminUser(auth.currentUser)) {
        void deleteCustomChannelFromCloud(id);
      }
      showToast('ok', 'تم حذف القناة');
    }
  };

  const handleAddExtraServer = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !extraChannelId.trim() || !extraUrl.trim()) {
      showToast('err', 'أدخل معرف القناة ورابط السيرفر');
      return;
    }
    setSaving(true);
    try {
      const targetId = extraChannelId.trim();
      const res = await fetch('/api/admin/extra-servers', {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({
          channelId: targetId,
          server: {
            label: extraLabel.trim() || 'سيرفر احتياطي',
            url: extraUrl.trim(),
            format: extraFormat,
            qualityTag: extraTag.trim().toUpperCase() || 'HD',
          },
        }),
      });
      const data = (await res.json()) as { config?: AdminSiteConfig };
      if (res.ok && data.config) {
        setConfig(data.config);
        onConfigUpdated(data.config);
        if (isAuthorizedAdminUser(auth.currentUser)) {
          void syncExtraServersForChannelToCloud(targetId, data.config.extraServers[targetId] || []);
        }
        setExtraUrl('');
        showToast('ok', 'تمت إضافة السيرفر الاحتياطي');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteExtraServer = async (channelId: string, serverId: string) => {
    if (!token) return;
    const res = await fetch(
      `/api/admin/extra-servers/${encodeURIComponent(channelId)}/${encodeURIComponent(serverId)}`,
      { method: 'DELETE', headers: authHeaders(token) }
    );
    const data = (await res.json()) as { config?: AdminSiteConfig };
    if (res.ok && data.config) {
      setConfig(data.config);
      onConfigUpdated(data.config);
      showToast('ok', 'تم حذف السيرفر');
    }
  };

  const handleUpdateCredentials = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setSaving(true);
    try {
      const res = await fetch('/api/admin/credentials', {
        method: 'PUT',
        headers: authHeaders(token),
        body: JSON.stringify({ currentPassword, newUsername, newPassword }),
      });
      const data = (await res.json()) as { token?: string; config?: AdminSiteConfig; error?: string };
      if (!res.ok || !data.token || !data.config) {
        showToast('err', data.error || 'تعذر تحديث بيانات الدخول');
        return;
      }
      setToken(data.token);
      setConfig(data.config);
      setCurrentPassword('');
      setNewPassword('');
      showToast('ok', 'تم تحديث بيانات الدخول بنجاح');
    } finally {
      setSaving(false);
    }
  };

  const filteredChannels = useMemo(() => {
    const q = channelSearchFilter.trim().toLowerCase();
    if (!q) return browseChannels;
    return browseChannels.filter(
      (c) => c.name.toLowerCase().includes(q) || c.id.toLowerCase().includes(q)
    );
  }, [browseChannels, channelSearchFilter]);

  if (!token || !config) {
    return (
      <div
        dir="rtl"
        className="min-h-screen bg-[#0B0D12] text-slate-100 flex items-center justify-center p-4"
      >
        <div className="w-full max-w-md rounded-2xl border border-white/[0.1] bg-[#12151C] p-6 sm:p-8 space-y-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-600 text-white">
                <Lock className="h-5 w-5" />
              </div>
              <div>
                <h1 className="font-display text-lg font-bold text-white">لوحة تحكم المنصة</h1>
                <p className="text-xs text-slate-400">ميمي - MEMI TV · بوابة الإدارة</p>
              </div>
            </div>
            <button type="button" onClick={onExit} className={BTN_SECONDARY}>
              <ArrowRight className="h-3.5 w-3.5" />
              <span>المنصة</span>
            </button>
          </div>

          {loginError && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
              {loginError}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="admin-user" className="block text-xs font-medium text-slate-300">
                اسم المستخدم
              </label>
              <input
                id="admin-user"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                dir="ltr"
                required
                className={INPUT_CLS}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="admin-pass" className="block text-xs font-medium text-slate-300">
                كلمة المرور
              </label>
              <input
                id="admin-pass"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                dir="ltr"
                required
                placeholder="••••"
                className={INPUT_CLS}
              />
            </div>

            <button type="submit" disabled={loggingIn} className={`${BTN_PRIMARY} w-full py-2.5`}>
              {loggingIn ? 'جارٍ تسجيل الدخول...' : 'دخول إلى لوحة التحكم'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const effectiveApiKey = apiKeyInfo?.xApiKey || config.xApiKey;
  const effectiveBaseUrl = apiKeyInfo?.baseUrl || (typeof window !== 'undefined' ? window.location.origin : '');
  const apkBuildCli = `cd android-tv-apk && ./build-apk.sh "${effectiveBaseUrl}" "${effectiveApiKey}"`;

  return (
    <div dir="rtl" className="min-h-screen bg-[#0B0D12] text-slate-100 flex flex-col lg:flex-row">
      {/* Clean Flat Material 3 Navigation Rail / Mobile Header */}
      <aside className="lg:w-64 shrink-0 border-b lg:border-b-0 lg:border-l border-white/[0.08] bg-[#10131A] p-4 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={config.logoUrl}
              alt={config.siteName}
              className="h-9 w-9 rounded-lg object-cover border border-white/[0.1] shrink-0"
            />
            <div className="min-w-0">
              <div className="font-display text-sm font-bold text-white truncate">
                {config.siteName}
              </div>
              <div className="text-[11px] text-slate-400 truncate" dir="ltr">
                /meme · {config.adminUsername}
              </div>
            </div>
          </div>

          <button type="button" onClick={onExit} className={`lg:hidden ${BTN_SECONDARY}`}>
            المنصة
          </button>
        </div>

        <nav className="flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible scrollbar-none pb-1 lg:pb-0">
          {TAB_ITEMS.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-300 hover:bg-[#171C26] hover:text-white'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="hidden lg:flex mt-auto flex-col gap-2 pt-3 border-t border-white/[0.08]">
          <button type="button" onClick={onExit} className={`${BTN_SECONDARY} w-full`}>
            <ArrowRight className="h-4 w-4" />
            <span>العودة للتطبيق</span>
          </button>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20"
          >
            <LogOut className="h-4 w-4" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 max-w-5xl w-full mx-auto space-y-5">
        {notice && (
          <div
            className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-semibold ${
              notice.kind === 'ok'
                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
                : 'border-rose-500/35 bg-rose-500/10 text-rose-200'
            }`}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{notice.text}</span>
          </div>
        )}

        {/* TAB 1: القيادة والمصدر وبي إن سبورت */}
        {tab === 'overview' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="font-display text-xl font-bold text-white">
                  القيادة المركزية والمصدر المباشر
                </h1>
                <p className="text-xs text-slate-400 mt-0.5">
                  تحديث تلقائي مستمر للقنوات والسيرفرات وإصلاح قنوات beIN Sports كل{' '}
                  {automationStatus?.intervalsSec.fastServers ?? 20} ثانية
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => void handleClearCache()} className={BTN_SECONDARY}>
                  مسح الكاش
                </button>
                <button
                  type="button"
                  onClick={() => void handleRunFastScan()}
                  disabled={runningFastScan}
                  className={BTN_SECONDARY}
                >
                  <Zap className="h-3.5 w-3.5 text-emerald-400" />
                  <span>{runningFastScan ? 'جارٍ الفحص...' : 'فحص وترتيب الأسرع'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleRunBeinRepair()}
                  disabled={repairingBein}
                  className={BTN_SECONDARY}
                >
                  <Trophy className="h-3.5 w-3.5 text-blue-400" />
                  <span>{repairingBein ? 'جارٍ التحسين...' : 'تسريع beIN Sports'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleRunCrawler()}
                  disabled={crawler?.running}
                  className={BTN_PRIMARY}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${crawler?.running ? 'animate-spin' : ''}`} />
                  <span>{crawler?.running ? 'جارٍ الزحف...' : 'تحديث شامل الآن'}</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className={CARD_CLS}>
                <div className="text-[11px] text-slate-400">الباقات (TV / إِذاعة)</div>
                <div className="mt-1 font-mono-num text-2xl font-bold text-white">
                  {crawler?.tvTopicsCount ?? 0} / {crawler?.radioTopicsCount ?? 0}
                </div>
              </div>
              <div className={CARD_CLS}>
                <div className="text-[11px] text-slate-400">القنوات المفهرسة</div>
                <div className="mt-1 font-mono-num text-2xl font-bold text-white">
                  {crawler?.channelsIndexed ?? 0}
                </div>
              </div>
              <div className={CARD_CLS}>
                <div className="text-[11px] text-slate-400">سيرفرات جاهزة</div>
                <div className="mt-1 font-mono-num text-2xl font-bold text-emerald-400">
                  {crawler?.verifiedServersCount ?? crawler?.totalServersResolved ?? 0}
                </div>
              </div>
              <div className={CARD_CLS}>
                <div className="text-[11px] text-slate-400">قنوات beIN الجاهزة</div>
                <div className="mt-1 font-mono-num text-2xl font-bold text-blue-400">
                  {beinSummary ? `${beinSummary.readyChannels}/${beinSummary.totalChannels}` : '—'}
                </div>
              </div>
            </div>

            <div className={`${CARD_CLS} space-y-4`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-sm font-bold text-white">
                  محرك الأتمتة والتحديث التلقائي
                </h2>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleRunFastPlayGuarantee()}
                    disabled={guaranteeingFastPlay}
                    className={BTN_SECONDARY}
                  >
                    {guaranteeingFastPlay ? 'جارٍ التأمين...' : 'تأمين التشغيل الفوري'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRunFullAutomation()}
                    disabled={runningAutomation}
                    className={BTN_PRIMARY}
                  >
                    {runningAutomation ? 'جارٍ التنفيذ...' : 'تشغيل دورة الأتمتة'}
                  </button>
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">كود التفعيل (FG Code)</label>
                  <input
                    type="text"
                    value={config.fgCode}
                    onChange={(e) => setConfig({ ...config, fgCode: e.target.value })}
                    dir="ltr"
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">فترة التحديث التلقائي (ثانية)</label>
                  <input
                    type="number"
                    min={15}
                    max={300}
                    value={config.syncIntervalSeconds}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        syncIntervalSeconds: Math.max(15, Number.parseInt(e.target.value || '20', 10)),
                      })
                    }
                    dir="ltr"
                    className={INPUT_CLS}
                  />
                </div>
                <div className="flex items-end">
                  <button type="button" onClick={() => void handleSaveConfig()} disabled={saving} className={`${BTN_PRIMARY} w-full`}>
                    <Save className="h-3.5 w-3.5" />
                    <span>{saving ? 'جارٍ الحفظ...' : 'حفظ إعدادات المصدر'}</span>
                  </button>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <ToggleRow
                  label="موافقة تلقائية على شروط المصدر"
                  checked={config.autoAcceptTerms}
                  onChange={(v) => setConfig({ ...config, autoAcceptTerms: v })}
                />
                <ToggleRow
                  label="تفعيل الزحف الاحتياطي عبر Firecrawl عند الحاجة"
                  checked={config.useFirecrawlIfAvailable}
                  onChange={(v) => setConfig({ ...config, useFirecrawlIfAvailable: v })}
                />
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: المشغلات والتوافق التلقائي */}
        {tab === 'player' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="font-display text-xl font-bold text-white">
                  نظام المشغلات والتوافق التلقائي
                </h1>
                <p className="text-xs text-slate-400 mt-0.5">
                  ضبط آلية اختيار المشغل الأسرع والأكثر توافقاً لكل سيرفر وواجهة تشغيل مبسطة
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleRunBestPlayerOptimizer()}
                  disabled={optimizingPlayers}
                  className={BTN_SECONDARY}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 text-blue-400" />
                  <span>{optimizingPlayers ? 'جارٍ الفحص...' : 'ضبط أفضل مشغل لكل قناة'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveConfig()}
                  disabled={saving}
                  className={BTN_PRIMARY}
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>{saving ? 'جارٍ الحفظ...' : 'حفظ الإعدادات'}</span>
                </button>
              </div>
            </div>

            <div className={`${CARD_CLS} space-y-4`}>
              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">المشغل الافتراضي</label>
                  <select
                    value={config.defaultEngine}
                    onChange={(e) =>
                      setConfig({ ...config, defaultEngine: e.target.value as PlayerEngineId })
                    }
                    className={INPUT_CLS}
                  >
                    {ENGINE_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">أقصى دقة بث مسموحة</label>
                  <select
                    value={config.maxQualityCap}
                    onChange={(e) =>
                      setConfig({ ...config, maxQualityCap: e.target.value as QualityCapOption })
                    }
                    className={INPUT_CLS}
                  >
                    <option value="auto">تلقائي ذكي حتى 4K</option>
                    <option value="2160">حتى 2160p (4K)</option>
                    <option value="1080">حتى 1080p (FHD)</option>
                    <option value="720">حتى 720p (HD)</option>
                    <option value="480">حتى 480p (SD)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">أبعاد عرض الفيديو الافتراضية</label>
                  <select
                    value={config.defaultVideoFit || 'contain'}
                    onChange={(e) =>
                      setConfig({ ...config, defaultVideoFit: e.target.value as VideoFitMode })
                    }
                    className={INPUT_CLS}
                  >
                    {VIDEO_FIT_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <ToggleRow
                  label="التوافق التلقائي والانتقال للسيرفر التالي عند الانقطاع"
                  hint="يبدل بين المشغلات والسيرفرات تلقائياً دون توقف"
                  checked={config.autoFailoverEnabled}
                  onChange={(v) => setConfig({ ...config, autoFailoverEnabled: v })}
                />
                <ToggleRow
                  label="الجودة التكيّفية الذكية (Smart ABR)"
                  hint="يبدأ بسرعة منخفضة ثم يصعد تلقائياً لأعلى دقة"
                  checked={config.smartAbrEnabled}
                  onChange={(v) => setConfig({ ...config, smartAbrEnabled: v })}
                />
                <ToggleRow
                  label="حماية ضد التجمّد التلقائي (Watchdog)"
                  checked={config.watchdogEnabled ?? true}
                  onChange={(v) => setConfig({ ...config, watchdogEnabled: v })}
                />
                <ToggleRow
                  label="تجهيز السيرفر الأسرع مسبقاً عند التمرير (Prefetch)"
                  checked={config.prefetchOnHoverEnabled ?? true}
                  onChange={(v) => setConfig({ ...config, prefetchOnHoverEnabled: v })}
                />
                <ToggleRow
                  label="تشغيل فوري بمجرد اختيار القناة"
                  checked={config.autoPlayOnSelect}
                  onChange={(v) => setConfig({ ...config, autoPlayOnSelect: v })}
                />
                <ToggleRow
                  label="إظهار زر خيارات المشغلات والجودة السريع"
                  checked={config.showPlayerEngineBar ?? true}
                  onChange={(v) => setConfig({ ...config, showPlayerEngineBar: v })}
                />
                <ToggleRow
                  label="إظهار شريط القنوات السريع أسفل المشغل"
                  checked={config.showPlayerDock ?? true}
                  onChange={(v) => setConfig({ ...config, showPlayerDock: v })}
                />
                <ToggleRow
                  label="دعم ملء الشاشة ووضع المسرح الغامر"
                  checked={config.allowFullscreen ?? true}
                  onChange={(v) => setConfig({ ...config, allowFullscreen: v })}
                />
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: المظهر والشعار والكتابة */}
        {tab === 'appearance' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="font-display text-xl font-bold text-white">المظهر والهوية والشعار</h1>
                <p className="text-xs text-slate-400 mt-0.5">
                  تخصيص نظيف وخالٍ من أي تشوهات أو مؤثرات ضبابية أو نيون
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleSaveConfig()}
                disabled={saving}
                className={BTN_PRIMARY}
              >
                <Save className="h-3.5 w-3.5" />
                <span>{saving ? 'جارٍ الحفظ...' : 'حفظ المظهر'}</span>
              </button>
            </div>

            <div className={`${CARD_CLS} space-y-4`}>
              <h2 className="font-display text-sm font-bold text-white">هوية المنصة</h2>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">اسم المنصة</label>
                  <input
                    type="text"
                    value={config.siteName}
                    onChange={(e) => setConfig({ ...config, siteName: e.target.value })}
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">العلامة المختصرة</label>
                  <input
                    type="text"
                    value={config.siteBrandTag}
                    onChange={(e) => setConfig({ ...config, siteBrandTag: e.target.value })}
                    dir="ltr"
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">عنوان البانر الرئيسي</label>
                  <input
                    type="text"
                    value={config.heroTitle}
                    onChange={(e) => setConfig({ ...config, heroTitle: e.target.value })}
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">نص حقوق الملكية</label>
                  <input
                    type="text"
                    value={config.copyrightText}
                    onChange={(e) => setConfig({ ...config, copyrightText: e.target.value })}
                    className={INPUT_CLS}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-slate-400 mb-1">وصف البانر</label>
                  <input
                    type="text"
                    value={config.heroSubtitle}
                    onChange={(e) => setConfig({ ...config, heroSubtitle: e.target.value })}
                    className={INPUT_CLS}
                  />
                </div>
              </div>

              <div>
                <div className="text-[11px] text-slate-400 mb-2">القالب واللون الأساسي</div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mb-3">
                  {Object.values(SITE_TEMPLATES).map((tpl) => {
                    const active = config.siteTemplate === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => setConfig({ ...config, siteTemplate: tpl.id as SiteTemplateId })}
                        className={`rounded-lg border p-2.5 text-right transition-colors ${
                          active
                            ? 'border-blue-500 bg-blue-600/15'
                            : 'border-white/[0.08] bg-[#0B0D12] hover:border-white/[0.2]'
                        }`}
                      >
                        <div className="h-6 w-full rounded mb-1.5" style={{ background: tpl.previewGradient }} />
                        <div className="text-[11px] font-semibold text-white truncate">{tpl.name}</div>
                      </button>
                    );
                  })}
                </div>
                <div className="flex flex-wrap gap-2">
                  {Object.values(ACCENT_PALETTES).map((pal) => {
                    const active = config.accentPreset === pal.id;
                    return (
                      <button
                        key={pal.id}
                        type="button"
                        onClick={() => setConfig({ ...config, accentPreset: pal.id as AccentPreset })}
                        className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs ${
                          active
                            ? 'border-blue-500 bg-blue-600/15 text-white'
                            : 'border-white/[0.08] bg-[#0B0D12] text-slate-300'
                        }`}
                      >
                        <span className="h-3 w-3 rounded-full" style={{ backgroundColor: pal.swatch }} />
                        <span>{pal.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className={`${CARD_CLS} space-y-4`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-sm font-bold text-white">شعار المشغل والكتابة الثابتة</h2>
                <div className="flex items-center gap-2">
                  <label className={`${BTN_SECONDARY} cursor-pointer`}>
                    <Upload className="h-3.5 w-3.5" />
                    <span>{uploadingLogo ? 'جارٍ الرفع...' : 'رفع شعار شفاف'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => void handleUploadCleanWatermark(e, true)}
                    />
                  </label>
                  <label className={`${BTN_SECONDARY} cursor-pointer`}>
                    <ImageIcon className="h-3.5 w-3.5" />
                    <span>رفع عادي</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => void handleUploadCleanWatermark(e, false)}
                    />
                  </label>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <ToggleRow
                  label="إظهار شعار المنصة داخل المشغل"
                  checked={config.watermarkEnabled}
                  onChange={(v) => setConfig({ ...config, watermarkEnabled: v })}
                />
                <ToggleRow
                  label="إظهار نص توضيحي فوق البث"
                  checked={Boolean(config.overlayTextEnabled)}
                  onChange={(v) => setConfig({ ...config, overlayTextEnabled: v })}
                />
              </div>

              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">موضع الشعار</label>
                  <select
                    value={config.watermarkPosition}
                    onChange={(e) =>
                      setConfig({ ...config, watermarkPosition: e.target.value as WatermarkPosition })
                    }
                    className={INPUT_CLS}
                  >
                    {POSITION_OPTIONS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">حجم الشعار</label>
                  <select
                    value={config.watermarkSize}
                    onChange={(e) => setConfig({ ...config, watermarkSize: e.target.value as WatermarkSize })}
                    className={INPUT_CLS}
                  >
                    <option value="sm">صغير</option>
                    <option value="md">متوسط</option>
                    <option value="lg">كبير</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">وضع الظهور</label>
                  <select
                    value={config.watermarkDisplayMode || 'always'}
                    onChange={(e) =>
                      setConfig({ ...config, watermarkDisplayMode: e.target.value as WatermarkDisplayMode })
                    }
                    className={INPUT_CLS}
                  >
                    <option value="always">ظاهر دائماً</option>
                    <option value="interval">دوري (يظهر ثم يختفي)</option>
                    <option value="timed">مؤقت لمرة واحدة</option>
                  </select>
                </div>
              </div>

              {config.overlayTextEnabled && (
                <div className="grid sm:grid-cols-3 gap-3 pt-2 border-t border-white/[0.08]">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] text-slate-400 mb-1">النص فوق البث</label>
                    <input
                      type="text"
                      value={config.overlayText || ''}
                      onChange={(e) => setConfig({ ...config, overlayText: e.target.value })}
                      placeholder="بث مباشر عبر منصة ميمي..."
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">موضع النص</label>
                    <select
                      value={config.overlayTextPosition || 'bottom-bar'}
                      onChange={(e) =>
                        setConfig({ ...config, overlayTextPosition: e.target.value as OverlayTextPosition })
                      }
                      className={INPUT_CLS}
                    >
                      {OVERLAY_POS_OPTIONS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">نمط النص</label>
                    <select
                      value={config.overlayTextStyle || 'badge'}
                      onChange={(e) =>
                        setConfig({ ...config, overlayTextStyle: e.target.value as OverlayTextStyle })
                      }
                      className={INPUT_CLS}
                    >
                      {OVERLAY_STYLE_OPTIONS.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: الباقات والقنوات والسيرفرات */}
        {tab === 'curation' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="font-display text-xl font-bold text-white">
                  إدارة الباقات والقنوات والسيرفرات
                </h1>
                <p className="text-xs text-slate-400 mt-0.5">
                  تعديل القنوات، تثبيت الباقات، وإضافة قنوات وسيرفرات احتياطية مخصصة
                </p>
              </div>
              <button type="button" onClick={() => void handleSaveConfig()} disabled={saving} className={BTN_PRIMARY}>
                <Save className="h-3.5 w-3.5" />
                <span>حفظ التغييرات</span>
              </button>
            </div>

            {editingChannel && (
              <div className={`${CARD_CLS} border-blue-500/40 space-y-3`}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-bold text-white">
                    <Pencil className="h-4 w-4 text-blue-400" />
                    <span>تعديل قناة: {editingChannel.name}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingChannel(null)}
                    className="text-slate-400 hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="grid sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">اسم القناة</label>
                    <input
                      type="text"
                      value={editChName}
                      onChange={(e) => setEditChName(e.target.value)}
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">المشغل المفضل</label>
                    <select
                      value={editChEngine}
                      onChange={(e) => setEditChEngine(e.target.value as PlayerEngineId)}
                      className={INPUT_CLS}
                    >
                      {ENGINE_OPTIONS.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">رابط الشعار أو رفع</label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={editChLogoUrl}
                        onChange={(e) => setEditChLogoUrl(e.target.value)}
                        dir="ltr"
                        className={INPUT_CLS}
                      />
                      <label className={`${BTN_SECONDARY} shrink-0 cursor-pointer`}>
                        <Upload className="h-3.5 w-3.5" />
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => void handleUploadChannelIcon(e)}
                        />
                      </label>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSaveChannelOverride()}
                    disabled={savingChOverride || uploadingChIcon}
                    className={BTN_PRIMARY}
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>حفظ التعديل</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleResetChannelOverride(editingChannel.id)}
                    className={BTN_SECONDARY}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>استعادة الافتراضي</span>
                  </button>
                </div>
              </div>
            )}

            <div className={`${CARD_CLS} space-y-3`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <select
                    value={browseTopicId}
                    onChange={(e) => setBrowseTopicId(e.target.value)}
                    className="rounded-lg border border-white/[0.1] bg-[#0B0D12] px-3 py-1.5 text-xs text-white"
                  >
                    {topics.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      const pinned = new Set(config.pinnedTopicIds);
                      if (pinned.has(browseTopicId)) pinned.delete(browseTopicId);
                      else pinned.add(browseTopicId);
                      setConfig({ ...config, pinnedTopicIds: Array.from(pinned) });
                    }}
                    className={BTN_SECONDARY}
                  >
                    <Pin className="h-3.5 w-3.5" />
                    <span>{config.pinnedTopicIds.includes(browseTopicId) ? 'إلغاء تثبيت الباقة' : 'تثبيت الباقة'}</span>
                  </button>
                </div>

                <div className="relative w-full sm:w-64">
                  <Search className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                  <input
                    type="search"
                    value={channelSearchFilter}
                    onChange={(e) => setChannelSearchFilter(e.target.value)}
                    placeholder="فلترة القنوات..."
                    className={`${INPUT_CLS} pr-8`}
                  />
                </div>
              </div>

              {loadingChannels ? (
                <div className="py-8 text-center text-xs text-slate-400">جارٍ تحميل القنوات...</div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-80 overflow-y-auto pr-1">
                  {filteredChannels.map((ch) => {
                    const isHidden = config.hiddenChannelIds.includes(ch.id);
                    const isFeatured = config.featuredChannelIds.includes(ch.id);
                    return (
                      <div
                        key={ch.id}
                        className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 ${
                          isHidden
                            ? 'border-rose-500/30 bg-rose-500/[0.06] opacity-70'
                            : 'border-white/[0.08] bg-[#0B0D12]'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {ch.logoUrl ? (
                            <img src={ch.logoUrl} alt="" className="h-6 w-6 rounded object-contain bg-[#12151C] p-0.5 shrink-0" />
                          ) : (
                            <Tv className="h-4 w-4 text-slate-500 shrink-0" />
                          )}
                          <span className="truncate text-xs font-medium text-white">{ch.name}</span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditChannel(ch)}
                            title="تعديل"
                            className="rounded p-1.5 text-slate-300 hover:bg-white/[0.08] hover:text-white"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const set = new Set(config.featuredChannelIds);
                              if (isFeatured) set.delete(ch.id);
                              else set.add(ch.id);
                              setConfig({ ...config, featuredChannelIds: Array.from(set) });
                            }}
                            title="تمييز في الرئيسية"
                            className={`rounded p-1.5 ${
                              isFeatured ? 'text-amber-400' : 'text-slate-500 hover:text-slate-200'
                            }`}
                          >
                            <Star className={`h-3.5 w-3.5 ${isFeatured ? 'fill-amber-400' : ''}`} />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const set = new Set(config.hiddenChannelIds);
                              if (isHidden) set.delete(ch.id);
                              else set.add(ch.id);
                              setConfig({ ...config, hiddenChannelIds: Array.from(set) });
                            }}
                            title={isHidden ? 'إظهار' : 'إخفاء'}
                            className="rounded p-1.5 text-slate-400 hover:text-white"
                          >
                            {isHidden ? <EyeOff className="h-3.5 w-3.5 text-rose-400" /> : <Eye className="h-3.5 w-3.5" />}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="grid lg:grid-cols-2 gap-4">
              <form onSubmit={handleAddCustomChannel} className={`${CARD_CLS} space-y-3`}>
                <div className="flex items-center gap-2 text-sm font-bold text-white">
                  <Plus className="h-4 w-4 text-blue-400" />
                  <span>إضافة قناة مخصصة</span>
                </div>
                <div className="grid sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    placeholder="اسم القناة"
                    value={chName}
                    onChange={(e) => setChName(e.target.value)}
                    className={INPUT_CLS}
                  />
                  <input
                    type="text"
                    placeholder="معرف الباقة (مثال: bein_sport)"
                    value={chTopicId}
                    onChange={(e) => setChTopicId(e.target.value)}
                    dir="ltr"
                    className={INPUT_CLS}
                  />
                  <select
                    value={chType}
                    onChange={(e) => setChType(e.target.value as 'tv' | 'radio')}
                    className={INPUT_CLS}
                  >
                    <option value="tv">تلفزيون</option>
                    <option value="radio">إذاعة</option>
                  </select>
                  <select
                    value={chServerFormat}
                    onChange={(e) =>
                      setChServerFormat(e.target.value as 'hls' | 'dash' | 'audio' | 'iframe')
                    }
                    className={INPUT_CLS}
                  >
                    <option value="hls">HLS (m3u8)</option>
                    <option value="dash">DASH (mpd)</option>
                    <option value="audio">Audio</option>
                    <option value="iframe">Iframe</option>
                  </select>
                  <input
                    type="text"
                    placeholder="رابط الشعار (اختياري)"
                    value={chLogoUrl}
                    onChange={(e) => setChLogoUrl(e.target.value)}
                    dir="ltr"
                    className={INPUT_CLS}
                  />
                  <input
                    type="text"
                    placeholder="اسم السيرفر"
                    value={chServerLabel}
                    onChange={(e) => setChServerLabel(e.target.value)}
                    className={INPUT_CLS}
                  />
                </div>
                <input
                  type="url"
                  placeholder="رابط البث المباشر https://..."
                  value={chServerUrl}
                  onChange={(e) => setChServerUrl(e.target.value)}
                  dir="ltr"
                  className={INPUT_CLS}
                />
                <div className="flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-300">
                    <input
                      type="checkbox"
                      checked={chFeatured}
                      onChange={(e) => setChFeatured(e.target.checked)}
                      className="accent-blue-500"
                    />
                    <span>عرض في الرئيسية</span>
                  </label>
                  <button type="submit" disabled={saving} className={BTN_PRIMARY}>
                    <Plus className="h-3.5 w-3.5" />
                    <span>إضافة القناة</span>
                  </button>
                </div>

                {config.customChannels.length > 0 && (
                  <div className="pt-2 border-t border-white/[0.08] space-y-1.5">
                    {config.customChannels.map((c) => (
                      <div key={c.id} className="flex items-center justify-between rounded-lg bg-[#0B0D12] px-3 py-1.5 text-xs">
                        <span className="truncate text-slate-200">{c.name}</span>
                        <button
                          type="button"
                          onClick={() => void handleDeleteCustomChannel(c.id)}
                          className="text-rose-400 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </form>

              <form onSubmit={handleAddExtraServer} className={`${CARD_CLS} space-y-3`}>
                <div className="flex items-center gap-2 text-sm font-bold text-white">
                  <Server className="h-4 w-4 text-emerald-400" />
                  <span>إضافة سيرفر احتياطي لقناة قائمة</span>
                </div>
                <div className="grid sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    placeholder="معرف القناة (Channel ID)"
                    value={extraChannelId}
                    onChange={(e) => setExtraChannelId(e.target.value)}
                    dir="ltr"
                    className={INPUT_CLS}
                  />
                  <input
                    type="text"
                    placeholder="اسم السيرفر"
                    value={extraLabel}
                    onChange={(e) => setExtraLabel(e.target.value)}
                    className={INPUT_CLS}
                  />
                  <select
                    value={extraFormat}
                    onChange={(e) =>
                      setExtraFormat(e.target.value as 'hls' | 'dash' | 'audio' | 'iframe')
                    }
                    className={INPUT_CLS}
                  >
                    <option value="hls">HLS (m3u8)</option>
                    <option value="dash">DASH (mpd)</option>
                    <option value="audio">Audio</option>
                    <option value="iframe">Iframe</option>
                  </select>
                  <input
                    type="text"
                    placeholder="وسم الجودة (HD / FHD)"
                    value={extraTag}
                    onChange={(e) => setExtraTag(e.target.value)}
                    dir="ltr"
                    className={INPUT_CLS}
                  />
                </div>
                <input
                  type="url"
                  placeholder="رابط البث الاحتياطي https://..."
                  value={extraUrl}
                  onChange={(e) => setExtraUrl(e.target.value)}
                  dir="ltr"
                  className={INPUT_CLS}
                />
                <div className="flex justify-end">
                  <button type="submit" disabled={saving} className={BTN_PRIMARY}>
                    <Plus className="h-3.5 w-3.5" />
                    <span>ربط السيرفر</span>
                  </button>
                </div>

                {Object.keys(config.extraServers || {}).length > 0 && (
                  <div className="pt-2 border-t border-white/[0.08] space-y-1.5 max-h-36 overflow-y-auto">
                    {Object.entries(config.extraServers).map(([chId, list]) =>
                      list.map((srv) => (
                        <div key={`${chId}_${srv.id}`} className="flex items-center justify-between rounded-lg bg-[#0B0D12] px-3 py-1.5 text-xs">
                          <span className="truncate text-slate-300" dir="ltr">
                            {chId} · {srv.label}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleDeleteExtraServer(chId, srv.id)}
                            className="text-rose-400 hover:text-rose-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </form>
            </div>
          </div>
        )}

        {/* TAB 5: تطبيق الأندرويد و X-API-Key و Firebase والأمان */}
        {tab === 'android' && (
          <div className="space-y-5">
            <div>
              <h1 className="font-display text-xl font-bold text-white">
                تطبيق الأندرويد الكامل و X-API-Key والسحابة
              </h1>
              <p className="text-xs text-slate-400 mt-0.5">
                ربط تطبيق الأندرويد الأصلي (هواتف + Android TV) والمزامنة السحابية عبر Firebase Firestore
              </p>
            </div>

            {/* Android APK & X-API-Key Card */}
            <div className={`${CARD_CLS} space-y-4`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Smartphone className="h-4 w-4 text-blue-400" />
                  <h2 className="font-display text-sm font-bold text-white">
                    ربط تطبيق الأندرويد الأصلي (X-API-Key)
                  </h2>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleTestApiKey()}
                    disabled={testingApiKey}
                    className={BTN_SECONDARY}
                  >
                    {testingApiKey ? 'جارٍ الاختبار...' : 'اختبار الاتصال'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRegenerateApiKey()}
                    disabled={regeneratingKey}
                    className={BTN_SECONDARY}
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${regeneratingKey ? 'animate-spin' : ''}`} />
                    <span>توليد مفتاح جديد</span>
                  </button>
                </div>
              </div>

              {apiTestResult && (
                <div
                  className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                    apiTestResult.ok
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
                      : 'border-rose-500/35 bg-rose-500/10 text-rose-200'
                  }`}
                >
                  {apiTestResult.text}
                </div>
              )}

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <div className="text-[11px] text-slate-400 mb-1">عنوان الخادم (APP_URL)</div>
                  <div className="flex gap-1.5">
                    <input type="text" readOnly value={effectiveBaseUrl} dir="ltr" className={INPUT_CLS} />
                    <button
                      type="button"
                      onClick={() => void handleCopyText(effectiveBaseUrl, 'url')}
                      className={BTN_SECONDARY}
                    >
                      {copiedField === 'url' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400 mb-1">كود الربط الدائم (X-API-Key)</div>
                  <div className="flex gap-1.5">
                    <input type="text" readOnly value={effectiveApiKey} dir="ltr" className={INPUT_CLS} />
                    <button
                      type="button"
                      onClick={() => void handleCopyText(effectiveApiKey, 'key')}
                      className={BTN_SECONDARY}
                    >
                      {copiedField === 'key' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>
              </div>

              <div>
                <div className="text-[11px] text-slate-400 mb-1">أمر بناء ملف الـ APK مدمجاً بالمفتاح</div>
                <div className="flex gap-1.5">
                  <input type="text" readOnly value={apkBuildCli} dir="ltr" className={`${INPUT_CLS} font-mono-num`} />
                  <button
                    type="button"
                    onClick={() => void handleCopyText(apkBuildCli, 'cli')}
                    className={BTN_PRIMARY}
                  >
                    {copiedField === 'cli' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>نسخ</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Firebase Firestore Cloud Database */}
            <div className={`${CARD_CLS} space-y-3`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Database className="h-4 w-4 text-emerald-400" />
                  <h2 className="font-display text-sm font-bold text-white">
                    قاعدة البيانات السحابية (Firebase Firestore)
                  </h2>
                </div>
                <span className="text-[11px] font-mono-num text-slate-400" dir="ltr">
                  {FIREBASE_PROJECT_ID} · {FIRESTORE_DATABASE_ID}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!cloudUser ? (
                  <button type="button" onClick={() => void handleCloudSignIn()} disabled={cloudBusy} className={BTN_PRIMARY}>
                    <Cloud className="h-3.5 w-3.5" />
                    <span>ربط بحساب Google ({ADMIN_EMAIL})</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleCloudPushAll()}
                      disabled={cloudBusy || !cloudIsVerifiedAdmin}
                      className={BTN_PRIMARY}
                    >
                      مزامنة ورفع الكل للسحابة
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCloudPullAll()}
                      disabled={cloudBusy}
                      className={BTN_SECONDARY}
                    >
                      استيراد من السحابة
                    </button>
                    <button
                      type="button"
                      onClick={() => void signOutCloud().then(() => setCloudUser(null))}
                      className={BTN_SECONDARY}
                    >
                      فصل Google ({cloudUser.email})
                    </button>
                  </>
                )}
              </div>
              {cloudLastSyncAt && (
                <div className="text-[11px] text-emerald-300 font-mono-num">
                  آخر مزامنة: {new Date(cloudLastSyncAt).toLocaleString('ar-SA')}
                </div>
              )}
            </div>

            {/* Admin Login Credentials */}
            <form onSubmit={handleUpdateCredentials} className={`${CARD_CLS} space-y-3`}>
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-amber-400" />
                <h2 className="font-display text-sm font-bold text-white">تغيير بيانات دخول لوحة التحكم</h2>
              </div>
              <div className="grid sm:grid-cols-3 gap-3">
                <input
                  type="password"
                  placeholder="كلمة المرور الحالية"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  dir="ltr"
                  required
                  className={INPUT_CLS}
                />
                <input
                  type="text"
                  placeholder="اسم المستخدم الجديد"
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  dir="ltr"
                  required
                  className={INPUT_CLS}
                />
                <input
                  type="password"
                  placeholder="كلمة المرور الجديدة"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  dir="ltr"
                  required
                  className={INPUT_CLS}
                />
              </div>
              <div className="flex justify-end">
                <button type="submit" disabled={saving} className={BTN_PRIMARY}>
                  <Shield className="h-3.5 w-3.5" />
                  <span>تحديث بيانات الأمان</span>
                </button>
              </div>
            </form>
          </div>
        )}
      </main>
    </div>
  );
}
