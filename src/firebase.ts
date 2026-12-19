import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getDocs,
  getFirestore,
  onSnapshot,
  serverTimestamp,
  setDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import type { BroadcastChannel, PlayerEngineId } from './types/broadcast';
import type { ChannelOverrideEntry, CustomChannelEntry, PublicSiteConfig } from './types/config';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
// Critical: always use the explicit named database ID provisioned for this applet
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const BOOTSTRAP_ADMIN_EMAIL = 'ahmed.aak.1995@gmail.com';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: Array<{
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  return errInfo;
}

export function describeFirestoreErrorAr(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  const lower = raw.toLowerCase();
  if (lower.includes('permission-denied') || lower.includes('missing or insufficient permissions')) {
    return 'صلاحية الكتابة مرفوضة: تأكد من تسجيل الدخول بحساب Google المسؤول المعتمد (' + BOOTSTRAP_ADMIN_EMAIL + ')';
  }
  if (lower.includes('unauthenticated')) {
    return 'انتهت جلسة Google — أعد تسجيل الدخول بحساب المسؤول';
  }
  if (lower.includes('offline') || lower.includes('unavailable')) {
    return 'تعذر الوصول إلى قاعدة البيانات السحابية — تحقق من الاتصال بالإنترنت';
  }
  if (lower.includes('invalid-argument') || lower.includes('exceeds')) {
    return 'أحد الحقول غير مطابق لقواعد التحقق في قاعدة البيانات — راجع القيم والروابط';
  }
  if (lower.includes('resource-exhausted') || lower.includes('quota')) {
    return 'تم الوصول للحد المؤقت لطلبات قاعدة البيانات السحابية — حاول بعد قليل';
  }
  return `خطأ في المزامنة السحابية: ${raw.slice(0, 140)}`;
}

export async function testFirestoreConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration (client offline).');
      return false;
    }
    return true; // Expected if test/connection doc doesn't exist yet or rules block missing doc
  }
}

export function isVerifiedAdminUser(user: User | null): boolean {
  if (!user) return false;
  return Boolean(
    user.emailVerified &&
      user.email &&
      user.email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase()
  );
}

export async function signInWithGoogleAccount(): Promise<User> {
  const cred = await signInWithPopup(auth, googleProvider);
  return cred.user;
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}

export function observeAuth(callback: (user: User | null) => void): Unsubscribe {
  return onAuthStateChanged(auth, callback);
}

function sanitizeUrlForFirestore(val: string | undefined): string {
  if (!val) return '';
  const trimmed = val.trim();
  if (trimmed.length > 512) return '';
  if (trimmed.startsWith('data:')) return '';
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) return trimmed;
  return '';
}

