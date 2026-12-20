import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type PointerEvent as ReactPointerEvent } from 'react';
import {
  Activity,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Cloud,
  Copy,
  Database,
  Eraser,
  Eye,
  EyeOff,
  Image as ImageIcon,
  KeyRound,
  Layers,
  Link2,
  Lock,
  LogOut,
  Move,
  Palette,
  Pencil,
  Pin,
  Pipette,
  Play,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Server,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Timer,
  Trash2,
  Tv,
  Type,
  Upload,
  Wand2,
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
  OverlayTextAnimation,
  OverlayTextCue,
  OverlayTextPosition,
  OverlayTextStyle,
  PublicSiteConfig,
  QualityCapOption,
  SiteTemplateId,
  VideoFitMode,
  WatermarkAnimation,
  WatermarkDisplayMode,
  WatermarkPosition,
  WatermarkSize,
  WatermarkTransition,
} from '../types/config';
import { ACCENT_PALETTES, SITE_TEMPLATES, getAccentPalette } from '../utils/accentTheme';
import {
  hexToRgb,
  processImageRemoveBackground,
  type RgbColor,
} from '../utils/bgRemover';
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
import { evaluateOverlayCues, evaluateWatermarkSchedule } from '../utils/watermarkSchedule';

interface AdminPanelProps {
  onExit: () => void;
  onConfigUpdated: (config: PublicSiteConfig) => void;
}

type AdminTab =
  | 'overview'
  | 'branding'
  | 'watermark'
  | 'player'
  | 'curation'
  | 'custom'
  | 'security';

const TAB_ITEMS: Array<{ id: AdminTab; label: string; icon: React.ReactNode }> = [
  { id: 'overview', label: 'الزحف والمصدر', icon: <Activity className="h-4 w-4" /> },
  { id: 'branding', label: 'الهوية والمظهر', icon: <Palette className="h-4 w-4" /> },
  { id: 'watermark', label: 'الشعار والنص', icon: <ImageIcon className="h-4 w-4" /> },
  { id: 'player', label: 'المشغل والجودة', icon: <Wifi className="h-4 w-4" /> },
  { id: 'curation', label: 'الباقات والقنوات', icon: <Layers className="h-4 w-4" /> },
  { id: 'custom', label: 'قنوات وسيرفرات', icon: <Server className="h-4 w-4" /> },
  { id: 'security', label: 'الأمان والدخول', icon: <Shield className="h-4 w-4" /> },
];

const ENGINE_OPTIONS: Array<{ id: PlayerEngineId; label: string }> = [
  { id: 'auto', label: 'تلقائي ذكي (موصى به)' },
  { id: 'hlsjs', label: 'HLS.js' },
  { id: 'shaka', label: 'Shaka Player' },
  { id: 'clappr', label: 'Clappr' },
  { id: 'html5', label: 'HTML5 مباشر' },
  { id: 'webplayer', label: 'مشغل الويب الرسمي' },
  { id: 'embed', label: 'تضمين مباشر' },
];

const POSITION_OPTIONS: Array<{ id: WatermarkPosition; label: string }> = [
  { id: 'top-right', label: 'أعلى اليمين' },
  { id: 'top-left', label: 'أعلى اليسار' },
  { id: 'bottom-right', label: 'أسفل اليمين' },
  { id: 'bottom-left', label: 'أسفل اليسار' },
  { id: 'center', label: 'المنتصف' },
  { id: 'custom', label: 'موضع حر (اسحب أو X/Y)' },
];

const SIZE_OPTIONS: Array<{ id: WatermarkSize; label: string }> = [
  { id: 'sm', label: 'صغير' },
  { id: 'md', label: 'متوسط' },
  { id: 'lg', label: 'كبير' },
];

const OVERLAY_STYLE_OPTIONS: Array<{ id: OverlayTextStyle; label: string }> = [
  { id: 'badge', label: 'بطاقة عائمة' },
  { id: 'ticker', label: 'شريط إخباري متحرك' },
  { id: 'lower-third', label: 'شريط بث احترافي (Lower-Third)' },
  { id: 'banner', label: 'لافتة كاملة' },
  { id: 'floating', label: 'نص شفاف بدون خلفية' },
];

const OVERLAY_ANIM_OPTIONS: Array<{ id: OverlayTextAnimation; label: string }> = [
  { id: 'marquee', label: 'تمرير من اليمين لليسار' },
  { id: 'marquee-ltr', label: 'تمرير من اليسار لليمين' },
  { id: 'none', label: 'ثابت' },
  { id: 'pulse', label: 'نبض ناعم' },
  { id: 'glow', label: 'توهج سينمائي' },
  { id: 'bounce', label: 'ارتداد لطيف' },
  { id: 'shimmer', label: 'بريق عابر' },
  { id: 'wave', label: 'موجة خفيفة' },
];

const OVERLAY_POS_OPTIONS: Array<{ id: OverlayTextPosition; label: string }> = [
  { id: 'bottom-bar', label: 'شريط سفلي كامل' },
  { id: 'top-bar', label: 'شريط علوي كامل' },
  { id: 'top-right', label: 'أعلى اليمين' },
  { id: 'top-left', label: 'أعلى اليسار' },
  { id: 'bottom-right', label: 'أسفل اليمين' },
  { id: 'bottom-left', label: 'أسفل اليسار' },
  { id: 'center', label: 'المنتصف' },
  { id: 'custom', label: 'موضع حر (اسحب أو X/Y)' },
];

const VIDEO_FIT_OPTIONS: Array<{ id: VideoFitMode; label: string }> = [
  { id: 'contain', label: 'قياسي (بدون قص)' },
  { id: 'cover', label: 'ملء الإطار (Crop)' },
  { id: 'fill', label: 'تمدد كامل (Stretch)' },
];

