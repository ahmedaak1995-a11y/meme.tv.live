import { signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  ADMIN_EMAIL,
  OperationType,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
} from '../firebase';
import type { BroadcastChannel } from '../types/broadcast';
import type {
  AdminSiteConfig,
  BeinRepairSummary,
  ChannelOverrideEntry,
  CustomChannelEntry,
  ExtraServerEntry,
  PublicSiteConfig,
} from '../types/config';

const PUBLIC_SCHEMA_VERSION = 1;

export function isAuthorizedAdminUser(user: User | null | undefined): boolean {
  if (!user || !user.email) return false;
  return user.email.toLowerCase() === ADMIN_EMAIL.toLowerCase() && user.emailVerified === true;
}

export async function signInAdminWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutCloud(): Promise<void> {
  await signOut(auth);
}

function maskApiKey(raw?: string): string {
  const clean = (raw || '').trim();
  if (!clean) return 'not-set';
  if (clean.length <= 12) return `${clean.slice(0, 4)}••••`;
  return `${clean.slice(0, 8)}••••${clean.slice(-4)}`;
}

function buildPublicConfigPayload(config: Partial<PublicSiteConfig>): Record<string, unknown> {
  const now = new Date().toISOString();
  const payload: Record<string, unknown> = {
    siteName: String(config.siteName || 'ميمي').slice(0, 60),
    siteBrandTag: String(config.siteBrandTag || 'MEMI TV').slice(0, 40),
    fgCode: String(config.fgCode || '232425').slice(0, 40),
    schemaVersion: PUBLIC_SCHEMA_VERSION,
    updatedAt: now,
  };

  if (config.siteSubtitle !== undefined) payload.siteSubtitle = String(config.siteSubtitle).slice(0, 260);
  if (config.copyrightText !== undefined) payload.copyrightText = String(config.copyrightText).slice(0, 180);
  if (config.logoUrl !== undefined) payload.logoUrl = String(config.logoUrl).slice(0, 1024);
  if (config.heroTitle !== undefined) payload.heroTitle = String(config.heroTitle).slice(0, 120);
  if (config.heroSubtitle !== undefined) payload.heroSubtitle = String(config.heroSubtitle).slice(0, 300);
  if (config.siteTemplate !== undefined) payload.siteTemplate = String(config.siteTemplate).slice(0, 40);
  if (config.accentPreset !== undefined) payload.accentPreset = String(config.accentPreset).slice(0, 30);
  if (typeof config.motionEnabled === 'boolean') payload.motionEnabled = config.motionEnabled;
  if (config.defaultEngine !== undefined) payload.defaultEngine = String(config.defaultEngine).slice(0, 30);
  if (typeof config.smartAbrEnabled === 'boolean') payload.smartAbrEnabled = config.smartAbrEnabled;
  if (config.maxQualityCap !== undefined) payload.maxQualityCap = String(config.maxQualityCap).slice(0, 20);
  if (typeof config.autoFailoverEnabled === 'boolean') payload.autoFailoverEnabled = config.autoFailoverEnabled;
  if (typeof config.lockPlayingStream === 'boolean') payload.lockPlayingStream = config.lockPlayingStream;
  if (typeof config.watchdogEnabled === 'boolean') payload.watchdogEnabled = config.watchdogEnabled;
  if (typeof config.fastScanEnabled === 'boolean') payload.fastScanEnabled = config.fastScanEnabled;
  if (typeof config.prefetchOnHoverEnabled === 'boolean') {
    payload.prefetchOnHoverEnabled = config.prefetchOnHoverEnabled;
  }
  if (typeof config.autoPlayOnSelect === 'boolean') payload.autoPlayOnSelect = config.autoPlayOnSelect;
  if (typeof config.defaultMuted === 'boolean') payload.defaultMuted = config.defaultMuted;
  if (typeof config.syncIntervalSeconds === 'number' && Number.isFinite(config.syncIntervalSeconds)) {
    payload.syncIntervalSeconds = Math.max(10, Math.min(600, Math.round(config.syncIntervalSeconds)));
  }
  if (config.defaultTopicId !== undefined) payload.defaultTopicId = String(config.defaultTopicId).slice(0, 80);
  if (Array.isArray(config.pinnedTopicIds)) payload.pinnedTopicIds = config.pinnedTopicIds.slice(0, 60);
  if (Array.isArray(config.hiddenTopicIds)) payload.hiddenTopicIds = config.hiddenTopicIds.slice(0, 250);
  if (Array.isArray(config.hiddenChannelIds)) payload.hiddenChannelIds = config.hiddenChannelIds.slice(0, 500);
  if (Array.isArray(config.featuredChannelIds)) payload.featuredChannelIds = config.featuredChannelIds.slice(0, 60);
  if (typeof config.watermarkEnabled === 'boolean') payload.watermarkEnabled = config.watermarkEnabled;
  if (config.watermarkUrl !== undefined) payload.watermarkUrl = String(config.watermarkUrl).slice(0, 1024);
  if (config.watermarkPosition !== undefined) payload.watermarkPosition = String(config.watermarkPosition).slice(0, 30);
  if (typeof config.watermarkOpacity === 'number' && Number.isFinite(config.watermarkOpacity)) {
    payload.watermarkOpacity = Math.max(0, Math.min(1, config.watermarkOpacity));
  }
  if (typeof config.overlayTextEnabled === 'boolean') payload.overlayTextEnabled = config.overlayTextEnabled;
  if (config.overlayText !== undefined) payload.overlayText = String(config.overlayText).slice(0, 320);

  return payload;
}