function clampNum(v: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

/**
 * Subscribe to the single compact public siteConfig/main document (1 read on load + live sync).
 */
export function subscribeSiteConfig(
  onUpdate: (partial: Partial<PublicSiteConfig>) => void
): Unsubscribe {
  const ref = doc(db, 'siteConfig', 'main');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data() as Record<string, unknown>;
      const clean: Partial<PublicSiteConfig> = {};
      const assign = <K extends keyof PublicSiteConfig>(key: K, value: unknown) => {
        if (value !== undefined) {
          clean[key] = value as PublicSiteConfig[K];
        }
      };
      assign('siteName', data.siteName);
      assign('siteBrandTag', data.siteBrandTag);
      assign('siteSubtitle', data.siteSubtitle);
      assign('copyrightText', data.copyrightText);
      assign('logoUrl', data.logoUrl);
      assign('splashEnabled', data.splashEnabled);
      assign('splashPosterUrl', data.splashPosterUrl);
      assign('splashDurationMs', data.splashDurationMs);
      assign('heroTitle', data.heroTitle);
      assign('heroSubtitle', data.heroSubtitle);
      assign('siteTemplate', data.siteTemplate);
      assign('accentPreset', data.accentPreset);
      assign('motionEnabled', data.motionEnabled);
      assign('watermarkEnabled', data.watermarkEnabled);
      assign('watermarkUrl', data.watermarkUrl);
      assign('watermarkPosition', data.watermarkPosition);
      assign('watermarkX', data.watermarkX);
      assign('watermarkY', data.watermarkY);
      assign('watermarkOpacity', data.watermarkOpacity);
      assign('watermarkSize', data.watermarkSize);
      assign('watermarkScale', data.watermarkScale);
      assign('watermarkAnimation', data.watermarkAnimation);
      assign('watermarkShowLabel', data.watermarkShowLabel);
      assign('watermarkGlassBox', data.watermarkGlassBox);
      assign('watermarkDisplayMode', data.watermarkDisplayMode);
      assign('watermarkInitialDelaySec', data.watermarkInitialDelaySec);
      assign('watermarkVisibleSec', data.watermarkVisibleSec);
      assign('watermarkHiddenSec', data.watermarkHiddenSec);
      assign('watermarkRepeatCount', data.watermarkRepeatCount);
      assign('watermarkTransition', data.watermarkTransition);
      assign('overlayTextEnabled', data.overlayTextEnabled);
      assign('overlayText', data.overlayText);
      assign('overlayTextStyle', data.overlayTextStyle);
      assign('overlayTextAnimation', data.overlayTextAnimation);
      assign('overlayTextPosition', data.overlayTextPosition);
      assign('overlayTextX', data.overlayTextX);
      assign('overlayTextY', data.overlayTextY);
      assign('overlayTextSize', data.overlayTextSize);
      assign('overlayTextColor', data.overlayTextColor);
      assign('overlayTextBgColor', data.overlayTextBgColor);
      assign('overlayTextBgOpacity', data.overlayTextBgOpacity);
      assign('overlayTextOpacity', data.overlayTextOpacity);
      assign('overlayTextBold', data.overlayTextBold);
      assign('overlayTextDirection', data.overlayTextDirection);
      assign('overlayTextDisplayMode', data.overlayTextDisplayMode);
      assign('overlayTextInitialDelaySec', data.overlayTextInitialDelaySec);
      assign('overlayTextVisibleSec', data.overlayTextVisibleSec);
      assign('overlayTextHiddenSec', data.overlayTextHiddenSec);
      assign('overlayTextRepeatCount', data.overlayTextRepeatCount);
      assign('overlayTextTransition', data.overlayTextTransition);
      assign('overlayTextSpeedSec', data.overlayTextSpeedSec);
      assign('overlayTextCues', data.overlayTextCues);
      assign('defaultEngine', data.defaultEngine);
      assign('smartAbrEnabled', data.smartAbrEnabled);
      assign('maxQualityCap', data.maxQualityCap);
      assign('autoFailoverEnabled', data.autoFailoverEnabled);
      assign('lockPlayingStream', data.lockPlayingStream);
      assign('watchdogEnabled', data.watchdogEnabled);
      assign('fastScanEnabled', data.fastScanEnabled);
      assign('prefetchOnHoverEnabled', data.prefetchOnHoverEnabled);
      assign('autoPlayOnSelect', data.autoPlayOnSelect);
      assign('defaultMuted', data.defaultMuted);
      assign('defaultVideoFit', data.defaultVideoFit);
      assign('showPlayerTopBar', data.showPlayerTopBar);
      assign('showPlayerEngineBar', data.showPlayerEngineBar);
      assign('showPlayerDock', data.showPlayerDock);
      assign('showPlayerBottomControls', data.showPlayerBottomControls);
      assign('allowFullscreen', data.allowFullscreen);
      assign('allowPiP', data.allowPiP);
      assign('allowFitToggle', data.allowFitToggle);
      assign('allowVolumeControl', data.allowVolumeControl);
      assign('autoHideControlsSec', data.autoHideControlsSec);
      assign('fgCode', data.fgCode);
      assign('autoAcceptTerms', data.autoAcceptTerms);
      assign('syncIntervalSeconds', data.syncIntervalSeconds);
      assign('useFirecrawlIfAvailable', data.useFirecrawlIfAvailable);
      assign('defaultTopicId', data.defaultTopicId);
      assign('pinnedTopicIds', data.pinnedTopicIds);
      assign('hiddenTopicIds', data.hiddenTopicIds);
      assign('hiddenChannelIds', data.hiddenChannelIds);
      assign('featuredChannelIds', data.featuredChannelIds);
      onUpdate(clean);
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, 'siteConfig/main');
    }
  );
}

