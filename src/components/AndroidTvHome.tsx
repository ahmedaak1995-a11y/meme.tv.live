import { useRef, useState } from 'react';
import {
  ChevronLeft,
  Layers,
  Play,
  Radio,
  Star,
  Tv,
} from 'lucide-react';
import type { BroadcastChannel, BroadcastTopic } from '../types/broadcast';
import type { PublicSiteConfig } from '../types/config';
import { getAccentPalette, getSiteTemplate, type SiteTemplateDef } from '../utils/accentTheme';
import { resetCardTilt, spawnCardClickRipple, updateCardTilt } from '../utils/cardEffects';

interface AndroidTvHomeProps {
  siteConfig?: PublicSiteConfig;
  featuredChannel: BroadcastChannel | null;
  beinChannels: BroadcastChannel[];
  featuredRowChannels: BroadcastChannel[];
  topics: BroadcastTopic[];
  favoriteIds: Set<string>;
  loading: boolean;
  onWatchChannel: (channel: BroadcastChannel) => void;
  onOpenServersForChannel: (channel: BroadcastChannel) => void;
  onSelectTopic: (topicId: string) => void;
  onToggleFavorite: (channelId: string) => void;
  onPrefetchChannel?: (channel: BroadcastChannel) => void;
}

const HERO_BACKDROP = '/src/assets/images/memi_channels_poster_1797448220605.jpg';

function CinemaChannelCard({
  channel,
  isFavorite,
  template,
  onSelect,
  onToggleFavorite,
  onPrefetch,
  size = 'large',
  eager = false,
}: {
  channel: BroadcastChannel;
  isFavorite: boolean;
  template: SiteTemplateDef;
  onSelect: (ch: BroadcastChannel) => void;
  onToggleFavorite: (id: string) => void;
  onPrefetch?: (ch: BroadcastChannel) => void;
  size?: 'large' | 'standard';
  eager?: boolean;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const cardRef = useRef<HTMLDivElement | null>(null);

  const widthClasses =
    size === 'large'
      ? 'w-[242px] sm:w-[276px] lg:w-[304px]'
      : 'w-[216px] sm:w-[248px] lg:w-[272px]';

  const metaParts: string[] = [];
  metaParts.push(channel.type === 'radio' ? 'إذاعة مباشرة' : 'بث مباشر');
  if (channel.sources.length > 1) {
    metaParts.push(`${channel.sources.length} سيرفرات`);
  } else {
    metaParts.push('تكيّف تلقائي');
  }

  return (
    <div
      ref={cardRef}
      onPointerEnter={() => onPrefetch?.(channel)}
      onPointerMove={updateCardTilt}
      onPointerLeave={resetCardTilt}
      onPointerCancel={resetCardTilt}
      className={`ui-moment-card group relative ${widthClasses} shrink-0 snap-start overflow-hidden rounded-2xl border ${template.borderClass} ${template.cardBg} ${template.cardHoverBg} hover:border-white/25 focus-within:border-white/40`}
    >
      <button
        type="button"
        aria-label={isFavorite ? `إزالة ${channel.name} من المفضلة` : `إضافة ${channel.name} للمفضلة`}
        onClick={(e) => {
          e.stopPropagation();
          onToggleFavorite(channel.id);
        }}
        className={`absolute top-2.5 left-2.5 z-10 flex h-9 w-9 items-center justify-center rounded-full backdrop-blur-md transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-white/50 ${
          isFavorite
            ? 'bg-black/65 text-amber-300 opacity-100'
            : 'bg-black/40 text-slate-200 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-white'
        }`}
      >
        <Star className={`h-4 w-4 ${isFavorite ? 'fill-amber-300' : ''}`} />
      </button>

      <button
        type="button"
        data-tv-card="true"
        onFocus={() => onPrefetch?.(channel)}
        onClick={(e) => {
          spawnCardClickRipple(cardRef.current, e);
          onSelect(channel);
        }}
        className="flex w-full flex-col text-right focus:outline-none"
      >
        <div className="relative flex aspect-[16/9] w-full items-center justify-center overflow-hidden bg-gradient-to-br from-[#1A1F2C] via-[#10131C] to-[#080A0F] p-6">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_40%,rgba(255,255,255,0.06),transparent_62%)]"
          />

          {channel.logoUrl && !imgFailed ? (
            <img
              src={channel.logoUrl}
              alt={channel.name}
              loading={eager ? 'eager' : 'lazy'}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="ui-moment-depth relative z-[1] max-h-[76px] sm:max-h-[86px] max-w-[74%] object-contain drop-shadow-[0_10px_24px_rgba(0,0,0,0.65)]"
            />
          ) : channel.type === 'radio' ? (
            <Radio className="ui-moment-depth h-10 w-10 text-slate-400" />
          ) : (
            <Tv className="ui-moment-depth h-10 w-10 text-slate-500" />
          )}

          <span
            aria-hidden="true"
            className="absolute bottom-3 right-3 z-[2] flex h-10 w-10 items-center justify-center rounded-full bg-white text-[#06070A] shadow-xl opacity-0 scale-90 transition-all duration-200 group-hover:opacity-100 group-hover:scale-100 group-focus-within:opacity-100 group-focus-within:scale-100"
          >
            <Play className="h-4 w-4 fill-[#06070A]" />
          </span>
        </div>

        <div className="border-t border-white/[0.06] px-4 py-3.5">
          <h3 className="truncate font-display text-sm sm:text-[15px] font-bold tracking-tight text-white">
            {channel.name}
          </h3>
          <p className="mt-1 truncate text-xs text-slate-400">
            {metaParts.join(' · ')}
          </p>
        </div>
      </button>
    </div>
  );
}

