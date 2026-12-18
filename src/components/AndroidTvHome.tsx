import { useState } from 'react';
import {
  ChevronLeft,
  Flame,
  Layers,
  Play,
  Radio,
  Sparkles,
  Star,
  Trophy,
  Tv,
} from 'lucide-react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { BroadcastChannel, BroadcastTopic } from '../types/broadcast';
import type { PublicSiteConfig } from '../types/config';
import { getAccentPalette, getSiteTemplate, type SiteTemplateDef } from '../utils/accentTheme';

function updateSpotlightCoords(e: ReactPointerEvent<HTMLElement>) {
  const el = e.currentTarget;
  const clientX = e.clientX;
  const clientY = e.clientY;
  window.requestAnimationFrame(() => {
    const rect = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${(clientX - rect.left).toFixed(1)}px`);
    el.style.setProperty('--my', `${(clientY - rect.top).toFixed(1)}px`);
  });
}

interface AndroidTvHomeProps {
  siteConfig?: PublicSiteConfig;
  featuredChannel: BroadcastChannel | null;
  beinChannels: BroadcastChannel[];
  matchChannels: BroadcastChannel[];
  featuredRowChannels: BroadcastChannel[];
  topics: BroadcastTopic[];
  favoriteIds: Set<string>;
  loading: boolean;
  onWatchChannel: (channel: BroadcastChannel) => void;
  onOpenServersForChannel: (channel: BroadcastChannel) => void;
  onSelectTopic: (topicId: string) => void;
  onToggleFavorite: (channelId: string) => void;
}

const HERO_BACKDROP = '/src/assets/images/memi_channels_poster_1797448220605.jpg';

function LeanbackChannelTile({
  channel,
  isFavorite,
  accentBorder,
  template,
  onSelect,
  onToggleFavorite,
}: {
  channel: BroadcastChannel;
  isFavorite: boolean;
  accentBorder: string;
  template: SiteTemplateDef;
  onSelect: (ch: BroadcastChannel) => void;
  onToggleFavorite: (id: string) => void;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div
      onPointerMove={updateSpotlightCoords}
      className={`ui-moment-card group relative w-[166px] sm:w-[196px] lg:w-[216px] shrink-0 snap-start overflow-hidden rounded-2xl border ${template.borderClass} ${template.cardBg} ${template.cardHoverBg} transition-all duration-200 hover:border-white/30 focus-within:${accentBorder} focus-within:ring-2 focus-within:ring-white/30`}
    >
      <button
        type="button"
        aria-label={isFavorite ? `إزالة ${channel.name} من المفضلة` : `إضافة ${channel.name} للمفضلة`}
        onClick={(e) => {
          e.stopPropagation();
          onToggleFavorite(channel.id);
        }}
        className={`absolute top-1.5 left-1.5 z-10 flex h-8 w-8 items-center justify-center rounded-xl transition-colors ${
          isFavorite
            ? 'bg-black/60 text-amber-400'
            : 'bg-black/35 text-slate-300 opacity-75 hover:opacity-100 hover:text-white'
        }`}
      >
        <Star className={`h-3.5 w-3.5 ${isFavorite ? 'fill-amber-400' : ''}`} />
      </button>

      <button
        type="button"
        data-tv-card="true"
        onClick={() => onSelect(channel)}
        className="flex w-full flex-col text-right focus:outline-none"
      >
        <div className="relative flex aspect-[16/9] w-full items-center justify-center bg-gradient-to-br from-[#1A1D30] via-[#121422] to-[#0B0C16] p-4">
          {channel.logoUrl && !imgFailed ? (
            <img
              src={channel.logoUrl}
              alt={channel.name}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="max-h-14 sm:max-h-16 max-w-[74%] object-contain transition-transform duration-200 group-hover:scale-105"
            />
          ) : channel.type === 'radio' ? (
            <Radio className="h-8 w-8 text-slate-400" />
          ) : (
            <Tv className="h-8 w-8 text-slate-500" />
          )}

          <span
            aria-hidden="true"
            className="absolute top-2 right-2 flex items-center gap-1 rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] font-bold text-white"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
            مباشر
          </span>

          {channel.sources.length > 1 && (
            <span className="absolute bottom-2 left-2 rounded-md bg-black/65 px-1.5 py-0.5 font-mono-num text-[10px] font-bold text-emerald-300">
              {channel.sources.length} سيرفرات
            </span>
          )}

          <span
            aria-hidden="true"
            className="absolute bottom-2 right-2 flex h-7 w-7 items-center justify-center rounded-lg bg-white/15 text-white opacity-0 backdrop-blur-sm transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
          >
            <Play className="h-3.5 w-3.5 fill-white" />
          </span>
        </div>

        <div className="px-3 py-2.5">
          <h3 className="truncate text-xs sm:text-sm font-bold text-slate-100">
            {channel.name}
          </h3>
          <p className="mt-0.5 truncate text-[11px] text-slate-400">
            {channel.type === 'radio' ? 'إذاعة مباشرة' : 'بث مباشر · جودة متكيّفة'}
          </p>
        </div>
      </button>
    </div>
  );
}

function SwimlaneHeader({
  title,
  icon,
  count,
  onViewAll,
}: {
  title: string;
  icon: React.ReactNode;
  count?: number;
  onViewAll?: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2 px-4 sm:px-0">
      <div className="flex items-center gap-2 min-w-0">
        {icon}
        <h2 className="font-display text-base sm:text-lg font-extrabold text-white truncate">
          {title}
        </h2>
        {typeof count === 'number' && count > 0 && (
          <span className="font-mono-num text-xs text-slate-400">· {count}</span>
        )}
      </div>
      {onViewAll && (
        <button
          type="button"
          onClick={onViewAll}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold text-slate-300 hover:bg-white/8 hover:text-white transition-colors"
        >
          <span>عرض الكل</span>
          <ChevronLeft className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

export function AndroidTvHome({
  siteConfig,
  featuredChannel,
  beinChannels,
  matchChannels,
  featuredRowChannels,
  topics,
  favoriteIds,
  loading,
  onWatchChannel,
  onOpenServersForChannel,
  onSelectTopic,
  onToggleFavorite,
}: AndroidTvHomeProps) {
  const [heroLogoFailed, setHeroLogoFailed] = useState(false);
  const [heroBgFailed, setHeroBgFailed] = useState(false);

  const accent = getAccentPalette(siteConfig?.accentPreset);
  const template = getSiteTemplate(siteConfig?.siteTemplate);
  const backdropUrl = siteConfig?.splashPosterUrl || HERO_BACKDROP;
  const heroTitle =
    featuredChannel?.name || siteConfig?.heroTitle || 'بث مباشر بلا انقطاع';
  const heroSubtitle =
    siteConfig?.heroSubtitle ||
    'تغطية شاملة لقنوات beIN Sports وكافة الباقات مع تكيّف تلقائي للجودة.';

  return (
    <div className="space-y-7 pb-6">
      {/* Full-Bleed Android TV Hero Spotlight Banner */}
      <section className={`ui-moment-enter relative overflow-hidden sm:rounded-3xl border-b sm:border ${template.borderClass} ${template.cardBg} min-h-[300px] sm:min-h-[360px] lg:min-h-[410px] flex items-end shadow-2xl shadow-black/60`}>
        {!heroBgFailed && (
          <img
            src={backdropUrl}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setHeroBgFailed(true)}
            className="absolute inset-0 h-full w-full object-cover object-center opacity-55"
          />
        )}

        {/* Cinematic Android TV gradient scrims */}
        <div
          aria-hidden="true"
          className={`absolute inset-0 bg-gradient-to-t ${template.heroScrim}`}
        />
        <div
          aria-hidden="true"
          className={`absolute inset-0 bg-gradient-to-l ${template.heroScrim}`}
        />

        {/* Hero Brand Mark Badge (Top-Left RTL away from nav) */}
        {featuredChannel?.logoUrl && !heroLogoFailed && (
          <div className="hidden sm:flex absolute top-6 left-6 z-10 h-20 w-28 lg:h-24 lg:w-36 items-center justify-center rounded-2xl border border-white/15 bg-black/45 p-3 backdrop-blur-md">
            <img
              src={featuredChannel.logoUrl}
              alt={featuredChannel.name}
              referrerPolicy="no-referrer"
              onError={() => setHeroLogoFailed(true)}
              className="max-h-full max-w-full object-contain"
            />
          </div>
        )}

        <div className="relative z-10 w-full max-w-2xl px-5 py-7 sm:px-8 sm:py-10 lg:px-10">
          <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/15 bg-black/45 px-3 py-1 text-[11px] font-bold text-white backdrop-blur-sm">
            <span className="h-2 w-2 rounded-full bg-rose-500 animate-pulse" />
            <span>
              {siteConfig?.siteName || 'ميمي'} {siteConfig?.siteBrandTag || 'MEMI TV'} · مباشر
            </span>
          </div>

          <h1 className="font-display text-2xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-white leading-tight">
            {heroTitle}
          </h1>

          <p className="mt-2.5 max-w-xl text-xs sm:text-sm lg:text-base text-slate-200/90 leading-relaxed line-clamp-2">
            {heroSubtitle}
          </p>

          <div className="mt-5 flex flex-wrap items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={() => {
                if (featuredChannel) onWatchChannel(featuredChannel);
                else if (beinChannels[0]) onWatchChannel(beinChannels[0]);
              }}
              className={`ui-moment-btn inline-flex min-h-[46px] items-center gap-2 rounded-xl ${accent.solidBg} ${accent.solidHover} px-6 py-2.5 text-sm font-extrabold text-white shadow-lg shadow-black/60 focus:outline-none focus-visible:ring-2 ${accent.ring}`}
            >
              <Play className="h-4 w-4 fill-white" />
              <span>شاهد الآن</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const target = featuredChannel || beinChannels[0];
                if (target) onOpenServersForChannel(target);
              }}
              className="ui-moment-btn inline-flex min-h-[46px] items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-5 py-2.5 text-sm font-bold text-white backdrop-blur-md transition-colors hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
            >
              <Layers className="h-4 w-4" />
              <span>تغيير السيرفر</span>
            </button>
          </div>
        </div>
      </section>

      {/* Swimlane 1: beIN Sports Live */}
      <section className="ui-moment-enter space-y-3" style={{ animationDelay: '70ms' }}>
        <SwimlaneHeader
          title="beIN Sports المباشرة"
          icon={<Trophy className={`h-5 w-5 ${accent.text}`} />}
          count={beinChannels.length}
          onViewAll={() => onSelectTopic('bein_sport')}
        />
        {loading && beinChannels.length === 0 ? (
          <div className="flex gap-3 overflow-x-auto px-4 sm:px-0 scrollbar-none">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="h-40 w-[180px] sm:w-[200px] shrink-0 animate-pulse rounded-2xl bg-[#111321]"
              />
            ))}
          </div>
        ) : (
          <div className="flex gap-3 overflow-x-auto px-4 sm:px-0 pb-1 snap-x scrollbar-none">
            {beinChannels.map((ch) => (
              <LeanbackChannelTile
                key={`bein_${ch.id}`}
                channel={ch}
                isFavorite={favoriteIds.has(ch.id)}
                accentBorder={accent.border}
                template={template}
                onSelect={onWatchChannel}
                onToggleFavorite={onToggleFavorite}
              />
            ))}
          </div>
        )}
      </section>

      {/* Swimlane 2: Live Matches (if populated) */}
      {matchChannels.length > 0 && (
        <section className="ui-moment-enter space-y-3" style={{ animationDelay: '130ms' }}>
          <SwimlaneHeader
            title="مباريات مباشرة الآن"
            icon={<Flame className="h-5 w-5 text-rose-400" />}
            count={matchChannels.length}
            onViewAll={() => onSelectTopic('live_matches')}
          />
          <div className="flex gap-3 overflow-x-auto px-4 sm:px-0 pb-1 snap-x scrollbar-none">
            {matchChannels.map((ch) => (
              <LeanbackChannelTile
                key={`match_${ch.id}`}
                channel={ch}
                isFavorite={favoriteIds.has(ch.id)}
                accentBorder={accent.border}
                template={template}
                onSelect={onWatchChannel}
                onToggleFavorite={onToggleFavorite}
              />
            ))}
          </div>
        </section>
      )}

      {/* Swimlane 3: Featured & Custom Channels */}
      {featuredRowChannels.length > 0 && (
        <section className="ui-moment-enter space-y-3" style={{ animationDelay: '180ms' }}>
          <SwimlaneHeader
            title="قنوات مميزة ومختارة"
            icon={<Sparkles className="h-5 w-5 text-amber-400" />}
            count={featuredRowChannels.length}
          />
          <div className="flex gap-3 overflow-x-auto px-4 sm:px-0 pb-1 snap-x scrollbar-none">
            {featuredRowChannels.map((ch) => (
              <LeanbackChannelTile
                key={`feat_${ch.id}`}
                channel={ch}
                isFavorite={favoriteIds.has(ch.id)}
                accentBorder={accent.border}
                template={template}
                onSelect={onWatchChannel}
                onToggleFavorite={onToggleFavorite}
              />
            ))}
          </div>
        </section>
      )}

      {/* Swimlane 4: Browse Bouquets Tiles */}
      {topics.length > 0 && (
        <section className="ui-moment-enter space-y-3" style={{ animationDelay: '220ms' }}>
          <SwimlaneHeader
            title="الباقات والأقسام"
            icon={<Tv className={`h-5 w-5 ${accent.text}`} />}
            count={topics.length}
          />
          <div className="flex gap-3 overflow-x-auto px-4 sm:px-0 pb-1 snap-x scrollbar-none">
            {topics.slice(0, 18).map((topic) => (
              <button
                key={`tile_${topic.id}`}
                type="button"
                data-tv-card="true"
                onPointerMove={updateSpotlightCoords}
                onClick={() => onSelectTopic(topic.id)}
                className={`ui-moment-card flex h-20 w-44 sm:w-48 shrink-0 snap-start items-center justify-between gap-3 rounded-2xl border ${template.borderClass} ${template.cardBg} ${template.cardHoverBg} px-4 text-right hover:border-white/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40`}
              >
                <span className="line-clamp-2 text-xs sm:text-sm font-extrabold text-white">
                  {topic.name}
                </span>
                {topic.id === 'bein_sport' || topic.id === 'live_matches' ? (
                  <Trophy className={`h-6 w-6 shrink-0 ${accent.text}`} />
                ) : (
                  <Tv className="h-6 w-6 shrink-0 text-slate-400" />
                )}
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