function sanitizeHexColor(val: string | undefined, fallback: string): string {
  if (!val) return fallback;
  const trimmed = val.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed : fallback;
}

/**
 * Push public site configuration to Firestore (requires verified admin Google sign-in).
 * Never stores base64 images or auth secrets in Firestore.
 */
export async function saveSiteConfigToFirestore(cfg: PublicSiteConfig): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('يجب تسجيل الدخول بحساب Google المسؤول للمزامنة السحابية');

  const safeCues = Array.isArray(cfg.overlayTextCues)
    ? cfg.overlayTextCues.slice(0, 8).map((c, idx) => ({
        id: String(c.id || `cue_${idx + 1}`).slice(0, 48),
        text: String(c.text || '').trim().slice(0, 220),
        startDelaySec: Math.round(clampNum(c.startDelaySec, 0, 3600, 0)),
        durationSec: Math.round(clampNum(c.durationSec, 1, 600, 10)),
        gapSec: Math.round(clampNum(c.gapSec, 0, 1800, 15)),
        repeatCount: Math.round(clampNum(c.repeatCount, 0, 50, 0)),
      }))
    : [];

  const payload = {
    siteName: (cfg.siteName || 'ميمي').slice(0, 40),
    siteBrandTag: (cfg.siteBrandTag || 'MEMI TV').slice(0, 24),
    siteSubtitle: (cfg.siteSubtitle || '').slice(0, 220),
    copyrightText: (cfg.copyrightText || '').slice(0, 140),
    logoUrl: sanitizeUrlForFirestore(cfg.logoUrl),
    splashEnabled: Boolean(cfg.splashEnabled),
    splashPosterUrl: sanitizeUrlForFirestore(cfg.splashPosterUrl),
    splashDurationMs: Math.round(clampNum(cfg.splashDurationMs, 800, 8000, 2600)),
    heroTitle: (cfg.heroTitle || '').slice(0, 80),
    heroSubtitle: (cfg.heroSubtitle || '').slice(0, 240),
    siteTemplate: cfg.siteTemplate || 'android-tv',
    accentPreset: cfg.accentPreset || 'violet',
    motionEnabled: cfg.motionEnabled ?? true,
    watermarkEnabled: Boolean(cfg.watermarkEnabled),
    watermarkUrl: sanitizeUrlForFirestore(cfg.watermarkUrl),
    watermarkPosition: cfg.watermarkPosition || 'top-right',
    watermarkX: Number(clampNum(cfg.watermarkX, 4, 96, 93).toFixed(1)),
    watermarkY: Number(clampNum(cfg.watermarkY, 4, 96, 8).toFixed(1)),
    watermarkOpacity: Number(clampNum(cfg.watermarkOpacity, 0.15, 1, 0.9).toFixed(2)),
    watermarkSize: cfg.watermarkSize || 'md',
    watermarkScale: Number(clampNum(cfg.watermarkScale, 0.35, 3.2, 1).toFixed(2)),
    watermarkAnimation: cfg.watermarkAnimation || 'shine',
    watermarkShowLabel: cfg.watermarkShowLabel ?? true,
    watermarkGlassBox: cfg.watermarkGlassBox ?? true,
    watermarkDisplayMode: cfg.watermarkDisplayMode || 'always',
    watermarkInitialDelaySec: Math.round(clampNum(cfg.watermarkInitialDelaySec, 0, 300, 0)),
    watermarkVisibleSec: Math.round(clampNum(cfg.watermarkVisibleSec, 1, 300, 12)),
    watermarkHiddenSec: Math.round(clampNum(cfg.watermarkHiddenSec, 0, 600, 18)),
    watermarkRepeatCount: Math.round(clampNum(cfg.watermarkRepeatCount, 0, 50, 0)),
    watermarkTransition: cfg.watermarkTransition || 'fade',
    overlayTextEnabled: Boolean(cfg.overlayTextEnabled),
    overlayText: (cfg.overlayText || '').slice(0, 300),
    overlayTextStyle: cfg.overlayTextStyle || 'badge',
    overlayTextAnimation: cfg.overlayTextAnimation || 'marquee',
    overlayTextPosition: cfg.overlayTextPosition || 'bottom-bar',
    overlayTextX: Number(clampNum(cfg.overlayTextX, 4, 96, 50).toFixed(1)),
    overlayTextY: Number(clampNum(cfg.overlayTextY, 4, 96, 86).toFixed(1)),
    overlayTextSize: Math.round(clampNum(cfg.overlayTextSize, 10, 44, 15)),
    overlayTextColor: sanitizeHexColor(cfg.overlayTextColor, '#ffffff'),
    overlayTextBgColor: sanitizeHexColor(cfg.overlayTextBgColor, '#0b0e18'),
    overlayTextBgOpacity: Number(clampNum(cfg.overlayTextBgOpacity, 0, 1, 0.72).toFixed(2)),
    overlayTextOpacity: Number(clampNum(cfg.overlayTextOpacity, 0.15, 1, 0.96).toFixed(2)),
    overlayTextBold: cfg.overlayTextBold ?? true,
    overlayTextDirection: cfg.overlayTextDirection === 'ltr' ? 'ltr' : 'rtl',
    overlayTextDisplayMode: cfg.overlayTextDisplayMode || 'always',
    overlayTextInitialDelaySec: Math.round(clampNum(cfg.overlayTextInitialDelaySec, 0, 300, 0)),
    overlayTextVisibleSec: Math.round(clampNum(cfg.overlayTextVisibleSec, 1, 300, 12)),
    overlayTextHiddenSec: Math.round(clampNum(cfg.overlayTextHiddenSec, 0, 600, 18)),
    overlayTextRepeatCount: Math.round(clampNum(cfg.overlayTextRepeatCount, 0, 50, 0)),
    overlayTextTransition: cfg.overlayTextTransition || 'slide',
    overlayTextSpeedSec: Math.round(clampNum(cfg.overlayTextSpeedSec, 6, 60, 18)),
    overlayTextCues: safeCues,
    defaultEngine: cfg.defaultEngine || 'auto',
    smartAbrEnabled: Boolean(cfg.smartAbrEnabled),
    maxQualityCap: cfg.maxQualityCap || 'auto',
    autoFailoverEnabled: Boolean(cfg.autoFailoverEnabled),
    lockPlayingStream: cfg.lockPlayingStream ?? true,
    watchdogEnabled: cfg.watchdogEnabled ?? true,
    fastScanEnabled: cfg.fastScanEnabled ?? true,
    prefetchOnHoverEnabled: cfg.prefetchOnHoverEnabled ?? true,
    autoPlayOnSelect: cfg.autoPlayOnSelect ?? true,
    defaultMuted: Boolean(cfg.defaultMuted),
    defaultVideoFit: cfg.defaultVideoFit || 'contain',
    showPlayerTopBar: cfg.showPlayerTopBar ?? true,
    showPlayerEngineBar: cfg.showPlayerEngineBar ?? true,
    showPlayerDock: cfg.showPlayerDock ?? true,
    showPlayerBottomControls: cfg.showPlayerBottomControls ?? true,
    allowFullscreen: cfg.allowFullscreen ?? true,
    allowPiP: cfg.allowPiP ?? true,
    allowFitToggle: cfg.allowFitToggle ?? true,
    allowVolumeControl: cfg.allowVolumeControl ?? true,
    autoHideControlsSec: Math.round(clampNum(cfg.autoHideControlsSec, 0, 30, 5)),
    fgCode: (cfg.fgCode || '232425').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || '232425',
    autoAcceptTerms: Boolean(cfg.autoAcceptTerms),
    syncIntervalSeconds: Math.round(clampNum(cfg.syncIntervalSeconds, 20, 600, 45)),
    useFirecrawlIfAvailable: Boolean(cfg.useFirecrawlIfAvailable),
    defaultTopicId: (cfg.defaultTopicId || 'bein_sport').slice(0, 80),
    pinnedTopicIds: (cfg.pinnedTopicIds || []).slice(0, 50),
    hiddenTopicIds: (cfg.hiddenTopicIds || []).slice(0, 250),
    hiddenChannelIds: (cfg.hiddenChannelIds || []).slice(0, 500),
    featuredChannelIds: (cfg.featuredChannelIds || []).slice(0, 40),
    updatedAt: serverTimestamp(),
    updatedBy: user.uid,
  };

  const ref = doc(db, 'siteConfig', 'main');
  try {
    await setDoc(ref, payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'siteConfig/main');
    throw err;
  }
}