function CinemaTopicCard({
  topic,
  template,
  accentText,
  onSelectTopic,
}: {
  topic: BroadcastTopic;
  template: SiteTemplateDef;
  accentText: string;
  onSelectTopic: (id: string) => void;
}) {
  const cardRef = useRef<HTMLButtonElement | null>(null);
  return (
    <button
      ref={cardRef}
      type="button"
      data-tv-card="true"
      onPointerMove={updateCardTilt}
      onPointerLeave={resetCardTilt}
      onPointerCancel={resetCardTilt}
      onClick={(e) => {
        spawnCardClickRipple(cardRef.current, e);
        onSelectTopic(topic.id);
      }}
      className={`ui-moment-card flex h-24 w-[210px] sm:w-[238px] shrink-0 snap-start items-center justify-between gap-4 overflow-hidden rounded-2xl border ${template.borderClass} ${template.cardBg} ${template.cardHoverBg} px-5 text-right hover:border-white/25 focus:outline-none focus-visible:border-white/40`}
    >
      <div className="ui-moment-depth min-w-0 space-y-1">
        <span className="block truncate font-display text-sm sm:text-base font-bold text-white">
          {topic.name}
        </span>
        <span className="block text-[11px] text-slate-400">استعراض الباقة</span>
      </div>
      <ChevronLeft className={`ui-moment-depth h-5 w-5 shrink-0 ${accentText}`} />
    </button>
  );
}

