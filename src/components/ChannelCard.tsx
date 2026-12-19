import { useRef, useState } from 'react';
import { Play, Radio, Star, Tv } from 'lucide-react';
import type { BroadcastChannel } from '../types/broadcast';
import { resetCardTilt, spawnCardClickRipple, updateCardTilt } from '../utils/cardEffects';

interface ChannelCardProps {
  channel: BroadcastChannel;
  isActive: boolean;
  isFavorite: boolean;
  channelNumber?: number;
  onSelect: (channel: BroadcastChannel) => void;
  onToggleFavorite: (channelId: string) => void;
  onPrefetch?: (channel: BroadcastChannel) => void;
}

export function ChannelCard({
  channel,
  isActive,
  isFavorite,
  channelNumber,
  onSelect,
  onToggleFavorite,
  onPrefetch,
}: ChannelCardProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const cardRef = useRef<HTMLDivElement | null>(null);

  return (
    <div
      ref={cardRef}
      onPointerEnter={() => onPrefetch?.(channel)}
      onPointerMove={updateCardTilt}
      onPointerLeave={resetCardTilt}
      onPointerCancel={resetCardTilt}
      className={`ui-moment-card group relative flex flex-col overflow-hidden rounded-2xl border transition-colors ${
        isActive
          ? 'border-white/35 bg-[#161923] shadow-2xl shadow-black/70'
          : 'border-white/[0.08] bg-[#0D1017] hover:border-white/22 hover:bg-[#131722] focus-within:border-white/35'
      }`}
    >
      <button
        type="button"
        aria-label={isFavorite ? `إزالة ${channel.name} من المفضلة` : `إضافة ${channel.name} للمفضلة`}
        onClick={(e) => {
          e.stopPropagation();
          onToggleFavorite(channel.id);
        }}
        className={`absolute top-2 left-2 z-10 flex h-9 w-9 items-center justify-center rounded-full backdrop-blur-md transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white/50 ${
          isFavorite
            ? 'text-amber-300 bg-black/60'
            : 'text-slate-300/80 bg-black/35 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-white'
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
        className="flex flex-1 flex-col text-right rounded-2xl focus:outline-none"
      >
        <div className="relative flex aspect-[16/9] w-full items-center justify-center bg-gradient-to-b from-[#171B26] via-[#0F121A] to-[#0A0C12] p-5">
          {typeof channelNumber === 'number' && (
            <span
              aria-hidden="true"
              className="absolute top-3 right-3 font-mono-num text-[11px] font-medium text-slate-400/75"
            >
              {String(channelNumber).padStart(2, '0')}
            </span>
          )}

          {channel.logoUrl && !imgFailed ? (
            <img
              src={channel.logoUrl}
              alt={channel.name}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="ui-moment-depth max-h-16 sm:max-h-[74px] max-w-[72%] object-contain"
            />
          ) : channel.type === 'radio' ? (
            <Radio className="ui-moment-depth h-9 w-9 text-slate-400" />
          ) : (
            <Tv className="ui-moment-depth h-9 w-9 text-slate-600" />
          )}

          <span
            aria-hidden="true"
            className={`absolute bottom-3 right-3 flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#06070A] shadow-lg transition-all duration-200 ${
              isActive
                ? 'opacity-100 scale-100'
                : 'opacity-0 scale-90 group-hover:opacity-100 group-hover:scale-100 group-focus-within:opacity-100 group-focus-within:scale-100'
            }`}
          >
            <Play className="h-4 w-4 fill-[#06070A]" />
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] px-4 py-3">
          <div className="min-w-0 space-y-0.5">
            <h3
              className={`line-clamp-1 text-sm font-bold tracking-tight ${
                isActive ? 'text-white' : 'text-slate-100'
              }`}
            >
              {channel.name}
            </h3>
            <p className="text-[11px] text-slate-400 truncate">
              {channel.type === 'radio'
                ? 'بث إذاعي مباشر'
                : isActive
                  ? 'يعمل الآن · مباشر'
                  : channel.sources.length > 1
                    ? `مباشر · ${channel.sources.length} سيرفرات`
                    : 'بث مباشر · جودة متكيّفة'}
            </p>
          </div>
          {isActive && (
            <span
              aria-hidden="true"
              className="text-[10px] font-bold text-emerald-400 whitespace-nowrap shrink-0"
            >
              نشط
            </span>
          )}
        </div>
      </button>
    </div>
  );
}