const VALID_ENGINES_LIST: PlayerEngineId[] = [
  'auto',
  'hlsjs',
  'shaka',
  'clappr',
  'html5',
  'webplayer',
  'embed',
];

function sanitizeEngine(val: unknown): PlayerEngineId | undefined {
  return typeof val === 'string' && VALID_ENGINES_LIST.includes(val as PlayerEngineId)
    ? (val as PlayerEngineId)
    : undefined;
}

function safeDocIdForOverride(id: string): string {
  return String(id || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 120);
}

/**
 * Subscribe in real time to all admin channel overrides (custom name, icon, best player).
 */
export function subscribeChannelOverrides(
  onUpdate: (overrides: Record<string, ChannelOverrideEntry>) => void
): Unsubscribe {
  const colRef = collection(db, 'channelOverrides');
  return onSnapshot(
    colRef,
    (snap) => {
      const map: Record<string, ChannelOverrideEntry> = {};
      snap.docs.forEach((d) => {
        const data = d.data() as Record<string, unknown>;
        const channelId = typeof data.channelId === 'string' ? data.channelId : d.id;
        const entry: ChannelOverrideEntry = { channelId };
        if (typeof data.name === 'string' && data.name.trim()) {
          entry.name = data.name.trim();
        }
        if (typeof data.logoUrl === 'string' && data.logoUrl.trim()) {
          entry.logoUrl = data.logoUrl.trim();
        }
        const eng = sanitizeEngine(data.preferredEngine);
        if (eng) entry.preferredEngine = eng;
        map[channelId] = entry;
      });
      onUpdate(map);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'channelOverrides');
    }
  );
}