function SwimlaneHeader({
  title,
  count,
  onViewAll,
}: {
  title: string;
  count?: number;
  onViewAll?: () => void;
}) {
  return (
    <div className="flex items-end justify-between gap-4 px-5 sm:px-0">
      <div className="flex items-baseline gap-2.5 min-w-0">
        <h2 className="font-display text-lg sm:text-2xl font-extrabold tracking-tight text-white truncate">
          {title}
        </h2>
        {typeof count === 'number' && count > 0 && (
          <span className="font-mono-num text-xs text-slate-500">· {count}</span>
        )}
      </div>
      {onViewAll && (
        <button
          type="button"
          onClick={onViewAll}
          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs sm:text-sm font-semibold text-slate-300 hover:text-white transition-colors"
        >
          <span>عرض الكل</span>
          <ChevronLeft className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

export function AndroidTvHome({
  siteConfig,
  featuredChannel,
  beinChannels,
  featuredRowChannels,
  topics,
  favoriteIds,
  loading,
  onWatchChannel,
  onOpenServersForChannel,
  onSelectTopic,
  onToggleFavorite,
  onPrefetchChannel,
}: AndroidTvHomeProps) {
  const [heroLogoFailed, setHeroLogoFailed] = useState(false);
  const [heroLogoLoaded, setHeroLogoLoaded] = useState(false);
  const [heroBgFailed, setHeroBgFailed] = useState(false);

  const accent = getAccentPalette(siteConfig?.accentPreset);
  const template = getSiteTemplate(siteConfig?.siteTemplate);
  const backdropUrl = siteConfig?.splashPosterUrl || HERO_BACKDROP;
  const heroTitle =
    featuredChannel?.name || siteConfig?.heroTitle || 'بث مباشر بلا انقطاع';
  const heroSubtitle =
    siteConfig?.heroSubtitle ||
    'تجربة مشاهدة سينمائية هادئة وسريعة مع ترتيب تلقائي لأسرع سيرفر وانتقال صامت عند التوقف.';

  const heroMetaParts = [
    siteConfig?.siteName || 'ميمي',
    siteConfig?.siteBrandTag || 'MEMI TV',
    'بث مباشر · جودة متكيّفة',
  ];

  return (
    <div className="space-y-10 pb-10">
      {/* Luxury Dark Cinema Hero Spotlight (TOD / Apple TV-inspired) */}
      <section className={`ui-moment-enter relative overflow-hidden sm:rounded-[28px] border-b sm:border ${template.borderClass} bg-[#06070A] min-h-[340px] sm:min-h-[420px] lg:min-h-[470px] flex items-end`}>
        {!heroBgFailed && (
          <img
            src={backdropUrl}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setHeroBgFailed(true)}
            className="absolute inset-0 h-full w-full object-cover object-center opacity-50 scale-[1.01]"
          />
        )}

        {/* Measured cinema gradient scrims — calm, legible, high contrast */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#06070A] via-[#06070A]/65 to-[#06070A]/20"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-l from-[#06070A] via-[#06070A]/75 to-transparent"
        />

        {featuredChannel?.logoUrl && !heroLogoFailed && (
          <div
            className={`hidden md:flex absolute top-8 left-8 z-10 h-20 w-36 items-center justify-center rounded-2xl border border-white/10 bg-black/35 p-4 backdrop-blur-md transition-opacity duration-300 ${
              heroLogoLoaded ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
          >
            <img
              src={featuredChannel.logoUrl}
              alt={featuredChannel.name}
              referrerPolicy="no-referrer"
              onLoad={() => setHeroLogoLoaded(true)}
              onError={() => setHeroLogoFailed(true)}
              className="max-h-full max-w-full object-contain"
            />
          </div>
        )}

        <div className="relative z-10 w-full max-w-2xl px-5 py-8 sm:px-10 sm:py-12 lg:px-12">
          <p className="mb-3 text-xs sm:text-sm font-medium tracking-wide text-slate-300">
            {heroMetaParts.join(' · ')}
          </p>

          <h1 className="font-display text-3xl sm:text-5xl lg:text-[54px] font-extrabold tracking-tight text-white leading-[1.12]">
            {heroTitle}
          </h1>

          <p className="mt-3.5 max-w-xl text-sm sm:text-base text-slate-300 leading-relaxed line-clamp-2">
            {heroSubtitle}
          </p>

          <div className="mt-7 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onPointerEnter={() => {
                const target = featuredChannel || beinChannels[0];
                if (target) onPrefetchChannel?.(target);
              }}
              onClick={() => {
                if (featuredChannel) onWatchChannel(featuredChannel);
                else if (beinChannels[0]) onWatchChannel(beinChannels[0]);
              }}
              className="ui-moment-btn inline-flex min-h-[48px] items-center gap-2.5 rounded-xl bg-white px-7 py-3 text-sm font-extrabold text-[#06070A] shadow-xl shadow-black/50 transition-transform hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
            >
              <Play className="h-4 w-4 fill-[#06070A]" />
              <span>شاهد الآن</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const target = featuredChannel || beinChannels[0];
                if (target) onOpenServersForChannel(target);
              }}
              className="ui-moment-btn inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-white/18 bg-white/[0.08] px-5 py-3 text-sm font-bold text-white backdrop-blur-md transition-colors hover:bg-white/[0.14] focus:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
            >
              <Layers className="h-4 w-4" />
              <span>السيرفرات</span>
            </button>
          </div>
        </div>
      </section>

      {/* Clean Horizontal Row 1: beIN Sports (Larger Cinema Cards) */}
      <section className="ui-moment-enter space-y-4" style={{ animationDelay: '60ms' }}>
        <SwimlaneHeader
          title="قنوات beIN Sports المباشرة"
          count={beinChannels.length}
          onViewAll={() => onSelectTopic('bein_sport')}
        />
        {loading && beinChannels.length === 0 ? (
          <div className="flex gap-4 overflow-x-auto px-5 sm:px-0 scrollbar-none">
            {Array.from({ length: 5 }).map((_, i) => (
              <div
                key={i}
                className="h-[228px] w-[242px] sm:w-[276px] lg:w-[304px] shrink-0 animate-pulse rounded-2xl bg-[#10131C]"
              />
            ))}
          </div>
        ) : (
          <div className="flex gap-4 overflow-x-auto px-5 sm:px-0 pb-2 snap-x scrollbar-none">
            {beinChannels.map((ch, idx) => (
              <CinemaChannelCard
                key={`bein_${ch.id}`}
                channel={ch}
                isFavorite={favoriteIds.has(ch.id)}
                template={template}
                size="large"
                eager={idx < 6}
                onSelect={onWatchChannel}
                onToggleFavorite={onToggleFavorite}
                onPrefetch={onPrefetchChannel}
              />
            ))}
          </div>
        )}
      </section>

      {/* Clean Horizontal Row 2: Featured & Selected Channels */}
      {featuredRowChannels.length > 0 && (
        <section className="ui-moment-enter space-y-4" style={{ animationDelay: '120ms' }}>
          <SwimlaneHeader
            title="مختارات البث المباشر"
            count={featuredRowChannels.length}
          />
          <div className="flex gap-4 overflow-x-auto px-5 sm:px-0 pb-2 snap-x scrollbar-none">
            {featuredRowChannels.map((ch) => (
              <CinemaChannelCard
                key={`feat_${ch.id}`}
                channel={ch}
                isFavorite={favoriteIds.has(ch.id)}
                template={template}
                size="standard"
                onSelect={onWatchChannel}
                onToggleFavorite={onToggleFavorite}
                onPrefetch={onPrefetchChannel}
              />
            ))}
          </div>
        </section>
      )}

      {/* Clean Horizontal Row 3: Bouquets & Categories */}
      {topics.length > 0 && (
        <section className="ui-moment-enter space-y-4" style={{ animationDelay: '180ms' }}>
          <SwimlaneHeader
            title="الباقات والأقسام"
            count={topics.length}
          />
          <div className="flex gap-4 overflow-x-auto px-5 sm:px-0 pb-2 snap-x scrollbar-none">
            {topics.slice(0, 18).map((topic) => (
              <CinemaTopicCard
                key={`tile_${topic.id}`}
                topic={topic}
                template={template}
                accentText={accent.text}
                onSelectTopic={onSelectTopic}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
