import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Home,
  Radio,
  RefreshCw,
  Search,
  Star,
  Trophy,
  Tv,
  X,
} from 'lucide-react';
import { AdminPanel } from './components/AdminPanel';
import { AndroidTvHome } from './components/AndroidTvHome';
import { CategorySidebar } from './components/CategorySidebar';
import { ChannelCard } from './components/ChannelCard';
import { SportsIntro } from './components/SportsIntro';
import { VideoStage } from './components/VideoStage';
import type {
  BroadcastChannel,
  BroadcastKind,
  BroadcastTopic,
  ChannelStreamsPayload,
  StreamSource,
} from './types/broadcast';
import type { ChannelOverrideEntry, PublicSiteConfig } from './types/config';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth } from './firebase';
import {
  loadPublicConfigFromCloud,
  loadUserFavoritesFromCloud,
  saveUserFavoriteToCloud,
} from './services/firestoreSync';
import { getAccentPalette, getSiteTemplate } from './utils/accentTheme';
import { selectFastestServerAndEngine } from './utils/autoServerSelector';
import { installTvRemoteController } from './utils/tvRemote';

const DEFAULT_FG_CODE = '232425';
const STORAGE_FAVS_KEY = 'memi_favorites_v1';
const LEGACY_FAVS_KEY = 'dramalive_favorites_v1';
const DEFAULT_APP_ICON_SRC = '/assets/aistudio/file_00000000eea88210839f71284307351e_f7aa0987.png';
const BACKGROUND_REFRESH_MS = 20_000;
const EXCLUDED_TOPIC_IDS = new Set(['live_matches']);

type AppScreen = 'home' | 'bein' | 'channels' | 'radio' | 'favorites' | 'player';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

function isAdminPath(pathname: string): boolean {
  return pathname.replace(/\/+$/, '') === '/meme';
}

function readStoredChannels(key: string, fallbackKey?: string): BroadcastChannel[] {
  try {
    const raw = localStorage.getItem(key) || (fallbackKey ? localStorage.getItem(fallbackKey) : null);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as BroadcastChannel[]) : [];
  } catch {
    return [];
  }
}

function applyChannelOverrideToItem(
  ch: BroadcastChannel,
  overrides?: Record<string, ChannelOverrideEntry>
): BroadcastChannel {
  const ov = overrides?.[ch.id];
  if (!ov) return ch;
  return {
    ...ch,
    name: ov.name && ov.name.trim() ? ov.name.trim() : ch.name,
    logoUrl: ov.logoUrl && ov.logoUrl.trim() ? ov.logoUrl.trim() : ch.logoUrl,
    preferredEngine: ov.preferredEngine || ch.preferredEngine,
  };
}