/**
 * Save a single channel override (name, icon URL, preferredEngine) to Firestore.
 */
export async function saveChannelOverrideToFirestore(
  override: ChannelOverrideEntry
): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('يجب تسجيل الدخول بحساب Google المسؤول للمزامنة السحابية');
  const safeId = safeDocIdForOverride(override.channelId);
  if (safeId.length < 2) throw new Error('معرف القناة غير صالح');

  const payload: Record<string, unknown> = {
    channelId: safeId,
    updatedAt: serverTimestamp(),
    updatedBy: user.uid,
  };
  if (override.name && override.name.trim()) {
    payload.name = override.name.trim().slice(0, 120);
  }
  if (override.logoUrl !== undefined && override.logoUrl.trim()) {
    const safeUrl = sanitizeUrlForFirestore(override.logoUrl);
    if (safeUrl) payload.logoUrl = safeUrl;
  }
  const eng = sanitizeEngine(override.preferredEngine);
  if (eng) {
    payload.preferredEngine = eng;
  }

  const ref = doc(db, 'channelOverrides', safeId);
  try {
    await setDoc(ref, payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `channelOverrides/${safeId}`);
    throw err;
  }
}

export async function deleteChannelOverrideFromFirestore(channelId: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('يجب تسجيل الدخول بحساب Google المسؤول للمزامنة السحابية');
  const safeId = safeDocIdForOverride(channelId);
  if (safeId.length < 2) return;
  try {
    await deleteDoc(doc(db, 'channelOverrides', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `channelOverrides/${safeId}`);
    throw err;
  }
}

/**
 * Push all channel overrides in batched writes (safe under Firestore's 500 ops/batch limit).
 */
export async function syncAllChannelOverridesToFirestore(
  overrides: Record<string, ChannelOverrideEntry>
): Promise<number> {
  const user = auth.currentUser;
  if (!user) throw new Error('يجب تسجيل الدخول بحساب Google المسؤول للمزامنة السحابية');
  const entries = Object.values(overrides || {}).filter((o) => {
    const safeId = safeDocIdForOverride(o.channelId);
    return safeId.length >= 2 && (o.name || o.logoUrl || o.preferredEngine);
  });

  const CHUNK_SIZE = 400;
  for (let i = 0; i < entries.length; i += CHUNK_SIZE) {
    const batch = writeBatch(db);
    for (const ov of entries.slice(i, i + CHUNK_SIZE)) {
      const safeId = safeDocIdForOverride(ov.channelId);
      const payload: Record<string, unknown> = {
        channelId: safeId,
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      };
      if (ov.name && ov.name.trim()) payload.name = ov.name.trim().slice(0, 120);
      if (ov.logoUrl && ov.logoUrl.trim()) {
        const safeUrl = sanitizeUrlForFirestore(ov.logoUrl);
        if (safeUrl) payload.logoUrl = safeUrl;
      }
      const eng = sanitizeEngine(ov.preferredEngine);
      if (eng) payload.preferredEngine = eng;
      batch.set(doc(db, 'channelOverrides', safeId), payload);
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'channelOverrides (batch)');
      throw err;
    }
  }
  return entries.length;
}

