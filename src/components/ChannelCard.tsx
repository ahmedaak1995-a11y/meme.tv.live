import { useState } from 'react';
import { Play, Radio, Star, Tv } from 'lucide-react';
import type { BroadcastChannel } from '../types/broadcast';

interface ChannelCardProps {
  channel: BroadcastChannel;
  channelNumber?: number;
  isActive: boolean;
  isFavorite: boolean;
  subtitle?: string;
  onSelect: (channel: BroadcastChannel) => void;
  onToggleFavorite: (channelId: string) => void;
  onPrefetch?: (channel: BroadcastChannel) => void;
}

export function ChannelCard({
  channel,
  channelNumber,
  isActive,
  isFavorite,
  subtitle,
  onSelect,
  onToggleFavorite,
  onPrefetch,
}: ChannelCardProps) {
  const [imgError, setImgError] = useState(false);

  return (
    <div
      role="button"
      tabIndex={0}
      data-tv-card="true"
      onClick={() => onSelect(channel)}
      onMouseEnter={() => onPrefetch?.(channel)}
      onFocus={() => onPrefetch?.(channel)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(channel);
        }
      }}
      className={`group relative flex flex-col overflow-hidden rounded-lg border text-right transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
        isActive
          ? 'border-blue-500 bg-[#151A24]'
          : 'border-white/[0.08] bg-[#111318] hover:border-white/[0.18] hover:bg-[#171A22]'
      }`}
    >
      {/* Clean Flat 16:9 Artwork Stage */}
      <div className="relative flex aspect-[16/9] w-full items-center justify-center bg-[#0C0E13] px-4 py-3 border-b border-white/[0.06]">
        {channelNumber !== undefined && (
          <span className="absolute top-2 right-2 font-mono-num text-[11px] font-medium text-slate-400">
            {String(channelNumber).padStart(2, '0')}
          </span>
        )}

        <button
          type="button"
          aria-label={isFavorite ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة'}
          onClick={(e) => {
            e.stopPropagation();
            onToggleFavorite(channel.id);
          }}
          className={`absolute top-1.5 left-1.5 flex h-7 w-7 items-center justify-center rounded-md transition-colors ${
            isFavorite
              ? 'text-amber-400 bg-white/[0.06]'
              : 'text-slate-500 hover:bg-white/[0.08] hover:text-slate-200'
          }`}
        >
          <Star className={`h-3.5 w-3.5 ${isFavorite ? 'fill-amber-400' : ''}`} />
        </button>

        {channel.logoUrl && !imgError ? (
          <img
            src={channel.logoUrl}
            alt={channel.name}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="max-h-14 max-w-[78%] object-contain"
          />
        ) : channel.type === 'radio' ? (
          <Radio className="h-8 w-8 text-slate-500" />
        ) : (
          <Tv className="h-8 w-8 text-slate-500" />
        )}

        {isActive && (
          <span
            aria-label="قيد التشغيل"
            className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded bg-blue-600 px-1.5 py-0.5 text-[10px] font-semibold text-white"
          >
            <Play className="h-2.5 w-2.5 fill-white" />
            مباشر
          </span>
        )}
      </div>

      {/* Crisp Editorial Metadata Footer */}
      <div className="flex flex-1 flex-col justify-between gap-0.5 px-3 py-2.5">
        <h3 className="truncate font-display text-sm font-semibold text-slate-100 group-hover:text-white">
          {channel.name}
        </h3>
        <p className="truncate text-[11px] text-slate-400">
          {subtitle || (channel.type === 'radio' ? 'بث إذاعي' : 'بث مباشر')}
        </p>
      </div>
    </div>
  );
}