export default function App() {
  const [routePath, setRoutePath] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );
  const [siteConfig, setSiteConfig] = useState<PublicSiteConfig | undefined>(undefined);
  const [configLoaded, setConfigLoaded] = useState<boolean>(false);

  const [screen, setScreen] = useState<AppScreen>('home');
  const [kind, setKind] = useState<BroadcastKind>('tv');

  const [topics, setTopics] = useState<BroadcastTopic[]>([]);
  const [activeTopicId, setActiveTopicId] = useState<string>('bein_sport');
  const [channels, setChannels] = useState<BroadcastChannel[]>([]);
  const [beinRowChannels, setBeinRowChannels] = useState<BroadcastChannel[]>([]);
  const [loadingTopics, setLoadingTopics] = useState<boolean>(true);
  const [loadingChannels, setLoadingChannels] = useState<boolean>(true);

  const [searchOpen, setSearchOpen] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchResults, setSearchResults] = useState<BroadcastChannel[] | null>(null);
  const [searching, setSearching] = useState<boolean>(false);

  const [activeChannel, setActiveChannel] = useState<BroadcastChannel | null>(null);
  const [activeSources, setActiveSources] = useState<StreamSource[]>([]);
  const [activeSourceIndex, setActiveSourceIndex] = useState<number>(0);
  const [activeOfficialPlayerUrl, setActiveOfficialPlayerUrl] = useState<string | null>(null);
  const [loadingStreams, setLoadingStreams] = useState<boolean>(false);
  const [brandIconFailed, setBrandIconFailed] = useState<boolean>(false);
  const [introDone, setIntroDone] = useState<boolean>(() => isAdminPath(window.location.pathname));

  const [favorites, setFavorites] = useState<BroadcastChannel[]>(() =>
    readStoredChannels(STORAGE_FAVS_KEY, LEGACY_FAVS_KEY)
  );
  const [syncingAll, setSyncingAll] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [installPromptEvent, setInstallPromptEvent] = useState<BeforeInstallPromptEvent | null>(null);

  const prefetchedMapRef = useRef<Map<string, number>>(new Map());
  const activeChannelRef = useRef<BroadcastChannel | null>(null);
  activeChannelRef.current = activeChannel;
  const activeSourcesRef = useRef<StreamSource[]>([]);
  activeSourcesRef.current = activeSources;
  const activeSourceIndexRef = useRef<number>(0);
  activeSourceIndexRef.current = activeSourceIndex;
  const searchInputRef = useRef<HTMLInputElement>(null);

  const effectiveFgCode = siteConfig?.fgCode || DEFAULT_FG_CODE;
  const accent = getAccentPalette(siteConfig?.accentPreset);
  const template = getSiteTemplate(siteConfig?.siteTemplate);
  const siteName = siteConfig?.siteName || 'ميمي';
  const siteBrandTag = siteConfig?.siteBrandTag || 'MEMI TV';
  const brandIconSrc = siteConfig?.logoUrl || DEFAULT_APP_ICON_SRC;
  const autoRefreshMs = Math.max(20, siteConfig?.syncIntervalSeconds || 20) * 1000;

  useEffect(() => {
    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPromptEvent(event as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setInstallPromptEvent(null);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  const handleInstallAndroidApp = useCallback(async () => {
    if (!installPromptEvent) return;
    try {
      await installPromptEvent.prompt();
      await installPromptEvent.userChoice;
    } finally {
      setInstallPromptEvent(null);
    }
  }, [installPromptEvent]);

  const navigateTo = useCallback((path: string) => {
    if (typeof window !== 'undefined' && window.location.pathname !== path) {
      window.history.pushState({}, '', path);
    }
    setRoutePath(path);
  }, []);

  useEffect(() => {
    const onPopState = () => setRoutePath(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const fetchPublicConfig = useCallback(async () => {
    try {
      const [apiRes, cloudSnapshot] = await Promise.all([
        fetch('/api/config', { cache: 'no-store' }).catch(() => null),
        loadPublicConfigFromCloud().catch(() => null),
      ]);
      let nextConfig: PublicSiteConfig | undefined;
      if (apiRes && apiRes.ok) {
        const data = (await apiRes.json()) as { config?: PublicSiteConfig };
        if (data.config) {
          nextConfig = data.config;
        }
      }
      if (cloudSnapshot) {
        if (nextConfig) {
          nextConfig = {
            ...nextConfig,
            ...(cloudSnapshot.configPatch || {}),
            channelOverrides: {
              ...(nextConfig.channelOverrides || {}),
              ...cloudSnapshot.channelOverrides,
            },
            customChannels:
              cloudSnapshot.customChannels.length > 0
                ? cloudSnapshot.customChannels
                : nextConfig.customChannels,
            extraServers: {
              ...(nextConfig.extraServers || {}),
              ...cloudSnapshot.extraServers,
            },
          };
        } else if (cloudSnapshot.configPatch) {
          nextConfig = {
            ...(cloudSnapshot.configPatch as PublicSiteConfig),
            channelOverrides: cloudSnapshot.channelOverrides,
            customChannels: cloudSnapshot.customChannels,
            extraServers: cloudSnapshot.extraServers,
          };
        }
      }
      if (nextConfig) {
        setSiteConfig(nextConfig);
      }
    } catch {
      // Keep defaults on transient error
    } finally {
      setConfigLoaded(true);
    }
  }, []);

  useEffect(() => {
    void fetchPublicConfig();
  }, [fetchPublicConfig]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setCloudUser(user);
      if (user) {
        void loadUserFavoritesFromCloud(user.uid).then((cloudFavs) => {
          if (cloudFavs.length > 0) {
            setFavorites((prev) => {
              const merged = new Map<string, BroadcastChannel>();
              for (const ch of cloudFavs) merged.set(ch.id, ch);
              for (const ch of prev) {
                if (!merged.has(ch.id)) merged.set(ch.id, ch);
              }
              return Array.from(merged.values());
            });
          }
        });
      }
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    document.title = `${siteName} - ${siteBrandTag} | البث المباشر`;
    document.documentElement.style.setProperty('--accent-rgb', accent.glowRgb);
    const iconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (iconLink && brandIconSrc) {
      iconLink.href = brandIconSrc;
    }
    setBrandIconFailed(false);
  }, [siteName, siteBrandTag, brandIconSrc, accent.glowRgb]);

  const favoriteIds = useMemo(() => new Set(favorites.map((c) => c.id)), [favorites]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_FAVS_KEY, JSON.stringify(favorites));
    } catch {
      // ignore storage errors
    }
  }, [favorites]);

  const effectiveChannelOverrides = useMemo<Record<string, ChannelOverrideEntry>>(
    () => siteConfig?.channelOverrides || {},
    [siteConfig?.channelOverrides]
  );

  const hiddenChannelSet = useMemo(
    () => new Set(siteConfig?.hiddenChannelIds || []),
    [siteConfig?.hiddenChannelIds]
  );

  const visibleTopics = useMemo(() => {
    const hiddenSet = new Set(siteConfig?.hiddenTopicIds || []);
    const pinnedList = siteConfig?.pinnedTopicIds || [];
    const pinRank = new Map<string, number>();
    pinnedList.forEach((id, idx) => pinRank.set(id, idx));

    return topics
      .filter((t) => !hiddenSet.has(t.id) && !EXCLUDED_TOPIC_IDS.has(t.id))
      .sort((a, b) => {
        const ra = pinRank.get(a.id);
        const rb = pinRank.get(b.id);
        if (ra !== undefined && rb !== undefined) return ra - rb;
        if (ra !== undefined) return -1;
        if (rb !== undefined) return 1;
        return 0;
      });
  }, [topics, siteConfig?.hiddenTopicIds, siteConfig?.pinnedTopicIds]);

  // First-play fast-start & silent non-interrupting server refresh
  const selectChannel = useCallback(
    async (channel: BroadcastChannel, forceRefresh = false, silent = false) => {
      if (!silent) {
        setScreen('player');
        setActiveChannel(channel);
        setActiveSources(channel.sources || []);
        setActiveSourceIndex(0);
        setActiveOfficialPlayerUrl(null);
        setLoadingStreams(true);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }

      try {
        const params = new URLSearchParams({
          type: channel.type,
          fgCode: effectiveFgCode,
          lang: 'ar',
        });
        if (forceRefresh) params.set('refresh', '1');

        const res = await fetch(
          `/api/channel/${encodeURIComponent(channel.id)}/official-player?${params.toString()}`
        );
        if (res.ok) {
          const payload = (await res.json()) as ChannelStreamsPayload & {
            preferredEngine?: BroadcastChannel['preferredEngine'];
          };
          if (activeChannelRef.current?.id === channel.id) {
            if (payload.officialPlayerUrl) {
              setActiveOfficialPlayerUrl(payload.officialPlayerUrl);
            }

            if (Array.isArray(payload.sources) && payload.sources.length > 0) {
              if (silent) {
                const prevSources = activeSourcesRef.current;
                const currentPlaying = prevSources[activeSourceIndexRef.current];
                if (currentPlaying) {
                  const existingUrls = new Set(prevSources.map((s) => s.url));
                  const newOnes = payload.sources.filter((s) => !existingUrls.has(s.url));
                  if (newOnes.length > 0) {
                    setActiveSources([...prevSources, ...newOnes]);
                  }
                } else {
                  const autoPick = selectFastestServerAndEngine(
                    payload.sources,
                    channel.type === 'radio'
                  );
                  setActiveSources(payload.sources);
                  setActiveSourceIndex(autoPick.sourceIndex);
                }
              } else {
                const autoPick = selectFastestServerAndEngine(
                  payload.sources,
                  channel.type === 'radio',
                  { preferredEngine: payload.preferredEngine }
                );
                setActiveSources(payload.sources);
                const bestStartIdx =
                  autoPick.sourceIndex >= 0 && autoPick.sourceIndex < payload.sources.length
                    ? autoPick.sourceIndex
                    : typeof payload.primarySourceIndex === 'number' &&
                        payload.primarySourceIndex >= 0 &&
                        payload.primarySourceIndex < payload.sources.length
                      ? payload.primarySourceIndex
                      : 0;
                setActiveSourceIndex(bestStartIdx);
              }
            }

            setActiveChannel((prev) =>
              prev && prev.id === channel.id
                ? applyChannelOverrideToItem(
                    {
                      ...prev,
                      ...(payload.channel ? payload.channel : {}),
                      ...(payload.preferredEngine ? { preferredEngine: payload.preferredEngine } : {}),
                      sources: silent ? activeSourcesRef.current : payload.sources,
                    },
                    effectiveChannelOverrides
                  )
                : prev
            );
          }
        }
      } catch {
        // Keep current sources on transient network error
      } finally {
        if (!silent && activeChannelRef.current?.id === channel.id) {
          setLoadingStreams(false);
        }
      }
    },
    [effectiveFgCode, effectiveChannelOverrides]
  );

  const loadTopics = useCallback(
    async (targetKind: BroadcastKind, forceRefresh = false, silent = false): Promise<BroadcastTopic[]> => {
      if (!silent) setLoadingTopics(true);
      try {
        const params = new URLSearchParams({
          type: targetKind,
          fgCode: effectiveFgCode,
          lang: 'ar',
        });
        if (forceRefresh) params.set('refresh', '1');
        const res = await fetch(`/api/topics?${params.toString()}`);
        if (!res.ok) throw new Error('تعذر جلب باقات القنوات');
        const data = (await res.json()) as { topics: BroadcastTopic[] };
        const list = (data.topics || []).filter((t) => !EXCLUDED_TOPIC_IDS.has(t.id));
        setTopics(list);
        setErrorMessage(null);
        return list;
      } catch (err) {
        if (!silent) {
          setErrorMessage(err instanceof Error ? err.message : 'تعذر الاتصال بخدمة البث');
        }
        return [];
      } finally {
        if (!silent) setLoadingTopics(false);
      }
    },
    [effectiveFgCode]
  );

  const loadChannelsForTopic = useCallback(
    async (
      topicId: string,
      targetKind: BroadcastKind,
      forceRefresh = false,
      silent = false
    ) => {
      if (!topicId || EXCLUDED_TOPIC_IDS.has(topicId)) return;
      if (!silent) setLoadingChannels(true);
      try {
        const params = new URLSearchParams({
          topic: topicId,
          type: targetKind,
          fgCode: effectiveFgCode,
          lang: 'ar',
        });
        if (forceRefresh) params.set('refresh', '1');
        const res = await fetch(`/api/channels?${params.toString()}`);
        if (!res.ok) throw new Error('تعذر جلب القنوات');
        const data = (await res.json()) as { channels: BroadcastChannel[] };
        const list = data.channels || [];
        setChannels(list);
        if (topicId === 'bein_sport' && targetKind === 'tv') {
          setBeinRowChannels(list);
        }
        setErrorMessage(null);
      } catch (err) {
        if (!silent) {
          setErrorMessage(err instanceof Error ? err.message : 'تعذر تحميل القنوات');
        }
      } finally {
        if (!silent) setLoadingChannels(false);
      }
    },
    [effectiveFgCode]
  );

  const loadHomeBeinRow = useCallback(
    async (forceRefresh = false) => {
      try {
        const refreshParam = forceRefresh ? '&refresh=1' : '';
        const res = await fetch(
          `/api/channels?topic=bein_sport&type=tv&fgCode=${effectiveFgCode}&lang=ar${refreshParam}`
        );
        if (res.ok) {
          const data = (await res.json()) as { channels: BroadcastChannel[] };
          setBeinRowChannels(data.channels || []);
        }
      } catch {
        // ignore transient error
      }
    },
    [effectiveFgCode]
  );

  useEffect(() => {
    if (!configLoaded || isAdminPath(routePath)) return;
    let active = true;
    const bootstrap = async () => {
      const loadedTopics = await loadTopics(kind, false, false);
      if (!active) return;
      const defaultTopic =
        kind === 'tv'
          ? loadedTopics.find((t) => t.id === (siteConfig?.defaultTopicId || 'bein_sport'))?.id ||
            loadedTopics.find((t) => t.id === 'bein_sport')?.id ||
            loadedTopics[0]?.id ||
            'bein_sport'
          : loadedTopics[0]?.id || '';

      if (defaultTopic) {
        setActiveTopicId(defaultTopic);
        await Promise.all([
          loadChannelsForTopic(defaultTopic, kind, false, false),
          kind === 'tv' ? loadHomeBeinRow(false) : Promise.resolve(),
        ]);
      }
    };
    void bootstrap();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, configLoaded, routePath]);

  // Silent 20-second background updater (NEVER interrupts active playback)
  useEffect(() => {
    if (isAdminPath(routePath)) return;
    const intervalMs = Math.min(BACKGROUND_REFRESH_MS, autoRefreshMs);

    const interval = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void loadTopics(kind, false, true);
      if (activeTopicId && !searchResults) {
        void loadChannelsForTopic(activeTopicId, kind, false, true);
      }
      if (kind === 'tv') {
        void loadHomeBeinRow(false);
      }
      if (screen === 'player' && activeChannelRef.current) {
        void selectChannel(activeChannelRef.current, false, true);
      }
    }, intervalMs);

    return () => clearInterval(interval);
  }, [
    routePath,
    autoRefreshMs,
    kind,
    activeTopicId,
    searchResults,
    screen,
    loadTopics,
    loadChannelsForTopic,
    loadHomeBeinRow,
    selectChannel,
  ]);

  // Live search
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults(null);
      setSearching(false);
      return;
    }

    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(
          `/api/search?q=${encodeURIComponent(q)}&fgCode=${effectiveFgCode}&lang=ar`
        );
        if (res.ok) {
          const data = (await res.json()) as { channels: BroadcastChannel[] };
          setSearchResults(data.channels || []);
        }
      } catch {
        const lower = q.toLowerCase();
        setSearchResults(channels.filter((c) => c.name.toLowerCase().includes(lower)));
      } finally {
        setSearching(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [searchQuery, channels, effectiveFgCode]);

  const handleGoHome = () => {
    setKind('tv');
    setSearchQuery('');
    setSearchResults(null);
    setScreen('home');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenBein = () => {
    setKind('tv');
    setSearchQuery('');
    setSearchResults(null);
    setScreen('bein');
    setActiveTopicId('bein_sport');
    void loadChannelsForTopic('bein_sport', 'tv', false, false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenChannels = (topicId?: string) => {
    setKind('tv');
    setSearchQuery('');
    setSearchResults(null);
    const target = topicId || activeTopicId || 'bein_sport';
    setScreen(target === 'bein_sport' ? 'bein' : 'channels');
    setActiveTopicId(target);
    void loadChannelsForTopic(target, 'tv', false, false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenRadio = () => {
    setSearchQuery('');
    setSearchResults(null);
    setKind('radio');
    setScreen('radio');
  };

  const handleOpenFavorites = () => {
    setSearchQuery('');
    setSearchResults(null);
    setScreen('favorites');
  };

  const handleForceSync = async () => {
    setSyncingAll(true);
    try {
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fgCode: effectiveFgCode, force: true, lang: 'ar' }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          tvTopics: BroadcastTopic[];
          radioTopics: BroadcastTopic[];
        };
        setTopics(
          (kind === 'tv' ? data.tvTopics : data.radioTopics).filter(
            (t) => !EXCLUDED_TOPIC_IDS.has(t.id)
          )
        );
        await Promise.all([
          activeTopicId ? loadChannelsForTopic(activeTopicId, kind, true, true) : Promise.resolve(),
          loadHomeBeinRow(true),
        ]);
      }
    } catch {
      setErrorMessage('تعذر تحديث القنوات حالياً.');
    } finally {
      setSyncingAll(false);
    }
  };

  const handleToggleFavorite = (channelId: string) => {
    setFavorites((prev) => {
      const exists = prev.some((c) => c.id === channelId);
      if (exists) {
        const target = prev.find((c) => c.id === channelId);
        if (cloudUser && target) {
          void saveUserFavoriteToCloud(cloudUser.uid, target, false);
        }
        return prev.filter((c) => c.id !== channelId);
      }
      const found =
        channels.find((c) => c.id === channelId) ||
        beinRowChannels.find((c) => c.id === channelId) ||
        searchResults?.find((c) => c.id === channelId) ||
        (activeChannel?.id === channelId ? activeChannel : undefined);
      if (!found) return prev;
      if (cloudUser) {
        void saveUserFavoriteToCloud(cloudUser.uid, found, true);
      }
      return [found, ...prev];
    });
  };

  const handlePrefetchChannel = useCallback(
    (ch: BroadcastChannel) => {
      if (!(siteConfig?.prefetchOnHoverEnabled ?? true)) return;
      const now = Date.now();
      const lastTs = prefetchedMapRef.current.get(ch.id) || 0;
      if (now - lastTs < 60_000) return;
      prefetchedMapRef.current.set(ch.id, now);
      const q = new URLSearchParams({
        type: ch.type,
        fgCode: effectiveFgCode,
        lang: 'ar',
      });
      void fetch(`/api/channel/${encodeURIComponent(ch.id)}/prefetch?${q.toString()}`, {
        method: 'POST',
      }).catch(() => {});
    },
    [siteConfig?.prefetchOnHoverEnabled, effectiveFgCode]
  );

  const displayedChannels = useMemo(() => {
    const base =
      searchResults !== null
        ? searchResults
        : screen === 'favorites'
          ? favorites
          : screen === 'bein'
            ? beinRowChannels
            : channels;
    return base
      .filter((ch) => !hiddenChannelSet.has(ch.id))
      .map((ch) => applyChannelOverrideToItem(ch, effectiveChannelOverrides));
  }, [searchResults, screen, favorites, beinRowChannels, channels, hiddenChannelSet, effectiveChannelOverrides]);

  const filteredBeinRow = useMemo(
    () =>
      beinRowChannels
        .filter((c) => !hiddenChannelSet.has(c.id))
        .map((ch) => applyChannelOverrideToItem(ch, effectiveChannelOverrides)),
    [beinRowChannels, hiddenChannelSet, effectiveChannelOverrides]
  );

  const featuredRowChannels = useMemo(() => {
    const pool = new Map<string, BroadcastChannel>();
    for (const ch of [...filteredBeinRow, ...displayedChannels]) {
      pool.set(ch.id, ch);
    }
    const out: BroadcastChannel[] = [];
    for (const fid of siteConfig?.featuredChannelIds || []) {
      const found = pool.get(fid);
      if (found && !out.some((x) => x.id === found.id) && !hiddenChannelSet.has(found.id)) {
        out.push(found);
      }
    }
    return out;
  }, [filteredBeinRow, displayedChannels, siteConfig?.featuredChannelIds, hiddenChannelSet]);

  const featuredHeroChannel = useMemo(
    () =>
      featuredRowChannels[0] ||
      filteredBeinRow.find((c) => c.id === 'live_tv_beinsport1') ||
      filteredBeinRow[0] ||
      displayedChannels[0] ||
      null,
    [featuredRowChannels, filteredBeinRow, displayedChannels]
  );

  const activeChannelIndex = useMemo(() => {
    if (!activeChannel) return -1;
    return displayedChannels.findIndex((c) => c.id === activeChannel.id);
  }, [activeChannel, displayedChannels]);

  const handlePrevChannel = useCallback(() => {
    if (activeChannelIndex > 0) {
      void selectChannel(displayedChannels[activeChannelIndex - 1], false);
    }
  }, [activeChannelIndex, displayedChannels, selectChannel]);

  const handleNextChannel = useCallback(() => {
    if (activeChannelIndex >= 0 && activeChannelIndex < displayedChannels.length - 1) {
      void selectChannel(displayedChannels[activeChannelIndex + 1], false);
    }
  }, [activeChannelIndex, displayedChannels, selectChannel]);

  // Android TV / Smart TV D-pad remote control navigation
  useEffect(() => {
    if (isAdminPath(routePath)) return;
    return installTvRemoteController({
      onBack: () => {
        if (screen === 'player') {
          setScreen('home');
          return true;
        }
        return false;
      },
      onPrevChannel: handlePrevChannel,
      onNextChannel: handleNextChannel,
    });
  }, [routePath, screen, handlePrevChannel, handleNextChannel]);

  const activeTopicName = useMemo(() => {
    if (searchResults !== null) return `نتائج البحث: ${searchQuery}`;
    if (screen === 'favorites') return 'القنوات المفضلة';
    if (screen === 'bein') return 'قنوات beIN Sports';
    if (screen === 'radio') return visibleTopics.find((t) => t.id === activeTopicId)?.name || 'الإذاعة المباشرة';
    return visibleTopics.find((t) => t.id === activeTopicId)?.name || 'القنوات';
  }, [searchResults, searchQuery, screen, visibleTopics, activeTopicId]);

  if (isAdminPath(routePath)) {
    return (
      <AdminPanel
        onExit={() => navigateTo('/')}
        onConfigUpdated={(nextCfg) => setSiteConfig(nextCfg)}
      />
    );
  }

  const navItems: Array<{ id: AppScreen; label: string; icon: typeof Home; onClick: () => void }> = [
    { id: 'home', label: 'الرئيسية', icon: Home, onClick: handleGoHome },
    { id: 'bein', label: 'beIN', icon: Trophy, onClick: handleOpenBein },
    { id: 'channels', label: 'القنوات', icon: Tv, onClick: () => handleOpenChannels() },
    { id: 'radio', label: 'الإذاعة', icon: Radio, onClick: handleOpenRadio },
    { id: 'favorites', label: 'المفضلة', icon: Star, onClick: handleOpenFavorites },
  ];

  return (
    <div className={`min-h-screen ${template.pageBg} text-slate-100 flex pb-16 md:pb-0`}>
      {!introDone && (
        <SportsIntro
          logoUrl={brandIconSrc}
          siteName={siteName}
          onComplete={() => setIntroDone(true)}
        />
      )}
      {/* Android Material 3 Navigation Rail (Desktop / Tablet / Android TV) */}
      <aside
        aria-label="قائمة تنقل أندرويد"
        className="hidden md:flex sticky top-0 h-screen w-[84px] shrink-0 flex-col items-center justify-between border-l border-white/[0.08] bg-[#0D1016] py-4 px-2 z-40"
      >
        <div className="flex flex-col items-center gap-5 w-full">
          <button
            type="button"
            onClick={handleGoHome}
            aria-label={`الرئيسية ${siteName}`}
            className="flex flex-col items-center gap-1 rounded-xl p-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            {!brandIconFailed ? (
              <img
                src={brandIconSrc}
                alt={siteBrandTag}
                referrerPolicy="no-referrer"
                onError={() => setBrandIconFailed(true)}
                className="h-10 w-10 rounded-xl object-cover border border-white/[0.1]"
              />
            ) : (
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-base font-bold text-white">
                {siteName.slice(0, 1)}
              </div>
            )}
            <span dir="ltr" className="text-[10px] font-semibold text-slate-400">
              {siteBrandTag}
            </span>
          </button>

          <nav aria-label="الأقسام الرئيسية" className="flex flex-col items-center gap-1.5 w-full">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = screen === item.id && !searchResults;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onClick}
                  className={`flex w-full flex-col items-center justify-center gap-1 rounded-xl py-2.5 text-[11px] font-medium transition-colors ${
                    active
                      ? 'bg-blue-600/20 text-blue-300 border border-blue-500/40'
                      : 'text-slate-400 hover:bg-white/[0.06] hover:text-white border border-transparent'
                  }`}
                >
                  <Icon className="h-5 w-5" />
                  <span className="whitespace-nowrap">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex flex-col items-center gap-2 w-full">
          {installPromptEvent && (
            <button
              type="button"
              aria-label="تثبيت التطبيق"
              onClick={() => void handleInstallAndroidApp()}
              className="flex w-full flex-col items-center justify-center gap-1 rounded-xl bg-blue-600 py-2 text-[11px] font-medium text-white hover:bg-blue-500"
            >
              <Download className="h-4 w-4" />
              <span>تثبيت</span>
            </button>
          )}

          <button
            type="button"
            aria-label="بحث"
            onClick={() => {
              setSearchOpen((prev) => {
                const next = !prev;
                if (next) setTimeout(() => searchInputRef.current?.focus(), 40);
                return next;
              });
            }}
            className="flex w-full flex-col items-center justify-center gap-1 rounded-xl py-2 text-[11px] text-slate-400 hover:bg-white/[0.06] hover:text-white"
          >
            <Search className="h-5 w-5" />
            <span>بحث</span>
          </button>

          <button
            type="button"
            aria-label="تحديث"
            onClick={() => void handleForceSync()}
            disabled={syncingAll}
            className="flex w-full flex-col items-center justify-center gap-1 rounded-xl bg-[#151923] border border-white/[0.08] py-2 text-[11px] text-slate-200 hover:bg-[#1E2432] disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${syncingAll ? 'animate-spin' : ''}`} />
            <span>تحديث</span>
          </button>
        </div>
      </aside>

      {/* Android Content Scaffold */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Android Top App Bar */}
        <header className="sticky top-0 z-40 flex h-14 items-center justify-between gap-3 border-b border-white/[0.08] bg-[#0B0D12] px-4 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={handleGoHome}
              className="flex items-center gap-2 md:hidden"
            >
              {!brandIconFailed && (
                <img
                  src={brandIconSrc}
                  alt=""
                  referrerPolicy="no-referrer"
                  onError={() => setBrandIconFailed(true)}
                  className="h-8 w-8 rounded-lg object-cover border border-white/[0.1]"
                />
              )}
            </button>
            <span className="truncate font-display text-base font-bold text-white">
              {siteName}
            </span>
            <span className="hidden sm:inline text-slate-600" aria-hidden="true">·</span>
            <span className="hidden sm:inline truncate text-xs text-slate-400">
              {screen === 'home' ? 'تطبيق البث المباشر' : activeTopicName}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {installPromptEvent && (
              <button
                type="button"
                onClick={() => void handleInstallAndroidApp()}
                className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-xl bg-blue-600 px-3 text-xs font-medium text-white hover:bg-blue-500"
              >
                <Download className="h-3.5 w-3.5" />
                <span>تثبيت التطبيق</span>
              </button>
            )}

            <button
              type="button"
              aria-label="بحث"
              onClick={() => {
                setSearchOpen((prev) => {
                  const next = !prev;
                  if (next) setTimeout(() => searchInputRef.current?.focus(), 40);
                  return next;
                });
              }}
              className={`flex h-9 w-9 items-center justify-center rounded-xl border transition-colors ${
                searchOpen || searchQuery
                  ? 'border-blue-500 bg-blue-600/20 text-blue-300'
                  : 'border-white/[0.08] bg-[#12151C] text-slate-300 hover:text-white'
              }`}
            >
              <Search className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => void handleForceSync()}
              disabled={syncingAll}
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/[0.08] bg-[#12151C] px-3 text-xs font-medium text-slate-200 transition-colors hover:bg-[#1A1F2A] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncingAll ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">تحديث</span>
            </button>
          </div>
        </header>

        {/* Collapsible Search Bar */}
        {(searchOpen || searchQuery) && (
          <div className="border-b border-white/[0.08] bg-[#0D1016] px-4 py-2.5 sm:px-6">
            <div className="relative mx-auto max-w-[1440px]">
              <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ابحث عن قناة beIN Sports أو أي قناة..."
                className="w-full rounded-xl border border-white/[0.12] bg-[#12151C] py-2 pr-9 pl-9 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
              <button
                type="button"
                aria-label="إغلاق البحث"
                onClick={() => {
                  setSearchQuery('');
                  setSearchResults(null);
                  setSearchOpen(false);
                }}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* Main Workspace */}
        <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-5 sm:px-6">
          {errorMessage && (
            <div className="mx-4 sm:mx-0 mt-3 flex items-center justify-between gap-3 rounded-xl border border-white/[0.12] bg-[#12151C] px-4 py-2.5 text-xs text-slate-200">
              <span>{errorMessage}</span>
              <button
                type="button"
                onClick={() => void handleForceSync()}
                className={`shrink-0 rounded-lg ${accent.solidBg} px-3 py-1 font-medium text-white`}
              >
                إعادة المحاولة
              </button>
            </div>
          )}

          {searchResults !== null ? (
            <section className="px-4 sm:px-0 py-4 space-y-4">
              <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
                <h1 className="font-display text-lg font-bold text-white">
                  {activeTopicName}
                </h1>
                <span className="text-xs text-slate-400 font-mono-num">
                  {searching ? 'جارٍ البحث...' : `${displayedChannels.length} نتيجة`}
                </span>
              </div>
              {displayedChannels.length === 0 && !searching ? (
                <p className="py-12 text-center text-sm text-slate-400">
                  لا توجد نتائج مطابقة لبحثك
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                  {displayedChannels.map((ch, idx) => (
                    <ChannelCard
                      key={`search_${ch.id}`}
                      channel={ch}
                      channelNumber={idx + 1}
                      isActive={activeChannel?.id === ch.id}
                      isFavorite={favoriteIds.has(ch.id)}
                      onSelect={(sel) => void selectChannel(sel, false)}
                      onToggleFavorite={handleToggleFavorite}
                      onPrefetch={handlePrefetchChannel}
                    />
                  ))}
                </div>
              )}
            </section>
          ) : screen === 'home' ? (
            <AndroidTvHome
              siteConfig={siteConfig}
              featuredChannel={featuredHeroChannel}
              beinChannels={filteredBeinRow}
              featuredRowChannels={featuredRowChannels}
              topics={visibleTopics}
              favoriteIds={favoriteIds}
              loading={loadingChannels || loadingTopics}
              onWatchChannel={(ch) => void selectChannel(ch, false)}
              onSelectTopic={(topicId) => handleOpenChannels(topicId)}
              onToggleFavorite={handleToggleFavorite}
              onPrefetchChannel={handlePrefetchChannel}
            />
          ) : screen === 'player' ? (
            <div className="sm:py-4 space-y-5">
              <VideoStage
                channel={
                  activeChannel
                    ? applyChannelOverrideToItem(activeChannel, effectiveChannelOverrides)
                    : null
                }
                sources={activeSources}
                activeSourceIndex={activeSourceIndex}
                loadingStreams={loadingStreams}
                isFavorite={activeChannel ? favoriteIds.has(activeChannel.id) : false}
                dockChannels={displayedChannels}
                hasPrevChannel={activeChannelIndex > 0}
                hasNextChannel={
                  activeChannelIndex >= 0 && activeChannelIndex < displayedChannels.length - 1
                }
                onPrevChannel={handlePrevChannel}
                onNextChannel={handleNextChannel}
                onBackToHome={handleGoHome}
                officialPlayerUrl={activeOfficialPlayerUrl}
                siteConfig={siteConfig}
                onSelectChannel={(selected) => void selectChannel(selected, false)}
                onSelectSource={(idx) => setActiveSourceIndex(idx)}
                onRefreshStreams={() => {
                  if (activeChannel) void selectChannel(activeChannel, true);
                }}
                onFatalStreamError={() => {
                  if (activeChannelRef.current) {
                    void selectChannel(activeChannelRef.current, true, true);
                  }
                }}
                onToggleFavorite={handleToggleFavorite}
              />

              <CategorySidebar
                kind={kind}
                topics={visibleTopics}
                activeTopicId={activeTopicId}
                loading={loadingTopics}
                onSelectTopic={(topicId) => {
                  setActiveTopicId(topicId);
                  void loadChannelsForTopic(topicId, kind, false, false);
                }}
              />

              <section className="px-4 sm:px-0 pb-8 space-y-3">
                <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
                  <h2 className="font-display text-base font-bold text-white">
                    {activeTopicName}
                  </h2>
                  <span className="text-xs text-slate-400 font-mono-num">
                    {displayedChannels.length} قناة
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                  {displayedChannels.map((ch, idx) => (
                    <ChannelCard
                      key={`${ch.topicId}_${ch.id}`}
                      channel={ch}
                      channelNumber={idx + 1}
                      isActive={activeChannel?.id === ch.id}
                      isFavorite={favoriteIds.has(ch.id)}
                      onSelect={(selected) => void selectChannel(selected, false)}
                      onToggleFavorite={handleToggleFavorite}
                      onPrefetch={handlePrefetchChannel}
                    />
                  ))}
                </div>
              </section>
            </div>
          ) : (
            <div className="py-4 space-y-5">
              {screen !== 'favorites' && (
                <CategorySidebar
                  kind={kind}
                  topics={visibleTopics}
                  activeTopicId={activeTopicId}
                  loading={loadingTopics}
                  onSelectTopic={(topicId) => {
                    setActiveTopicId(topicId);
                    setScreen(topicId === 'bein_sport' ? 'bein' : kind === 'radio' ? 'radio' : 'channels');
                    void loadChannelsForTopic(topicId, kind, false, false);
                  }}
                />
              )}

              <section className="px-4 sm:px-0 pb-8 space-y-4">
                <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
                  <h1 className="font-display text-xl font-bold text-white">
                    {activeTopicName}
                  </h1>
                  <span className="text-xs text-slate-400 font-mono-num">
                    {displayedChannels.length} قناة
                  </span>
                </div>

                {loadingChannels && screen !== 'favorites' && displayedChannels.length === 0 ? (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                    {Array.from({ length: 12 }).map((_, idx) => (
                      <div key={idx} className="h-36 animate-pulse rounded-xl bg-[#12151C]" />
                    ))}
                  </div>
                ) : displayedChannels.length === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-xl border border-white/[0.08] bg-[#12151C] py-14 px-4 text-center">
                    <Tv className="mb-2 h-7 w-7 text-slate-600" />
                    <p className="text-sm font-medium text-slate-200">
                      {screen === 'favorites' ? 'لا توجد قنوات مفضلة حالياً' : 'لا توجد قنوات متاحة في هذه الباقة'}
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                    {displayedChannels.map((ch, idx) => (
                      <ChannelCard
                        key={`${ch.topicId}_${ch.id}`}
                        channel={ch}
                        channelNumber={idx + 1}
                        isActive={activeChannel?.id === ch.id}
                        isFavorite={favoriteIds.has(ch.id)}
                        onSelect={(selected) => void selectChannel(selected, false)}
                        onToggleFavorite={handleToggleFavorite}
                        onPrefetch={handlePrefetchChannel}
                      />
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}
        </main>
      </div>

      {/* Android Material 3 Mobile Bottom Navigation Bar */}
      <nav
        aria-label="التنقل السفلي"
        className="fixed bottom-0 inset-x-0 z-40 grid grid-cols-5 border-t border-white/[0.08] bg-[#0D1016] md:hidden safe-bottom"
      >
        <button
          type="button"
          onClick={handleGoHome}
          className={`flex flex-col items-center justify-center gap-1 min-h-[56px] text-[10px] font-medium ${
            screen === 'home' ? 'text-blue-400' : 'text-slate-400'
          }`}
        >
          <Home className="h-4 w-4" />
          <span>الرئيسية</span>
        </button>

        <button
          type="button"
          onClick={handleOpenBein}
          className={`flex flex-col items-center justify-center gap-1 min-h-[56px] text-[10px] font-medium ${
            screen === 'bein' ? 'text-blue-400' : 'text-slate-400'
          }`}
        >
          <Trophy className="h-4 w-4" />
          <span>beIN</span>
        </button>

        <button
          type="button"
          onClick={() => handleOpenChannels()}
          className={`flex flex-col items-center justify-center gap-1 min-h-[56px] text-[10px] font-medium ${
            screen === 'channels' || screen === 'player' ? 'text-blue-400' : 'text-slate-400'
          }`}
        >
          <Tv className="h-4 w-4" />
          <span>القنوات</span>
        </button>

        <button
          type="button"
          onClick={handleOpenRadio}
          className={`flex flex-col items-center justify-center gap-1 min-h-[56px] text-[10px] font-medium ${
            screen === 'radio' ? 'text-blue-400' : 'text-slate-400'
          }`}
        >
          <Radio className="h-4 w-4" />
          <span>الإذاعة</span>
        </button>

        <button
          type="button"
          onClick={handleOpenFavorites}
          className={`flex flex-col items-center justify-center gap-1 min-h-[56px] text-[10px] font-medium ${
            screen === 'favorites' ? 'text-blue-400' : 'text-slate-400'
          }`}
        >
          <Star className="h-4 w-4" />
          <span>المفضلة</span>
        </button>
      </nav>
    </div>
  );
}