function isSafeDocId(id: string): boolean {
  return /^[a-zA-Z0-9._-]{1,120}$/.test(id);
}

export interface CloudCatalogSnapshot {
  configPatch: Partial<PublicSiteConfig> | null;
  channelOverrides: Record<string, ChannelOverrideEntry>;
  customChannels: CustomChannelEntry[];
  extraServers: Record<string, ExtraServerEntry[]>;
  updatedAt: string | null;
}

export async function loadPublicConfigFromCloud(): Promise<CloudCatalogSnapshot | null> {
  try {
    const [cfgSnap, ovSnap, customSnap, extraSnap] = await Promise.all([
      getDoc(doc(db, 'config', 'public')),
      getDocs(query(collection(db, 'channelOverrides'), limit(250))),
      getDocs(query(collection(db, 'customChannels'), limit(150))),
      getDocs(query(collection(db, 'extraServers'), limit(200))),
    ]);

    const configData = cfgSnap.exists() ? (cfgSnap.data() as Record<string, unknown>) : null;
    if (!configData && ovSnap.empty && customSnap.empty && extraSnap.empty) {
      return null;
    }

    const channelOverrides: Record<string, ChannelOverrideEntry> = {};
    ovSnap.forEach((d) => {
      const data = d.data() as ChannelOverrideEntry;
      if (data?.channelId) {
        channelOverrides[data.channelId] = data;
      }
    });

    const customChannels: CustomChannelEntry[] = [];
    customSnap.forEach((d) => {
      const data = d.data() as CustomChannelEntry & { updatedAt?: string };
      if (data?.id && Array.isArray(data.servers) && data.servers.length > 0) {
        customChannels.push({
          id: data.id,
          name: data.name,
          topicId: data.topicId,
          type: data.type === 'radio' ? 'radio' : 'tv',
          logoUrl: data.logoUrl || '',
          featured: Boolean(data.featured),
          servers: data.servers,
        });
      }
    });

    const extraServers: Record<string, ExtraServerEntry[]> = {};
    extraSnap.forEach((d) => {
      const data = d.data() as { channelId?: string; servers?: ExtraServerEntry[] };
      if (data?.channelId && Array.isArray(data.servers)) {
        extraServers[data.channelId] = data.servers;
      }
    });

    let configPatch: Partial<PublicSiteConfig> | null = null;
    let updatedAt: string | null = null;
    if (configData) {
      const { schemaVersion: _sv, updatedAt: uAt, ...rest } = configData;
      void _sv;
      updatedAt = typeof uAt === 'string' ? uAt : null;
      configPatch = rest as Partial<PublicSiteConfig>;
    }

    return {
      configPatch,
      channelOverrides,
      customChannels,
      extraServers,
      updatedAt,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'config/public');
    return null;
  }
}