function hexToRgbaPreview(hex: string | undefined, alpha: number): string {
  const safeHex = hex && /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#0b0e18';
  const r = Number.parseInt(safeHex.slice(1, 3), 16);
  const g = Number.parseInt(safeHex.slice(3, 5), 16);
  const b = Number.parseInt(safeHex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

function previewTextPosClass(pos: OverlayTextPosition): string {
  switch (pos) {
    case 'top-right':
      return 'top-2.5 right-2.5 max-w-[85%]';
    case 'top-left':
      return 'top-2.5 left-2.5 max-w-[85%]';
    case 'bottom-right':
      return 'bottom-2.5 right-2.5 max-w-[85%]';
    case 'bottom-left':
      return 'bottom-2.5 left-2.5 max-w-[85%]';
    case 'top-bar':
      return 'top-2 inset-x-2.5';
    case 'center':
      return 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 max-w-[88%]';
    case 'custom':
      return 'max-w-[90%]';
    case 'bottom-bar':
    default:
      return 'bottom-2.5 inset-x-2.5';
  }
}

function previewWmTransformOrigin(pos: WatermarkPosition): string {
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

const ANIMATION_PACKS: Array<{ id: WatermarkAnimation; label: string; desc: string }> = [
  { id: 'none', label: 'ثابت', desc: 'بدون حركة' },
  { id: 'shine', label: 'لمعة تلفزيونية', desc: 'بريق عابر احترافي' },
  { id: 'pulse', label: 'نبض ناعم', desc: 'تكبير وتصغير هادئ' },
  { id: 'float', label: 'طفو انسيابي', desc: 'حركة عائمة خفيفة' },
  { id: 'glow', label: 'توهّج مباشر', desc: 'هالة مضيئة حول الشعار' },
  { id: 'bounce', label: 'قفزة مرنة', desc: 'ارتداد رياضي نشط' },
  { id: 'tv-bug', label: 'ختم القنوات', desc: 'إشارة بث رسمية متقطعة' },
  { id: 'sweep', label: 'حزمة ماسية', desc: 'طفو + توهّج + لمعة' },
  { id: 'neon-ring', label: 'حلقة نيون', desc: 'إطار مضيء بلون القالب' },
  { id: 'cinematic-fade', label: 'إشراقة سينمائية', desc: 'تباين ضوئي متدرج' },
];

const DISPLAY_MODE_OPTIONS: Array<{ id: WatermarkDisplayMode; label: string; desc: string }> = [
  { id: 'always', label: 'ظاهر دائماً', desc: 'يبقى الشعار معروضاً طوال البث' },
  { id: 'interval', label: 'ظهور واختفاء متكرر', desc: 'يظهر لمدة محددة ثم يختفي ويعود' },
  { id: 'timed', label: 'مؤقت بعدد مرات', desc: 'يتكرر عدداً محدداً من المرات ثم يختفي' },
];

const TRANSITION_OPTIONS: Array<{ id: WatermarkTransition; label: string }> = [
  { id: 'fade', label: 'تلاشي ناعم (Fade)' },
  { id: 'slide', label: 'انزلاق علوي (Slide)' },
  { id: 'zoom', label: 'تكبير متدرج (Zoom)' },
  { id: 'blur', label: 'ضبابية سينمائية (Blur)' },
];

const QUALITY_CAP_OPTIONS: Array<{ id: QualityCapOption; label: string }> = [
  { id: 'auto', label: 'بدون سقف (حتى 4K تلقائي)' },
  { id: '2160', label: 'سقف 4K (2160p)' },
  { id: '1080', label: 'سقف FHD (1080p)' },
  { id: '720', label: 'سقف HD (720p)' },
  { id: '480', label: 'سقف SD (480p)' },
];

function previewPosClass(pos: WatermarkPosition): string {
  switch (pos) {
    case 'top-left':
      return 'top-3 left-3';
    case 'bottom-right':
      return 'bottom-3 right-3';
    case 'bottom-left':
      return 'bottom-3 left-3';
    case 'center':
      return 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2';
    case 'custom':
      return '';
    case 'top-right':
    default:
      return 'top-3 right-3';
  }
}

function previewSizeClass(size: WatermarkSize): string {
  switch (size) {
    case 'sm':
      return 'h-8 w-8';
    case 'lg':
      return 'h-14 w-14';
    case 'md':
    default:
      return 'h-11 w-11';
  }
}

export function AdminPanel({ onExit, onConfigUpdated }: AdminPanelProps) {
  // Token kept strictly in React memory (never persisted in localStorage)
  const [token, setToken] = useState<string | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  const [tab, setTab] = useState<AdminTab>('overview');
  const [config, setConfig] = useState<AdminSiteConfig | null>(null);
  const [crawler, setCrawler] = useState<CrawlerSnapshot | null>(null);
  const [topics, setTopics] = useState<BroadcastTopic[]>([]);

  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Security form state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // Custom channel form state
  const [chName, setChName] = useState('');
  const [chTopicId, setChTopicId] = useState('bein_sport');
  const [chType, setChType] = useState<'tv' | 'radio'>('tv');
  const [chLogoUrl, setChLogoUrl] = useState('');
  const [chFeatured, setChFeatured] = useState(true);
  const [chServerLabel, setChServerLabel] = useState('سيرفر رئيسي HD');
  const [chServerUrl, setChServerUrl] = useState('');
  const [chServerFormat, setChServerFormat] = useState<'hls' | 'dash' | 'audio' | 'iframe'>('hls');
  const [chServerTag, setChServerTag] = useState('HD');

  // Extra server form state (attached to existing channel ID)
  const [extraChannelId, setExtraChannelId] = useState('live_tv_beinsport1');
  const [extraLabel, setExtraLabel] = useState('سيرفر احتياطي');
  const [extraUrl, setExtraUrl] = useState('');
  const [extraFormat, setExtraFormat] = useState<'hls' | 'dash' | 'audio' | 'iframe'>('hls');
  const [extraTag, setExtraTag] = useState('HD');

  // Featured ID quick input & curation browsers
  const [featuredInput, setFeaturedInput] = useState('');
  const [topicSearch, setTopicSearch] = useState('');
  const [browseTopicId, setBrowseTopicId] = useState('bein_sport');
  const [browseChannels, setBrowseChannels] = useState<BroadcastChannel[]>([]);
  const [loadingBrowseChannels, setLoadingBrowseChannels] = useState(false);
  const [channelSearch, setChannelSearch] = useState('');

  // Watermark upload, free-drag preview, background removal studio & timer simulation
  const previewBoxRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement>(null);
  const draggingWmRef = useRef(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);

  // Dedicated beIN Sports repair & fastest-server engine state
  const [beinSummary, setBeinSummary] = useState<BeinRepairSummary | null>(null);
  const [repairingBein, setRepairingBein] = useState(false);

  // Always-on background automation status state
  const [automationStatus, setAutomationStatus] = useState<{
    active: boolean;
    intervalsSec: {
      bestPlayer: number;
      fastServers: number;
      fastPlayGuarantee: number;
      cacheCleanup: number;
      beinAccelerator: number;
    };
    bestPlayer: { cycles: number; lastRunAt: string | null; totalEvaluated: number; updatedCount: number };
    fastServers: { cycles: number; lastRunAt: string | null; channelsRefreshed: number; healthyServers: number; avgLatencyMs: number };
    fastPlayGuarantee: { cycles: number; lastRunAt: string | null; totalChannels: number; guaranteedCount: number; avgFirstLatencyMs: number };
    cacheCleanup: { cycles: number; lastRunAt: string | null; lastPrunedEntries: number; totalPrunedEntries: number };
  } | null>(null);
  const [runningAutomation, setRunningAutomation] = useState(false);

  // Persistent Android App X-API-Key state
  const [apiKeyInfo, setApiKeyInfo] = useState<{
    xApiKey: string;
    baseUrl: string;
    headerName: string;
    endpoints: Record<string, string>;
  } | null>(null);
  const [copiedField, setCopiedField] = useState<'key' | 'url' | null>(null);
  const [testingApiKey, setTestingApiKey] = useState(false);
  const [apiTestResult, setApiTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [regeneratingKey, setRegeneratingKey] = useState(false);

  // Firebase Firestore Cloud Database auto-sync state
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudLastSyncAt, setCloudLastSyncAt] = useState<string | null>(null);
  const [cloudStats, setCloudStats] = useState<{
    overrides: number;
    customChannels: number;
    extraServerGroups: number;
  } | null>(null);

  // Best-player optimizer script state
  const [optimizingPlayers, setOptimizingPlayers] = useState(false);
  const [optimizeSummary, setOptimizeSummary] = useState<{
    totalEvaluated: number;
    updatedCount: number;
    countsByEngine: Record<string, number>;
    ranAt: string;
  } | null>(null);

  // First-play fast-start guarantee script state
  const [guaranteeingFastPlay, setGuaranteeingFastPlay] = useState(false);
  const [fastPlaySummary, setFastPlaySummary] = useState<{
    totalChannels: number;
    guaranteedCount: number;
    fallbackCount: number;
    avgFirstLatencyMs: number;
    durationMs: number;
    countsByEngine: Record<string, number>;
    ranAt: string;
  } | null>(null);

  // Fast silent stream scanner state
  const [runningFastScan, setRunningFastScan] = useState(false);
  const [fastScanStats, setFastScanStats] = useState<{
    scannedChannels: number;
    healthySources: number;
    totalSourcesProbed: number;
    avgLatencyMs: number;
    lastScanMs: number;
    lastScanAt: string | null;
  } | null>(null);

  // Inline per-channel editor state (rename, custom icon upload/URL, best player)
  const [editingChannel, setEditingChannel] = useState<BroadcastChannel | null>(null);
  const [editChName, setEditChName] = useState('');
  const [editChLogoUrl, setEditChLogoUrl] = useState('');
  const [editChEngine, setEditChEngine] = useState<PlayerEngineId>('auto');
  const [uploadingChIcon, setUploadingChIcon] = useState(false);
  const [savingChOverride, setSavingChOverride] = useState(false);
  const chIconFileInputRef = useRef<HTMLInputElement>(null);

  // Background removal studio state
  const [bgSourceDataUrl, setBgSourceDataUrl] = useState<string | null>(null);
  const [bgResultDataUrl, setBgResultDataUrl] = useState<string | null>(null);
  const [bgEnabled, setBgEnabled] = useState(false);
  const [bgTolerance, setBgTolerance] = useState(44);
  const [bgFeather, setBgFeather] = useState(18);
  const [bgContiguous, setBgContiguous] = useState(true);
  const [bgTargetHex, setBgTargetHex] = useState<string | null>(null);
  const [bgDetectedHex, setBgDetectedHex] = useState<string>('#ffffff');
  const [bgRemovedPct, setBgRemovedPct] = useState<number>(0);
  const [bgProcessing, setBgProcessing] = useState(false);

  // Live timer simulation state inside 16:9 preview
  const [simRunning, setSimRunning] = useState(false);
  const [simVisible, setSimVisible] = useState(true);
  const [simPhaseLabel, setSimPhaseLabel] = useState<string>('معاينة مباشرة');
  const [simTextVisible, setSimTextVisible] = useState(true);
  const [simTextContent, setSimTextContent] = useState<string>('');
  const [previewDragTarget, setPreviewDragTarget] = useState<'logo' | 'text'>('logo');
  const resizingWmRef = useRef<{ startX: number; startY: number; startScale: number } | null>(null);

  const showToast = useCallback((kind: 'ok' | 'err', text: string) => {
    setNotice({ kind, text });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 4000);
  }, []);

  const authHeaders = useCallback(
    (bearer?: string): Record<string, string> => {
      const t = bearer ?? token;
      return t
        ? {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${t}`,
          }
        : { 'Content-Type': 'application/json' };
    },
    [token]
  );

  const loadTopicsList = useCallback(async () => {
    try {
      const res = await fetch('/api/topics?type=tv&lang=ar');
      if (res.ok) {
        const data = (await res.json()) as { topics: BroadcastTopic[] };
        setTopics(data.topics || []);
      }
    } catch {
      // ignore
    }
  }, []);

  const refreshCrawler = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/admin/crawler/status', {
        headers: authHeaders(token),
      });
      if (res.ok) {
        const data = (await res.json()) as { crawler: CrawlerSnapshot };
        setCrawler(data.crawler);
      }
    } catch {
      // ignore
    }
  }, [token, authHeaders]);

  const loadChannelsForCuration = useCallback(async (topicId: string) => {
    if (!topicId) return;
    setLoadingBrowseChannels(true);
    try {
      const res = await fetch(
        `/api/channels?topic=${encodeURIComponent(topicId)}&type=tv&lang=ar`
      );
      if (res.ok) {
        const data = (await res.json()) as { channels: BroadcastChannel[] };
        setBrowseChannels(data.channels || []);
      }
    } catch {
      // ignore
    } finally {
      setLoadingBrowseChannels(false);
    }
  }, []);

  useEffect(() => {
    if (!token) return;
    void loadTopicsList();
    const timer = window.setInterval(() => {
      void refreshCrawler();
    }, crawler?.running ? 2000 : 10000);
    return () => window.clearInterval(timer);
  }, [token, crawler?.running, refreshCrawler, loadTopicsList]);

  const refreshBeinStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/automation/status', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as {
          bein?: BeinRepairSummary;
          automation?: {
            active: boolean;
            intervalsSec: {
              bestPlayer: number;
              fastServers: number;
              fastPlayGuarantee: number;
              cacheCleanup: number;
              beinAccelerator: number;
            };
            bestPlayer: { cycles: number; lastRunAt: string | null; totalEvaluated: number; updatedCount: number };
            fastServers: { cycles: number; lastRunAt: string | null; channelsRefreshed: number; healthyServers: number; avgLatencyMs: number };
            fastPlayGuarantee: { cycles: number; lastRunAt: string | null; totalChannels: number; guaranteedCount: number; avgFirstLatencyMs: number };
            cacheCleanup: { cycles: number; lastRunAt: string | null; lastPrunedEntries: number; totalPrunedEntries: number };
          };
        };
        if (data.bein) setBeinSummary(data.bein);
        if (data.automation) setAutomationStatus(data.automation);
      }
    } catch {
      // ignore transient error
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
          ok?: boolean;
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
      // ignore transient error
    }
  }, [token, authHeaders]);

  useEffect(() => {
    if (!token) return;
    void refreshBeinStatus();
    void loadApiKeyInfo();
    const t = window.setInterval(() => {
      void refreshBeinStatus();
    }, 10000);
    return () => window.clearInterval(t);
  }, [token, refreshBeinStatus, loadApiKeyInfo]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setCloudUser(user);
    });
    return () => unsub();
  }, []);

  const cloudIsVerifiedAdmin = isAuthorizedAdminUser(cloudUser);

  const handleCloudSignIn = async () => {
    setCloudBusy(true);
    try {
      const user = await signInAdminWithGoogle();
      setCloudUser(user);
      if (isAuthorizedAdminUser(user)) {
        showToast('ok', `تم ربط قاعدة البيانات السحابية بحساب المسؤول (${user.email})`);
        if (config) {
          const res = await syncAllAdminDataToCloud(config, beinSummary);
          setCloudLastSyncAt(res.updatedAt);
          setCloudStats({
            overrides: res.overridesCount,
            customChannels: res.customChannelsCount,
            extraServerGroups: res.extraServerGroupsCount,
          });
        }
      } else {
        showToast('err', `هذا الحساب (${user.email || 'غير معروف'}) ليس حساب المسؤول المعتمد (${ADMIN_EMAIL})`);
      }
    } catch {
      showToast('err', 'تعذر تسجيل الدخول عبر Google — تأكد من السماح بالنوافذ المنبثقة');
    } finally {
      setCloudBusy(false);
    }
  };

  const handleCloudSignOut = async () => {
    setCloudBusy(true);
    try {
      await signOutCloud();
      setCloudUser(null);
      showToast('ok', 'تم فصل جلسة Google السحابية');
    } catch {
      showToast('err', 'تعذر تسجيل الخروج من السحابة');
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
      setCloudStats({
        overrides: res.overridesCount,
        customChannels: res.customChannelsCount,
        extraServerGroups: res.extraServerGroupsCount,
      });
      showToast(
        'ok',
        `تمت مزامنة كافة الإعدادات (${res.overridesCount} تعديل · ${res.customChannelsCount} قناة مخصصة) مع Firestore`
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر الرفع إلى قاعدة البيانات السحابية');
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
        showToast('err', 'لا توجد بيانات محفوظة في السحابة بعد — اضغط «رفع ومزامنة الكل» أولاً');
        return;
      }
      const res = await fetch('/api/admin/config', {
        method: 'PUT',
        headers: authHeaders(token),
        body: JSON.stringify(snap.configPatch),
      });
      const data = (await res.json()) as { config?: AdminSiteConfig; error?: string };
      if (!res.ok || !data.config) {
        showToast('err', data.error || 'تعذر تطبيق الإعدادات المستوردة');
        return;
      }
      const merged: AdminSiteConfig = {
        ...data.config,
        channelOverrides: {
          ...(data.config.channelOverrides || {}),
          ...snap.channelOverrides,
        },
        customChannels:
          snap.customChannels.length > 0 ? snap.customChannels : data.config.customChannels,
        extraServers: {
          ...(data.config.extraServers || {}),
          ...snap.extraServers,
        },
      };
      setConfig(merged);
      onConfigUpdated(merged);
      setCloudLastSyncAt(snap.updatedAt || new Date().toISOString());
      setCloudStats({
        overrides: Object.keys(snap.channelOverrides).length,
        customChannels: snap.customChannels.length,
        extraServerGroups: Object.keys(snap.extraServers).length,
      });
      showToast('ok', 'تم استيراد أحدث الإعدادات من Firestore وتطبيقها فوراً');
    } catch {
      showToast('err', 'تعذر استيراد البيانات من Firestore');
    } finally {
      setCloudBusy(false);
    }
  };

  useEffect(() => {
    if (token && tab === 'curation' && browseTopicId) {
      void loadChannelsForCuration(browseTopicId);
    }
  }, [token, tab, browseTopicId, loadChannelsForCuration]);

  // Run client-side background removal whenever parameters change in the studio
  useEffect(() => {
    if (!bgSourceDataUrl) {
      setBgResultDataUrl(null);
      setBgRemovedPct(0);
      return;
    }
    if (!bgEnabled) {
      setBgResultDataUrl(bgSourceDataUrl);
      setBgRemovedPct(0);
      return;
    }
    let cancelled = false;
    setBgProcessing(true);
    const targetRgb: RgbColor | undefined = bgTargetHex ? hexToRgb(bgTargetHex) || undefined : undefined;
    void processImageRemoveBackground(bgSourceDataUrl, {
      targetColor: targetRgb,
      tolerance: bgTolerance,
      feather: bgFeather,
      contiguousOnly: bgContiguous,
    })
      .then((res) => {
        if (cancelled) return;
        setBgResultDataUrl(res.dataUrl);
        setBgDetectedHex(res.detectedHex);
        setBgRemovedPct(res.removedPct);
      })
      .catch(() => {
        if (!cancelled) showToast('err', 'تعذر معالجة تفريغ الخلفية');
      })
      .finally(() => {
        if (!cancelled) setBgProcessing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [bgSourceDataUrl, bgEnabled, bgTolerance, bgFeather, bgContiguous, bgTargetHex, showToast]);

  // Live watermark + overlay text timer simulation inside preview box
  useEffect(() => {
    const primaryText = (config?.overlayText || '').trim();
    const validCues = Array.isArray(config?.overlayTextCues)
      ? config.overlayTextCues.filter((c) => c && c.text.trim().length > 0)
      : [];
    if (!simRunning || !config) {
      setSimVisible(true);
      setSimPhaseLabel('معاينة مباشرة');
      setSimTextVisible(true);
      setSimTextContent(validCues[0]?.text || primaryText);
      return;
    }
    const wmParams = {
      enabled: config.watermarkEnabled,
      displayMode: config.watermarkDisplayMode || 'always',
      initialDelaySec: config.watermarkInitialDelaySec ?? 0,
      visibleSec: config.watermarkVisibleSec ?? 12,
      hiddenSec: config.watermarkHiddenSec ?? 18,
      repeatCount: config.watermarkRepeatCount ?? 0,
    };
    const txtParams = {
      enabled: Boolean(config.overlayTextEnabled),
      displayMode: config.overlayTextDisplayMode || 'always',
      initialDelaySec: config.overlayTextInitialDelaySec ?? 0,
      visibleSec: config.overlayTextVisibleSec ?? 12,
      hiddenSec: config.overlayTextHiddenSec ?? 18,
      repeatCount: config.overlayTextRepeatCount ?? 0,
    };
    const startedAt = Date.now();
    let timerId: number | null = null;
    let cancelled = false;

    const tick = () => {
      if (cancelled) return;
      const elapsed = Date.now() - startedAt;
      const wmState = evaluateWatermarkSchedule(wmParams, elapsed);
      setSimVisible(wmState.visible);
      if (wmState.phase === 'delay') setSimPhaseLabel('انتظار الظهور الأول');
      else if (wmState.phase === 'showing') setSimPhaseLabel(`ظاهر · دورة ${wmState.cycleIndex}`);
      else if (wmState.phase === 'hidden') setSimPhaseLabel(`مخفي مؤقتاً · بعد دورة ${wmState.cycleIndex}`);
      else if (wmState.phase === 'done') setSimPhaseLabel('انتهت الدورات المحددة');
      else setSimPhaseLabel('ظاهر دائماً');

      let txtNext: number | null = null;
      if (config.overlayTextEnabled) {
        if (validCues.length > 0) {
          const cs = evaluateOverlayCues(validCues, elapsed);
          setSimTextVisible(cs.visible);
          setSimTextContent(cs.text || validCues[0].text);
          txtNext = cs.nextTransitionMs;
        } else {
          const ts = evaluateWatermarkSchedule(txtParams, elapsed);
          setSimTextVisible(ts.visible);
          setSimTextContent(primaryText);
          txtNext = ts.nextTransitionMs;
        }
      }

      const nextMs =
        wmState.nextTransitionMs !== null && txtNext !== null
          ? Math.min(wmState.nextTransitionMs, txtNext)
          : wmState.nextTransitionMs ?? txtNext;

      if (nextMs !== null) {
        timerId = window.setTimeout(tick, Math.max(25, nextMs));
      } else {
        setSimRunning(false);
      }
    };

    tick();
    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [
    simRunning,
    config?.watermarkEnabled,
    config?.watermarkDisplayMode,
    config?.watermarkInitialDelaySec,
    config?.watermarkVisibleSec,
    config?.watermarkHiddenSec,
    config?.watermarkRepeatCount,
    config?.overlayTextEnabled,
    config?.overlayText,
    config?.overlayTextDisplayMode,
    config?.overlayTextInitialDelaySec,
    config?.overlayTextVisibleSec,
    config?.overlayTextHiddenSec,
    config?.overlayTextRepeatCount,
    config?.overlayTextCues,
  ]);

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
      try {
        await fetch('/api/admin/logout', {
          method: 'POST',
          headers: authHeaders(token),
        });
      } catch {
        // ignore
      }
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
        watermarkAnimation: config.watermarkAnimation,
        watermarkShowLabel: config.watermarkShowLabel,
        watermarkGlassBox: config.watermarkGlassBox ?? true,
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
        overlayTextX: config.overlayTextX ?? 50,
        overlayTextY: config.overlayTextY ?? 86,
        overlayTextSize: config.overlayTextSize ?? 15,
        overlayTextColor: config.overlayTextColor || '#ffffff',
        overlayTextBgColor: config.overlayTextBgColor || '#0b0e18',
        overlayTextBgOpacity: config.overlayTextBgOpacity ?? 0.72,
        overlayTextOpacity: config.overlayTextOpacity ?? 0.96,
        overlayTextBold: config.overlayTextBold ?? true,
        overlayTextDirection: config.overlayTextDirection || 'rtl',
        overlayTextDisplayMode: config.overlayTextDisplayMode || 'always',
        overlayTextInitialDelaySec: config.overlayTextInitialDelaySec ?? 0,
        overlayTextVisibleSec: config.overlayTextVisibleSec ?? 12,
        overlayTextHiddenSec: config.overlayTextHiddenSec ?? 18,
        overlayTextRepeatCount: config.overlayTextRepeatCount ?? 0,
        overlayTextTransition: config.overlayTextTransition || 'slide',
        overlayTextSpeedSec: config.overlayTextSpeedSec ?? 18,
        overlayTextCues: config.overlayTextCues || [],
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
          .then((res) => {
            setCloudLastSyncAt(res.updatedAt);
            setCloudStats({
              overrides: res.overridesCount,
              customChannels: res.customChannelsCount,
              extraServerGroups: res.extraServerGroupsCount,
            });
          })
          .catch(() => {});
      }
      showToast('ok', 'تم حفظ الإعدادات وتطبيقها فوراً على المنصة');
    } catch {
      showToast('err', 'حدث خطأ أثناء الحفظ');
    } finally {
      setSaving(false);
    }
  };

  const handleRunFullAutomation = async () => {
    if (!token || runningAutomation) return;
    setRunningAutomation(true);
    try {
      const res = await fetch('/api/admin/automation/run', {
        method: 'POST',
        headers: authHeaders(token),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        bein?: BeinRepairSummary;
        automation?: typeof automationStatus;
        error?: string;
      };
      if (!res.ok) {
        showToast('err', data.error || 'تعذر تشغيل دورة الأتمتة');
        return;
      }
      if (data.bein) setBeinSummary(data.bein);
      if (data.automation) setAutomationStatus(data.automation);
      showToast('ok', 'تم تشغيل دورة التحديث الشاملة وتنظيف الكاش بنجاح');
    } catch {
      showToast('err', 'تعذر الاتصال بخادم الأتمتة');
    } finally {
      setRunningAutomation(false);
    }
  };

  const handleRunBeinRepair = async () => {
    if (!token) return;
    setRepairingBein(true);
    try {
      const res = await fetch('/api/admin/bein/repair', {
        method: 'POST',
        headers: authHeaders(token),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        summary?: BeinRepairSummary;
        config?: AdminSiteConfig;
        error?: string;
      };
      if (!res.ok || !data.summary) {
        showToast('err', data.error || 'تعذر تشغيل سكريبت إصلاح قنوات beIN Sports');
        return;
      }
      setBeinSummary(data.summary);
      if (data.config) {
        setConfig(data.config);
        onConfigUpdated(data.config);
        if (isAuthorizedAdminUser(auth.currentUser)) {
          void syncAllAdminDataToCloud(data.config, data.summary)
            .then((res) => setCloudLastSyncAt(res.updatedAt))
            .catch(() => {});
        }
      }
      showToast(
        'ok',
        `تم فحص وإصلاح ${data.summary.readyChannels}/${data.summary.totalChannels} قناة beIN (متوسط ${data.summary.avgFastestLatencyMs}ms)`
      );
    } catch {
      showToast('err', 'تعذر الاتصال بخادم إصلاح قنوات beIN Sports');
    } finally {
      setRepairingBein(false);
    }
  };

  const handleCopyText = async (text: string, field: 'key' | 'url') => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      showToast('ok', field === 'key' ? 'تم نسخ كود X-API-Key بنجاح' : 'تم نسخ رابط الخادم');
      window.setTimeout(() => setCopiedField((prev) => (prev === field ? null : prev)), 2200);
    } catch {
      showToast('err', 'تعذر النسخ التلقائي — حدد النص وانسخه يدوياً');
    }
  };

  const handleTestApiKey = async () => {
    const key = apiKeyInfo?.xApiKey || config?.xApiKey;
    if (!key) return;
    setTestingApiKey(true);
    setApiTestResult(null);
    const started = performance.now();
    try {
      const res = await fetch('/api/v1/android/bootstrap', {
        headers: { 'X-API-Key': key },
        cache: 'no-store',
      });
      const elapsed = Math.round(performance.now() - started);
      if (!res.ok) {
        setApiTestResult({ ok: false, text: `فشل الاختبار (HTTP ${res.status})` });
        return;
      }
      const data = (await res.json()) as {
        ok?: boolean;
        tvTopics?: unknown[];
        beinChannels?: unknown[];
      };
      setApiTestResult({
        ok: true,
        text: `متصل ويعمل · ${data.tvTopics?.length ?? 0} باقة · ${data.beinChannels?.length ?? 0} قناة beIN · ${elapsed}ms`,
      });
      showToast('ok', 'كود X-API-Key يعمل بنجاح وجاهز للربط بتطبيق الأندرويد');
    } catch {
      setApiTestResult({ ok: false, text: 'تعذر الاتصال بنقطة /api/v1/android/bootstrap' });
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
      const data = (await res.json()) as { ok?: boolean; xApiKey?: string; error?: string };
      if (!res.ok || !data.xApiKey) {
        showToast('err', data.error || 'تعذر تجديد المفتاح');
        return;
      }
      setApiKeyInfo((prev) =>
        prev
          ? { ...prev, xApiKey: data.xApiKey! }
          : {
              xApiKey: data.xApiKey!,
              baseUrl: window.location.origin,
              headerName: 'X-API-Key',
              endpoints: {
                bootstrap: '/api/v1/android/bootstrap',
                topics: '/api/v1/android/topics',
                channels: '/api/v1/android/channels?topic=bein_sport',
                bein: '/api/v1/android/bein',
                streams: '/api/v1/android/channel/{channelId}/streams',
              },
            }
      );
      setConfig((prev) => (prev ? { ...prev, xApiKey: data.xApiKey! } : prev));
      setApiTestResult(null);
      showToast('ok', 'تم إنشاء مفتاح X-API-Key جديد وحفظه دائماً — حدّثه داخل تطبيق الأندرويد');
    } catch {
      showToast('err', 'حدث خطأ أثناء تجديد المفتاح');
    } finally {
      setRegeneratingKey(false);
    }
  };

  const handleRunFastPlayGuarantee = async () => {
    if (!token) return;
    setGuaranteeingFastPlay(true);
    try {
      const res = await fetch('/api/admin/fast-play-guarantee', {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({ topicId: browseTopicId || 'bein_sport', limit: 24 }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        summary?: {
          totalChannels: number;
          guaranteedCount: number;
          fallbackCount: number;
          avgFirstLatencyMs: number;
          durationMs: number;
          countsByEngine: Record<string, number>;
          ranAt: string;
        };
        config?: AdminSiteConfig;
        error?: string;
      };
      if (!res.ok || !data.config || !data.summary) {
        showToast('err', data.error || 'تعذر تشغيل سكريبت تأمين التشغيل الفوري');
        return;
      }
      setConfig(data.config);
      onConfigUpdated(data.config);
      setFastPlaySummary(data.summary);

      showToast(
        'ok',
        `تم تأمين التشغيل الفوري لـ ${data.summary.guaranteedCount}/${data.summary.totalChannels} قناة (متوسط الاستجابة ${data.summary.avgFirstLatencyMs}ms)`
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'خطأ أثناء فحص التشغيل الفوري');
    } finally {
      setGuaranteeingFastPlay(false);
    }
  };

  const handleRunBestPlayerOptimizer = async () => {
    if (!token) return;
    setOptimizingPlayers(true);
    try {
      const res = await fetch('/api/admin/optimize-players', {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({ topicId: browseTopicId || 'bein_sport', fetchTopicIfEmpty: true }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        summary?: {
          totalEvaluated: number;
          updatedCount: number;
          countsByEngine: Record<string, number>;
          ranAt: string;
        };
        config?: AdminSiteConfig;
        error?: string;
      };
      if (!res.ok || !data.config || !data.summary) {
        showToast('err', data.error || 'تعذر تشغيل سكريبت تحسين المشغلات');
        return;
      }
      setConfig(data.config);
      onConfigUpdated(data.config);
      setOptimizeSummary(data.summary);

      // Immediately refresh browse list badges
      setBrowseChannels((prev) =>
        prev.map((ch) => {
          const ov = data.config?.channelOverrides?.[ch.id];
          return ov?.preferredEngine ? { ...ch, preferredEngine: ov.preferredEngine } : ch;
        })
      );

      showToast(
        'ok',
        `تم فحص ${data.summary.totalEvaluated} قناة وضبط أفضل مشغل لكل قناة`
      );
    } catch {
      showToast('err', 'حدث خطأ أثناء تشغيل سكريبت تحسين المشغلات');
    } finally {
      setOptimizingPlayers(false);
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
    if (file.size > 2 * 1024 * 1024) {
      showToast('err', 'حجم الصورة يجب أن يكون أقل من 2 ميجابايت');
      return;
    }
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
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        showToast('err', data.error || 'تعذر رفع أيقونة القناة');
        return;
      }
      setEditChLogoUrl(data.url);
      showToast('ok', 'تم رفع أيقونة القناة — اضغط حفظ التعديل لتطبيقها');
    } catch {
      showToast('err', 'حدث خطأ أثناء قراءة أو رفع الصورة');
    } finally {
      setUploadingChIcon(false);
    }
  };

  const handleSaveChannelOverride = async () => {
    if (!token || !editingChannel) return;
    setSavingChOverride(true);
    try {
      const payload: Partial<ChannelOverrideEntry> = {
        name: editChName.trim(),
        logoUrl: editChLogoUrl.trim(),
        preferredEngine: editChEngine,
      };
      const res = await fetch(
        `/api/admin/channel-override/${encodeURIComponent(editingChannel.id)}`,
        {
          method: 'PUT',
          headers: authHeaders(token),
          body: JSON.stringify(payload),
        }
      );
      const data = (await res.json()) as {
        override?: ChannelOverrideEntry;
        config?: AdminSiteConfig;
        error?: string;
      };
      if (!res.ok || !data.config || !data.override) {
        showToast('err', data.error || 'تعذر حفظ تعديل القناة');
        return;
      }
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
                logoUrl:
                  data.override?.logoUrl !== undefined && data.override.logoUrl
                    ? data.override.logoUrl
                    : ch.logoUrl,
                preferredEngine: data.override?.preferredEngine || ch.preferredEngine,
              }
            : ch
        )
      );

      showToast('ok', 'تم تحديث اسم القناة وأيقونتها ومشغلها المفضل بنجاح');
      setEditingChannel(null);
    } catch {
      showToast('err', 'حدث خطأ أثناء حفظ تعديل القناة');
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
      const data = (await res.json()) as { config?: AdminSiteConfig; error?: string };
      if (res.ok && data.config) {
        setConfig(data.config);
        onConfigUpdated(data.config);
        if (isAuthorizedAdminUser(auth.currentUser)) {
          void deleteChannelOverrideFromCloud(channelId);
        }
        showToast('ok', 'تمت إعادة القناة إلى إعداداتها الافتراضية');
        setEditingChannel(null);
      } else {
        showToast('err', data.error || 'لا توجد تعديلات مخصصة لإزالتها');
      }
    } catch {
      showToast('err', 'تعذر إعادة ضبط القناة');
    } finally {
      setSavingChOverride(false);
    }
  };

  const handleRunCrawler = async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/admin/crawler/run', {
        method: 'POST',
        headers: authHeaders(token),
      });
      const data = (await res.json()) as { crawler?: CrawlerSnapshot };
      if (data.crawler) {
        setCrawler(data.crawler);
        showToast('ok', 'بدأ الزحف الصامت لجلب كافة القنوات والسيرفرات');
      }
    } catch {
      showToast('err', 'تعذر تشغيل الزاحف');
    }
  };

  const handleRunFastScan = async () => {
    if (!token || runningFastScan) return;
    setRunningFastScan(true);
    try {
      const res = await fetch('/api/admin/fast-scan', {
        method: 'POST',
        headers: authHeaders(token),
      });
      const data = (await res.json()) as {
        fastScan?: {
          scannedChannels: number;
          healthySources: number;
          totalSourcesProbed: number;
          avgLatencyMs: number;
          lastScanMs: number;
          lastScanAt: string | null;
        };
      };
      if (data.fastScan) {
        setFastScanStats(data.fastScan);
        showToast(
          'ok',
          `اكتمل الفحص السريع: ${data.fastScan.healthySources} سيرفر سليم · متوسط ${data.fastScan.avgLatencyMs}ms`
        );
      } else {
        showToast('err', 'لم يرجع الفاحص نتائج');
      }
    } catch {
      showToast('err', 'تعذر تشغيل الفحص السريع للسيرفرات');
    } finally {
      setRunningFastScan(false);
    }
  };

  const handleClearCache = async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/admin/cache/clear', {
        method: 'POST',
        headers: authHeaders(token),
      });
      if (res.ok) {
        showToast('ok', 'تم مسح الذاكرة المؤقتة للسيرفرات بنجاح');
      }
    } catch {
      showToast('err', 'تعذر مسح الذاكرة المؤقتة');
    }
  };

  const handleAddCustomChannel = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !chName.trim() || !chServerUrl.trim()) {
      showToast('err', 'أدخل اسم القناة ورابط السيرفر');
      return;
    }
    setSaving(true);
    try {
      const body: Partial<CustomChannelEntry> = {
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
      };
      const res = await fetch('/api/admin/channels', {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as {
        channel?: CustomChannelEntry;
        config?: AdminSiteConfig;
        error?: string;
      };
      if (!res.ok || !data.config) {
        showToast('err', data.error || 'تعذر إضافة القناة');
        return;
      }
      setConfig(data.config);
      onConfigUpdated(data.config);
      if (isAuthorizedAdminUser(auth.currentUser)) {
        void syncAllAdminDataToCloud(data.config, beinSummary)
          .then((res) => setCloudLastSyncAt(res.updatedAt))
          .catch(() => {});
      }
      showToast('ok', 'تمت إضافة القناة المخصصة بنجاح');
      setChName('');
      setChLogoUrl('');
      setChServerUrl('');
    } catch {
      showToast('err', 'خطأ أثناء إضافة القناة');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCustomChannel = async (id: string) => {
    if (!token) return;
    try {
      const res = await fetch(`/api/admin/channels/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(token),
      });
      const data = (await res.json()) as { config?: AdminSiteConfig; error?: string };
      if (res.ok && data.config) {
        setConfig(data.config);
        onConfigUpdated(data.config);
        if (isAuthorizedAdminUser(auth.currentUser)) {
          void deleteCustomChannelFromCloud(id);
        }
        showToast('ok', 'تم حذف القناة المخصصة');
      }
    } catch {
      showToast('err', 'تعذر حذف القناة');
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
      const targetChannelId = extraChannelId.trim();
      const server: Partial<ExtraServerEntry> = {
        label: extraLabel.trim() || 'سيرفر احتياطي',
        url: extraUrl.trim(),
        format: extraFormat,
        qualityTag: extraTag.trim().toUpperCase() || 'HD',
      };
      const res = await fetch('/api/admin/extra-servers', {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({ channelId: targetChannelId, server }),
      });
      const data = (await res.json()) as { config?: AdminSiteConfig; error?: string };
      if (!res.ok || !data.config) {
        showToast('err', data.error || 'تعذر إضافة السيرفر');
        return;
      }
      setConfig(data.config);
      onConfigUpdated(data.config);
      if (isAuthorizedAdminUser(auth.currentUser)) {
        void syncExtraServersForChannelToCloud(
          targetChannelId,
          data.config.extraServers[targetChannelId] || []
        );
      }
      setExtraUrl('');
      showToast('ok', 'تمت إضافة السيرفر الاحتياطي بنجاح');
    } catch {
      showToast('err', 'تعذر إضافة السيرفر');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteExtraServer = async (channelId: string, serverId: string) => {
    if (!token) return;
    try {
      const res = await fetch(
        `/api/admin/extra-servers/${encodeURIComponent(channelId)}/${encodeURIComponent(serverId)}`,
        {
          method: 'DELETE',
          headers: authHeaders(token),
        }
      );
      const data = (await res.json()) as { config?: AdminSiteConfig };
      if (res.ok && data.config) {
        setConfig(data.config);
        onConfigUpdated(data.config);
        if (isAuthorizedAdminUser(auth.currentUser)) {
          void syncExtraServersForChannelToCloud(
            channelId,
            data.config.extraServers[channelId] || []
          );
        }
        showToast('ok', 'تم حذف السيرفر الاحتياطي');
      }
    } catch {
      showToast('err', 'تعذر حذف السيرفر');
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
      const data = (await res.json()) as {
        token?: string;
        config?: AdminSiteConfig;
        error?: string;
      };
      if (!res.ok || !data.token || !data.config) {
        showToast('err', data.error || 'تعذر تحديث بيانات الدخول');
        return;
      }
      setToken(data.token);
      setConfig(data.config);
      setCurrentPassword('');
      setNewPassword('');
      showToast('ok', 'تم تحديث اسم المستخدم وكلمة المرور بنجاح');
    } catch {
      showToast('err', 'تعذر الاتصال بالخادم');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadLogoFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !token || !config) return;
    if (file.size > 2 * 1024 * 1024) {
      showToast('err', 'الحد الأقصى لحجم الصورة هو 2 ميجابايت');
      return;
    }
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('تعذر قراءة الملف'));
        reader.readAsDataURL(file);
      });
      // Open inside the background-removal studio so admin can inspect & optionally remove background
      setBgSourceDataUrl(dataUrl);
      setBgTargetHex(null);
      setBgEnabled(true);
      showToast('ok', 'تم تحميل الصورة في أداة التفريغ — عدّل الشفافية ثم اضغط اعتماد ورفع');
    } catch {
      showToast('err', 'تعذر قراءة ملف الصورة');
    }
  };

  const handleLoadCurrentLogoIntoStudio = () => {
    if (!config) return;
    const currentUrl = config.watermarkUrl || config.logoUrl;
    if (!currentUrl) return;
    setBgSourceDataUrl(currentUrl);
    setBgTargetHex(null);
    setBgEnabled(true);
  };

  const handleCommitStudioLogo = async () => {
    const dataToUpload = bgResultDataUrl || bgSourceDataUrl;
    if (!dataToUpload || !token || !config) return;
    setUploadingLogo(true);
    try {
      let uploadPayload = dataToUpload;
      if (!dataToUpload.startsWith('data:')) {
        // Convert existing URL to PNG dataUrl via canvas before uploading
        const res = await processImageRemoveBackground(dataToUpload, {
          tolerance: bgEnabled ? bgTolerance : 0,
          feather: bgEnabled ? bgFeather : 0,
          contiguousOnly: bgContiguous,
          targetColor: bgTargetHex ? hexToRgb(bgTargetHex) || undefined : undefined,
        });
        uploadPayload = res.dataUrl;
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
      const logoPatch: Partial<PublicSiteConfig> = {
        watermarkUrl: data.url,
        watermarkEnabled: true,
        watermarkGlassBox: bgEnabled ? false : (config.watermarkGlassBox ?? true),
      };
      setConfig({ ...config, ...logoPatch });
      setBgSourceDataUrl(null);
      setBgResultDataUrl(null);
      await handleSaveConfig(logoPatch);
    } catch {
      showToast('err', 'حدث خطأ أثناء رفع الصورة');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handlePickBgColorFromPreview = (e: ReactPointerEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    const src = bgSourceDataUrl;
    if (!src) return;
    const rect = img.getBoundingClientRect();
    const rx = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const ry = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    const loader = new Image();
    loader.crossOrigin = 'anonymous';
    loader.onload = () => {
      const canvas = bgCanvasRef.current || document.createElement('canvas');
      canvas.width = loader.naturalWidth || 1;
      canvas.height = loader.naturalHeight || 1;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(loader, 0, 0);
      const px = Math.min(canvas.width - 1, Math.floor(rx * canvas.width));
      const py = Math.min(canvas.height - 1, Math.floor(ry * canvas.height));
      const pixel = ctx.getImageData(px, py, 1, 1).data;
      const hex = `#${[pixel[0], pixel[1], pixel[2]]
        .map((n) => n.toString(16).padStart(2, '0'))
        .join('')}`;
      setBgTargetHex(hex);
      setBgEnabled(true);
    };
    loader.src = src;
  };

  const updatePreviewTargetFromPointer = (clientX: number, clientY: number) => {
    if (!previewBoxRef.current || !config) return;
    const rect = previewBoxRef.current.getBoundingClientRect();
    const xPct = Math.max(4, Math.min(96, ((clientX - rect.left) / Math.max(1, rect.width)) * 100));
    const yPct = Math.max(4, Math.min(96, ((clientY - rect.top) / Math.max(1, rect.height)) * 100));
    if (previewDragTarget === 'text') {
      setConfig({
        ...config,
        overlayTextPosition: 'custom',
        overlayTextX: Number(xPct.toFixed(1)),
        overlayTextY: Number(yPct.toFixed(1)),
      });
    } else {
      setConfig({
        ...config,
        watermarkPosition: 'custom',
        watermarkX: Number(xPct.toFixed(1)),
        watermarkY: Number(yPct.toFixed(1)),
      });
    }
  };

  const handleLogoResizePointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (!config) return;
    resizingWmRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      startScale: config.watermarkScale ?? 1,
    };
    previewBoxRef.current?.setPointerCapture(e.pointerId);
  };

  const handlePreviewPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement | null)?.closest('[data-wm-resize="true"]')) return;
    draggingWmRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    updatePreviewTargetFromPointer(e.clientX, e.clientY);
  };

  const handlePreviewPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (resizingWmRef.current) {
      const dx = e.clientX - resizingWmRef.current.startX;
      const dy = e.clientY - resizingWmRef.current.startY;
      const startScale = resizingWmRef.current.startScale;
      const delta = (dx - dy * 0.5) / 110;
      const nextScale = Math.max(0.35, Math.min(3.2, Number((startScale + delta).toFixed(2))));
      setConfig((prev) => (prev ? { ...prev, watermarkScale: nextScale } : prev));
      return;
    }
    if (!draggingWmRef.current) return;
    updatePreviewTargetFromPointer(e.clientX, e.clientY);
  };

  const handlePreviewPointerUp = () => {
    draggingWmRef.current = false;
    resizingWmRef.current = null;
  };

  const handlePreviewWheelZoom = (deltaY: number) => {
    const step = deltaY < 0 ? 0.08 : -0.08;
    setConfig((prev) =>
      prev
        ? {
            ...prev,
            watermarkScale: Math.max(
              0.35,
              Math.min(3.2, Number(((prev.watermarkScale ?? 1) + step).toFixed(2)))
            ),
          }
        : prev
    );
  };

  const addOverlayCue = () => {
    if (!config) return;
    const existing = config.overlayTextCues || [];
    if (existing.length >= 8) {
      showToast('err', 'الحد الأقصى 8 رسائل مجدولة');
      return;
    }
    const nextCue: OverlayTextCue = {
      id: `cue_${Date.now().toString(36)}`,
      text: config.overlayText || 'رسالة مجدولة جديدة · ميمي',
      startDelaySec: existing.length * 12,
      durationSec: 10,
      gapSec: 18,
      repeatCount: 0,
    };
    setConfig({
      ...config,
      overlayTextEnabled: true,
      overlayTextCues: [...existing, nextCue],
    });
  };

  const updateOverlayCue = (id: string, patch: Partial<OverlayTextCue>) => {
    if (!config) return;
    setConfig({
      ...config,
      overlayTextCues: (config.overlayTextCues || []).map((c) =>
        c.id === id ? { ...c, ...patch } : c
      ),
    });
  };

  const removeOverlayCue = (id: string) => {
    if (!config) return;
    setConfig({
      ...config,
      overlayTextCues: (config.overlayTextCues || []).filter((c) => c.id !== id),
    });
  };

  const filteredCurationTopics = useMemo(() => {
    const q = topicSearch.trim().toLowerCase();
    if (!q) return topics;
    return topics.filter(
      (t) => t.name.toLowerCase().includes(q) || t.id.toLowerCase().includes(q)
    );
  }, [topics, topicSearch]);

  const filteredBrowseChannels = useMemo(() => {
    const q = channelSearch.trim().toLowerCase();
    if (!q) return browseChannels;
    return browseChannels.filter(
      (c) => c.name.toLowerCase().includes(q) || c.id.toLowerCase().includes(q)
    );
  }, [browseChannels, channelSearch]);

  const toggleInArray = (list: string[], id: string): string[] =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  // Unauthenticated Login Screen
  if (!token || !config) {
    return (
      <div className="min-h-screen bg-[#07080F] text-slate-100 flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-3xl border border-white/10 bg-[#0F111E] p-7 sm:p-8 shadow-2xl shadow-black/70">
          <div className="mb-6 flex flex-col items-center text-center">
            <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-violet-600/20 border border-violet-400/30 text-violet-300">
              <Lock className="h-6 w-6" />
            </div>
            <h1 className="font-display text-2xl font-extrabold text-white">
              لوحة التحكم · ميمي
            </h1>
            <p className="mt-1 text-xs text-slate-400">
              إدارة القنوات، السيرفرات، الزاحف الصامت، المظهر، وشعار المشغل
            </p>
          </div>

          <form onSubmit={(e) => void handleLogin(e)} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="admin-user" className="block text-xs font-bold text-slate-300">
                اسم المستخدم
              </label>
              <input
                id="admin-user"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                className="w-full rounded-xl border border-white/12 bg-[#080910] px-4 py-3 text-sm text-white focus:border-violet-400 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="admin-pass" className="block text-xs font-bold text-slate-300">
                كلمة المرور
              </label>
              <input
                id="admin-pass"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="w-full rounded-xl border border-white/12 bg-[#080910] px-4 py-3 text-sm text-white focus:border-violet-400 focus:outline-none"
              />
            </div>

            {loginError && (
              <div className="rounded-xl border border-rose-500/35 bg-rose-500/15 px-3.5 py-2.5 text-xs font-semibold text-rose-200">
                {loginError}
              </div>
            )}

            <button
              type="submit"
              disabled={loggingIn}
              className="w-full min-h-[46px] rounded-xl bg-violet-600 px-4 py-3 text-sm font-extrabold text-white hover:bg-violet-500 disabled:opacity-60 transition-colors"
            >
              {loggingIn ? 'جارٍ التحقق...' : 'دخول إلى لوحة الإدارة'}
            </button>
          </form>

          <button
            type="button"
            onClick={onExit}
            className="mt-5 flex w-full items-center justify-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-white transition-colors"
          >
            <ArrowRight className="h-3.5 w-3.5" />
            <span>العودة إلى المنصة</span>
          </button>
        </div>
      </div>
    );
  }

  const accent = getAccentPalette(config.accentPreset);

  return (
    <div className="min-h-screen bg-[#07080F] text-slate-100 flex flex-col lg:flex-row">
      {/* Sidebar Navigation */}
      <aside className="lg:sticky lg:top-0 lg:h-screen w-full lg:w-64 shrink-0 border-b lg:border-b-0 lg:border-l border-white/10 bg-[#0B0C16] p-4 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={config.logoUrl}
              alt={config.siteName}
              className="h-9 w-9 rounded-xl object-cover ring-1 ring-white/15 shrink-0"
            />
            <div className="min-w-0">
              <div className="font-display text-sm font-extrabold text-white truncate">
                إدارة {config.siteName}
              </div>
              <div className="text-[10px] text-slate-400 truncate flex items-center gap-1">
                <span dir="ltr">/meme</span>
                <span>·</span>
                <span>{config.adminUsername}</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onExit}
            className="lg:hidden rounded-lg bg-white/8 px-2.5 py-1.5 text-xs font-bold text-slate-200"
          >
            المنصة
          </button>
        </div>

        <nav className="flex lg:flex-col gap-1.5 overflow-x-auto lg:overflow-visible scrollbar-none pb-1 lg:pb-0">
          {TAB_ITEMS.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex shrink-0 items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-xs font-bold transition-colors whitespace-nowrap ${
                  active
                    ? `${accent.solidBg} text-white`
                    : 'text-slate-300 hover:bg-white/6 hover:text-white'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="hidden lg:flex mt-auto flex-col gap-2 pt-3 border-t border-white/8">
          <button
            type="button"
            onClick={onExit}
            className="flex items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/6 px-3 py-2.5 text-xs font-bold text-slate-200 hover:bg-white/12"
          >
            <ArrowRight className="h-4 w-4" />
            <span>فتح واجهة المشاهدة</span>
          </button>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="flex items-center justify-center gap-2 rounded-xl bg-rose-500/15 px-3 py-2.5 text-xs font-bold text-rose-300 hover:bg-rose-500/25"
          >
            <LogOut className="h-4 w-4" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </aside>

      {/* Main Console Content */}
      <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 max-w-5xl w-full mx-auto space-y-6">

        {notice && (
          <div
            className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-bold ${
              notice.kind === 'ok'
                ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                : 'border-rose-400/35 bg-rose-500/15 text-rose-200'
            }`}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{notice.text}</span>
          </div>
        )}

        {/* TAB 1: Overview & Silent Firecrawl Crawler */}
        {tab === 'overview' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-extrabold text-white">
                  سيرفر الزحف الصامت والمصدر
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  جلب صامت تلقائي لجميع الباقات والسيرفرات مع تخطي الشروط وتفعيل الكود {config.fgCode}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleClearCache()}
                  className="rounded-xl border border-white/15 bg-white/6 px-3.5 py-2 text-xs font-bold text-slate-200 hover:bg-white/12"
                >
                  مسح الكاش
                </button>
                <button
                  type="button"
                  onClick={() => void handleRunFastScan()}
                  disabled={runningFastScan}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/30 bg-emerald-500/15 px-3.5 py-2 text-xs font-bold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-60"
                >
                  <Zap className={`h-3.5 w-3.5 ${runningFastScan ? 'animate-pulse' : ''}`} />
                  <span>{runningFastScan ? 'جارٍ الفحص السريع...' : 'فحص وترتيب الأسرع'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleRunCrawler()}
                  disabled={crawler?.running}
                  className={`inline-flex items-center gap-1.5 rounded-xl ${accent.solidBg} ${accent.solidHover} px-4 py-2 text-xs font-extrabold text-white disabled:opacity-60`}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${crawler?.running ? 'animate-spin' : ''}`} />
                  <span>{crawler?.running ? 'جارٍ الزحف...' : 'بدء زحف شامل الآن'}</span>
                </button>
              </div>
            </div>

            {fastScanStats && (
              <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-emerald-400/20 bg-emerald-500/[0.06] px-4 py-2.5 text-xs text-emerald-100">
                <span className="font-bold">نتيجة الفحص السريع:</span>
                <span className="font-mono-num">{fastScanStats.scannedChannels} قناة</span>
                <span>·</span>
                <span className="font-mono-num text-emerald-300">{fastScanStats.healthySources} / {fastScanStats.totalSourcesProbed} سيرفر سليم</span>
                <span>·</span>
                <span className="font-mono-num">متوسط الاستجابة {fastScanStats.avgLatencyMs}ms</span>
                <span>·</span>
                <span className="font-mono-num text-slate-300">الزمن الكلي {(fastScanStats.lastScanMs / 1000).toFixed(2)}s</span>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-2xl border border-white/10 bg-[#0F111E] p-4">
                <div className="text-[11px] text-slate-400">باقات التلفزيون / الإذاعة</div>
                <div className="mt-1 font-mono-num text-2xl font-extrabold text-white">
                  {crawler?.tvTopicsCount ?? 0} / {crawler?.radioTopicsCount ?? 0}
                </div>
              </div>
              <div className="rounded-2xl border border-white/10 bg-[#0F111E] p-4">
                <div className="text-[11px] text-slate-400">قنوات مفهرسة</div>
                <div className="mt-1 font-mono-num text-2xl font-extrabold text-white">
                  {crawler?.channelsIndexed ?? 0}
                </div>
              </div>
              <div className="rounded-2xl border border-white/10 bg-[#0F111E] p-4">
                <div className="text-[11px] text-slate-400">إجمالي السيرفرات المجلوبة</div>
                <div className="mt-1 font-mono-num text-2xl font-extrabold text-emerald-400">
                  {crawler?.totalServersResolved ?? 0}
                </div>
              </div>
              <div className="rounded-2xl border border-white/10 bg-[#0F111E] p-4">
                <div className="text-[11px] text-slate-400">سيرفرات مؤكدة</div>
                <div className="mt-1 font-mono-num text-2xl font-extrabold text-amber-400">
                  {crawler?.verifiedServersCount ?? 0}
                </div>
              </div>
            </div>

            {/* Firebase Firestore Cloud Database Auto-Sync Card */}
            <div className="rounded-xl border border-emerald-500/25 bg-[#12151C] p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <Database className="h-4 w-4 text-emerald-400 shrink-0" />
                    <h3 className="text-sm font-bold text-white">
                      قاعدة البيانات السحابية التلقائية (Firebase Firestore)
                    </h3>
                  </div>
                  <p className="text-xs text-slate-400">
                    {cloudIsVerifiedAdmin
                      ? `متصلة ومفعلة تلقائياً بحساب المسؤول (${cloudUser?.email}) — يتم رفع كل حفظ أو تعديل للقنوات والإعدادات فورياً.`
                      : 'مربوطة لقراءة الإعدادات العامة تلقائياً؛ سجّل الدخول بحساب Google المسؤول لتفعيل الحفظ والمزامنة السحابية التلقائية.'}
                  </p>
                  <div dir="ltr" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono-num text-slate-400">
                    <span>Project: <strong className="text-slate-200">{FIREBASE_PROJECT_ID}</strong></span>
                    <span>DB: <strong className="text-slate-200">{FIRESTORE_DATABASE_ID}</strong></span>
                    {cloudLastSyncAt && (
                      <span>Last Sync: <strong className="text-emerald-300">{new Date(cloudLastSyncAt).toLocaleTimeString('ar-EG')}</strong></span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {cloudIsVerifiedAdmin ? (
                    <>
                      <button
                        type="button"
                        disabled={cloudBusy}
                        onClick={() => void handleCloudPushAll()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
                      >
                        <Cloud className="h-3.5 w-3.5" />
                        <span>{cloudBusy ? 'جارٍ المزامنة...' : 'رفع ومزامنة الكل'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={cloudBusy}
                        onClick={() => void handleCloudPullAll()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/6 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-white/12 disabled:opacity-60"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${cloudBusy ? 'animate-spin' : ''}`} />
                        <span>استيراد من السحابة</span>
                      </button>
                      <button
                        type="button"
                        disabled={cloudBusy}
                        onClick={() => void handleCloudSignOut()}
                        className="rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-xs text-slate-300 hover:text-white disabled:opacity-60"
                      >
                        فصل الحساب
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={cloudBusy}
                      onClick={() => void handleCloudSignIn()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
                    >
                      <Cloud className="h-3.5 w-3.5" />
                      <span>{cloudBusy ? 'جارٍ الاتصال...' : 'ربط Google المسؤول'}</span>
                    </button>
                  )}
                </div>
              </div>

              {cloudStats && (
                <div className="flex flex-wrap items-center gap-3 border-t border-white/[0.08] pt-2.5 text-[11px] text-slate-300 font-mono-num">
                  <span>تعديلات القنوات: <strong className="text-emerald-300">{cloudStats.overrides}</strong></span>
                  <span>قنوات مخصصة: <strong className="text-emerald-300">{cloudStats.customChannels}</strong></span>
                  <span>مجموعات سيرفرات إضافية: <strong className="text-emerald-300">{cloudStats.extraServerGroups}</strong></span>
                </div>
              )}
            </div>

            {/* Always-On Automation Engine Status Card */}
            <div className="rounded-xl border border-blue-500/20 bg-[#12151C] p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-white">
                    الأتمتة الدائمة الشاملة (تعمل تلقائياً في الخلفية)
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    ضبط أفضل مشغل كل {automationStatus?.intervalsSec.bestPlayer ?? 15}ث · جلب أسرع سيرفرات كل {automationStatus?.intervalsSec.fastServers ?? 18}ث · تأمين التشغيل الفوري لكل القنوات كل {automationStatus?.intervalsSec.fastPlayGuarantee ?? 20}ث · تنظيف الكاش كل {automationStatus?.intervalsSec.cacheCleanup ?? 60}ث · تسريع beIN كل {automationStatus?.intervalsSec.beinAccelerator ?? 15}ث.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={runningAutomation}
                  onClick={() => void handleRunFullAutomation()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${runningAutomation ? 'animate-spin' : ''}`} />
                  <span>{runningAutomation ? 'جارٍ التشغيل...' : 'تشغيل الدورة الكاملة الآن'}</span>
                </button>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-center">
                <div className="rounded-lg border border-white/[0.08] bg-[#0B0D12] p-2.5">
                  <div className="text-[11px] text-slate-400">أفضل مشغل (كل {automationStatus?.intervalsSec.bestPlayer ?? 15}ث)</div>
                  <div className="mt-0.5 font-mono-num text-base font-bold text-blue-300">
                    {automationStatus?.bestPlayer.totalEvaluated ?? 0} قناة
                  </div>
                </div>
                <div className="rounded-lg border border-white/[0.08] bg-[#0B0D12] p-2.5">
                  <div className="text-[11px] text-slate-400">سيرفرات سريعة (كل {automationStatus?.intervalsSec.fastServers ?? 18}ث)</div>
                  <div className="mt-0.5 font-mono-num text-base font-bold text-emerald-300">
                    {automationStatus?.fastServers.healthyServers ?? 0} سليم
                  </div>
                </div>
                <div className="rounded-lg border border-white/[0.08] bg-[#0B0D12] p-2.5">
                  <div className="text-[11px] text-slate-400">التشغيل الفوري (كل {automationStatus?.intervalsSec.fastPlayGuarantee ?? 20}ث)</div>
                  <div className="mt-0.5 font-mono-num text-base font-bold text-amber-300">
                    {automationStatus?.fastPlayGuarantee.guaranteedCount ?? 0} / {automationStatus?.fastPlayGuarantee.totalChannels ?? 0}
                  </div>
                </div>
                <div className="rounded-lg border border-white/[0.08] bg-[#0B0D12] p-2.5">
                  <div className="text-[11px] text-slate-400">مسح الكاش التلقائي (كل {automationStatus?.intervalsSec.cacheCleanup ?? 60}ث)</div>
                  <div className="mt-0.5 font-mono-num text-base font-bold text-slate-200">
                    {automationStatus?.cacheCleanup.totalPrunedEntries ?? 0} منتهية
                  </div>
                </div>
              </div>
            </div>

            {/* Dedicated beIN Sports Repair & Fastest-Server Engine Card */}
            <div className="rounded-xl border border-white/[0.1] bg-[#12151C] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
                    <Zap className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-white">
                      سكريبت جلب وإصلاح وتسريع قنوات beIN Sports المخفي (تلقائي كل 15 ثانية)
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      يصحح الروابط المخطئة (HTML/Embed/المكررة)، يفحص سرعة الاستجابة، يرتب أسرع سيرفر أولاً، ويختار المشغل الأسرع والأكثر توافقاً لكل قناة.
                    </p>
                    <p className="mt-1 font-mono-num text-[11px] text-slate-300">
                      {beinSummary?.lastRunAt
                        ? `آخر فحص وإصلاح: ${new Date(beinSummary.lastRunAt).toLocaleTimeString('ar')} · الزمن: ${beinSummary.durationMs}ms`
                        : 'يعمل في الخلفية تلقائياً فور بدء الخادم'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={repairingBein || beinSummary?.running}
                  onClick={() => void handleRunBeinRepair()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${repairingBein || beinSummary?.running ? 'animate-spin' : ''}`} />
                  <span>{repairingBein || beinSummary?.running ? 'جارٍ الإصلاح...' : 'تشغيل فحص وإصلاح beIN الآن'}</span>
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
                <div className="rounded-lg border border-white/[0.08] bg-[#0B0D12] p-2.5">
                  <div className="text-[11px] text-slate-400">إجمالي القنوات</div>
                  <div className="mt-0.5 font-mono-num text-lg font-bold text-white">
                    {beinSummary?.totalChannels ?? 0}
                  </div>
                </div>
                <div className="rounded-lg border border-white/[0.08] bg-[#0B0D12] p-2.5">
                  <div className="text-[11px] text-slate-400">قنوات جاهزة سريعة</div>
                  <div className="mt-0.5 font-mono-num text-lg font-bold text-emerald-400">
                    {beinSummary?.readyChannels ?? 0}
                  </div>
                </div>
                <div className="rounded-lg border border-white/[0.08] bg-[#0B0D12] p-2.5">
                  <div className="text-[11px] text-slate-400">روابط تم تصحيحها</div>
                  <div className="mt-0.5 font-mono-num text-lg font-bold text-blue-400">
                    {beinSummary?.repairedServersTotal ?? 0}
                  </div>
                </div>
                <div className="rounded-lg border border-white/[0.08] bg-[#0B0D12] p-2.5">
                  <div className="text-[11px] text-slate-400">متوسط الاستجابة</div>
                  <div className="mt-0.5 font-mono-num text-lg font-bold text-amber-300">
                    {beinSummary?.avgFastestLatencyMs ?? 0}ms
                  </div>
                </div>
              </div>

              {beinSummary && beinSummary.channels.length > 0 && (
                <div className="max-h-56 overflow-y-auto rounded-lg border border-white/[0.08] bg-[#0B0D12] divide-y divide-white/[0.06]">
                  {beinSummary.channels.slice(0, 12).map((ch) => (
                    <div
                      key={ch.channelId}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                    >
                      <span className="font-semibold text-white truncate max-w-[200px]">{ch.name}</span>
                      <div className="flex items-center gap-2 font-mono-num text-[11px]">
                        <span className={ch.status === 'ready' ? 'text-emerald-400' : 'text-amber-300'}>
                          {ch.healthyServers}/{ch.totalServers} سليم
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="text-blue-300">{ch.fastestLatencyMs}ms</span>
                        <span className="text-slate-400">·</span>
                        <span className="rounded bg-white/[0.08] px-1.5 py-0.5 text-slate-200 uppercase">
                          {ch.recommendedEngine}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Persistent Android X-API-Key Card */}
            <div className="rounded-xl border border-blue-500/25 bg-[#12151C] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-500/15 text-blue-400">
                    <KeyRound className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-white">
                      كود الربط الدائم لتطبيق الأندرويد (X-API-Key)
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      مفتاح ثابت ومحفوظ دائماً على الخادم — أرسله في الترويسة <span dir="ltr" className="font-mono text-slate-200">X-API-Key</span> لربط تطبيق Kotlin/Compose أو أي جهاز Android TV بالمنصة مباشرة.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={testingApiKey || !(apiKeyInfo?.xApiKey || config?.xApiKey)}
                    onClick={() => void handleTestApiKey()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-60"
                  >
                    <Activity className={`h-3.5 w-3.5 ${testingApiKey ? 'animate-spin' : ''}`} />
                    <span>{testingApiKey ? 'جارٍ الاختبار...' : 'اختبار الاتصال'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={regeneratingKey}
                    onClick={() => void handleRegenerateApiKey()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.04] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-white/[0.08] disabled:opacity-60"
                  >
                    <RotateCcw className={`h-3.5 w-3.5 ${regeneratingKey ? 'animate-spin' : ''}`} />
                    <span>تجديد المفتاح</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="rounded-lg border border-white/[0.1] bg-[#0B0D12] p-3">
                  <div className="text-[11px] text-slate-400 mb-1.5">قيمة الترويسة (X-API-Key)</div>
                  <div className="flex items-center gap-2">
                    <code
                      dir="ltr"
                      className="flex-1 truncate rounded bg-white/[0.05] px-2.5 py-1.5 font-mono text-xs text-emerald-300 select-all"
                    >
                      {apiKeyInfo?.xApiKey || config?.xApiKey || 'جارٍ التحميل...'}
                    </code>
                    <button
                      type="button"
                      onClick={() => void handleCopyText(apiKeyInfo?.xApiKey || config?.xApiKey || '', 'key')}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-white/[0.12]"
                    >
                      {copiedField === 'key' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedField === 'key' ? 'نُسخ' : 'نسخ'}</span>
                    </button>
                  </div>
                </div>

                <div className="rounded-lg border border-white/[0.1] bg-[#0B0D12] p-3">
                  <div className="text-[11px] text-slate-400 mb-1.5 flex items-center gap-1.5">
                    <Link2 className="h-3 w-3" />
                    <span>عنوان الخادم لتطبيق الأندرويد (APP_URL)</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <code
                      dir="ltr"
                      className="flex-1 truncate rounded bg-white/[0.05] px-2.5 py-1.5 font-mono text-xs text-blue-300 select-all"
                    >
                      {apiKeyInfo?.baseUrl || (typeof window !== 'undefined' ? window.location.origin : '')}
                    </code>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyText(
                          apiKeyInfo?.baseUrl || (typeof window !== 'undefined' ? window.location.origin : ''),
                          'url'
                        )
                      }
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-white/[0.12]"
                    >
                      {copiedField === 'url' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedField === 'url' ? 'نُسخ' : 'نسخ'}</span>
                    </button>
                  </div>
                </div>
              </div>

              {apiTestResult && (
                <div
                  className={`rounded-lg border px-3 py-2 text-xs font-semibold ${
                    apiTestResult.ok
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                      : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                  }`}
                >
                  {apiTestResult.text}
                </div>
              )}

              <div className="rounded-lg border border-white/[0.08] bg-[#0B0D12] p-3">
                <div className="text-[11px] text-slate-400 mb-2">نقاط النهاية المتاحة لتطبيق الأندرويد (Android API v1)</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5" dir="ltr">
                  {Object.entries(
                    apiKeyInfo?.endpoints || {
                      bootstrap: '/api/v1/android/bootstrap',
                      topics: '/api/v1/android/topics',
                      channels: '/api/v1/android/channels?topic=bein_sport',
                      bein: '/api/v1/android/bein',
                      streams: '/api/v1/android/channel/{channelId}/streams',
                    }
                  ).map(([name, path]) => (
                    <div
                      key={name}
                      className="flex items-center justify-between gap-2 rounded bg-white/[0.04] px-2.5 py-1.5 font-mono text-[11px]"
                    >
                      <span className="text-slate-400 uppercase">{name}</span>
                      <span className="text-slate-200 truncate">{path}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Best-Player Auto Optimizer Script Card */}
            <div className="rounded-2xl border border-violet-400/20 bg-violet-500/[0.07] p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-500/20 text-violet-300">
                    <Wand2 className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-extrabold text-white">
                      سكريبت ضبط أفضل مشغل لكل قناة تلقائياً
                    </h3>
                    <p className="text-xs text-slate-300 mt-0.5">
                      يفحص جميع سيرفرات كل قناة (DASH/ClearKey ← Shaka، HLS ← HLS.js، إذاعة/مباشر ← HTML5، إطار مضمّن ← Embed) ويعتمد المشغل الأنسب تلقائياً.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={optimizingPlayers}
                  onClick={() => void handleRunBestPlayerOptimizer()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-violet-500 disabled:opacity-60 shrink-0"
                >
                  <Wand2 className={`h-3.5 w-3.5 ${optimizingPlayers ? 'animate-spin' : ''}`} />
                  <span>{optimizingPlayers ? 'جارٍ الفحص والضبط...' : 'تشغيل تحسين المشغلات الآن'}</span>
                </button>
              </div>
              {optimizeSummary && (
                <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
                  <span className="rounded-lg border border-white/10 bg-black/30 px-2.5 py-1 font-bold text-slate-200">
                    تم فحص: <span className="font-mono-num text-white">{optimizeSummary.totalEvaluated}</span> قناة
                  </span>
                  <span className="rounded-lg border border-emerald-400/20 bg-emerald-500/10 px-2.5 py-1 font-bold text-emerald-200">
                    تحديثات جديدة: <span className="font-mono-num">{optimizeSummary.updatedCount}</span>
                  </span>
                  {Object.entries(optimizeSummary.countsByEngine).map(([eng, count]) => (
                    <span
                      key={eng}
                      className="rounded-lg border border-violet-400/25 bg-violet-500/10 px-2.5 py-1 font-mono-num font-bold text-violet-200"
                    >
                      {eng}: {count}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* First-Play Fast-Start Guarantee Script Card */}
            <div className="rounded-2xl border border-emerald-400/25 bg-emerald-500/[0.06] p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-300">
                    <Zap className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-extrabold text-white">
                      تأمين التشغيل الفوري من أول نقرة
                    </h3>
                    <p className="text-xs text-slate-300 mt-0.5">
                      يفحص سيرفرات القنوات بالتوازي بأقل من ثانية، يرتّب الأسرع في الصدارة ويعتمد أنسب مشغل لكل قناة لتعمل فوراً بدون تأخير.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={guaranteeingFastPlay}
                  onClick={() => void handleRunFastPlayGuarantee()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-emerald-500 disabled:opacity-60 shrink-0"
                >
                  <Zap className={`h-3.5 w-3.5 ${guaranteeingFastPlay ? 'animate-pulse' : ''}`} />
                  <span>{guaranteeingFastPlay ? 'جارٍ تأمين القنوات...' : 'تأمين التشغيل الفوري'}</span>
                </button>
              </div>
              {fastPlaySummary && (
                <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
                  <span className="rounded-lg border border-emerald-400/25 bg-emerald-500/10 px-2.5 py-1 font-bold text-emerald-200">
                    جاهز من أول نقرة:{' '}
                    <span className="font-mono-num">
                      {fastPlaySummary.guaranteedCount} / {fastPlaySummary.totalChannels}
                    </span>
                  </span>
                  <span className="rounded-lg border border-white/10 bg-black/30 px-2.5 py-1 font-bold text-slate-200">
                    متوسط الاستجابة:{' '}
                    <span className="font-mono-num text-white">{fastPlaySummary.avgFirstLatencyMs}ms</span>
                  </span>
                  <span className="rounded-lg border border-white/10 bg-black/30 px-2.5 py-1 font-bold text-slate-200">
                    مدة الفحص:{' '}
                    <span className="font-mono-num text-white">{fastPlaySummary.durationMs}ms</span>
                  </span>
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#0F111E] p-5 space-y-4">
              <h3 className="font-display text-sm font-bold text-white">
                إعدادات المصدر والمزامنة التلقائية
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="space-y-1.5 text-xs">
                  <span className="font-bold text-slate-300">الكود المصدري (FG Code)</span>
                  <input
                    type="text"
                    value={config.fgCode}
                    onChange={(e) => setConfig({ ...config, fgCode: e.target.value })}
                    className="w-full rounded-xl border border-white/12 bg-[#080910] px-3.5 py-2.5 font-mono-num text-sm text-white"
                  />
                </label>

                <label className="space-y-1.5 text-xs">
                  <span className="font-bold text-slate-300">
                    فاصل التحديث التلقائي ({config.syncIntervalSeconds} ثانية)
                  </span>
                  <input
                    type="number"
                    min={20}
                    max={600}
                    value={config.syncIntervalSeconds}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        syncIntervalSeconds: Number.parseInt(e.target.value || '20', 10),
                      })
                    }
                    className="w-full rounded-xl border border-white/12 bg-[#080910] px-3.5 py-2.5 font-mono-num text-sm text-white"
                  />
                </label>
              </div>

              <div className="flex flex-wrap gap-5 pt-1 text-xs">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.autoAcceptTerms}
                    onChange={(e) => setConfig({ ...config, autoAcceptTerms: e.target.checked })}
                    className="h-4 w-4 accent-violet-500"
                  />
                  <span className="font-semibold text-slate-200">
                    تخطي قبول الشروط والأحكام تلقائياً
                  </span>
                </label>

                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.useFirecrawlIfAvailable}
                    onChange={(e) =>
                      setConfig({ ...config, useFirecrawlIfAvailable: e.target.checked })
                    }
                    className="h-4 w-4 accent-violet-500"
                  />
                  <span className="font-semibold text-slate-200">
                    استخدام Firecrawl API عند توفر المفتاح ({config.firecrawlConfigured ? 'متصل' : 'محلي فقط'})
                  </span>
                </label>
              </div>

              <div className="pt-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveConfig()}
                  className={`inline-flex items-center gap-2 rounded-xl ${accent.solidBg} ${accent.solidHover} px-5 py-2.5 text-xs font-extrabold text-white`}
                >
                  <Save className="h-4 w-4" />
                  <span>حفظ إعدادات المصدر</span>
                </button>
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#0F111E] p-5 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-white">سجل الزاحف الأخير</span>
                <span className="text-slate-400">
                  الحالة: {crawler?.running ? 'يعمل الآن' : crawler?.phase === 'error' ? 'خطأ' : 'جاهز'}
                </span>
              </div>
              <div className="max-h-52 overflow-y-auto space-y-1.5 text-xs">
                {(crawler?.recentLogs || []).length === 0 ? (
                  <p className="text-slate-500">لا توجد عمليات مسجلة بعد.</p>
                ) : (
                  (crawler?.recentLogs || []).map((entry, idx) => (
                    <div
                      key={`${entry.ts}_${idx}`}
                      className="flex items-center justify-between gap-3 rounded-lg bg-white/[0.03] px-3 py-1.5"
                    >
                      <span className="text-slate-200">{entry.message}</span>
                      <span className="shrink-0 font-mono-num text-[10px] text-slate-500">
                        {new Date(entry.ts).toLocaleTimeString('ar')}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: Branding & Theme */}
        {tab === 'branding' && (
          <div className="rounded-2xl border border-white/10 bg-[#0F111E] p-5 sm:p-6 space-y-5">
            <h2 className="font-display text-xl font-extrabold text-white">الهوية والمظهر العام</h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <label className="space-y-1.5">
                <span className="font-bold text-slate-300">اسم المنصة</span>
                <input
                  type="text"
                  value={config.siteName}
                  onChange={(e) => setConfig({ ...config, siteName: e.target.value })}
                  className="w-full rounded-xl border border-white/12 bg-[#080910] px-3.5 py-2.5 text-sm text-white"
                />
              </label>

              <label className="space-y-1.5">
                <span className="font-bold text-slate-300">الوسم الإنجليزي</span>
                <input
                  type="text"
                  value={config.siteBrandTag}
                  onChange={(e) => setConfig({ ...config, siteBrandTag: e.target.value })}
                  className="w-full rounded-xl border border-white/12 bg-[#080910] px-3.5 py-2.5 text-sm text-white"
                />
              </label>

              <label className="space-y-1.5 sm:col-span-2">
                <span className="font-bold text-slate-300">الوصف المختصر</span>
                <input
                  type="text"
                  value={config.siteSubtitle}
                  onChange={(e) => setConfig({ ...config, siteSubtitle: e.target.value })}
                  className="w-full rounded-xl border border-white/12 bg-[#080910] px-3.5 py-2.5 text-sm text-white"
                />
              </label>

              <label className="space-y-1.5 sm:col-span-2">
                <span className="font-bold text-slate-300">رابط شعار المنصة (الأيقونة)</span>
                <input
                  type="text"
                  dir="ltr"
                  value={config.logoUrl}
                  onChange={(e) => setConfig({ ...config, logoUrl: e.target.value })}
                  className="w-full rounded-xl border border-white/12 bg-[#080910] px-3.5 py-2.5 text-sm text-white text-left font-mono-num"
                />
              </label>

              <label className="space-y-1.5 sm:col-span-2">
                <span className="font-bold text-slate-300">رابط بوستر شاشة الدخول والواجهة الرئيسية</span>
                <input
                  type="text"
                  dir="ltr"
                  value={config.splashPosterUrl}
                  onChange={(e) => setConfig({ ...config, splashPosterUrl: e.target.value })}
                  className="w-full rounded-xl border border-white/12 bg-[#080910] px-3.5 py-2.5 text-sm text-white text-left font-mono-num"
                />
              </label>

              <label className="space-y-1.5">
                <span className="font-bold text-slate-300">عنوان الهيرو الرئيسي</span>
                <input
                  type="text"
                  value={config.heroTitle}
                  onChange={(e) => setConfig({ ...config, heroTitle: e.target.value })}
                  className="w-full rounded-xl border border-white/12 bg-[#080910] px-3.5 py-2.5 text-sm text-white"
                />
              </label>

              <label className="space-y-1.5">
                <span className="font-bold text-slate-300">مدة شاشة الترحيب (مللي ثانية)</span>
                <input
                  type="number"
                  min={800}
                  max={8000}
                  value={config.splashDurationMs}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      splashDurationMs: Number.parseInt(e.target.value || '2600', 10),
                    })
                  }
                  className="w-full rounded-xl border border-white/12 bg-[#080910] px-3.5 py-2.5 font-mono-num text-sm text-white"
                />
              </label>

              <label className="space-y-1.5 sm:col-span-2">
                <span className="font-bold text-slate-300">وصف الهيرو الرئيسي</span>
                <input
                  type="text"
                  value={config.heroSubtitle}
                  onChange={(e) => setConfig({ ...config, heroSubtitle: e.target.value })}
                  className="w-full rounded-xl border border-white/12 bg-[#080910] px-3.5 py-2.5 text-sm text-white"
                />
              </label>
              <label className="space-y-1.5 sm:col-span-2">
                <span className="font-bold text-slate-300">حقوق الموقع (التذييل)</span>
                <input
                  type="text"
                  value={config.copyrightText || '© 2027 ميمي - MEMI · جميع الحقوق محفوظة'}
                  onChange={(e) => setConfig({ ...config, copyrightText: e.target.value })}
                  className="w-full rounded-xl border border-white/12 bg-[#080910] px-3.5 py-2.5 text-sm text-white"
                />
              </label>
            </div>

            {/* 5 Switchable Site Templates */}
            <div className="space-y-2.5">
              <div className="text-xs font-bold text-slate-300">
                قالب مظهر المنصة (5 قوالب احترافية جاهزة)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {(Object.keys(SITE_TEMPLATES) as SiteTemplateId[]).map((tplId) => {
                  const tpl = SITE_TEMPLATES[tplId];
                  const active = (config.siteTemplate || 'android-tv') === tplId;
                  return (
                    <button
                      key={tplId}
                      type="button"
                      onClick={() =>
                        setConfig({
                          ...config,
                          siteTemplate: tplId,
                          accentPreset: tpl.defaultAccent,
                        })
                      }
                      className={`group rounded-2xl border p-3 text-right transition-all ${
                        active
                          ? 'border-white bg-white/10 ring-2 ring-white/40'
                          : 'border-white/10 bg-white/[0.03] hover:border-white/25'
                      }`}
                    >
                      <div
                        className="mb-2.5 h-16 w-full rounded-xl border border-white/15"
                        style={{ background: tpl.previewGradient }}
                      />
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display text-xs font-extrabold text-white">
                          {tpl.name}
                        </span>
                        {active && (
                          <span className="rounded-md bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                            مفعّل
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] text-slate-400 leading-relaxed">
                        {tpl.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-300">اللون الرئيسي للمنصة</div>
              <div className="flex flex-wrap gap-2.5">
                {(Object.keys(ACCENT_PALETTES) as AccentPreset[]).map((preset) => {
                  const p = ACCENT_PALETTES[preset];
                  const active = config.accentPreset === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setConfig({ ...config, accentPreset: preset })}
                      className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold ${
                        active
                          ? 'border-white bg-white/12 text-white'
                          : 'border-white/10 bg-white/[0.03] text-slate-300'
                      }`}
                    >
                      <span
                        className="h-4 w-4 rounded-full"
                        style={{ backgroundColor: p.swatch }}
                      />
                      <span>{p.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap gap-5 text-xs">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.splashEnabled}
                  onChange={(e) => setConfig({ ...config, splashEnabled: e.target.checked })}
                  className="h-4 w-4 accent-violet-500"
                />
                <span className="font-bold text-slate-200">تفعيل شاشة الدخول الترحيبية</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.motionEnabled ?? true}
                  onChange={(e) => setConfig({ ...config, motionEnabled: e.target.checked })}
                  className="h-4 w-4 accent-violet-500"
                />
                <span className="font-bold text-slate-200">
                  تفعيل المؤثرات الحركية التفاعلية (UI Moments)
                </span>
              </label>
            </div>

            <div>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveConfig()}
                className={`inline-flex items-center gap-2 rounded-xl ${accent.solidBg} ${accent.solidHover} px-5 py-2.5 text-xs font-extrabold text-white`}
              >
                <Save className="h-4 w-4" />
                <span>حفظ الهوية والقالب</span>
              </button>
            </div>
          </div>
        )}

        {/* TAB 3: Player Watermark Logo (Upload + Background Removal Studio + Free Drag + Timer/Schedule + 10 Animated Packs) */}
        {tab === 'watermark' && (
          <div className="rounded-2xl border border-white/10 bg-[#0F111E] p-5 sm:p-6 space-y-6">
            <canvas ref={bgCanvasRef} className="hidden" aria-hidden="true" />
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-extrabold text-white">
                  استوديو شعار المشغل الموحد
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  ارفع شعارك، فرّغ خلفيته تلقائياً، تحكم في مكانه ومؤقت ظهوره وتكراره — يُطبّق بنفس التنسيق على جميع المشغلات وملء الشاشة.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={(e) => void handleUploadLogoFile(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={handleLoadCurrentLogoIntoStudio}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/8 px-3.5 py-2.5 text-xs font-bold text-slate-100 hover:bg-white/15"
                >
                  <Eraser className="h-4 w-4 text-violet-300" />
                  <span>تفريغ خلفية الشعار الحالي</span>
                </button>
                <button
                  type="button"
                  disabled={uploadingLogo}
                  onClick={() => fileInputRef.current?.click()}
                  className={`inline-flex items-center gap-2 rounded-xl ${accent.solidBg} ${accent.solidHover} px-4 py-2.5 text-xs font-extrabold text-white disabled:opacity-60`}
                >
                  <Upload className="h-4 w-4" />
                  <span>رفع صورة جديدة</span>
                </button>
              </div>
            </div>

            {/* Background Removal Studio Panel */}
            {bgSourceDataUrl && (
              <div className="rounded-2xl border border-violet-400/35 bg-[#121427] p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Eraser className="h-4 w-4 text-violet-300" />
                    <h3 className="text-sm font-extrabold text-white">أداة تفريغ الخلفية الاحترافية</h3>
                    {bgEnabled && !bgProcessing && (
                      <span className="rounded-md bg-emerald-500/20 px-2 py-0.5 font-mono-num text-[10px] font-bold text-emerald-300">
                        تم تفريغ {bgRemovedPct}%
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setBgSourceDataUrl(null);
                      setBgResultDataUrl(null);
                    }}
                    className="rounded-lg bg-white/8 px-2.5 py-1 text-[11px] font-bold text-slate-300 hover:text-white"
                  >
                    إلغاء
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
                  <div className="space-y-2">
                    <div className="text-[11px] text-slate-300 flex items-center gap-1.5">
                      <Pipette className="h-3.5 w-3.5 text-amber-300" />
                      <span>انقر على أي نقطة في الصورة الأصلية لاختيار لون الخلفية المراد إزالته</span>
                    </div>
                    <div className="relative flex h-44 items-center justify-center overflow-hidden rounded-xl border border-white/12 bg-black/50 p-3">
                      <img
                        src={bgSourceDataUrl}
                        alt="الصورة الأصلية"
                        crossOrigin="anonymous"
                        onPointerDown={handlePickBgColorFromPreview}
                        className="max-h-full max-w-full cursor-crosshair object-contain"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="text-[11px] text-slate-300 flex items-center justify-between">
                      <span>النتيجة المفرّغة (شفافة PNG)</span>
                      <span className="inline-flex items-center gap-1.5 font-mono-num text-[10px]">
                        <span
                          className="inline-block h-3 w-3 rounded border border-white/30"
                          style={{ backgroundColor: bgTargetHex || bgDetectedHex }}
                        />
                        {bgTargetHex || bgDetectedHex}
                      </span>
                    </div>
                    <div className="relative flex h-44 items-center justify-center overflow-hidden rounded-xl border border-violet-400/30 bg-checkerboard p-3">
                      {bgResultDataUrl ? (
                        <img
                          src={bgResultDataUrl}
                          alt="النتيجة بعد تفريغ الخلفية"
                          className="max-h-full max-w-full object-contain drop-shadow-[0_4px_10px_rgba(0,0,0,0.6)]"
                        />
                      ) : (
                        <span className="text-xs text-slate-400">جارٍ المعالجة...</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <label className="space-y-1">
                    <span className="font-bold text-slate-300">
                      حساسية إزالة اللون (Tolerance): {bgTolerance}
                    </span>
                    <input
                      type="range"
                      min={5}
                      max={140}
                      step={1}
                      value={bgTolerance}
                      onChange={(e) => setBgTolerance(Number.parseInt(e.target.value, 10))}
                      className="w-full accent-violet-500"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-bold text-slate-300">
                      تنعيم الحواف (Feather): {bgFeather}
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={50}
                      step={1}
                      value={bgFeather}
                      onChange={(e) => setBgFeather(Number.parseInt(e.target.value, 10))}
                      className="w-full accent-violet-500"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex flex-wrap gap-4">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={bgEnabled}
                        onChange={(e) => setBgEnabled(e.target.checked)}
                        className="h-4 w-4 accent-violet-500"
                      />
                      <span className="font-bold text-slate-200">تفعيل تفريغ الخلفية</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={bgContiguous}
                        onChange={(e) => setBgContiguous(e.target.checked)}
                        className="h-4 w-4 accent-violet-500"
                      />
                      <span className="font-bold text-slate-200">إزالة الأطراف المتصلة فقط (يحمي تفاصيل الشعار الداخلية)</span>
                    </label>
                  </div>
                  <div className="flex items-center gap-2">
                    {bgTargetHex && (
                      <button
                        type="button"
                        onClick={() => setBgTargetHex(null)}
                        className="rounded-xl border border-white/15 bg-white/8 px-3 py-2 text-xs font-bold text-slate-200"
                      >
                        كشف تلقائي
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={uploadingLogo || bgProcessing}
                      onClick={() => void handleCommitStudioLogo()}
                      className={`inline-flex items-center gap-2 rounded-xl ${accent.solidBg} ${accent.solidHover} px-4 py-2 text-xs font-extrabold text-white disabled:opacity-60`}
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>{uploadingLogo ? 'جارٍ الرفع...' : 'اعتماد ورفع الشعار'}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Interactive Live 16:9 Drag-and-Drop, Corner-Resize & Timer Simulation Preview */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-slate-300">
                  معاينة 16:9 تفاعلية (سحب الشعار / النص + تكبير حر من الزاوية أو بعجلة الفأرة)
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="inline-flex rounded-lg border border-white/15 bg-black/30 p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setPreviewDragTarget('logo')}
                      className={`rounded-md px-2.5 py-1 font-bold transition-colors ${
                        previewDragTarget === 'logo'
                          ? `${accent.solidBg} text-white`
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      تحريك الشعار
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewDragTarget('text')}
                      className={`rounded-md px-2.5 py-1 font-bold transition-colors ${
                        previewDragTarget === 'text'
                          ? `${accent.solidBg} text-white`
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      تحريك النص
                    </button>
                  </div>
                  <span className="rounded-md bg-white/8 px-2.5 py-1 text-[10px] font-bold text-slate-300">
                    {simPhaseLabel}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSimRunning((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold ${
                      simRunning
                        ? 'border-amber-400/50 bg-amber-500/20 text-amber-200'
                        : 'border-white/15 bg-white/8 text-slate-200 hover:bg-white/15'
                    }`}
                  >
                    <Play className="h-3 w-3" />
                    <span>{simRunning ? 'إيقاف المحاكاة' : 'تجربة المؤقت'}</span>
                  </button>
                </div>
              </div>
              <div
                ref={previewBoxRef}
                onPointerDown={handlePreviewPointerDown}
                onPointerMove={handlePreviewPointerMove}
                onPointerUp={handlePreviewPointerUp}
                onPointerCancel={handlePreviewPointerUp}
                onWheel={(e) => {
                  e.preventDefault();
                  handlePreviewWheelZoom(e.deltaY);
                }}
                className="relative aspect-video w-full max-w-2xl cursor-crosshair select-none touch-none overflow-hidden rounded-2xl border border-white/15 bg-gradient-to-br from-[#171929] via-[#0C0E18] to-[#05060B]"
              >
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 text-center text-xs text-slate-500">
                  <Move className="h-5 w-5 opacity-60" />
                  <span>
                    {previewDragTarget === 'text'
                      ? 'اسحب داخل الإطار لتحديد موضع النص الحر'
                      : 'اسحب لتحريك الشعار · اسحب المقبض الدائري بزاوية الشعار للتكبير والتصغير'}
                  </span>
                  <span className="font-mono-num text-[11px] text-slate-400">
                    {previewDragTarget === 'text'
                      ? `Text X: ${config.overlayTextX ?? 50}% · Y: ${config.overlayTextY ?? 86}%`
                      : `X: ${config.watermarkX ?? 93}% · Y: ${config.watermarkY ?? 8}% · Scale: ${(config.watermarkScale ?? 1).toFixed(2)}x`}
                  </span>
                </div>
                {config.watermarkEnabled && (() => {
                  const isCustomPos = config.watermarkPosition === 'custom';
                  const wmScale = Math.max(0.35, Math.min(3.2, config.watermarkScale ?? 1));
                  const useGlass = config.watermarkGlassBox ?? true;
                  const wmTrans = config.watermarkTransition || 'fade';
                  const baseTr = isCustomPos ? 'translate(-50%, -50%) ' : '';
                  return (
                    <div
                      style={{
                        opacity: simVisible ? config.watermarkOpacity : 0,
                        transform: `${baseTr}scale(${wmScale})`,
                        transformOrigin: previewWmTransformOrigin(config.watermarkPosition),
                        ...(isCustomPos
                          ? {
                              left: `${Math.max(4, Math.min(96, config.watermarkX ?? 93))}%`,
                              top: `${Math.max(4, Math.min(96, config.watermarkY ?? 8))}%`,
                            }
                          : undefined),
                      }}
                      className={`absolute wm-transition-base wm-transition-${wmTrans} ${
                        simVisible ? 'wm-shown' : 'wm-hidden'
                      } ${previewPosClass(config.watermarkPosition)}`}
                    >
                      <div
                        className={`relative flex items-center gap-1.5 p-1.5 wm-anim-${
                          config.watermarkAnimation || 'shine'
                        } ${
                          useGlass
                            ? 'rounded-xl bg-black/45 border border-white/15 backdrop-blur-sm shadow-lg shadow-black/50'
                            : 'rounded-xl bg-transparent drop-shadow-[0_4px_12px_rgba(0,0,0,0.85)]'
                        }`}
                      >
                        <img
                          src={config.watermarkUrl || config.logoUrl}
                          alt={config.siteName}
                          className={`${previewSizeClass(config.watermarkSize)} ${useGlass ? 'rounded-lg' : ''} object-contain pointer-events-none`}
                        />
                        {(config.watermarkShowLabel ?? true) && (
                          <span dir="ltr" className="font-display text-xs font-extrabold text-white pl-1 whitespace-nowrap pointer-events-none">
                            {config.siteBrandTag}
                          </span>
                        )}
                        <button
                          type="button"
                          data-wm-resize="true"
                          onPointerDown={handleLogoResizePointerDown}
                          title="اسحب لتكبير أو تصغير الشعار بحرية"
                          aria-label="تغيير حجم الشعار"
                          className="absolute -bottom-1.5 -left-1.5 h-4 w-4 rounded-full border-2 border-white bg-violet-500 shadow-md cursor-nesw-resize hover:scale-125 transition-transform"
                        />
                      </div>
                    </div>
                  );
                })()}

                {/* Live Broadcast Overlay Text Preview */}
                {config.overlayTextEnabled && (simTextContent || config.overlayText) && (() => {
                  const textPos = config.overlayTextPosition || 'bottom-bar';
                  const textStyle = config.overlayTextStyle || 'badge';
                  const textAnim = config.overlayTextAnimation || 'marquee';
                  const textTrans = config.overlayTextTransition || 'slide';
                  const textDir = config.overlayTextDirection === 'ltr' ? 'ltr' : 'rtl';
                  const fontSize = Math.max(10, Math.min(34, Math.round((config.overlayTextSize ?? 15) * 0.85)));
                  const speedSec = Math.max(6, Math.min(60, config.overlayTextSpeedSec ?? 18));
                  const isMarquee = textAnim === 'marquee' || textAnim === 'marquee-ltr';
                  const isCustomPos = textPos === 'custom';
                  const displayText = simTextContent || config.overlayText || '';
                  return (
                    <div
                      dir={textDir}
                      style={{
                        opacity: simTextVisible ? (config.overlayTextOpacity ?? 0.96) : 0,
                        ...(isCustomPos
                          ? {
                              left: `${Math.max(4, Math.min(96, config.overlayTextX ?? 50))}%`,
                              top: `${Math.max(4, Math.min(96, config.overlayTextY ?? 86))}%`,
                              transform: 'translate(-50%, -50%)',
                            }
                          : undefined),
                      }}
                      className={`pointer-events-none absolute z-30 wm-transition-base wm-transition-${textTrans} ${
                        simTextVisible ? 'wm-shown' : 'wm-hidden'
                      } ${previewTextPosClass(textPos)}`}
                    >
                      <div
                        style={{
                          backgroundColor:
                            textStyle === 'floating'
                              ? 'transparent'
                              : hexToRgbaPreview(config.overlayTextBgColor, config.overlayTextBgOpacity ?? 0.72),
                          color: config.overlayTextColor || '#ffffff',
                          fontSize: `${fontSize}px`,
                          fontWeight: config.overlayTextBold ?? true ? 800 : 500,
                          ['--marquee-speed' as string]: `${speedSec}s`,
                        }}
                        className={`px-3 py-1.5 backdrop-blur-sm ${
                          textStyle === 'ticker'
                            ? 'w-full rounded-md border-y border-white/15 overflow-hidden'
                            : textStyle === 'lower-third'
                              ? `rounded-lg ${textDir === 'rtl' ? 'border-r-4' : 'border-l-4'} ${accent.border}`
                              : textStyle === 'banner'
                                ? 'w-full rounded-lg border border-white/15 text-center'
                                : textStyle === 'floating'
                                  ? 'drop-shadow-[0_3px_8px_rgba(0,0,0,0.9)]'
                                  : 'rounded-lg border border-white/15 overflow-hidden'
                        }`}
                      >
                        <div className={`txt-anim-${textAnim} ${isMarquee ? 'inline-block whitespace-nowrap' : ''}`}>
                          {displayText}
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* Position, Size, Scale & Opacity */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <label className="space-y-1.5 sm:col-span-2">
                <span className="font-bold text-slate-300">رابط صورة الشعار (يتحدث تلقائياً عند الرفع)</span>
                <input
                  type="text"
                  dir="ltr"
                  value={config.watermarkUrl}
                  onChange={(e) => setConfig({ ...config, watermarkUrl: e.target.value })}
                  className="w-full rounded-xl border border-white/12 bg-[#080910] px-3.5 py-2.5 text-sm text-white text-left font-mono-num"
                />
              </label>

              <label className="space-y-1.5">
                <span className="font-bold text-slate-300">مكان الشعار</span>
                <select
                  value={config.watermarkPosition}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      watermarkPosition: e.target.value as WatermarkPosition,
                    })
                  }
                  className="w-full rounded-xl border border-white/12 bg-[#080910] px-3.5 py-2.5 text-sm text-white"
                >
                  {POSITION_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1.5">
                <span className="font-bold text-slate-300">حجم الشعار الأساسي</span>
                <select
                  value={config.watermarkSize}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      watermarkSize: e.target.value as WatermarkSize,
                    })
                  }
                  className="w-full rounded-xl border border-white/12 bg-[#080910] px-3.5 py-2.5 text-sm text-white"
                >
                  {SIZE_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-300">
                    التكبير الحر للشعار (Scale): {(config.watermarkScale ?? 1).toFixed(2)}x
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setConfig((prev) =>
                          prev
                            ? {
                                ...prev,
                                watermarkScale: Math.max(
                                  0.35,
                                  Number(((prev.watermarkScale ?? 1) - 0.1).toFixed(2))
                                ),
                              }
                            : prev
                        )
                      }
                      className="rounded-md bg-white/10 px-2 py-0.5 font-mono-num text-[11px] font-bold text-white hover:bg-white/20"
                    >
                      −
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfig((prev) => (prev ? { ...prev, watermarkScale: 1 } : prev))}
                      className="rounded-md bg-white/10 px-2 py-0.5 font-mono-num text-[10px] font-bold text-slate-200 hover:bg-white/20"
                    >
                      1.0x
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setConfig((prev) =>
                          prev
                            ? {
                                ...prev,
                                watermarkScale: Math.min(
                                  3.2,
                                  Number(((prev.watermarkScale ?? 1) + 0.1).toFixed(2))
                                ),
                              }
                            : prev
                        )
                      }
                      className="rounded-md bg-white/10 px-2 py-0.5 font-mono-num text-[11px] font-bold text-white hover:bg-white/20"
                    >
                      +
                    </button>
                  </div>
                </div>
                <input
                  type="range"
                  min={0.35}
                  max={3.2}
                  step={0.05}
                  value={config.watermarkScale ?? 1}
                  onChange={(e) =>
                    setConfig({ ...config, watermarkScale: Number.parseFloat(e.target.value) })
                  }
                  className="w-full accent-violet-500"
                />
              </div>

              <label className="space-y-1.5">
                <span className="font-bold text-slate-300">
                  درجة الشفافية: {Math.round(config.watermarkOpacity * 100)}%
                </span>
                <input
                  type="range"
                  min={0.15}
                  max={1}
                  step={0.05}
                  value={config.watermarkOpacity}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      watermarkOpacity: Number.parseFloat(e.target.value),
                    })
                  }
                  className="w-full accent-violet-500"
                />
              </label>

              <label className="space-y-1.5">
                <span className="font-bold text-slate-300">
                  الإحداثي الأفقي (X): {config.watermarkX ?? 93}%
                </span>
                <input
                  type="range"
                  min={4}
                  max={96}
                  step={0.5}
                  value={config.watermarkX ?? 93}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      watermarkPosition: 'custom',
                      watermarkX: Number.parseFloat(e.target.value),
                    })
                  }
                  className="w-full accent-violet-500"
                />
              </label>

              <label className="space-y-1.5">
                <span className="font-bold text-slate-300">
                  الإحداثي العمودي (Y): {config.watermarkY ?? 8}%
                </span>
                <input
                  type="range"
                  min={4}
                  max={96}
                  step={0.5}
                  value={config.watermarkY ?? 8}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      watermarkPosition: 'custom',
                      watermarkY: Number.parseFloat(e.target.value),
                    })
                  }
                  className="w-full accent-violet-500"
                />
              </label>
            </div>

            {/* Watermark Timer & Repeat Schedule */}
            <div className="rounded-2xl border border-white/10 bg-[#0A0C16] p-4 sm:p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Timer className="h-4 w-4 text-emerald-400" />
                <h3 className="text-sm font-extrabold text-white">مؤقت وجدولة ظهور الشعار</h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {DISPLAY_MODE_OPTIONS.map((opt) => {
                  const active = (config.watermarkDisplayMode || 'always') === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        setConfig({ ...config, watermarkDisplayMode: opt.id })
                      }
                      className={`rounded-xl border p-3 text-right transition-all ${
                        active
                          ? `${accent.border} ${accent.softBg} text-white`
                          : 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-white/25'
                      }`}
                    >
                      <div className="text-xs font-bold">{opt.label}</div>
                      <div className="text-[10px] text-slate-400 mt-0.5">{opt.desc}</div>
                    </button>
                  );
                })}
              </div>

              {(config.watermarkDisplayMode || 'always') !== 'always' && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-1">
                  <label className="space-y-1.5">
                    <span className="font-bold text-slate-300">تأخير البداية (ثانية)</span>
                    <input
                      type="number"
                      min={0}
                      max={300}
                      value={config.watermarkInitialDelaySec ?? 0}
                      onChange={(e) =>
                        setConfig({
                          ...config,
                          watermarkInitialDelaySec: Number.parseInt(e.target.value || '0', 10),
                        })
                      }
                      className="w-full rounded-xl border border-white/12 bg-[#080910] px-3 py-2 font-mono-num text-sm text-white"
                    />
                  </label>

                  <label className="space-y-1.5">
                    <span className="font-bold text-slate-300">مدة الظهور (ثانية)</span>
                    <input
                      type="number"
                      min={1}
                      max={300}
                      value={config.watermarkVisibleSec ?? 12}
                      onChange={(e) =>
                        setConfig({
                          ...config,
                          watermarkVisibleSec: Number.parseInt(e.target.value || '12', 10),
                        })
                      }
                      className="w-full rounded-xl border border-white/12 bg-[#080910] px-3 py-2 font-mono-num text-sm text-white"
                    />
                  </label>

                  <label className="space-y-1.5">
                    <span className="font-bold text-slate-300">مدة الاختفاء (ثانية)</span>
                    <input
                      type="number"
                      min={0}
                      max={600}
                      value={config.watermarkHiddenSec ?? 18}
                      onChange={(e) =>
                        setConfig({
                          ...config,
                          watermarkHiddenSec: Number.parseInt(e.target.value || '18', 10),
                        })
                      }
                      className="w-full rounded-xl border border-white/12 bg-[#080910] px-3 py-2 font-mono-num text-sm text-white"
                    />
                  </label>

                  <label className="space-y-1.5">
                    <span className="font-bold text-slate-300">عدد المرات (0 = دائم)</span>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      value={config.watermarkRepeatCount ?? 0}
                      onChange={(e) =>
                        setConfig({
                          ...config,
                          watermarkRepeatCount: Number.parseInt(e.target.value || '0', 10),
                        })
                      }
                      className="w-full rounded-xl border border-white/12 bg-[#080910] px-3 py-2 font-mono-num text-sm text-white"
                    />
                  </label>
                </div>
              )}

              <label className="block space-y-1.5 text-xs max-w-xs">
                <span className="font-bold text-slate-300">تأثير الدخول والخروج</span>
                <select
                  value={config.watermarkTransition || 'fade'}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      watermarkTransition: e.target.value as WatermarkTransition,
                    })
                  }
                  className="w-full rounded-xl border border-white/12 bg-[#080910] px-3.5 py-2.5 text-sm text-white"
                >
                  {TRANSITION_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {/* 10 Animated Watermark Packs */}
            <div className="space-y-2.5">
              <div className="text-xs font-bold text-slate-300">
                حزم الحركة والمؤثرات البصرية (10 حزم متحركة احترافية)
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                {ANIMATION_PACKS.map((pack) => {
                  const active = (config.watermarkAnimation || 'shine') === pack.id;
                  return (
                    <button
                      key={pack.id}
                      type="button"
                      onClick={() => setConfig({ ...config, watermarkAnimation: pack.id })}
                      className={`rounded-xl border px-3 py-2.5 text-right transition-all ${
                        active
                          ? `${accent.border} ${accent.softBg} text-white`
                          : 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-white/25'
                      }`}
                    >
                      <div className="text-xs font-bold">{pack.label}</div>
                      <div className="text-[10px] text-slate-400 mt-0.5">{pack.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap gap-5 text-xs">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.watermarkEnabled}
                  onChange={(e) => setConfig({ ...config, watermarkEnabled: e.target.checked })}
                  className="h-4 w-4 accent-violet-500"
                />
                <span className="font-bold text-slate-200">إظهار الشعار على جميع المشغلات وملء الشاشة</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.watermarkGlassBox ?? true}
                  onChange={(e) => setConfig({ ...config, watermarkGlassBox: e.target.checked })}
                  className="h-4 w-4 accent-violet-500"
                />
                <span className="font-bold text-slate-200">إظهار إطار زجاجي خلف الشعار (أغلقه للشعارات المفرّغة الشفافة)</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.watermarkShowLabel ?? true}
                  onChange={(e) =>
                    setConfig({ ...config, watermarkShowLabel: e.target.checked })
                  }
                  className="h-4 w-4 accent-violet-500"
                />
                <span className="font-bold text-slate-200">إظهار اسم المنصة بجانب الشعار</span>
              </label>
            </div>

            {/* Broadcast Player Text Overlay & Multi-Cue Timings Studio */}
            <div className="rounded-2xl border border-white/10 bg-[#0A0C16] p-4 sm:p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Type className={`h-4 w-4 ${accent.text}`} />
                  <div>
                    <h3 className="text-sm font-extrabold text-white">
                      النص الاحترافي داخل المشغل والرسائل المجدولة المتعددة
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      يظهر فوق جميع المشغلات وفي وضع ملء الشاشة بمؤثرات احترافية ومدد ظهور متعددة.
                    </p>
                  </div>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(config.overlayTextEnabled)}
                    onChange={(e) => setConfig({ ...config, overlayTextEnabled: e.target.checked })}
                    className="h-4 w-4 accent-violet-500"
                  />
                  <span>تفعيل النص داخل المشغل</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <label className="space-y-1.5 sm:col-span-2">
                  <span className="font-bold text-slate-300">النص الرئيسي (يظهر تلقائياً عند عدم وجود رسائل مجدولة)</span>
                  <input
                    type="text"
                    maxLength={300}
                    placeholder="مثال: أهلاً بكم في منصة ميمي · بث مباشر بأعلى دقة 4K"
                    value={config.overlayText || ''}
                    onChange={(e) => setConfig({ ...config, overlayText: e.target.value })}
                    className="w-full rounded-xl border border-white/12 bg-[#080910] px-3.5 py-2.5 text-sm text-white"
                  />
                </label>

                <label className="space-y-1.5">
                  <span className="font-bold text-slate-300">نمط العرض</span>
                  <select
                    value={config.overlayTextStyle || 'badge'}
                    onChange={(e) =>
                      setConfig({ ...config, overlayTextStyle: e.target.value as OverlayTextStyle })
                    }
                    className="w-full rounded-xl border border-white/12 bg-[#080910] px-3.5 py-2.5 text-sm text-white"
                  >
                    {OVERLAY_STYLE_OPTIONS.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1.5">
                  <span className="font-bold text-slate-300">مؤثر الحركة للنص</span>
                  <select
                    value={config.overlayTextAnimation || 'marquee'}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        overlayTextAnimation: e.target.value as OverlayTextAnimation,
                      })
                    }
                    className="w-full rounded-xl border border-white/12 bg-[#080910] px-3.5 py-2.5 text-sm text-white"
                  >
                    {OVERLAY_ANIM_OPTIONS.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1.5">
                  <span className="font-bold text-slate-300">موضع النص</span>
                  <select
                    value={config.overlayTextPosition || 'bottom-bar'}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        overlayTextPosition: e.target.value as OverlayTextPosition,
                      })
                    }
                    className="w-full rounded-xl border border-white/12 bg-[#080910] px-3.5 py-2.5 text-sm text-white"
                  >
                    {OVERLAY_POS_OPTIONS.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1.5">
                  <span className="font-bold text-slate-300">تأثير الدخول والخروج</span>
                  <select
                    value={config.overlayTextTransition || 'slide'}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        overlayTextTransition: e.target.value as WatermarkTransition,
                      })
                    }
                    className="w-full rounded-xl border border-white/12 bg-[#080910] px-3.5 py-2.5 text-sm text-white"
                  >
                    {TRANSITION_OPTIONS.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1.5">
                  <span className="font-bold text-slate-300">
                    حجم الخط: {config.overlayTextSize ?? 15}px
                  </span>
                  <input
                    type="range"
                    min={10}
                    max={44}
                    step={1}
                    value={config.overlayTextSize ?? 15}
                    onChange={(e) =>
                      setConfig({ ...config, overlayTextSize: Number.parseInt(e.target.value, 10) })
                    }
                    className="w-full accent-violet-500"
                  />
                </label>

                <label className="space-y-1.5">
                  <span className="font-bold text-slate-300">
                    سرعة الشريط المتحرك: {config.overlayTextSpeedSec ?? 18} ثانية
                  </span>
                  <input
                    type="range"
                    min={6}
                    max={60}
                    step={1}
                    value={config.overlayTextSpeedSec ?? 18}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        overlayTextSpeedSec: Number.parseInt(e.target.value, 10),
                      })
                    }
                    className="w-full accent-violet-500"
                  />
                </label>

                <div className="flex items-center gap-4">
                  <label className="space-y-1 flex-1">
                    <span className="font-bold text-slate-300 block">لون النص</span>
                    <input
                      type="color"
                      value={config.overlayTextColor || '#ffffff'}
                      onChange={(e) => setConfig({ ...config, overlayTextColor: e.target.value })}
                      className="h-9 w-full cursor-pointer rounded-lg border border-white/15 bg-transparent"
                    />
                  </label>
                  <label className="space-y-1 flex-1">
                    <span className="font-bold text-slate-300 block">لون الخلفية</span>
                    <input
                      type="color"
                      value={config.overlayTextBgColor || '#0b0e18'}
                      onChange={(e) => setConfig({ ...config, overlayTextBgColor: e.target.value })}
                      className="h-9 w-full cursor-pointer rounded-lg border border-white/15 bg-transparent"
                    />
                  </label>
                </div>

                <div className="space-y-2">
                  <label className="block space-y-1">
                    <span className="font-bold text-slate-300">
                      شفافية الخلفية: {Math.round((config.overlayTextBgOpacity ?? 0.72) * 100)}%
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={config.overlayTextBgOpacity ?? 0.72}
                      onChange={(e) =>
                        setConfig({
                          ...config,
                          overlayTextBgOpacity: Number.parseFloat(e.target.value),
                        })
                      }
                      className="w-full accent-violet-500"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="font-bold text-slate-300">
                      شفافية النص: {Math.round((config.overlayTextOpacity ?? 0.96) * 100)}%
                    </span>
                    <input
                      type="range"
                      min={0.15}
                      max={1}
                      step={0.01}
                      value={config.overlayTextOpacity ?? 0.96}
                      onChange={(e) =>
                        setConfig({
                          ...config,
                          overlayTextOpacity: Number.parseFloat(e.target.value),
                        })
                      }
                      className="w-full accent-violet-500"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.overlayTextBold ?? true}
                      onChange={(e) => setConfig({ ...config, overlayTextBold: e.target.checked })}
                      className="h-4 w-4 accent-violet-500"
                    />
                    <span className="font-bold text-slate-200">خط عريض (Bold)</span>
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <span className="font-bold text-slate-300">الاتجاه:</span>
                    <select
                      value={config.overlayTextDirection || 'rtl'}
                      onChange={(e) =>
                        setConfig({
                          ...config,
                          overlayTextDirection: e.target.value === 'ltr' ? 'ltr' : 'rtl',
                        })
                      }
                      className="rounded-lg border border-white/12 bg-[#080910] px-2.5 py-1.5 text-xs text-white"
                    >
                      <option value="rtl">عربي (RTL)</option>
                      <option value="ltr">إنجليزي (LTR)</option>
                    </select>
                  </label>
                </div>
              </div>

              {/* Primary Text Timing Controls */}
              <div className="border-t border-white/8 pt-4 space-y-3 text-xs">
                <div className="font-bold text-slate-200">توقيت ظهور النص الرئيسي</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {DISPLAY_MODE_OPTIONS.map((opt) => {
                    const active = (config.overlayTextDisplayMode || 'always') === opt.id;
                    return (
                      <button
                        key={`txt_${opt.id}`}
                        type="button"
                        onClick={() => setConfig({ ...config, overlayTextDisplayMode: opt.id })}
                        className={`rounded-xl border p-2.5 text-right transition-all ${
                          active
                            ? `${accent.border} ${accent.softBg} text-white`
                            : 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-white/25'
                        }`}
                      >
                        <div className="text-xs font-bold">{opt.label}</div>
                      </button>
                    );
                  })}
                </div>
                {(config.overlayTextDisplayMode || 'always') !== 'always' && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <label className="space-y-1">
                      <span className="font-bold text-slate-300">تأخير البداية (ث)</span>
                      <input
                        type="number"
                        min={0}
                        max={300}
                        value={config.overlayTextInitialDelaySec ?? 0}
                        onChange={(e) =>
                          setConfig({
                            ...config,
                            overlayTextInitialDelaySec: Number.parseInt(e.target.value || '0', 10),
                          })
                        }
                        className="w-full rounded-xl border border-white/12 bg-[#080910] px-3 py-2 font-mono-num text-sm text-white"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="font-bold text-slate-300">مدة الظهور (ث)</span>
                      <input
                        type="number"
                        min={1}
                        max={300}
                        value={config.overlayTextVisibleSec ?? 12}
                        onChange={(e) =>
                          setConfig({
                            ...config,
                            overlayTextVisibleSec: Number.parseInt(e.target.value || '12', 10),
                          })
                        }
                        className="w-full rounded-xl border border-white/12 bg-[#080910] px-3 py-2 font-mono-num text-sm text-white"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="font-bold text-slate-300">مدة الاختفاء (ث)</span>
                      <input
                        type="number"
                        min={0}
                        max={600}
                        value={config.overlayTextHiddenSec ?? 18}
                        onChange={(e) =>
                          setConfig({
                            ...config,
                            overlayTextHiddenSec: Number.parseInt(e.target.value || '18', 10),
                          })
                        }
                        className="w-full rounded-xl border border-white/12 bg-[#080910] px-3 py-2 font-mono-num text-sm text-white"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="font-bold text-slate-300">عدد المرات (0=دائم)</span>
                      <input
                        type="number"
                        min={0}
                        max={50}
                        value={config.overlayTextRepeatCount ?? 0}
                        onChange={(e) =>
                          setConfig({
                            ...config,
                            overlayTextRepeatCount: Number.parseInt(e.target.value || '0', 10),
                          })
                        }
                        className="w-full rounded-xl border border-white/12 bg-[#080910] px-3 py-2 font-mono-num text-sm text-white"
                      />
                    </label>
                  </div>
                )}
              </div>

              {/* Multi-Cue Timed Messages Editor */}
              <div className="border-t border-white/8 pt-4 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-white">
                      جدولة رسائل نصية متعددة ({(config.overlayTextCues || []).length}/8)
                    </div>
                    <p className="text-[11px] text-slate-400">
                      أضف عدة نصوص بتوقيتات ومدة ظهور وتكرار مختلفة تتناوب تلقائياً داخل المشغل.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={addOverlayCue}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/8 px-3 py-2 text-xs font-bold text-white hover:bg-white/15"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>إضافة رسالة مجدولة</span>
                  </button>
                </div>

                {(config.overlayTextCues || []).length > 0 && (
                  <div className="space-y-2.5">
                    {(config.overlayTextCues || []).map((cue, idx) => (
                      <div
                        key={cue.id}
                        className="rounded-xl border border-white/10 bg-[#080A12] p-3 space-y-2.5"
                      >
                        <div className="flex items-center gap-2">
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white/10 font-mono-num text-[11px] font-bold text-white">
                            {idx + 1}
                          </span>
                          <input
                            type="text"
                            maxLength={220}
                            value={cue.text}
                            onChange={(e) => updateOverlayCue(cue.id, { text: e.target.value })}
                            placeholder="نص الرسالة المجدولة..."
                            className="flex-1 rounded-lg border border-white/12 bg-[#0F111E] px-3 py-1.5 text-xs text-white"
                          />
                          <button
                            type="button"
                            onClick={() => removeOverlayCue(cue.id)}
                            aria-label="حذف الرسالة"
                            className="rounded-lg bg-rose-500/15 p-1.5 text-rose-300 hover:bg-rose-500/25"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                          <label className="space-y-1">
                            <span className="text-slate-400">يبدأ بعد (ث)</span>
                            <input
                              type="number"
                              min={0}
                              max={3600}
                              value={cue.startDelaySec}
                              onChange={(e) =>
                                updateOverlayCue(cue.id, {
                                  startDelaySec: Number.parseInt(e.target.value || '0', 10),
                                })
                              }
                              className="w-full rounded-lg border border-white/12 bg-[#0F111E] px-2.5 py-1.5 font-mono-num text-white"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-slate-400">مدة الظهور (ث)</span>
                            <input
                              type="number"
                              min={1}
                              max={600}
                              value={cue.durationSec}
                              onChange={(e) =>
                                updateOverlayCue(cue.id, {
                                  durationSec: Number.parseInt(e.target.value || '10', 10),
                                })
                              }
                              className="w-full rounded-lg border border-white/12 bg-[#0F111E] px-2.5 py-1.5 font-mono-num text-white"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-slate-400">فاصل الاختفاء (ث)</span>
                            <input
                              type="number"
                              min={0}
                              max={1800}
                              value={cue.gapSec}
                              onChange={(e) =>
                                updateOverlayCue(cue.id, {
                                  gapSec: Number.parseInt(e.target.value || '15', 10),
                                })
                              }
                              className="w-full rounded-lg border border-white/12 bg-[#0F111E] px-2.5 py-1.5 font-mono-num text-white"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-slate-400">التكرار (0=دائم)</span>
                            <input
                              type="number"
                              min={0}
                              max={50}
                              value={cue.repeatCount}
                              onChange={(e) =>
                                updateOverlayCue(cue.id, {
                                  repeatCount: Number.parseInt(e.target.value || '0', 10),
                                })
                              }
                              className="w-full rounded-lg border border-white/12 bg-[#0F111E] px-2.5 py-1.5 font-mono-num text-white"
                            />
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveConfig()}
                className={`inline-flex items-center gap-2 rounded-xl ${accent.solidBg} ${accent.solidHover} px-5 py-2.5 text-xs font-extrabold text-white`}
              >
                <Save className="h-4 w-4" />
                <span>حفظ إعدادات الشعار والنص والمؤقت</span>
              </button>
            </div>
          </div>
        )}

        {/* TAB 4: Player & Smart Adaptive ABR */}
        {tab === 'player' && (
          <div className="rounded-2xl border border-white/10 bg-[#0F111E] p-5 sm:p-6 space-y-5">
            <div>
              <h2 className="font-display text-xl font-extrabold text-white">
                إعدادات المشغل والجودة الذكية (Smart ABR)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                عند ضعف سرعة الإنترنت يخفض المشغل الدقة تلقائياً لتجنب التقطّع ثم يعيد رفعها فور تحسن الاتصال.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <label className="space-y-1.5">
                <span className="font-bold text-slate-300">المشغل الافتراضي</span>
                <select
                  value={config.defaultEngine}
                  onChange={(e) =>
                    setConfig({ ...config, defaultEngine: e.target.value as PlayerEngineId })
                  }
                  className="w-full rounded-xl border border-white/12 bg-[#080910] px-3.5 py-2.5 text-sm text-white"
                >
                  {ENGINE_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1.5">
                <span className="font-bold text-slate-300">الحد الأقصى للجودة</span>
                <select
                  value={config.maxQualityCap}
                  onChange={(e) =>
                    setConfig({ ...config, maxQualityCap: e.target.value as QualityCapOption })
                  }
                  className="w-full rounded-xl border border-white/12 bg-[#080910] px-3.5 py-2.5 text-sm text-white"
                >
                  {QUALITY_CAP_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex flex-col gap-3 text-xs">
              <label className="inline-flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.lockPlayingStream ?? true}
                  onChange={(e) => setConfig({ ...config, lockPlayingStream: e.target.checked })}
                  className="h-4 w-4 accent-violet-500"
                />
                <span className="font-bold text-emerald-300">
                  تثبيت البث وعدم التحديث أو تغيير السيرفر تلقائياً أثناء المشاهدة (موصى به)
                </span>
              </label>

              <label className="inline-flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.autoPlayOnSelect ?? true}
                  onChange={(e) => setConfig({ ...config, autoPlayOnSelect: e.target.checked })}
                  className="h-4 w-4 accent-violet-500"
                />
                <span className="font-bold text-slate-200">
                  التشغيل المباشر فور اختيار أي قناة بدون خطوات إضافية
                </span>
              </label>

              <label className="inline-flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.smartAbrEnabled}
                  onChange={(e) => setConfig({ ...config, smartAbrEnabled: e.target.checked })}
                  className="h-4 w-4 accent-violet-500"
                />
                <span className="font-bold text-slate-200">
                  تفعيل تغيير الجودة التلقائي حسب سرعة الإنترنت (Smart Adaptive ABR)
                </span>
              </label>

              <label className="inline-flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.autoFailoverEnabled}
                  onChange={(e) => setConfig({ ...config, autoFailoverEnabled: e.target.checked })}
                  className="h-4 w-4 accent-violet-500"
                />
                <span className="font-bold text-slate-200">
                  التبديل الصامت التلقائي للسيرفر التالي فقط عند انقطاع البث الفعلي
                </span>
              </label>

              <label className="inline-flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.watchdogEnabled ?? true}
                  onChange={(e) => setConfig({ ...config, watchdogEnabled: e.target.checked })}
                  className="h-4 w-4 accent-violet-500"
                />
                <span className="font-bold text-slate-200">
                  تفعيل الحارس الصامت لمنع تجمّد البث أثناء المشاهدة (انتقال تلقائي للأسرع)
                </span>
              </label>

              <label className="inline-flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.fastScanEnabled ?? true}
                  onChange={(e) => setConfig({ ...config, fastScanEnabled: e.target.checked })}
                  className="h-4 w-4 accent-violet-500"
                />
                <span className="font-bold text-slate-200">
                  تفعيل الفحص المتوازي السريع وترتيب السيرفرات حسب أقل تأخير
                </span>
              </label>

              <label className="inline-flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.prefetchOnHoverEnabled ?? true}
                  onChange={(e) => setConfig({ ...config, prefetchOnHoverEnabled: e.target.checked })}
                  className="h-4 w-4 accent-violet-500"
                />
                <span className="font-bold text-slate-200">
                  تجهيز وتحميل مسبق صامت للقناة عند تمرير المؤشر أو التركيز لفتح فوري
                </span>
              </label>

              <label className="inline-flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.defaultMuted}
                  onChange={(e) => setConfig({ ...config, defaultMuted: e.target.checked })}
                  className="h-4 w-4 accent-violet-500"
                />
                <span className="font-bold text-slate-200">بدء التشغيل مكتوماً افتراضياً</span>
              </label>
            </div>

            {/* Full Player Controls Suite (Everywhere & Fullscreen) */}
            <div className="border-t border-white/10 pt-5 space-y-4">
              <div>
                <h3 className="text-sm font-extrabold text-white">
                  التحكم الكامل في عناصر المشغل في جميع المنصات وملء الشاشة
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  تحكم في الأشرطة والأزرار الظاهرة على الهاتف والكمبيوتر والتلفزيون ووضع ملء الشاشة.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <label className="space-y-1.5">
                  <span className="font-bold text-slate-300">أبعاد عرض الفيديو الافتراضية</span>
                  <select
                    value={config.defaultVideoFit || 'contain'}
                    onChange={(e) =>
                      setConfig({ ...config, defaultVideoFit: e.target.value as VideoFitMode })
                    }
                    className="w-full rounded-xl border border-white/12 bg-[#080910] px-3.5 py-2.5 text-sm text-white"
                  >
                    {VIDEO_FIT_OPTIONS.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1.5">
                  <span className="font-bold text-slate-300">
                    إخفاء أزرار التحكم تلقائياً: {(config.autoHideControlsSec ?? 5) === 0 ? 'ظاهرة دائماً' : `${config.autoHideControlsSec ?? 5} ثوانٍ`}
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={30}
                    step={1}
                    value={config.autoHideControlsSec ?? 5}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        autoHideControlsSec: Number.parseInt(e.target.value, 10),
                      })
                    }
                    className="w-full accent-violet-500"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                {[
                  { key: 'showPlayerTopBar', label: 'إظهار الشريط العلوي والسيرفرات' },
                  { key: 'showPlayerEngineBar', label: 'إظهار شريط المشغلات والجودة' },
                  { key: 'showPlayerBottomControls', label: 'إظهار شريط التحكم السفلي الموحد' },
                  { key: 'showPlayerDock', label: 'إظهار شريط القنوات السريع أسفل المشغل' },
                  { key: 'allowFullscreen', label: 'السماح بزر ملء الشاشة' },
                  { key: 'allowPiP', label: 'السماح بصورة داخل صورة (PiP)' },
                  { key: 'allowFitToggle', label: 'السماح بتغيير أبعاد الصورة' },
                  { key: 'allowVolumeControl', label: 'السماح بالتحكم في الصوت والكتم' },
                ].map((item) => {
                  const k = item.key as keyof PublicSiteConfig;
                  const checked = (config[k] as boolean | undefined) ?? true;
                  return (
                    <label key={item.key} className="inline-flex items-center gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => setConfig({ ...config, [k]: e.target.checked })}
                        className="h-4 w-4 accent-violet-500"
                      />
                      <span className="font-bold text-slate-200">{item.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveConfig()}
                className={`inline-flex items-center gap-2 rounded-xl ${accent.solidBg} ${accent.solidHover} px-5 py-2.5 text-xs font-extrabold text-white`}
              >
                <SlidersHorizontal className="h-4 w-4" />
                <span>حفظ إعدادات المشغل</span>
              </button>
            </div>
          </div>
        )}

        {/* TAB 5: Curation — Easy Delete/Restore for Topics AND Live Channels */}
        {tab === 'curation' && (
          <div className="space-y-5">
            {/* Section 1: Topics / Bouquets Delete & Pin */}
            <div className="rounded-2xl border border-white/10 bg-[#0F111E] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-lg font-extrabold text-white">
                    إدارة وحذف الأقسام والباقات ({topics.length})
                  </h2>
                  <p className="text-[11px] text-slate-400">
                    محذوف/مخفي حالياً: {config.hiddenTopicIds.length} باقة · اضغط حفظ لتطبيق التعديل فوراً
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {config.hiddenTopicIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setConfig({ ...config, hiddenTopicIds: [] })}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/6 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-white/12"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>استعادة الكل</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSaveConfig()}
                    className={`inline-flex items-center gap-1.5 rounded-xl ${accent.solidBg} ${accent.solidHover} px-4 py-2 text-xs font-extrabold text-white`}
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>حفظ التغييرات</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <label className="space-y-1.5">
                  <span className="font-bold text-slate-300">الباقة الافتراضية عند فتح المنصة</span>
                  <input
                    type="text"
                    value={config.defaultTopicId}
                    onChange={(e) => setConfig({ ...config, defaultTopicId: e.target.value })}
                    className="w-full rounded-xl border border-white/12 bg-[#080910] px-3 py-2 font-mono-num text-white"
                  />
                </label>

                <label className="space-y-1.5">
                  <span className="font-bold text-slate-300">بحث سريع في الأقسام</span>
                  <div className="relative">
                    <Search className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="search"
                      value={topicSearch}
                      onChange={(e) => setTopicSearch(e.target.value)}
                      placeholder="ابحث عن قسم لحذفه أو تثبيته..."
                      className="w-full rounded-xl border border-white/12 bg-[#080910] py-2 pr-8 pl-3 text-white"
                    />
                  </div>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-72 overflow-y-auto pt-1">
                {filteredCurationTopics.map((topic) => {
                  const pinned = config.pinnedTopicIds.includes(topic.id);
                  const hidden = config.hiddenTopicIds.includes(topic.id);
                  return (
                    <div
                      key={topic.id}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                        hidden
                          ? 'border-rose-500/25 bg-rose-500/[0.06] opacity-75'
                          : 'border-white/10 bg-white/[0.04]'
                      }`}
                    >
                      <span className={`truncate font-bold ${hidden ? 'line-through text-rose-200' : 'text-slate-100'}`}>
                        {topic.name}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          title={pinned ? 'إلغاء التثبيت' : 'تثبيت في الأعلى'}
                          onClick={() =>
                            setConfig({
                              ...config,
                              pinnedTopicIds: toggleInArray(config.pinnedTopicIds, topic.id),
                            })
                          }
                          className={`rounded-lg p-1.5 ${
                            pinned ? 'bg-amber-500/20 text-amber-300' : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          <Pin className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title={hidden ? 'استعادة القسم' : 'حذف / إخفاء القسم'}
                          onClick={() =>
                            setConfig({
                              ...config,
                              hiddenTopicIds: toggleInArray(config.hiddenTopicIds, topic.id),
                            })
                          }
                          className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-bold ${
                            hidden
                              ? 'bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'
                              : 'bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                          }`}
                        >
                          {hidden ? <Eye className="h-3 w-3" /> : <Trash2 className="h-3 w-3" />}
                          <span>{hidden ? 'استعادة' : 'حذف'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Section 2: Live Channels Browser & Delete / Restore / Feature */}
            <div className="rounded-2xl border border-white/10 bg-[#0F111E] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-lg font-extrabold text-white">
                    تصفح وحذف القنوات المباشرة
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    محذوف/مخفي حالياً: {config.hiddenChannelIds.length} قناة
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={optimizingPlayers}
                    onClick={() => void handleRunBestPlayerOptimizer()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-violet-400/30 bg-violet-500/15 px-3 py-1.5 text-xs font-bold text-violet-200 hover:bg-violet-500/25 disabled:opacity-60"
                  >
                    <Wand2 className={`h-3.5 w-3.5 ${optimizingPlayers ? 'animate-spin' : ''}`} />
                    <span>{optimizingPlayers ? 'جارٍ التحسين...' : 'ضبط أفضل مشغل لكل قناة'}</span>
                  </button>
                  {config.hiddenChannelIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setConfig({ ...config, hiddenChannelIds: [] })}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/6 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-white/12"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>استعادة كل القنوات</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <label className="space-y-1.5">
                  <span className="font-bold text-slate-300">اختر القسم لاستعراض قنواته</span>
                  <select
                    value={browseTopicId}
                    onChange={(e) => setBrowseTopicId(e.target.value)}
                    className="w-full rounded-xl border border-white/12 bg-[#080910] px-3 py-2 text-white"
                  >
                    {topics.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.id})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1.5">
                  <span className="font-bold text-slate-300">بحث داخل القسم</span>
                  <div className="relative">
                    <Search className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="search"
                      value={channelSearch}
                      onChange={(e) => setChannelSearch(e.target.value)}
                      placeholder="ابحث باسم القناة..."
                      className="w-full rounded-xl border border-white/12 bg-[#080910] py-2 pr-8 pl-3 text-white"
                    />
                  </div>
                </label>
              </div>

              {/* Inline Channel Editor (Rename + Custom Icon Upload/URL + Preferred Best Player) */}
              {editingChannel && (
                <div className="rounded-2xl border border-violet-400/35 bg-[#131528] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Pencil className="h-4 w-4 text-violet-300 shrink-0" />
                      <h4 className="text-xs sm:text-sm font-extrabold text-white truncate">
                        تعديل القناة: {editingChannel.name}
                      </h4>
                      <span className="hidden sm:inline font-mono-num text-[10px] text-slate-400">
                        {editingChannel.id}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditingChannel(null)}
                      className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                    <label className="space-y-1.5">
                      <span className="font-bold text-slate-300">اسم القناة الجديد</span>
                      <input
                        type="text"
                        value={editChName}
                        onChange={(e) => setEditChName(e.target.value)}
                        placeholder="أدخل اسم القناة"
                        className="w-full rounded-xl border border-white/12 bg-[#080910] px-3 py-2 text-white"
                      />
                    </label>

                    <label className="space-y-1.5">
                      <span className="font-bold text-slate-300">أفضل مشغل للقناة</span>
                      <select
                        value={editChEngine}
                        onChange={(e) => setEditChEngine(e.target.value as PlayerEngineId)}
                        className="w-full rounded-xl border border-white/12 bg-[#080910] px-3 py-2 text-white"
                      >
                        <option value="auto">تلقائي ذكي</option>
                        <option value="hlsjs">HLS.js (الأفضل لـ HLS)</option>
                        <option value="shaka">Shaka Player (الأفضل لـ DASH/ClearKey)</option>
                        <option value="clappr">Clappr</option>
                        <option value="html5">HTML5 مباشر</option>
                        <option value="webplayer">مشغل الويب</option>
                        <option value="embed">إطار مضمّن (Embed)</option>
                      </select>
                    </label>

                    <div className="space-y-1.5">
                      <span className="font-bold text-slate-300 block">أيقونة القناة (رابط أو رفع صورة)</span>
                      <div className="flex items-center gap-2">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-white/12 bg-black/40">
                          {editChLogoUrl ? (
                            <img
                              src={editChLogoUrl}
                              alt=""
                              className="h-full w-full object-contain"
                            />
                          ) : (
                            <ImageIcon className="h-4 w-4 text-slate-500" />
                          )}
                        </div>
                        <input
                          type="text"
                          dir="ltr"
                          value={editChLogoUrl}
                          onChange={(e) => setEditChLogoUrl(e.target.value)}
                          placeholder="https://... أو ارفع صورة"
                          className="min-w-0 flex-1 rounded-xl border border-white/12 bg-[#080910] px-3 py-2 text-left text-white"
                        />
                        <input
                          ref={chIconFileInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          onChange={(e) => void handleUploadChannelIcon(e)}
                          className="hidden"
                        />
                        <button
                          type="button"
                          disabled={uploadingChIcon}
                          onClick={() => chIconFileInputRef.current?.click()}
                          className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-white/10 px-2.5 py-2 text-[11px] font-bold text-white hover:bg-white/20 disabled:opacity-60"
                        >
                          <Upload className="h-3.5 w-3.5" />
                          <span>{uploadingChIcon ? '...' : 'رفع'}</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={savingChOverride}
                        onClick={() => void handleSaveChannelOverride()}
                        className={`inline-flex items-center gap-1.5 rounded-xl ${accent.solidBg} ${accent.solidHover} px-4 py-2 text-xs font-extrabold text-white disabled:opacity-60`}
                      >
                        <Save className="h-3.5 w-3.5" />
                        <span>{savingChOverride ? 'جارٍ الحفظ...' : 'حفظ تعديل القناة'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingChannel(null)}
                        className="rounded-xl border border-white/15 bg-white/6 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-white/12"
                      >
                        إلغاء
                      </button>
                    </div>
                    {config.channelOverrides?.[editingChannel.id] && (
                      <button
                        type="button"
                        disabled={savingChOverride}
                        onClick={() => void handleResetChannelOverride(editingChannel.id)}
                        className="inline-flex items-center gap-1 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-bold text-rose-200 hover:bg-rose-500/20"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>إعادة للافتراضي</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {loadingBrowseChannels ? (
                <div className="py-6 text-center text-xs text-slate-400">
                  جارٍ تحميل قنوات القسم...
                </div>
              ) : filteredBrowseChannels.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500">
                  لا توجد قنوات مطابقة في هذا القسم.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-96 overflow-y-auto pt-1">
                  {filteredBrowseChannels.map((ch) => {
                    const isHidden = config.hiddenChannelIds.includes(ch.id);
                    const isFeatured = config.featuredChannelIds.includes(ch.id);
                    const ov = config.channelOverrides?.[ch.id];
                    const displayName = ov?.name || ch.name;
                    const displayLogo = ov?.logoUrl || ch.logoUrl;
                    const assignedEngine = ov?.preferredEngine || ch.preferredEngine;
                    return (
                      <div
                        key={ch.id}
                        className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                          editingChannel?.id === ch.id
                            ? 'border-violet-400/70 bg-violet-500/15'
                            : isHidden
                              ? 'border-rose-500/25 bg-rose-500/[0.06] opacity-75'
                              : 'border-white/10 bg-white/[0.04]'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {displayLogo ? (
                            <img
                              src={displayLogo}
                              alt=""
                              className="h-7 w-7 rounded object-contain bg-black/40 shrink-0"
                            />
                          ) : (
                            <Tv className="h-4 w-4 text-slate-400 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <span
                              className={`block truncate font-bold ${
                                isHidden ? 'line-through text-rose-200' : 'text-slate-100'
                              }`}
                            >
                              {displayName}
                            </span>
                            {assignedEngine && assignedEngine !== 'auto' && (
                              <span className="font-mono-num text-[10px] text-violet-300">
                                {assignedEngine}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            title="تعديل الاسم والأيقونة والمشغل"
                            onClick={() => openEditChannel(ch)}
                            className="rounded-lg bg-violet-500/15 p-1.5 text-violet-200 hover:bg-violet-500/30"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            title={isFeatured ? 'إلغاء التمييز' : 'تمييز القناة'}
                            onClick={() =>
                              setConfig({
                                ...config,
                                featuredChannelIds: toggleInArray(config.featuredChannelIds, ch.id),
                              })
                            }
                            className={`rounded-lg p-1.5 ${
                              isFeatured
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            title={isHidden ? 'استعادة القناة' : 'حذف / إخفاء القناة'}
                            onClick={() =>
                              setConfig({
                                ...config,
                                hiddenChannelIds: toggleInArray(config.hiddenChannelIds, ch.id),
                              })
                            }
                            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-bold ${
                              isHidden
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                            }`}
                          >
                            {isHidden ? <EyeOff className="h-3 w-3" /> : <Trash2 className="h-3 w-3" />}
                            <span>{isHidden ? 'استعادة' : 'حذف'}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {config.hiddenChannelIds.length > 0 && (
                <div className="border-t border-white/8 pt-3 space-y-2">
                  <div className="text-[11px] font-bold text-slate-400">
                    القنوات المحذوفة / المخفية (اضغط × للاستعادة):
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {config.hiddenChannelIds.map((id) => (
                      <span
                        key={id}
                        className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/25 bg-rose-500/10 px-2.5 py-1 font-mono-num text-[10px] text-rose-200"
                      >
                        <span>{id}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setConfig({
                              ...config,
                              hiddenChannelIds: config.hiddenChannelIds.filter((x) => x !== id),
                            })
                          }
                          className="text-emerald-300 hover:text-emerald-200 font-bold"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="pt-1">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveConfig()}
                  className={`inline-flex items-center gap-1.5 rounded-xl ${accent.solidBg} ${accent.solidHover} px-4 py-2 text-xs font-extrabold text-white`}
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>حفظ تغييرات الأقسام والقنوات</span>
                </button>
              </div>
            </div>

            {/* Section 3: Featured Channel IDs */}
            <div className="rounded-2xl border border-white/10 bg-[#0F111E] p-5 space-y-3">
              <h3 className="flex items-center gap-2 font-display text-sm font-bold text-white">
                <Sparkles className="h-4 w-4 text-amber-400" />
                <span>القنوات المميزة في الهيرو وصف المميز</span>
              </h3>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={featuredInput}
                  onChange={(e) => setFeaturedInput(e.target.value)}
                  placeholder="أدخل معرف القناة مثل: live_tv_beinsport1"
                  className="flex-1 rounded-xl border border-white/12 bg-[#080910] px-3 py-2 text-xs text-white"
                />
                <button
                  type="button"
                  onClick={() => {
                    const clean = featuredInput.trim();
                    if (clean && !config.featuredChannelIds.includes(clean)) {
                      setConfig({
                        ...config,
                        featuredChannelIds: [...config.featuredChannelIds, clean],
                      });
                    }
                    setFeaturedInput('');
                  }}
                  className="rounded-xl bg-white/10 px-4 py-2 text-xs font-bold text-white hover:bg-white/20"
                >
                  إضافة
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {config.featuredChannelIds.map((id) => (
                  <span
                    key={id}
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/6 px-3 py-1 font-mono-num text-[11px] text-slate-200"
                  >
                    <span>{id}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setConfig({
                          ...config,
                          featuredChannelIds: config.featuredChannelIds.filter((x) => x !== id),
                        })
                      }
                      className="text-rose-300 hover:text-rose-200"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 6: Custom Channels & Extra Backup Servers */}
        {tab === 'custom' && (
          <div className="space-y-6">
            <form
              onSubmit={(e) => void handleAddCustomChannel(e)}
              className="rounded-2xl border border-white/10 bg-[#0F111E] p-5 space-y-4"
            >
              <h2 className="flex items-center gap-2 font-display text-lg font-extrabold text-white">
                <Plus className="h-5 w-5 text-emerald-400" />
                <span>إضافة قناة مخصصة جديدة</span>
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                <input
                  type="text"
                  placeholder="اسم القناة"
                  value={chName}
                  onChange={(e) => setChName(e.target.value)}
                  required
                  className="rounded-xl border border-white/12 bg-[#080910] px-3 py-2.5 text-white"
                />
                <input
                  type="text"
                  placeholder="معرف الباقة (bein_sport)"
                  value={chTopicId}
                  onChange={(e) => setChTopicId(e.target.value)}
                  className="rounded-xl border border-white/12 bg-[#080910] px-3 py-2.5 font-mono-num text-white"
                />
                <select
                  value={chType}
                  onChange={(e) => setChType(e.target.value as 'tv' | 'radio')}
                  className="rounded-xl border border-white/12 bg-[#080910] px-3 py-2.5 text-white"
                >
                  <option value="tv">تلفزيون</option>
                  <option value="radio">إذاعة</option>
                </select>
                <input
                  type="text"
                  placeholder="رابط الشعار (اختياري)"
                  value={chLogoUrl}
                  onChange={(e) => setChLogoUrl(e.target.value)}
                  className="rounded-xl border border-white/12 bg-[#080910] px-3 py-2.5 text-white sm:col-span-2 lg:col-span-1"
                />
                <input
                  type="text"
                  placeholder="وصف السيرفر"
                  value={chServerLabel}
                  onChange={(e) => setChServerLabel(e.target.value)}
                  className="rounded-xl border border-white/12 bg-[#080910] px-3 py-2.5 text-white"
                />
                <input
                  type="text"
                  placeholder="وسم الجودة (4K / FHD / HD)"
                  value={chServerTag}
                  onChange={(e) => setChServerTag(e.target.value)}
                  className="rounded-xl border border-white/12 bg-[#080910] px-3 py-2.5 font-mono-num text-white"
                />
                <input
                  type="url"
                  placeholder="رابط البث (https://... .m3u8 / .mpd)"
                  value={chServerUrl}
                  onChange={(e) => setChServerUrl(e.target.value)}
                  required
                  className="rounded-xl border border-white/12 bg-[#080910] px-3 py-2.5 text-white sm:col-span-2"
                />
                <select
                  value={chServerFormat}
                  onChange={(e) =>
                    setChServerFormat(e.target.value as 'hls' | 'dash' | 'audio' | 'iframe')
                  }
                  className="rounded-xl border border-white/12 bg-[#080910] px-3 py-2.5 text-white"
                >
                  <option value="hls">HLS (.m3u8)</option>
                  <option value="dash">DASH (.mpd)</option>
                  <option value="audio">صوت (FM/MP3)</option>
                  <option value="iframe">تضمين (Embed)</option>
                </select>
              </div>
              <div className="flex items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={chFeatured}
                    onChange={(e) => setChFeatured(e.target.checked)}
                    className="h-4 w-4 accent-violet-500"
                  />
                  <span>عرض في صف القنوات المميزة</span>
                </label>
                <button
                  type="submit"
                  disabled={saving}
                  className={`rounded-xl ${accent.solidBg} ${accent.solidHover} px-5 py-2.5 text-xs font-extrabold text-white`}
                >
                  إضافة القناة
                </button>
              </div>

              {config.customChannels.length > 0 && (
                <div className="space-y-2 border-t border-white/8 pt-4">
                  {config.customChannels.map((ch) => (
                    <div
                      key={ch.id}
                      className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.04] px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {ch.type === 'radio' ? (
                          <Radio className="h-4 w-4 text-violet-400 shrink-0" />
                        ) : (
                          <Tv className="h-4 w-4 text-emerald-400 shrink-0" />
                        )}
                        <span className="font-bold text-white truncate">{ch.name}</span>
                        <span className="font-mono-num text-[10px] text-slate-400">
                          ({ch.topicId} · {ch.servers.length} سيرفر)
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDeleteCustomChannel(ch.id)}
                        className="rounded-lg bg-rose-500/15 p-1.5 text-rose-300 hover:bg-rose-500/25"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </form>

            <form
              onSubmit={(e) => void handleAddExtraServer(e)}
              className="rounded-2xl border border-white/10 bg-[#0F111E] p-5 space-y-4"
            >
              <h2 className="font-display text-lg font-extrabold text-white">
                إضافة سيرفر احتياطي لقناة موجودة
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                <input
                  type="text"
                  placeholder="معرف القناة (مثال: live_tv_beinsport1)"
                  value={extraChannelId}
                  onChange={(e) => setExtraChannelId(e.target.value)}
                  required
                  className="rounded-xl border border-white/12 bg-[#080910] px-3 py-2.5 font-mono-num text-white"
                />
                <input
                  type="text"
                  placeholder="اسم السيرفر"
                  value={extraLabel}
                  onChange={(e) => setExtraLabel(e.target.value)}
                  className="rounded-xl border border-white/12 bg-[#080910] px-3 py-2.5 text-white"
                />
                <input
                  type="text"
                  placeholder="الجودة (4K / FHD / HD)"
                  value={extraTag}
                  onChange={(e) => setExtraTag(e.target.value)}
                  className="rounded-xl border border-white/12 bg-[#080910] px-3 py-2.5 font-mono-num text-white"
                />
                <input
                  type="url"
                  placeholder="رابط البث (https://...)"
                  value={extraUrl}
                  onChange={(e) => setExtraUrl(e.target.value)}
                  required
                  className="rounded-xl border border-white/12 bg-[#080910] px-3 py-2.5 text-white sm:col-span-2"
                />
                <select
                  value={extraFormat}
                  onChange={(e) =>
                    setExtraFormat(e.target.value as 'hls' | 'dash' | 'audio' | 'iframe')
                  }
                  className="rounded-xl border border-white/12 bg-[#080910] px-3 py-2.5 text-white"
                >
                  <option value="hls">HLS</option>
                  <option value="dash">DASH</option>
                  <option value="audio">Audio</option>
                  <option value="iframe">Embed</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={saving}
                className={`rounded-xl ${accent.solidBg} ${accent.solidHover} px-5 py-2.5 text-xs font-extrabold text-white`}
              >
                إضافة السيرفر الاحتياطي
              </button>

              {Object.entries(config.extraServers).length > 0 && (
                <div className="space-y-2 border-t border-white/8 pt-4">
                  {Object.entries(config.extraServers).map(([chId, list]) =>
                    list.map((srv) => (
                      <div
                        key={`${chId}_${srv.id}`}
                        className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.04] px-3.5 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="font-mono-num font-bold text-amber-300">{chId}</span>
                          <span className="mx-2 text-slate-600">·</span>
                          <span className="text-white">{srv.label}</span>
                          <span className="mx-2 text-slate-600">·</span>
                          <span className="font-mono-num text-[10px] text-slate-400">
                            {srv.qualityTag}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeleteExtraServer(chId, srv.id)}
                          className="rounded-lg bg-rose-500/15 p-1.5 text-rose-300"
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
        )}

        {/* TAB 7: Security & Admin Credentials */}
        {tab === 'security' && (
          <form
            onSubmit={(e) => void handleUpdateCredentials(e)}
            className="rounded-2xl border border-white/10 bg-[#0F111E] p-5 sm:p-6 space-y-4 max-w-lg"
          >
            <h2 className="font-display text-xl font-extrabold text-white">
              تغيير بيانات دخول الإدارة
            </h2>
            <div className="space-y-3 text-xs">
              <label className="block space-y-1.5">
                <span className="font-bold text-slate-300">كلمة المرور الحالية</span>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                  className="w-full rounded-xl border border-white/12 bg-[#080910] px-3.5 py-2.5 text-sm text-white"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="font-bold text-slate-300">اسم المستخدم الجديد</span>
                <input
                  type="text"
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  required
                  className="w-full rounded-xl border border-white/12 bg-[#080910] px-3.5 py-2.5 text-sm text-white"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="font-bold text-slate-300">كلمة المرور الجديدة</span>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  minLength={4}
                  className="w-full rounded-xl border border-white/12 bg-[#080910] px-3.5 py-2.5 text-sm text-white"
                />
              </label>
            </div>

            <div className="flex items-center gap-3 pt-1">
              <button
                type="submit"
                disabled={saving}
                className={`rounded-xl ${accent.solidBg} ${accent.solidHover} px-5 py-2.5 text-xs font-extrabold text-white`}
              >
                تحديث بيانات الدخول
              </button>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="rounded-xl bg-rose-500/15 px-4 py-2.5 text-xs font-bold text-rose-300 hover:bg-rose-500/25"
              >
                تسجيل الخروج
              </button>
            </div>
          </form>
        )}
      </main>
    </div>
  );
}
