import { useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Play, Radio, Star, Tv } from 'lucide-react';
import type { BroadcastChannel } from '../types/broadcast';

interface ChannelCardProps {
  channel: BroadcastChannel;
  isActive: boolean;
  isFavorite: boolean;
  channelNumber?: number;
  onSelect: (channel: BroadcastChannel) => void;
  onToggleFavorite: (channelId: string) => void;
}

export function ChannelCard({
  channel,
  isActive,
  isFavorite,
  channelNumber,
  onSelect,
  onToggleFavorite,
}: ChannelCardProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    const clientX = e.clientX;
    const clientY = e.clientY;
    window.requestAnimationFrame(() => {
      const rect = el.getBoundingClientRect();
      el.style.setProperty('--mx', `${(clientX - rect.left).toFixed(1)}px`);
      el.style.setProperty('--my', `${(clientY - rect.top).toFixed(1)}px`);
    });
  };

  return (
    <div
      onPointerMove={handlePointerMove}
      onPointerLeave={(e) => {
        e.currentTarget.style.setProperty('--mx', '50%');
        e.currentTarget.style.setProperty('--my', '35%');
      }}
      className={`ui-moment-card group relative flex flex-col overflow-hidden rounded-2xl border ${
        isActive
          ? 'border-violet-400 bg-[#1B1D33] ring-2 ring-violet-400/70 shadow-lg shadow-violet-950/50'
          : 'border-white/8 bg-[#121320] hover:border-white/25 hover:bg-[#181A2C] focus-within:border-violet-400 focus-within:ring-2 focus-within:ring-violet-400/80'
      }`}
    >
      <button
        type="button"
        aria-label={isFavorite ? `إزالة ${channel.name} من المفضلة` : `إضافة ${channel.name} للمفضلة`}
        onClick={(e) => {
          e.stopPropagation();
          onToggleFavorite(channel.id);
        }}
        className={`absolute top-1 left-1 z-10 flex h-11 w-11 items-center justify-center rounded-xl transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
          isFavorite
            ? 'text-amber-400 bg-black/45'
            : 'text-slate-400 opacity-80 hover:text-white group-hover:opacity-100'
        }`}
      >
        <Star className={`h-4 w-4 ${isFavorite ? 'fill-amber-400' : ''}`} />
      </button>

      <button
        type="button"
        data-tv-card="true"
        onClick={() => onSelect(channel)}
        className="flex flex-1 flex-col text-right rounded-2xl focus:outline-none focus-visible:bg-[#1F213A]"
      >
        <div className="relative flex aspect-[16/10] w-full items-center justify-center bg-gradient-to-b from-[#181A2C] to-[#0E0F19] p-4">
          {typeof channelNumber === 'number' && (
            <span
              aria-hidden="true"
              className="absolute top-2.5 right-2.5 font-mono-num text-[11px] font-medium text-slate-400/80"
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
              className="max-h-14 sm:max-h-16 max-w-[72%] object-contain transition-transform duration-200 group-hover:scale-105 group-focus-within:scale-105"
            />
          ) : channel.type === 'radio' ? (
            <Radio className="h-8 w-8 text-violet-400/80" />
          ) : (
            <Tv className="h-8 w-8 text-slate-600" />
          )}

          <span
            aria-hidden="true"
            className={`absolute bottom-2 right-2 flex h-7 w-7 items-center justify-center rounded-lg bg-violet-600 text-white transition-opacity duration-200 ${
              isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
            }`}
          >
            <Play className="h-3.5 w-3.5 fill-white" />
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
          <div className="min-w-0 space-y-0.5">
            <h3
              className={`line-clamp-1 text-xs sm:text-sm font-bold ${
                isActive ? 'text-violet-200' : 'text-slate-100'
              }`}
            >
              {channel.name}
            </h3>
            <p className="text-[11px] text-slate-400 truncate">
              {channel.type === 'radio'
                ? 'بث إذاعي مباشر'
                : isActive
                  ? 'يعمل الآن · مباشر'
                  : 'بث مباشر · جودة عالية'}
            </p>
          </div>
          {isActive && (
            <span
              aria-hidden="true"
              className="h-2 w-2 shrink-0 rounded-full bg-rose-500"
            />
          )}
        </div>
      </button>
    </div>
  );
}
