import { useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Play, Trophy, Tv, Zap } from 'lucide-react';
import type { BroadcastChannel, BroadcastTopic } from '../types/broadcast';
import type { PublicSiteConfig } from '../types/config';
import { ChannelCard } from './ChannelCard';

interface AndroidTvHomeProps {
  siteConfig?: PublicSiteConfig;
  featuredChannel: BroadcastChannel | null;
  beinChannels: BroadcastChannel[];
  featuredRowChannels?: BroadcastChannel[];
  topics: BroadcastTopic[];
  favoriteIds: Set<string>;
  loading: boolean;
  onWatchChannel: (channel: BroadcastChannel) => void;
  onSelectTopic: (topicId: string) => void;
  onToggleFavorite: (channelId: string) => void;
  onPrefetchChannel?: (channel: BroadcastChannel) => void;
}

const DEFAULT_HERO_POSTER = '/src/assets/images/memi_channels_poster_1797448220605.jpg';

function scrollHorizontalRail(el: HTMLDivElement | null, direction: 'prev' | 'next') {
  if (!el) return;
  const isRtl = typeof window !== 'undefined' && getComputedStyle(el).direction === 'rtl';
  const step = Math.max(300, Math.round(el.clientWidth * 0.72));
  const delta =
    direction === 'next' ? (isRtl ? -step : step) : isRtl ? step : -step;
  el.scrollBy({ left: delta, behavior: 'smooth' });
}