/**
 * Save / delete a single custom channel doc in Firestore /customChannels/{id}.
 */
export async function saveCustomChannelToFirestore(channel: CustomChannelEntry): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('يجب تسجيل الدخول بحساب Google المسؤول للمزامنة السحابية');
  const safeId = String(channel.id || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  if (safeId.length < 2) throw new Error('معرف القناة المخصصة غير صالح');

  const cleanServers = (channel.servers || []).slice(0, 20).map((s, idx) => ({
    id: String(s.id || `srv_${idx + 1}`).slice(0, 60),
    label: String(s.label || `سيرفر ${idx + 1}`).slice(0, 80),
    url: String(s.url || '').trim().slice(0, 1024),
    format: ['hls', 'dash', 'audio', 'iframe'].includes(s.format) ? s.format : 'hls',
    qualityTag: String(s.qualityTag || 'HD').slice(0, 16),
  }));
  if (cleanServers.length === 0) throw new Error('يجب أن تحتوي القناة على سيرفر واحد على الأقل');

  const payload = {
    id: safeId,
    name: String(channel.name || safeId).trim().slice(0, 80),
    topicId: String(channel.topicId || 'bein_sport').trim().slice(0, 80),
    type: channel.type === 'radio' ? 'radio' : 'tv',
    logoUrl: sanitizeUrlForFirestore(channel.logoUrl),
    featured: Boolean(channel.featured),
    servers: cleanServers,
    updatedAt: serverTimestamp(),
    updatedBy: user.uid,
  };

  try {
    await setDoc(doc(db, 'customChannels', safeId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `customChannels/${safeId}`);
    throw err;
  }
}

export async function deleteCustomChannelFromFirestore(channelId: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('يجب تسجيل الدخول بحساب Google المسؤول للمزامنة السحابية');
  const safeId = String(channelId || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  if (safeId.length < 2) return;
  try {
    await deleteDoc(doc(db, 'customChannels', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `customChannels/${safeId}`);
    throw err;
  }
}

export async function syncAllCustomChannelsToFirestore(
  channels: CustomChannelEntry[]
): Promise<number> {
  let count = 0;
  for (const ch of channels || []) {
    await saveCustomChannelToFirestore(ch);
    count += 1;
  }
  return count;
}

/**
 * Subscribe in real time to admin-added custom channels from Firestore.
 */
export function subscribeCustomChannels(
  onUpdate: (channels: CustomChannelEntry[]) => void
): Unsubscribe {
  const colRef = collection(db, 'customChannels');
  return onSnapshot(
    colRef,
    (snap) => {
      const list: CustomChannelEntry[] = snap.docs
        .map((d) => {
          const data = d.data() as Record<string, unknown>;
          const servers = Array.isArray(data.servers)
            ? (data.servers as CustomChannelEntry['servers'])
            : [];
          if (!data.name || servers.length === 0) return null;
          return {
            id: typeof data.id === 'string' ? data.id : d.id,
            name: String(data.name),
            topicId: typeof data.topicId === 'string' ? data.topicId : 'bein_sport',
            type: data.type === 'radio' ? 'radio' : 'tv',
            logoUrl: typeof data.logoUrl === 'string' ? data.logoUrl : '',
            featured: Boolean(data.featured),
            servers,
          } as CustomChannelEntry;
        })
        .filter((x): x is CustomChannelEntry => x !== null);
      onUpdate(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'customChannels');
    }
  );
}

/**
 * Pull full cloud state (siteConfig/main, customChannels, channelOverrides) from Firestore
 * so /meme can repair/hydrate local server state accurately.
 */
export async function pullFullCloudSnapshotFromFirestore(): Promise<{
  config: Partial<PublicSiteConfig> | null;
  customChannels: CustomChannelEntry[];
  channelOverrides: Record<string, ChannelOverrideEntry>;
}> {
  try {
    const [cfgSnap, customSnap, overrideSnap] = await Promise.all([
      getDocFromServer(doc(db, 'siteConfig', 'main')),
      getDocs(collection(db, 'customChannels')),
      getDocs(collection(db, 'channelOverrides')),
    ]);

    let config: Partial<PublicSiteConfig> | null = null;
    if (cfgSnap.exists()) {
      const raw = { ...(cfgSnap.data() as Record<string, unknown>) };
      delete raw.updatedAt;
      delete raw.updatedBy;
      config = raw as Partial<PublicSiteConfig>;
    }

    const customChannels: CustomChannelEntry[] = customSnap.docs
      .map((d) => {
        const data = d.data() as Record<string, unknown>;
        const servers = Array.isArray(data.servers)
          ? (data.servers as CustomChannelEntry['servers'])
          : [];
        if (!data.name || servers.length === 0) return null;
        return {
          id: typeof data.id === 'string' ? data.id : d.id,
          name: String(data.name),
          topicId: typeof data.topicId === 'string' ? data.topicId : 'bein_sport',
          type: data.type === 'radio' ? 'radio' : 'tv',
          logoUrl: typeof data.logoUrl === 'string' ? data.logoUrl : '',
          featured: Boolean(data.featured),
          servers,
        } as CustomChannelEntry;
      })
      .filter((x): x is CustomChannelEntry => x !== null);

    const channelOverrides: Record<string, ChannelOverrideEntry> = {};
    overrideSnap.docs.forEach((d) => {
      const data = d.data() as Record<string, unknown>;
      const channelId = typeof data.channelId === 'string' ? data.channelId : d.id;
      const entry: ChannelOverrideEntry = { channelId };
      if (typeof data.name === 'string' && data.name.trim()) entry.name = data.name.trim();
      if (typeof data.logoUrl === 'string' && data.logoUrl.trim()) entry.logoUrl = data.logoUrl.trim();
      const eng = sanitizeEngine(data.preferredEngine);
      if (eng) entry.preferredEngine = eng;
      if (entry.name || entry.logoUrl || entry.preferredEngine) {
        channelOverrides[channelId] = entry;
      }
    });

    return { config, customChannels, channelOverrides };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'cloud-pull');
    throw err;
  }
}

export async function loadUserFavoritesFromFirestore(uid: string): Promise<BroadcastChannel[]> {
  try {
    const colRef = collection(db, 'userFavorites', uid, 'channels');
    const snap = await getDocs(colRef);
    return snap.docs.map((d) => {
      const data = d.data() as {
        channelId: string;
        name: string;
        topicId?: string;
        type: 'tv' | 'radio';
        logoUrl?: string;
      };
      return {
        id: data.channelId || d.id,
        name: data.name || d.id,
        topicId: data.topicId || 'bein_sport',
        type: data.type === 'radio' ? 'radio' : 'tv',
        logoUrl: data.logoUrl || '',
        rawUrl: '',
        agent: '',
        backupRaw: '',
        sources: [],
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `userFavorites/${uid}/channels`);
    return [];
  }
}

export async function saveUserFavoriteToFirestore(
  uid: string,
  channel: BroadcastChannel
): Promise<void> {
  const safeId = channel.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  if (safeId.length < 2) return;
  const ref = doc(db, 'userFavorites', uid, 'channels', safeId);
  try {
    await setDoc(ref, {
      channelId: safeId,
      name: (channel.name || safeId).slice(0, 120),
      topicId: (channel.topicId || 'bein_sport').slice(0, 80),
      type: channel.type === 'radio' ? 'radio' : 'tv',
      logoUrl: sanitizeUrlForFirestore(channel.logoUrl),
      addedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `userFavorites/${uid}/channels/${safeId}`);
  }
}

export async function removeUserFavoriteFromFirestore(
  uid: string,
  channelId: string
): Promise<void> {
  const safeId = channelId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  if (safeId.length < 2) return;
  const ref = doc(db, 'userFavorites', uid, 'channels', safeId);
  try {
    await deleteDoc(ref);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `userFavorites/${uid}/channels/${safeId}`);
  }
}
