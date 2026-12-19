import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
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
import { VideoStage } from './components/VideoStage';
import type {
  BroadcastChannel,
  BroadcastKind,
  BroadcastTopic,
  ChannelStreamsPayload,
  StreamSource,
} from './types/broadcast';
import type { ChannelOverrideEntry, PublicSiteConfig } from './types/config';
import { getAccentPalette, getSiteTemplate } from './utils/accentTheme';
import { installTvRemoteController } from './utils/tvRemote';
import {
  loadUserFavoritesFromFirestore,
  observeAuth,
  removeUserFavoriteFromFirestore,
  saveUserFavoriteToFirestore,
  subscribeChannelOverrides,
  subscribeCustomChannels,
  subscribeSiteConfig,
  testFirestoreConnection,
} from './firebase';

const DEFAULT_FG_CODE = '232425';
const STORAGE_FAVS_KEY = 'memi_favorites_v1';
const LEGACY_FAVS_KEY = 'dramalive_favorites_v1';
const DEFAULT_APP_ICON_SRC = '/assets/aistudio/file_00000000eea88210839f71284307351e_f7aa0987.png';

type ViewMode = 'browse' | 'favorites';
type TvScreen = 'home' | 'player';

function isAdminPath(pathname: string): boolean {
  const clean = pathname.replace(/\/+$/, '');
  return clean === '/meme';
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

const SPORTS_QUICK_IDS = ['bein_sport', 'bein_entir', 'arabic_sport'];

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

  const prefetchedMapRef = useRef<Map<string, number>>(new Map());
  const [tvScreen, setTvScreen] = useState<TvScreen>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('play') === '1') return 'player';
    }
    return 'home';
  });
  const [kind, setKind] = useState<BroadcastKind>('tv');
  const [viewMode, setViewMode] = useState<ViewMode>('browse');

  const [topics, setTopics] = useState<BroadcastTopic[]>([]);
  const [activeTopicId, setActiveTopicId] = useState<string>('bein_sport');
  const [channels, setChannels] = useState<BroadcastChannel[]>([]);
  const [beinRowChannels, setBeinRowChannels] = useState<BroadcastChannel[]>([]);
  const [cloudOverrides, setCloudOverrides] = useState<Record<string, ChannelOverrideEntry>>({});
  const [loadingTopics, setLoadingTopics] = useState<boolean>(true);
  const [loadingChannels, setLoadingChannels] = useState<boolean>(true);

  const [searchOpen, setSearchOpen] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchResults, setSearchResults] = useState<BroadcastChannel[] | null>(null);
  const [searching, setSearching] = useState<boolean>(false);

  const [activeChannel, setActiveChannel] = useState<BroadcastChannel | null>(null);
  const [activeSources, setActiveSources] = useState<StreamSource[]>([]);
  const [activeSourceIndex, setActiveSourceIndex] = useState<number>(0);
  const [loadingStreams, setLoadingStreams] = useState<boolean>(false);
  const [brandIconFailed, setBrandIconFailed] = useState<boolean>(false);

  const [favorites, setFavorites] = useState<BroadcastChannel[]>(() =>
    readStoredChannels(STORAGE_FAVS_KEY, LEGACY_FAVS_KEY)
  );
  const [firebaseUid, setFirebaseUid] = useState<string | null>(null);

  const [syncingAll, setSyncingAll] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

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
  const motionEnabled = siteConfig?.motionEnabled ?? true;
  const lockPlayingStream = siteConfig?.lockPlayingStream ?? true;
  const copyrightText = siteConfig?.copyrightText || '© 2027 ميمي - MEMI · جميع الحقوق محفوظة';
  const siteName = siteConfig?.siteName || 'ميمي';
  const siteBrandTag = siteConfig?.siteBrandTag || 'MEMI';
  const brandIconSrc = siteConfig?.logoUrl || DEFAULT_APP_ICON_SRC;
  const autoRefreshMs = Math.max(20, siteConfig?.syncIntervalSeconds || 45) * 1000;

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

  // Load live public site config from backend
  const fetchPublicConfig = useCallback(async () => {
    try {
      const res = await fetch('/api/config', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as { config?: PublicSiteConfig };
        if (data.config) {
          setSiteConfig(data.config);
        }
      }
    } catch {
      // Fall back gracefully to defaults
    } finally {
      setConfigLoaded(true);
    }
  }, []);

  useEffect(() => {
    void fetchPublicConfig();
    void testFirestoreConnection();

    const unsubConfig = subscribeSiteConfig((cloudPatch) => {
      const hasModernSchema =
        'watchdogEnabled' in cloudPatch || 'fastScanEnabled' in cloudPatch;
      setSiteConfig((prev) => {
        const sanitizedPatch = { ...cloudPatch };
        if (!hasModernSchema) {
          delete sanitizedPatch.watermarkEnabled;
          delete sanitizedPatch.splashEnabled;
          delete sanitizedPatch.siteTemplate;
        }
        return { ...(prev || {}), ...sanitizedPatch } as PublicSiteConfig;
      });
    });

    const unsubOverrides = subscribeChannelOverrides((ovMap) => {
      setCloudOverrides(ovMap);
    });

    const unsubCustom = subscribeCustomChannels((cloudCustom) => {
      setSiteConfig((prev) => {
        if (!prev) return prev;
        if (cloudCustom.length === 0 && (prev.customChannels || []).length > 0) {
          return prev;
        }
        return { ...prev, customChannels: cloudCustom };
      });
    });

    const unsubAuth = observeAuth((user) => {
      setFirebaseUid(user?.uid || null);
      if (user) {
        void loadUserFavoritesFromFirestore(user.uid).then((cloudFavs) => {
          if (cloudFavs.length > 0) {
            setFavorites((prev) => {
              const map = new Map<string, BroadcastChannel>();
              for (const item of [...cloudFavs, ...prev]) map.set(item.id, item);
              return Array.from(map.values());
            });
          }
        });
      }
    });

    return () => {
      unsubConfig();
      unsubOverrides();
      unsubCustom();
      unsubAuth();
    };
  }, [fetchPublicConfig]);

  // Keep document title, favicon, and accent spotlight glow RGB synced with admin config
  useEffect(() => {
    document.title = `${siteName} - ${siteBrandTag} | البث المباشر`;
    document.documentElement.style.setProperty('--accent-rgb', accent.glowRgb);
    const iconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (iconLink && brandIconSrc) {
      iconLink.href = brandIconSrc;
    }
    setBrandIconFailed(false);
  }, [siteName, siteBrandTag, brandIconSrc, accent.glowRgb]);

  const favoriteIds = useMemo(
    () => new Set(favorites.map((c) => c.id)),
    [favorites]
  );

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_FAVS_KEY, JSON.stringify(favorites));
    } catch {
      // ignore storage errors
    }
  }, [favorites]);

  const pickPreferredBeinChannel = (list: BroadcastChannel[]): BroadcastChannel | undefined => {
    if (list.length === 0) return undefined;
    return (
      list.find((c) => c.id === 'live_tv_beinsport1') ||
      list.find((c) => /bein\s*s\.?\s*1\b/i.test(c.name)) ||
      list[0]
    );
  };

  // Curate topics using admin pinned/hidden lists
  const visibleTopics = useMemo(() => {
    const hiddenSet = new Set(siteConfig?.hiddenTopicIds || []);
    const pinnedList = siteConfig?.pinnedTopicIds || [];
    const pinRank = new Map<string, number>();
    pinnedList.forEach((id, idx) => pinRank.set(id, idx));

    return topics
      .filter((t) => !hiddenSet.has(t.id))
      .sort((a, b) => {
        const ra = pinRank.get(a.id);
        const rb = pinRank.get(b.id);
        if (ra !== undefined && rb !== undefined) return ra - rb;
        if (ra !== undefined) return -1;
        if (rb !== undefined) return 1;
        return 0;
      });
  }, [topics, siteConfig?.hiddenTopicIds, siteConfig?.pinnedTopicIds]);

  const effectiveChannelOverrides = useMemo<Record<string, ChannelOverrideEntry>>(() => {
    return {
      ...(siteConfig?.channelOverrides || {}),
      ...cloudOverrides,
    };
  }, [siteConfig?.channelOverrides, cloudOverrides]);

  const hiddenChannelSet = useMemo(
    () => new Set(siteConfig?.hiddenChannelIds || []),
    [siteConfig?.hiddenChannelIds]
  );

  const selectChannel = useCallback(
    async (channel: BroadcastChannel, forceRefresh = false, silent = false) => {
      if (!silent) {
        setTvScreen('player');
        setActiveChannel(channel);
        setActiveSources(channel.sources);
        setActiveSourceIndex(0);
        setLoadingStreams(true);

        if (window.innerWidth < 1024 || window.scrollY > 120) {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      }

      try {
        const params = new URLSearchParams({
          type: channel.type,
          fgCode: effectiveFgCode,
          lang: 'ar',
        });
        if (forceRefresh) {
          params.set('refresh', '1');
        }
        const res = await fetch(
          `/api/channel/${encodeURIComponent(channel.id)}/streams?${params.toString()}`
        );
        if (res.ok) {
          const payload = (await res.json()) as ChannelStreamsPayload & { preferredEngine?: BroadcastChannel['preferredEngine'] };
          if (activeChannelRef.current?.id === channel.id) {
            if (payload.sources.length > 0) {
              if (silent) {
                const prevSelected = activeSourcesRef.current[activeSourceIndexRef.current];
                const matchIdx = prevSelected
                  ? payload.sources.findIndex(
                      (s) =>
                        s.url === prevSelected.url ||
                        (prevSelected.tag &&
                          s.tag === prevSelected.tag &&
                          s.format === prevSelected.format)
                    )
                  : -1;
                setActiveSources(payload.sources);
                if (matchIdx >= 0) {
                  setActiveSourceIndex(matchIdx);
                } else if (activeSourceIndexRef.current >= payload.sources.length) {
                  setActiveSourceIndex(0);
                }
              } else {
                setActiveSources(payload.sources);
                setActiveSourceIndex(0);
              }
            }
            setActiveChannel((prev) =>
              prev && prev.id === channel.id
                ? applyChannelOverrideToItem(
                    {
                      ...prev,
                      ...(payload.channel ? payload.channel : {}),
                      ...(payload.preferredEngine ? { preferredEngine: payload.preferredEngine } : {}),
                      sources: payload.sources,
                    },
                    effectiveChannelOverrides
                  )
                : prev
            );
          }
        }
      } catch {
        // Keep current sources on transient network failure
      } finally {
        if (!silent && activeChannelRef.current?.id === channel.id) {
          setLoadingStreams(false);
        }
      }
    },
    [effectiveFgCode]
  );

  const loadTopics = useCallback(
    async (
      targetKind: BroadcastKind,
      forceRefresh = false,
      silent = false
    ): Promise<BroadcastTopic[]> => {
      if (!silent) {
        setLoadingTopics(true);
      }
      try {
        const params = new URLSearchParams({
          type: targetKind,
          fgCode: effectiveFgCode,
          lang: 'ar',
        });
        if (forceRefresh) {
          params.set('refresh', '1');
        }
        const res = await fetch(`/api/topics?${params.toString()}`);
        if (!res.ok) {
          throw new Error('تعذر جلب باقات القنوات');
        }
        const data = (await res.json()) as { topics: BroadcastTopic[] };
        const list = data.topics || [];
        setTopics(list);
        setErrorMessage(null);
        return list;
      } catch (err) {
        if (!silent) {
          setErrorMessage(err instanceof Error ? err.message : 'تعذر الاتصال بخدمة البث');
        }
        return [];
      } finally {
        if (!silent) {
          setLoadingTopics(false);
        }
      }
    },
    [effectiveFgCode]
  );

  const loadChannelsForTopic = useCallback(
    async (
      topicId: string,
      targetKind: BroadcastKind,
      forceRefresh = false,
      autoPickFirst = false,
      silent = false
    ) => {
      if (!topicId) return;
      if (!silent) {
        setLoadingChannels(true);
      }
      try {
        const params = new URLSearchParams({
          topic: topicId,
          type: targetKind,
          fgCode: effectiveFgCode,
          lang: 'ar',
        });
        if (forceRefresh) {
          params.set('refresh', '1');
        }
        const res = await fetch(`/api/channels?${params.toString()}`);
        if (!res.ok) {
          throw new Error('تعذر جلب القنوات');
        }
        const data = (await res.json()) as { channels: BroadcastChannel[] };
        const list = data.channels || [];
        setChannels(list);
        if (topicId === 'bein_sport' && targetKind === 'tv') {
          setBeinRowChannels(list);
        }
        setErrorMessage(null);

        if (autoPickFirst && !activeChannelRef.current && list.length > 0) {
          const initialChannel =
            topicId === 'bein_sport' ? pickPreferredBeinChannel(list) : list[0];
          if (initialChannel && tvScreen === 'player') {
            void selectChannel(initialChannel, false);
          } else if (initialChannel) {
            setActiveChannel(initialChannel);
          }
        }
      } catch (err) {
        if (!silent) {
          setErrorMessage(err instanceof Error ? err.message : 'تعذر تحميل القنوات');
        }
      } finally {
        if (!silent) {
          setLoadingChannels(false);
        }
      }
    },
    [effectiveFgCode, selectChannel, tvScreen]
  );

  // Fetch swimlane row data (beIN Sports) silently for Android TV Home
  const loadHomeSwimlanes = useCallback(
    async (forceRefresh = false) => {
      try {
        const refreshParam = forceRefresh ? '&refresh=1' : '';
        const beinRes = await fetch(
          `/api/channels?topic=bein_sport&type=tv&fgCode=${effectiveFgCode}&lang=ar${refreshParam}`
        );
        if (beinRes.ok) {
          const data = (await beinRes.json()) as { channels: BroadcastChannel[] };
          setBeinRowChannels(data.channels || []);
        }
      } catch {
        // ignore transient swimlane errors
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
      const preferredDefault = siteConfig?.defaultTopicId || 'bein_sport';
      const defaultTopic =
        kind === 'tv'
          ? loadedTopics.find((t) => t.id === preferredDefault)?.id ||
            loadedTopics.find((t) => t.id === 'bein_sport')?.id ||
            loadedTopics[0]?.id ||
            'bein_sport'
          : loadedTopics[0]?.id || '';

      if (defaultTopic) {
        setActiveTopicId(defaultTopic);
        await Promise.all([
          loadChannelsForTopic(defaultTopic, kind, false, true, false),
          kind === 'tv' ? loadHomeSwimlanes(false) : Promise.resolve(),
        ]);
      }
    };
    void bootstrap();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, configLoaded, routePath]);

  // Silent auto-refresh driven by admin syncIntervalSeconds
  useEffect(() => {
    if (isAdminPath(routePath)) return;
    const interval = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void loadTopics(kind, true, true);
      if (viewMode === 'browse' && activeTopicId && !searchResults) {
        void loadChannelsForTopic(activeTopicId, kind, true, false, true);
      }
      if (kind === 'tv' && tvScreen === 'home') {
        void loadHomeSwimlanes(true);
      }
      // Hard stream lock: never silently refresh or switch servers while a channel is actively playing
      if (!lockPlayingStream && tvScreen === 'player' && activeChannelRef.current) {
        void selectChannel(activeChannelRef.current, true, true);
      }
    }, autoRefreshMs);

    return () => clearInterval(interval);
  }, [
    routePath,
    activeTopicId,
    kind,
    viewMode,
    tvScreen,
    searchResults,
    autoRefreshMs,
    lockPlayingStream,
    loadTopics,
    loadChannelsForTopic,
    loadHomeSwimlanes,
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
      setTvScreen('player');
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
    }, 350);

    return () => clearTimeout(timer);
  }, [searchQuery, channels, effectiveFgCode]);

  // Smart TV / Android TV D-Pad Keyboard Navigation (RTL-aware)
  useEffect(() => {
    if (isAdminPath(routePath)) return;
    const handleTvRemoteNav = (e: KeyboardEvent) => {
      const activeEl = document.activeElement as HTMLElement | null;
      if (
        !activeEl ||
        activeEl.tagName === 'INPUT' ||
        activeEl.tagName === 'TEXTAREA' ||
        activeEl.tagName === 'SELECT'
      ) {
        return;
      }

      const isGridCard = activeEl.getAttribute('data-tv-card') === 'true';
      const isDockCard = activeEl.getAttribute('data-dock-card') === 'true';
      const isServerBtn = activeEl.getAttribute('data-server-btn') === 'true';

      if (isDockCard || isServerBtn) {
        const selector = isDockCard ? '[data-dock-card="true"]' : '[data-server-btn="true"]';
        const items = Array.from(document.querySelectorAll<HTMLElement>(selector));
        const idx = items.indexOf(activeEl);
        if (idx === -1) return;
        if (e.key === 'ArrowLeft' && idx < items.length - 1) {
          e.preventDefault();
          items[idx + 1].focus();
        } else if (e.key === 'ArrowRight' && idx > 0) {
          e.preventDefault();
          items[idx - 1].focus();
        }
        return;
      }

      if (isGridCard) {
        const cards = Array.from(document.querySelectorAll<HTMLElement>('[data-tv-card="true"]'));
        const idx = cards.indexOf(activeEl);
        if (idx === -1) return;

        const firstTop = cards[0]?.getBoundingClientRect().top ?? 0;
        const cols = Math.max(
          1,
          cards.filter((el) => Math.abs(el.getBoundingClientRect().top - firstTop) < 8).length
        );

        let nextIdx = -1;
        if (e.key === 'ArrowLeft') nextIdx = Math.min(cards.length - 1, idx + 1);
        else if (e.key === 'ArrowRight') nextIdx = Math.max(0, idx - 1);
        else if (e.key === 'ArrowDown') nextIdx = Math.min(cards.length - 1, idx + cols);
        else if (e.key === 'ArrowUp') nextIdx = Math.max(0, idx - cols);

        if (nextIdx >= 0 && nextIdx !== idx) {
          e.preventDefault();
          cards[nextIdx].focus();
        }
      }
    };

    window.addEventListener('keydown', handleTvRemoteNav);
    return () => window.removeEventListener('keydown', handleTvRemoteNav);
  }, [routePath]);

  const handleSelectTopic = (topicId: string) => {
    setViewMode('browse');
    setTvScreen('player');
    setSearchQuery('');
    setSearchResults(null);
    setActiveTopicId(topicId);
    void loadChannelsForTopic(topicId, kind, false, false, false);
  };

  const handleGoHome = () => {
    setKind('tv');
    setViewMode('browse');
    setSearchQuery('');
    setSearchResults(null);
    setTvScreen('home');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleJumpToBein = async () => {
    setViewMode('browse');
    setTvScreen('player');
    setSearchQuery('');
    setSearchResults(null);
    if (kind !== 'tv') {
      setKind('tv');
      return;
    }
    const beinTopic =
      visibleTopics.find((t) => t.id === 'bein_sport') ||
      visibleTopics.find((t) => t.name.toLowerCase().includes('bein')) ||
      visibleTopics.find((t) => t.id === 'arabic_sport');
    const targetId = beinTopic?.id || 'bein_sport';
    setActiveTopicId(targetId);
    await loadChannelsForTopic(targetId, 'tv', false, false, false);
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
        setTopics(kind === 'tv' ? data.tvTopics : data.radioTopics);
        if (activeTopicId) {
          await loadChannelsForTopic(activeTopicId, kind, true, false, true);
        }
        if (kind === 'tv') {
          await loadHomeSwimlanes(true);
        }
        if (!lockPlayingStream && activeChannelRef.current && tvScreen === 'player') {
          await selectChannel(activeChannelRef.current, true, true);
        }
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
        if (firebaseUid) void removeUserFavoriteFromFirestore(firebaseUid, channelId);
        return prev.filter((c) => c.id !== channelId);
      }
      const found =
        channels.find((c) => c.id === channelId) ||
        beinRowChannels.find((c) => c.id === channelId) ||
        searchResults?.find((c) => c.id === channelId) ||
        (activeChannel?.id === channelId ? activeChannel : undefined);
      if (!found) return prev;
      if (firebaseUid) void saveUserFavoriteToFirestore(firebaseUid, found);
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
      searchResults !== null ? searchResults : viewMode === 'favorites' ? favorites : channels;
    return base
      .filter((ch) => !hiddenChannelSet.has(ch.id))
      .map((ch) => applyChannelOverrideToItem(ch, effectiveChannelOverrides));
  }, [searchResults, viewMode, favorites, channels, hiddenChannelSet, effectiveChannelOverrides]);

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
    for (const custom of siteConfig?.customChannels || []) {
      if (custom.featured) {
        out.push(
          applyChannelOverrideToItem(
            {
              id: custom.id,
              name: custom.name,
              topicId: custom.topicId,
              type: custom.type,
              logoUrl: custom.logoUrl,
              rawUrl: custom.servers[0]?.url || '',
              agent: '',
              backupRaw: '',
              sources: custom.servers.map((s, idx) => ({
                id: `custom_${s.id}_${idx}`,
                label: s.label,
                tag: s.qualityTag || 'HD',
                qualityTag: s.qualityTag || 'HD',
                format: s.format,
                url: s.url,
                proxiedUrl:
                  s.format === 'iframe' ? s.url : `/api/stream/proxy?url=${encodeURIComponent(s.url)}`,
                headers: {},
                acceptSSL: true,
                isPrimary: idx === 0,
                status: s.format === 'iframe' ? 'embed' : 'verified',
              })),
            },
            effectiveChannelOverrides
          )
        );
      }
    }
    for (const fid of siteConfig?.featuredChannelIds || []) {
      const found = pool.get(fid);
      if (found && !out.some((x) => x.id === found.id) && !hiddenChannelSet.has(found.id)) {
        out.push(found);
      }
    }
    return out;
  }, [
    filteredBeinRow,
    displayedChannels,
    siteConfig?.customChannels,
    siteConfig?.featuredChannelIds,
    hiddenChannelSet,
    effectiveChannelOverrides,
  ]);

  const featuredHeroChannel = useMemo(() => {
    return (
      featuredRowChannels[0] ||
      pickPreferredBeinChannel(filteredBeinRow) ||
      displayedChannels[0] ||
      null
    );
  }, [featuredRowChannels, filteredBeinRow, displayedChannels]);

  const sportsQuickTopics = useMemo(() => {
    if (kind !== 'tv') return [];
    return SPORTS_QUICK_IDS.map((id) => visibleTopics.find((t) => t.id === id)).filter(
      (t): t is BroadcastTopic => Boolean(t)
    );
  }, [kind, visibleTopics]);

  const activeChannelIndex = useMemo(() => {
    if (!activeChannel) return -1;
    return displayedChannels.findIndex((c) => c.id === activeChannel.id);
  }, [activeChannel, displayedChannels]);

  const hasPrevChannel = activeChannelIndex > 0;
  const hasNextChannel =
    activeChannelIndex >= 0 && activeChannelIndex < displayedChannels.length - 1;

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

  // Android TV / Smart TV D-pad remote control navigation & media shortcuts
  useEffect(() => {
    if (isAdminPath(routePath)) return;
    return installTvRemoteController({
      onBack: () => {
        if (tvScreen === 'player') {
          setTvScreen('home');
          return true;
        }
        return false;
      },
      onPrevChannel: handlePrevChannel,
      onNextChannel: handleNextChannel,
    });
  }, [routePath, tvScreen, handlePrevChannel, handleNextChannel]);

  const activeTopicName = useMemo(() => {
    if (searchResults !== null) return `نتائج البحث: ${searchQuery}`;
    if (viewMode === 'favorites') return 'القنوات المفضلة';
    return visibleTopics.find((t) => t.id === activeTopicId)?.name || 'بي ان سبورت';
  }, [searchResults, searchQuery, viewMode, visibleTopics, activeTopicId]);

  const isBeinActive =
    tvScreen === 'player' &&
    kind === 'tv' &&
    viewMode === 'browse' &&
    !searchResults &&
    (activeTopicId === 'bein_sport' || activeTopicId === 'bein_entir');

  const openSearch = () => {
    setSearchOpen((prev) => {
      const next = !prev;
      if (next) {
        setTimeout(() => searchInputRef.current?.focus(), 40);
      }
      return next;
    });
  };

  // Dedicated /meme Admin Control Panel route
  if (isAdminPath(routePath)) {
    return (
      <AdminPanel
        onExit={() => navigateTo('/')}
        onConfigUpdated={(nextCfg) => setSiteConfig(nextCfg)}
      />
    );
  }

  return (
    <div className={`min-h-screen ${template.pageBg} text-slate-100 flex pb-16 md:pb-0 ${motionEnabled ? 'motion-enabled' : ''}`}>
      {/* Luxury Dark Cinema Navigation Rail (Desktop & Smart TV) */}
      <aside
        aria-label="قائمة التنقل الرئيسية"
        className={`hidden md:flex sticky top-0 h-screen w-[86px] shrink-0 flex-col items-center justify-between border-l ${template.borderClass} ${template.railBg} py-4 px-2 z-40`}
      >
        <div className="flex flex-col items-center gap-4 w-full">
          {/* Brand Mark */}
          <button
            type="button"
            onClick={handleGoHome}
            aria-label={`الرئيسية ${siteName}`}
            className={`flex flex-col items-center gap-1 rounded-2xl p-1 focus:outline-none focus-visible:ring-2 ${accent.ring}`}
          >
            {!brandIconFailed ? (
              <img
                src={brandIconSrc}
                alt={siteBrandTag}
                referrerPolicy="no-referrer"
                onError={() => setBrandIconFailed(true)}
                className="h-11 w-11 rounded-2xl object-cover ring-1 ring-white/15 shadow-lg shadow-black/50"
              />
            ) : (
              <div className={`flex h-11 w-11 items-center justify-center rounded-2xl ${accent.solidBg} text-lg font-extrabold text-white`}>
                {siteName.slice(0, 1)}
              </div>
            )}
            <span
              dir="ltr"
              className={`font-display text-[10px] leading-tight font-extrabold tracking-wide whitespace-nowrap ${accent.textLight}`}
            >
              {siteBrandTag}
            </span>
          </button>

          {/* Primary TV Rail Destinations */}
          <nav aria-label="الأقسام" className="flex flex-col items-center gap-1.5 w-full mt-1">
            <button
              type="button"
              onClick={handleGoHome}
              className={`ui-moment-nav flex w-full flex-col items-center justify-center gap-1 rounded-2xl py-2.5 text-[11px] font-bold transition-all focus:outline-none focus-visible:ring-2 ${accent.ring} ${
                tvScreen === 'home' && viewMode === 'browse' && !searchResults
                  ? `${accent.solidBg} text-white shadow-lg shadow-black/60`
                  : 'text-slate-400 hover:bg-white/6 hover:text-white'
              }`}
            >
              <Home className="h-5 w-5" />
              <span className="whitespace-nowrap">الرئيسية</span>
            </button>

            <button
              type="button"
              onClick={() => void handleJumpToBein()}
              className={`ui-moment-nav flex w-full flex-col items-center justify-center gap-1 rounded-2xl py-2.5 text-[11px] font-bold transition-all focus:outline-none focus-visible:ring-2 ${accent.ring} ${
                isBeinActive
                  ? `${accent.solidBg} text-white shadow-lg shadow-black/60`
                  : 'text-slate-400 hover:bg-white/6 hover:text-white'
              }`}
            >
              <Trophy className="h-5 w-5" />
              <span className="whitespace-nowrap">beIN</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setViewMode('browse');
                setTvScreen('player');
                setSearchQuery('');
                setSearchResults(null);
                setKind('tv');
                if (activeTopicId === 'bein_sport') {
                  const alt = visibleTopics.find((t) => t.id === 'hot_now')?.id || 'hot_now';
                  setActiveTopicId(alt);
                  void loadChannelsForTopic(alt, 'tv', false, false, false);
                }
              }}
              className={`ui-moment-nav flex w-full flex-col items-center justify-center gap-1 rounded-2xl py-2.5 text-[11px] font-bold transition-all focus:outline-none focus-visible:ring-2 ${accent.ring} ${
                tvScreen === 'player' &&
                kind === 'tv' &&
                viewMode === 'browse' &&
                !isBeinActive &&
                !searchResults
                  ? `${accent.solidBg} text-white shadow-lg shadow-black/60`
                  : 'text-slate-400 hover:bg-white/6 hover:text-white'
              }`}
            >
              <Tv className="h-5 w-5" />
              <span className="whitespace-nowrap">القنوات</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setViewMode('browse');
                setTvScreen('player');
                setSearchQuery('');
                setSearchResults(null);
                setKind('radio');
              }}
              className={`ui-moment-nav flex w-full flex-col items-center justify-center gap-1 rounded-2xl py-2.5 text-[11px] font-bold transition-all focus:outline-none focus-visible:ring-2 ${accent.ring} ${
                kind === 'radio' && viewMode === 'browse'
                  ? `${accent.solidBg} text-white shadow-lg shadow-black/60`
                  : 'text-slate-400 hover:bg-white/6 hover:text-white'
              }`}
            >
              <Radio className="h-5 w-5" />
              <span className="whitespace-nowrap">الإذاعة</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSearchResults(null);
                setTvScreen('player');
                setViewMode('favorites');
              }}
              className={`ui-moment-nav flex w-full flex-col items-center justify-center gap-1 rounded-2xl py-2.5 text-[11px] font-bold transition-all focus:outline-none focus-visible:ring-2 ${accent.ring} ${
                viewMode === 'favorites'
                  ? `${accent.solidBg} text-white shadow-lg shadow-black/60`
                  : 'text-slate-400 hover:bg-white/6 hover:text-white'
              }`}
            >
              <Star className="h-5 w-5" />
              <span className="whitespace-nowrap">المفضلة</span>
            </button>
          </nav>
        </div>

        {/* Bottom Utility Actions */}
        <div className="flex flex-col items-center gap-2 w-full">
          <button
            type="button"
            aria-label="بحث"
            onClick={openSearch}
            className={`flex w-full flex-col items-center justify-center gap-1 rounded-2xl py-2.5 text-[11px] font-bold transition-colors focus:outline-none focus-visible:ring-2 ${accent.ring} ${
              searchOpen || searchQuery
                ? `${accent.softBg} ${accent.textLight}`
                : 'text-slate-400 hover:bg-white/6 hover:text-white'
            }`}
          >
            <Search className="h-5 w-5" />
            <span>بحث</span>
          </button>

          <button
            type="button"
            aria-label="تحديث القنوات"
            onClick={() => void handleForceSync()}
            disabled={syncingAll}
            className={`flex w-full flex-col items-center justify-center gap-1 rounded-2xl ${accent.softBg} py-2.5 text-[11px] font-bold ${accent.textLight} ${accent.solidHover} hover:text-white transition-colors disabled:opacity-50`}
          >
            <RefreshCw className={`h-5 w-5 ${syncingAll ? 'animate-spin' : ''}`} />
            <span>تحديث</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Compact Mobile Top Header */}
        <header className={`sticky top-0 z-40 flex h-[54px] items-center justify-between gap-3 border-b ${template.borderClass} ${template.headerBg} px-4 backdrop-blur-md md:hidden`}>
          <button
            type="button"
            onClick={handleGoHome}
            className="flex items-center gap-2 whitespace-nowrap shrink-0 text-white"
          >
            {!brandIconFailed && (
              <img
                src={brandIconSrc}
                alt=""
                referrerPolicy="no-referrer"
                onError={() => setBrandIconFailed(true)}
                className="h-8 w-8 rounded-lg object-cover ring-1 ring-white/15"
              />
            )}
            <span className="font-display text-base font-extrabold tracking-tight">
              {siteName} <span className={accent.text}>· {siteBrandTag}</span>
            </span>
          </button>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              aria-label="بحث"
              onClick={openSearch}
              className={`flex h-9 w-9 items-center justify-center rounded-xl transition-colors ${
                searchOpen || searchQuery
                  ? `${accent.softBg} ${accent.text}`
                  : 'bg-[#141524] text-slate-300'
              }`}
            >
              <Search className="h-4 w-4" />
            </button>

            <button
              type="button"
              aria-label="تحديث"
              onClick={() => void handleForceSync()}
              disabled={syncingAll}
              className={`flex h-9 items-center gap-1 whitespace-nowrap rounded-xl ${accent.solidBg} px-3 text-xs font-bold text-white disabled:opacity-60`}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncingAll ? 'animate-spin' : ''}`} />
              <span>تحديث</span>
            </button>
          </div>
        </header>

        {/* Collapsible Search Drawer (Desktop & Mobile) */}
        {(searchOpen || searchQuery) && (
          <div className="sticky top-[54px] md:top-0 z-30 border-b border-white/8 bg-[#0E0F1B]/95 backdrop-blur-md px-4 py-2.5 sm:px-6">
            <div className="mx-auto relative max-w-[1440px]">
              <Search className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ابحث عن قناة beIN Sports أو أي قناة..."
                className="w-full rounded-xl border border-white/10 bg-[#080910] py-2.5 pr-10 pl-10 text-sm text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none"
              />
              <button
                type="button"
                aria-label="إغلاق البحث"
                onClick={() => {
                  setSearchQuery('');
                  setSearchResults(null);
                  setSearchOpen(false);
                }}
                className="absolute left-3 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* Main Workspace */}
        <main className="mx-auto flex w-full max-w-[1480px] flex-1 flex-col gap-5 sm:px-5 sm:py-4 lg:px-6">
          {errorMessage && (
            <div className="mx-4 sm:mx-0 mt-2 sm:mt-0 flex items-center justify-between gap-3 rounded-xl bg-[#131424] border border-white/10 px-4 py-2.5 text-xs text-slate-200">
              <span>{errorMessage}</span>
              <button
                type="button"
                onClick={() => void handleForceSync()}
                className={`shrink-0 rounded-lg ${accent.solidBg} px-3 py-1 font-bold text-white`}
              >
                إعادة المحاولة
              </button>
            </div>
          )}

          {tvScreen === 'home' && !searchResults ? (
            <AndroidTvHome
              siteConfig={siteConfig}
              featuredChannel={featuredHeroChannel}
              beinChannels={filteredBeinRow}
              featuredRowChannels={featuredRowChannels}
              topics={visibleTopics}
              favoriteIds={favoriteIds}
              loading={loadingChannels || loadingTopics}
              onWatchChannel={(ch) => void selectChannel(ch, false)}
              onOpenServersForChannel={(ch) => void selectChannel(ch, true)}
              onSelectTopic={handleSelectTopic}
              onToggleFavorite={handleToggleFavorite}
              onPrefetchChannel={handlePrefetchChannel}
            />
          ) : (
            <>
              {/* Desktop Compact Smart TV Title & beIN Quick Switcher */}
              {kind === 'tv' && sportsQuickTopics.length > 0 && (
                <div className="hidden md:flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <h1 className="font-display text-lg font-extrabold tracking-tight text-white whitespace-nowrap">
                      {siteName} <span className={accent.text}>· {siteBrandTag}</span>
                    </h1>
                    <span className="text-slate-600" aria-hidden="true">·</span>
                    <span className="text-xs font-medium text-slate-400 truncate">
                      {activeTopicName}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 overflow-x-auto scrollbar-none">
                    {sportsQuickTopics.map((topic) => {
                      const selected =
                        viewMode === 'browse' && !searchResults && activeTopicId === topic.id;
                      return (
                        <button
                          key={`quick_${topic.id}`}
                          type="button"
                          onClick={() => handleSelectTopic(topic.id)}
                          className={`shrink-0 whitespace-nowrap rounded-xl border px-3.5 py-1.5 text-xs font-bold transition-all focus:outline-none focus-visible:ring-2 ${accent.ring} ${
                            selected
                              ? `${accent.border} ${accent.solidBg} text-white`
                              : 'border-white/10 bg-[#121320] text-slate-300 hover:border-white/25 hover:text-white'
                          }`}
                        >
                          {topic.id === 'bein_sport' ? 'beIN Sports' : topic.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Full-Width Smart TV Cinema Stage (with Top-Right Watermark & Smart ABR) */}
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
                hasPrevChannel={hasPrevChannel}
                hasNextChannel={hasNextChannel}
                onPrevChannel={handlePrevChannel}
                onNextChannel={handleNextChannel}
                onBackToHome={handleGoHome}
                siteConfig={siteConfig}
                onSelectChannel={(selected) => void selectChannel(selected, false)}
                onSelectSource={(idx) => setActiveSourceIndex(idx)}
                onRefreshStreams={() => {
                  if (activeChannel) {
                    void selectChannel(activeChannel, true);
                  }
                }}
                onFatalStreamError={() => {
                  if (activeChannelRef.current) {
                    void selectChannel(activeChannelRef.current, true, true);
                  }
                }}
                onToggleFavorite={handleToggleFavorite}
              />

              {/* Horizontal Smart TV Bouquets Rail */}
              <CategorySidebar
                kind={kind}
                topics={visibleTopics}
                activeTopicId={activeTopicId}
                loading={loadingTopics}
                onSelectTopic={handleSelectTopic}
              />

              {/* Channels Leanback Grid */}
              <section className="px-4 sm:px-0 pb-6 space-y-3.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <h2 className="font-display text-base sm:text-lg font-bold text-white">
                      {activeTopicName}
                    </h2>
                    <span className="text-xs text-slate-400 font-mono-num">
                      · {searching ? 'جارٍ البحث...' : `${displayedChannels.length} قناة`}
                    </span>
                  </div>
                </div>

                {(loadingChannels && searchResults === null && viewMode === 'browse') || searching ? (
                  <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                    {Array.from({ length: 10 }).map((_, idx) => (
                      <div
                        key={idx}
                        className="h-44 animate-pulse rounded-2xl bg-[#121320]"
                      />
                    ))}
                  </div>
                ) : displayedChannels.length === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-2xl border border-white/8 bg-[#121320] py-12 px-4 text-center">
                    <Tv className="mb-2 h-7 w-7 text-slate-600" />
                    <p className="text-sm font-semibold text-slate-200">
                      {viewMode === 'favorites' ? 'لا توجد قنوات مفضلة' : 'لا توجد قنوات متاحة'}
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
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
            </>
          )}
        </main>

        {/* Site Copyright Footer */}
        <footer className={`mt-auto border-t ${template.borderClass} px-4 py-4 text-center text-xs text-slate-400`}>
          <p className="font-medium tracking-wide">{copyrightText}</p>
        </footer>
      </div>

      {/* Mobile Bottom 4-Tab Thumb Bar */}
      <nav
        aria-label="التنقل السفلي"
        className={`fixed bottom-0 inset-x-0 z-40 grid grid-cols-4 border-t ${template.borderClass} ${template.headerBg} backdrop-blur-md md:hidden pb-[env(safe-area-inset-bottom)]`}
      >
        <button
          type="button"
          onClick={handleGoHome}
          className={`flex flex-col items-center justify-center gap-1 min-h-[54px] text-[11px] font-bold ${
            tvScreen === 'home' && viewMode === 'browse' ? accent.text : 'text-slate-400'
          }`}
        >
          <Home className="h-5 w-5" />
          <span>الرئيسية</span>
        </button>

        <button
          type="button"
          onClick={() => void handleJumpToBein()}
          className={`flex flex-col items-center justify-center gap-1 min-h-[54px] text-[11px] font-bold ${
            isBeinActive ? accent.text : 'text-slate-400'
          }`}
        >
          <Trophy className="h-5 w-5" />
          <span>beIN</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setViewMode('browse');
            setTvScreen('player');
            setSearchQuery('');
            setSearchResults(null);
            setKind('radio');
          }}
          className={`flex flex-col items-center justify-center gap-1 min-h-[54px] text-[11px] font-bold ${
            kind === 'radio' && viewMode === 'browse' ? accent.text : 'text-slate-400'
          }`}
        >
          <Radio className="h-5 w-5" />
          <span>الإذاعة</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setTvScreen('player');
            setViewMode('favorites');
          }}
          className={`flex flex-col items-center justify-center gap-1 min-h-[54px] text-[11px] font-bold ${
            viewMode === 'favorites' ? accent.text : 'text-slate-400'
          }`}
        >
          <Star className="h-5 w-5" />
          <span>المفضلة</span>
        </button>
      </nav>
    </div>
  );
}