export function AndroidTvHome({
  siteConfig,
  featuredChannel,
  beinChannels,
  featuredRowChannels = [],
  topics,
  favoriteIds,
  loading,
  onWatchChannel,
  onSelectTopic,
  onToggleFavorite,
  onPrefetchChannel,
}: AndroidTvHomeProps) {
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [spotlightLogoFailed, setSpotlightLogoFailed] = useState(false);
  const beinRailRef = useRef<HTMLDivElement>(null);
  const featuredRailRef = useRef<HTMLDivElement>(null);

  const heroTitle = siteConfig?.heroTitle || 'بث مباشر بأعلى سرعة واستقرار';
  const heroSubtitle =
    siteConfig?.heroSubtitle ||
    'واجهة Android TV سريعة لقنوات beIN Sports وكافة الباقات مع اختيار تلقائي لأسرع سيرفر وتكيّف ذكي للجودة عند ضعف الإنترنت.';
  const heroBackdrop = siteConfig?.splashPosterUrl || DEFAULT_HERO_POSTER;
  const visibleBein = beinChannels.slice(0, 18);
  const quickZapChannels = beinChannels.slice(0, 6);
  const visibleTopics = topics
    .filter((t) => t.id !== 'live_matches')
    .slice(0, 18);

  return (
    <div className="space-y-6 px-3 sm:px-0 py-3 sm:py-4 pb-10">
      {/* Smart TV / Android TV Spotlight Stage */}
      <section className="relative overflow-hidden rounded-2xl border border-white/[0.1] bg-[#12151C]">
        {!heroImgFailed && (
          <img
            src={heroBackdrop}
            alt=""
            onError={() => setHeroImgFailed(true)}
            className="absolute inset-0 h-full w-full object-cover opacity-20"
          />
        )}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-l from-[#090B10] via-[#0B0D12]/90 to-[#0B0D12]/55"
        />

        <div className="relative flex flex-col gap-5 p-5 sm:p-7 lg:p-8">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
            <div className="max-w-2xl space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-blue-400">
                <Trophy className="h-4 w-4 shrink-0" />
                <span>
                  {siteConfig?.siteName || 'ميمي'} · {siteConfig?.siteBrandTag || 'SMART TV'}
                </span>
              </div>

              <h1 className="font-display text-2xl sm:text-3xl lg:text-4xl font-bold leading-tight text-white">
                {featuredChannel ? featuredChannel.name : heroTitle}
              </h1>

              <p className="text-sm sm:text-base leading-relaxed text-slate-300 line-clamp-2">
                {heroSubtitle}
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  data-tv-card="true"
                  onClick={() => {
                    if (featuredChannel) onWatchChannel(featuredChannel);
                    else onSelectTopic('bein_sport');
                  }}
                  onMouseEnter={() => {
                    if (featuredChannel) onPrefetchChannel?.(featuredChannel);
                  }}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-blue-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <Play className="h-4 w-4 fill-white" />
                  <span>تشغيل مباشر الآن</span>
                </button>

                <button
                  type="button"
                  data-tv-card="true"
                  onClick={() => onSelectTopic('bein_sport')}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/[0.16] bg-[#181C26] px-4 py-2.5 text-sm font-semibold text-slate-100 transition-colors hover:bg-[#222836] focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                >
                  <Trophy className="h-4 w-4 text-blue-400" />
                  <span>باقة beIN Sports</span>
                </button>
              </div>
            </div>

            {/* Smart TV Spotlight Channel Tile (Desktop / Tablet / Smart TV) */}
            {featuredChannel && (
              <button
                type="button"
                data-tv-card="true"
                onClick={() => onWatchChannel(featuredChannel)}
                onMouseEnter={() => onPrefetchChannel?.(featuredChannel)}
                className="hidden lg:flex w-64 shrink-0 flex-col items-center justify-center gap-3 rounded-xl border border-white/[0.12] bg-[#0B0D12]/90 p-5 text-center transition-colors hover:border-blue-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                <div className="flex h-20 w-full items-center justify-center rounded-lg bg-[#141822] p-3">
                  {featuredChannel.logoUrl && !spotlightLogoFailed ? (
                    <img
                      src={featuredChannel.logoUrl}
                      alt={featuredChannel.name}
                      referrerPolicy="no-referrer"
                      onError={() => setSpotlightLogoFailed(true)}
                      className="max-h-14 max-w-[80%] object-contain"
                    />
                  ) : (
                    <Tv className="h-9 w-9 text-slate-400" />
                  )}
                </div>
                <span className="truncate w-full text-sm font-bold text-white">
                  {featuredChannel.name}
                </span>
              </button>
            )}
          </div>

          {/* Integrated Smart TV Quick-Zap Strip */}
          {quickZapChannels.length > 0 && (
            <div className="border-t border-white/[0.08] pt-3.5">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-400">
                <Zap className="h-3.5 w-3.5 text-blue-400" />
                <span>تشغيل سريع — قنوات beIN الرئيسية</span>
              </div>
              <div className="flex items-center gap-2.5 overflow-x-auto pb-1 scrollbar-none">
                {quickZapChannels.map((ch) => (
                  <button
                    key={`zap_${ch.id}`}
                    type="button"
                    data-tv-card="true"
                    onClick={() => onWatchChannel(ch)}
                    onMouseEnter={() => onPrefetchChannel?.(ch)}
                    onFocus={() => onPrefetchChannel?.(ch)}
                    className="flex min-h-[44px] shrink-0 items-center gap-2.5 rounded-lg border border-white/[0.1] bg-[#0B0D12]/90 px-3 py-2 text-right transition-colors hover:border-blue-500 hover:bg-[#171C28] focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  >
                    {ch.logoUrl ? (
                      <img
                        src={ch.logoUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="h-6 w-8 rounded object-contain bg-[#151922] p-0.5"
                      />
                    ) : (
                      <Tv className="h-4 w-4 text-slate-400" />
                    )}
                    <span className="max-w-[130px] truncate text-xs font-semibold text-slate-100">
                      {ch.name}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Featured Channels TV Rail (configured from /meme) */}
      {featuredRowChannels.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
            <h2 className="font-display text-base sm:text-lg font-bold text-white">
              قنوات مختارة
            </h2>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="السابق"
                onClick={() => scrollHorizontalRail(featuredRailRef.current, 'prev')}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.1] bg-[#12151C] text-slate-300 hover:border-white/[0.22] hover:text-white"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="التالي"
                onClick={() => scrollHorizontalRail(featuredRailRef.current, 'next')}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.1] bg-[#12151C] text-slate-300 hover:border-white/[0.22] hover:text-white"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div
            ref={featuredRailRef}
            className="flex gap-3 overflow-x-auto pb-2 snap-x scroll-smooth scrollbar-none"
          >
            {featuredRowChannels.map((ch, idx) => (
              <div
                key={`feat_${ch.id}`}
                className="w-[162px] sm:w-[186px] lg:w-[210px] shrink-0 snap-start"
              >
                <ChannelCard
                  channel={ch}
                  channelNumber={idx + 1}
                  isActive={false}
                  isFavorite={favoriteIds.has(ch.id)}
                  onSelect={onWatchChannel}
                  onToggleFavorite={onToggleFavorite}
                  onPrefetch={onPrefetchChannel}
                />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Primary Android TV Carousel: beIN Sports */}
      <section className="space-y-3">
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
          <div className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-blue-400" />
            <h2 className="font-display text-base sm:text-lg font-bold text-white">
              باقة beIN Sports المباشرة
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <div className="hidden sm:flex items-center gap-1">
              <button
                type="button"
                aria-label="التمرير لليمين"
                onClick={() => scrollHorizontalRail(beinRailRef.current, 'prev')}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.1] bg-[#12151C] text-slate-300 hover:border-white/[0.22] hover:text-white"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="التمرير لليسار"
                onClick={() => scrollHorizontalRail(beinRailRef.current, 'next')}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.1] bg-[#12151C] text-slate-300 hover:border-white/[0.22] hover:text-white"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => onSelectTopic('bein_sport')}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 text-xs font-semibold text-blue-400 hover:bg-white/[0.05] hover:text-blue-300"
            >
              <span>عرض الكل</span>
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {loading && visibleBein.length === 0 ? (
          <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-none">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="h-36 w-[162px] sm:w-[186px] lg:w-[210px] shrink-0 animate-pulse rounded-xl bg-[#12151C]"
              />
            ))}
          </div>
        ) : (
          <div
            ref={beinRailRef}
            className="flex gap-3 overflow-x-auto pb-2 snap-x scroll-smooth scrollbar-none"
          >
            {visibleBein.map((ch, idx) => (
              <div
                key={`bein_${ch.id}`}
                className="w-[162px] sm:w-[186px] lg:w-[210px] shrink-0 snap-start"
              >
                <ChannelCard
                  channel={ch}
                  channelNumber={idx + 1}
                  subtitle="بث مباشر · تبديل تلقائي"
                  isActive={false}
                  isFavorite={favoriteIds.has(ch.id)}
                  onSelect={onWatchChannel}
                  onToggleFavorite={onToggleFavorite}
                  onPrefetch={onPrefetchChannel}
                />
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Smart TV Bouquets Launcher Grid */}
      {visibleTopics.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
            <h2 className="font-display text-base sm:text-lg font-bold text-white">
              الباقات التلفزيونية
            </h2>
            <span className="text-xs text-slate-400 font-mono-num">
              {visibleTopics.length} باقة
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {visibleTopics.map((topic) => (
              <button
                key={`dir_${topic.id}`}
                type="button"
                data-tv-card="true"
                onClick={() => onSelectTopic(topic.id)}
                className="flex min-h-[50px] items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#12151C] px-3.5 py-3 text-right transition-colors hover:border-white/[0.22] hover:bg-[#191D28] focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                <span className="truncate text-xs sm:text-sm font-semibold text-slate-100">
                  {topic.id === 'bein_sport' ? 'beIN Sports' : topic.name}
                </span>
                <Tv className="h-4 w-4 shrink-0 text-slate-500" />
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