export async function syncAllAdminDataToCloud(
  config: AdminSiteConfig | PublicSiteConfig,
  beinSummary?: BeinRepairSummary | null
): Promise<{
  ok: boolean;
  overridesCount: number;
  customChannelsCount: number;
  extraServerGroupsCount: number;
  updatedAt: string;
}> {
  if (!isAuthorizedAdminUser(auth.currentUser)) {
    throw new Error('يجب تسجيل الدخول بحساب Google المسؤول الموثّق أولاً');
  }

  const now = new Date().toISOString();
  const overridesEntries = Object.entries(config.channelOverrides || {}).filter(([id]) => isSafeDocId(id));
  const customChannels = (config.customChannels || []).filter((c) => isSafeDocId(c.id) && c.servers?.length > 0);
  const extraEntries = Object.entries(config.extraServers || {}).filter(
    ([id, list]) => isSafeDocId(id) && Array.isArray(list)
  );

  try {
    const batch = writeBatch(db);
    let ops = 0;

    // 1. Public config (strictly zero secrets)
    batch.set(doc(db, 'config', 'public'), buildPublicConfigPayload(config));
    ops += 1;

    // 2. Admin metadata (masked hint only)
    const xApiKey = 'xApiKey' in config ? config.xApiKey : undefined;
    batch.set(doc(db, 'config', 'admin'), {
      adminEmail: auth.currentUser?.email || ADMIN_EMAIL,
      xApiKeyHint: maskApiKey(xApiKey),
      syncStatus: 'synced',
      totalOverrides: overridesEntries.length,
      totalCustomChannels: customChannels.length,
      totalExtraServerGroups: extraEntries.length,
      updatedAt: now,
    });
    ops += 1;

    // 3. Channel overrides (capped safely under batch limit)
    for (const [channelId, ov] of overridesEntries.slice(0, 180)) {
      if (ops >= 450) break;
      const docData: Record<string, unknown> = {
        channelId,
        updatedAt: ov.updatedAt || now,
      };
      if (ov.name) docData.name = String(ov.name).slice(0, 120);
      if (ov.logoUrl !== undefined) docData.logoUrl = String(ov.logoUrl).slice(0, 1024);
      if (ov.preferredEngine) docData.preferredEngine = String(ov.preferredEngine).slice(0, 30);
      batch.set(doc(db, 'channelOverrides', channelId), docData);
      ops += 1;
    }

    // 4. Custom channels
    for (const ch of customChannels.slice(0, 80)) {
      if (ops >= 450) break;
      batch.set(doc(db, 'customChannels', ch.id), {
        id: ch.id,
        name: String(ch.name).slice(0, 120),
        topicId: String(ch.topicId || 'bein_sport').slice(0, 80),
        type: ch.type === 'radio' ? 'radio' : 'tv',
        logoUrl: String(ch.logoUrl || '').slice(0, 1024),
        featured: Boolean(ch.featured),
        servers: ch.servers.slice(0, 16),
        updatedAt: now,
      });
      ops += 1;
    }

    // 5. Extra servers
    for (const [channelId, list] of extraEntries.slice(0, 120)) {
      if (ops >= 450) break;
      batch.set(doc(db, 'extraServers', channelId), {
        channelId,
        servers: list.slice(0, 24),
        updatedAt: now,
      });
      ops += 1;
    }

    // 6. Optional beIN Sports repair metrics
    if (beinSummary?.channels?.length) {
      for (const ch of beinSummary.channels.slice(0, 50)) {
        if (ops >= 480) break;
        if (!isSafeDocId(ch.channelId)) continue;
        batch.set(doc(db, 'beinStatus', ch.channelId), {
          channelId: ch.channelId,
          name: String(ch.name || ch.channelId).slice(0, 120),
          totalServers: Math.max(0, Math.min(200, Number(ch.totalServers) || 0)),
          healthyServers: Math.max(0, Math.min(200, Number(ch.healthyServers) || 0)),
          repairedCount: Math.max(0, Math.min(200, Number(ch.repairedCount) || 0)),
          fastestLatencyMs: Math.max(0, Math.min(60000, Number(ch.fastestLatencyMs) || 0)),
          recommendedEngine: String(ch.recommendedEngine || 'auto').slice(0, 30),
          status: ch.status === 'ready' || ch.status === 'fallback' ? ch.status : 'empty',
          updatedAt: now,
        });
        ops += 1;
      }
    }

    await batch.commit();

    return {
      ok: true,
      overridesCount: overridesEntries.length,
      customChannelsCount: customChannels.length,
      extraServerGroupsCount: extraEntries.length,
      updatedAt: now,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'config/public');
    throw error;
  }
}

