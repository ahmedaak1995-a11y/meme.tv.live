import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Layers,
  Lock,
  LogOut,
  Palette,
  Pin,
  Plus,
  Radio,
  RefreshCw,
  Save,
  Server,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Tv,
  Wifi,
} from 'lucide-react';
import type { BroadcastTopic, PlayerEngineId } from '../types/broadcast';
import type {
  AccentPreset,
  AdminSiteConfig,
  CrawlerSnapshot,
  CustomChannelEntry,
  ExtraServerEntry,
  PublicSiteConfig,
  QualityCapOption,
  WatermarkPosition,
  WatermarkSize,
} from '../types/config';
import { ACCENT_PALETTES, getAccentPalette } from '../utils/accentTheme';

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
  { id: 'watermark', label: 'شعار المشغل', icon: <ImageIcon className="h-4 w-4" /> },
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
  { id: 'top-right', label: 'أعلى اليمين (موصى به)' },
  { id: 'top-left', label: 'أعلى اليسار' },
  { id: 'bottom-right', label: 'أسفل اليمين' },
  { id: 'bottom-left', label: 'أسفل اليسار' },
];

const SIZE_OPTIONS: Array<{ id: WatermarkSize; label: string }> = [
  { id: 'sm', label: 'صغير' },
  { id: 'md', label: 'متوسط' },
  { id: 'lg', label: 'كبير' },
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

  // Featured ID quick input
  const [featuredInput, setFeaturedInput] = useState('');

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

  useEffect(() => {
    if (!token) return;
    void loadTopicsList();
    const timer = window.setInterval(() => {
      void refreshCrawler();
    }, crawler?.running ? 2000 : 10000);
    return () => window.clearInterval(timer);
  }, [token, crawler?.running, refreshCrawler, loadTopicsList]);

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
        logoUrl: config.logoUrl,
        splashEnabled: config.splashEnabled,
        splashPosterUrl: config.splashPosterUrl,
        splashDurationMs: config.splashDurationMs,
        heroTitle: config.heroTitle,
        heroSubtitle: config.heroSubtitle,
        accentPreset: config.accentPreset,
        watermarkEnabled: config.watermarkEnabled,
        watermarkUrl: config.watermarkUrl,
        watermarkPosition: config.watermarkPosition,
        watermarkOpacity: config.watermarkOpacity,
        watermarkSize: config.watermarkSize,
        defaultEngine: config.defaultEngine,
        smartAbrEnabled: config.smartAbrEnabled,
        maxQualityCap: config.maxQualityCap,
        autoFailoverEnabled: config.autoFailoverEnabled,
        defaultMuted: config.defaultMuted,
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
      showToast('ok', 'تم حفظ الإعدادات وتطبيقها فوراً على المنصة');
    } catch {
      showToast('err', 'حدث خطأ أثناء الحفظ');
    } finally {
      setSaving(false);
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
      const data = (await res.json()) as { config?: AdminSiteConfig; error?: string };
      if (!res.ok || !data.config) {
        showToast('err', data.error || 'تعذر إضافة القناة');
        return;
      }
      setConfig(data.config);
      onConfigUpdated(data.config);
      setChName('');
      setChLogoUrl('');
      setChServerUrl('');
      showToast('ok', 'تمت إضافة القناة المخصصة بنجاح');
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
      const server: Partial<ExtraServerEntry> = {
        label: extraLabel.trim() || 'سيرفر احتياطي',
        url: extraUrl.trim(),
        format: extraFormat,
        qualityTag: extraTag.trim().toUpperCase() || 'HD',
      };
      const res = await fetch('/api/admin/extra-servers', {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({ channelId: extraChannelId.trim(), server }),
      });
      const data = (await res.json()) as { config?: AdminSiteConfig; error?: string };
      if (!res.ok || !data.config) {
        showToast('err', data.error || 'تعذر إضافة السيرفر');
        return;
      }
      setConfig(data.config);
      onConfigUpdated(data.config);
      setExtraUrl('');
      showToast('ok', 'تمت إضافة السيرفر الإضافي للقناة');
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
                  onClick={() => void handleRunCrawler()}
                  disabled={crawler?.running}
                  className={`inline-flex items-center gap-1.5 rounded-xl ${accent.solidBg} ${accent.solidHover} px-4 py-2 text-xs font-extrabold text-white disabled:opacity-60`}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${crawler?.running ? 'animate-spin' : ''}`} />
                  <span>{crawler?.running ? 'جارٍ الزحف...' : 'بدء زحف شامل الآن'}</span>
                </button>
              </div>
            </div>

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
                        syncIntervalSeconds: Number.parseInt(e.target.value || '45', 10),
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
                  value={config.logoUrl}
                  onChange={(e) => setConfig({ ...config, logoUrl: e.target.value })}
                  className="w-full rounded-xl border border-white/12 bg-[#080910] px-3.5 py-2.5 text-sm text-white"
                />
              </label>

              <label className="space-y-1.5 sm:col-span-2">
                <span className="font-bold text-slate-300">رابط بوستر شاشة الدخول والواجهة الرئيسية</span>
                <input
                  type="text"
                  value={config.splashPosterUrl}
                  onChange={(e) => setConfig({ ...config, splashPosterUrl: e.target.value })}
                  className="w-full rounded-xl border border-white/12 bg-[#080910] px-3.5 py-2.5 text-sm text-white"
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

            <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={config.splashEnabled}
                onChange={(e) => setConfig({ ...config, splashEnabled: e.target.checked })}
                className="h-4 w-4 accent-violet-500"
              />
              <span className="font-bold text-slate-200">تفعيل شاشة الدخول الترحيبية</span>
            </label>

            <div>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveConfig()}
                className={`inline-flex items-center gap-2 rounded-xl ${accent.solidBg} ${accent.solidHover} px-5 py-2.5 text-xs font-extrabold text-white`}
              >
                <Save className="h-4 w-4" />
                <span>حفظ الهوية والمظهر</span>
              </button>
            </div>
          </div>
        )}

        {/* TAB 3: Player Watermark Logo */}
        {tab === 'watermark' && (
          <div className="rounded-2xl border border-white/10 bg-[#0F111E] p-5 sm:p-6 space-y-5">
            <div>
              <h2 className="font-display text-xl font-extrabold text-white">
                شعار المشغل المائي (Watermark)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                يظهر الشعار فوق جميع المشغلات (HLS.js، Shaka، Clappr، Web، Embed) وفي وضع ملء الشاشة وعلى جميع الأجهزة.
              </p>
            </div>

            {/* Live 16:9 Preview */}
            <div className="relative aspect-video w-full max-w-xl overflow-hidden rounded-2xl border border-white/15 bg-gradient-to-br from-[#171929] via-[#0C0E18] to-[#05060B]">
              <div className="absolute inset-0 flex items-center justify-center text-xs text-slate-500">
                معاينة حية لموقع شعار الموقع داخل المشغل
              </div>
              {config.watermarkEnabled && (
                <div
                  style={{ opacity: config.watermarkOpacity }}
                  className={`absolute flex items-center gap-1.5 rounded-xl bg-black/40 border border-white/15 p-1.5 backdrop-blur-sm ${previewPosClass(
                    config.watermarkPosition
                  )}`}
                >
                  <img
                    src={config.watermarkUrl || config.logoUrl}
                    alt={config.siteName}
                    className={`${previewSizeClass(config.watermarkSize)} rounded-lg object-cover`}
                  />
                  <span className="font-display text-xs font-extrabold text-white pl-1">
                    {config.siteBrandTag}
                  </span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <label className="space-y-1.5 sm:col-span-2">
                <span className="font-bold text-slate-300">رابط صورة شعار المشغل</span>
                <input
                  type="text"
                  value={config.watermarkUrl}
                  onChange={(e) => setConfig({ ...config, watermarkUrl: e.target.value })}
                  className="w-full rounded-xl border border-white/12 bg-[#080910] px-3.5 py-2.5 text-sm text-white"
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
                <span className="font-bold text-slate-300">حجم الشعار</span>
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

              <label className="space-y-1.5 sm:col-span-2">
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
            </div>

            <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={config.watermarkEnabled}
                onChange={(e) => setConfig({ ...config, watermarkEnabled: e.target.checked })}
                className="h-4 w-4 accent-violet-500"
              />
              <span className="font-bold text-slate-200">إظهار شعار الموقع فوق المشغلات</span>
            </label>

            <div>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveConfig()}
                className={`inline-flex items-center gap-2 rounded-xl ${accent.solidBg} ${accent.solidHover} px-5 py-2.5 text-xs font-extrabold text-white`}
              >
                <Save className="h-4 w-4" />
                <span>حفظ إعدادات الشعار</span>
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
                  التبديل الصامت التلقائي للسيرفر التالي عند انقطاع البث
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

        {/* TAB 5: Curation (Topics & Featured Channels) */}
        {tab === 'curation' && (
          <div className="space-y-5">
            <div className="rounded-2xl border border-white/10 bg-[#0F111E] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-lg font-extrabold text-white">
                  إدارة الباقات والظهور
                </h2>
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

              <label className="block max-w-xs space-y-1.5 text-xs">
                <span className="font-bold text-slate-300">الباقة الافتراضية عند فتح المنصة</span>
                <input
                  type="text"
                  value={config.defaultTopicId}
                  onChange={(e) => setConfig({ ...config, defaultTopicId: e.target.value })}
                  className="w-full rounded-xl border border-white/12 bg-[#080910] px-3 py-2 font-mono-num text-white"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-72 overflow-y-auto pt-1">
                {topics.map((topic) => {
                  const pinned = config.pinnedTopicIds.includes(topic.id);
                  const hidden = config.hiddenTopicIds.includes(topic.id);
                  return (
                    <div
                      key={topic.id}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                        hidden
                          ? 'border-white/5 bg-white/[0.02] opacity-55'
                          : 'border-white/10 bg-white/[0.04]'
                      }`}
                    >
                      <span className="truncate font-bold text-slate-100">{topic.name}</span>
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
                          title={hidden ? 'إظهار الباقة' : 'إخفاء الباقة'}
                          onClick={() =>
                            setConfig({
                              ...config,
                              hiddenTopicIds: toggleInArray(config.hiddenTopicIds, topic.id),
                            })
                          }
                          className={`rounded-lg p-1.5 ${
                            hidden ? 'bg-rose-500/20 text-rose-300' : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {hidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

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
