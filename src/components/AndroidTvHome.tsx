import { useState } from 'react';
import { ChevronLeft, Play, Trophy, Tv } from 'lucide-react';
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

  const heroTitle = siteConfig?.heroTitle || 'بث مباشر بأعلى سرعة واستقرار';
  const heroSubtitle =
    siteConfig?.heroSubtitle ||
    'واجهة أندرويد سريعة لقنوات beIN Sports وكافة الباقات العربية مع اختيار تلقائي لأسرع سيرفر وانتقال فوري عند الانقطاع.';
  const heroBackdrop = siteConfig?.splashPosterUrl || DEFAULT_HERO_POSTER;
  const visibleBein = beinChannels.slice(0, 12);
  const visibleTopics = topics
    .filter((t) => t.id !== 'live_matches')
    .slice(0, 18);

  return (
    <div className="space-y-6 px-4 sm:px-0 py-4 pb-8">
      {/* Android Material 3 Flat Hero Banner */}
      <section className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-[#12151C]">
        {!heroImgFailed && (
          <img
            src={heroBackdrop}
            alt=""
            onError={() => setHeroImgFailed(true)}
            className="absolute inset-0 h-full w-full object-cover opacity-25"
          />
        )}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-l from-[#0B0D12] via-[#0B0D12]/88 to-[#0B0D12]/55"
        />

        <div className="relative flex flex-col justify-center gap-4 px-5 py-8 sm:px-9 sm:py-10 max-w-2xl">
          <div className="space-y-2">
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-400">
              <Trophy className="h-3.5 w-3.5" />
              <span>{siteConfig?.siteName || 'ميمي'} · {siteConfig?.siteBrandTag || 'MEMI TV'}</span>
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold leading-tight text-white">
              {heroTitle}
            </h1>
            <p className="text-sm leading-relaxed text-slate-300">
              {heroSubtitle}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => {
                if (featuredChannel) onWatchChannel(featuredChannel);
                else onSelectTopic('bein_sport');
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-500"
            >
              <Play className="h-4 w-4 fill-white" />
              تشغيل أسرع بث مباشر
            </button>

            <button
              type="button"
              onClick={() => onSelectTopic('bein_sport')}
              className="inline-flex items-center gap-2 rounded-xl border border-white/[0.14] bg-[#181C26] px-4 py-2.5 text-sm font-medium text-slate-100 transition-colors hover:bg-[#202634]"
            >
              <Trophy className="h-4 w-4 text-slate-300" />
              كل قنوات beIN
            </button>
          </div>
        </div>
      </section>

      {/* Featured Channels Row (if configured in /meme) */}
      {featuredRowChannels.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
            <h2 className="font-display text-base sm:text-lg font-bold text-white">
              قنوات مختارة
            </h2>
            <span className="text-xs text-slate-400 font-mono-num">
              {featuredRowChannels.length} قناة
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {featuredRowChannels.map((ch, idx) => (
              <ChannelCard
                key={`feat_${ch.id}`}
                channel={ch}
                channelNumber={idx + 1}
                isActive={false}
                isFavorite={favoriteIds.has(ch.id)}
                onSelect={onWatchChannel}
                onToggleFavorite={onToggleFavorite}
                onPrefetch={onPrefetchChannel}
              />
            ))}
          </div>
        </section>
      )}

      {/* Primary Sports Row: beIN Sports */}
      <section className="space-y-3">
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
          <div className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-blue-400" />
            <h2 className="font-display text-base sm:text-lg font-bold text-white">
              قنوات beIN Sports
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onSelectTopic('bein_sport')}
            className="inline-flex items-center gap-1 text-xs font-medium text-blue-400 hover:text-blue-300"
          >
            عرض الكل
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
        </div>

        {loading && visibleBein.length === 0 ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-36 animate-pulse rounded-xl bg-[#12151C]" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {visibleBein.map((ch, idx) => (
              <ChannelCard
                key={`bein_${ch.id}`}
                channel={ch}
                channelNumber={idx + 1}
                subtitle="رياضة مباشرة · تشغيل سريع"
                isActive={false}
                isFavorite={favoriteIds.has(ch.id)}
                onSelect={onWatchChannel}
                onToggleFavorite={onToggleFavorite}
                onPrefetch={onPrefetchChannel}
              />
            ))}
          </div>
        )}
      </section>

      {/* Bouquets Directory */}
      {visibleTopics.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
            <h2 className="font-display text-base sm:text-lg font-bold text-white">
              الباقات المتاحة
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
                onClick={() => onSelectTopic(topic.id)}
                className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#12151C] px-3.5 py-3 text-right transition-colors hover:border-white/[0.2] hover:bg-[#191D28]"
              >
                <span className="truncate text-xs font-medium text-slate-100">
                  {topic.id === 'bein_sport' ? 'beIN Sports' : topic.name}
                </span>
                <Tv className="h-3.5 w-3.5 shrink-0 text-slate-500" />
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