export async function syncSingleChannelOverrideToCloud(override: ChannelOverrideEntry): Promise<void> {
  if (!isAuthorizedAdminUser(auth.currentUser) || !isSafeDocId(override.channelId)) return;
  try {
    const batch = writeBatch(db);
    const docData: Record<string, unknown> = {
      channelId: override.channelId,
      updatedAt: override.updatedAt || new Date().toISOString(),
    };
    if (override.name) docData.name = String(override.name).slice(0, 120);
    if (override.logoUrl !== undefined) docData.logoUrl = String(override.logoUrl).slice(0, 1024);
    if (override.preferredEngine) docData.preferredEngine = String(override.preferredEngine).slice(0, 30);
    batch.set(doc(db, 'channelOverrides', override.channelId), docData);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `channelOverrides/${override.channelId}`);
  }
}

export async function deleteChannelOverrideFromCloud(channelId: string): Promise<void> {
  if (!isAuthorizedAdminUser(auth.currentUser) || !isSafeDocId(channelId)) return;
  try {
    await deleteDoc(doc(db, 'channelOverrides', channelId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `channelOverrides/${channelId}`);
  }
}

export async function deleteCustomChannelFromCloud(channelId: string): Promise<void> {
  if (!isAuthorizedAdminUser(auth.currentUser) || !isSafeDocId(channelId)) return;
  try {
    await deleteDoc(doc(db, 'customChannels', channelId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `customChannels/${channelId}`);
  }
}

export async function syncExtraServersForChannelToCloud(
  channelId: string,
  servers: ExtraServerEntry[]
): Promise<void> {
  if (!isAuthorizedAdminUser(auth.currentUser) || !isSafeDocId(channelId)) return;
  try {
    if (servers.length === 0) {
      await deleteDoc(doc(db, 'extraServers', channelId));
      return;
    }
    const batch = writeBatch(db);
    batch.set(doc(db, 'extraServers', channelId), {
      channelId,
      servers: servers.slice(0, 24),
      updatedAt: new Date().toISOString(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `extraServers/${channelId}`);
  }
}

export async function loadUserFavoritesFromCloud(userId: string): Promise<BroadcastChannel[]> {
  if (!auth.currentUser || auth.currentUser.uid !== userId) return [];
  try {
    const q = query(
      collection(db, 'users', userId, 'favorites'),
      where('userId', '==', userId),
      limit(100)
    );
    const snap = await getDocs(q);
    const out: BroadcastChannel[] = [];
    snap.forEach((d) => {
      const data = d.data() as {
        channelId?: string;
        name?: string;
        topicId?: string;
        type?: 'tv' | 'radio';
        logoUrl?: string;
      };
      if (data?.channelId && data?.name) {
        out.push({
          id: data.channelId,
          name: data.name,
          topicId: data.topicId || 'bein_sport',
          type: data.type === 'radio' ? 'radio' : 'tv',
          logoUrl: data.logoUrl || '',
          rawUrl: '',
          agent: '',
          backupRaw: '',
          sources: [],
        });
      }
    });
    return out;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${userId}/favorites`);
    return [];
  }
}

export async function saveUserFavoriteToCloud(
  userId: string,
  channel: BroadcastChannel,
  add: boolean
): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== userId || !isSafeDocId(channel.id)) return;
  const ref = doc(db, 'users', userId, 'favorites', channel.id);
  try {
    if (!add) {
      await deleteDoc(ref);
      return;
    }
    const batch = writeBatch(db);
    batch.set(ref, {
      userId,
      channelId: channel.id,
      name: String(channel.name || channel.id).slice(0, 120),
      topicId: String(channel.topicId || 'bein_sport').slice(0, 80),
      type: channel.type === 'radio' ? 'radio' : 'tv',
      logoUrl: String(channel.logoUrl || '').slice(0, 1024),
      addedAt: new Date().toISOString(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, add ? OperationType.WRITE : OperationType.DELETE, `users/${userId}/favorites/${channel.id}`);
  }
}
