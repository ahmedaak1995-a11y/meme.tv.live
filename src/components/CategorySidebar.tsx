import { useMemo, useState } from 'react';
import { FolderOpen, Radio, Search, Trophy, Tv } from 'lucide-react';
import type { BroadcastKind, BroadcastTopic } from '../types/broadcast';

interface CategorySidebarProps {
  kind: BroadcastKind;
  topics: BroadcastTopic[];
  activeTopicId: string;
  loading: boolean;
  onSelectTopic: (topicId: string) => void;
}

function TopicTileIcon({
  topic,
  kind,
  selected,
}: {
  topic: BroadcastTopic;
  kind: BroadcastKind;
  selected: boolean;
}) {
  const [failed, setFailed] = useState(false);

  if (topic.iconUrl && !failed) {
    return (
      <img
        src={topic.iconUrl}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="h-5 w-5 shrink-0 rounded-md object-contain"
      />
    );
  }

  if (topic.id === 'bein_sport' || topic.id === 'live_matches' || topic.id === 'arabic_sport') {
    return (
      <Trophy
        className={`h-4 w-4 shrink-0 ${selected ? 'text-white' : 'text-violet-400'}`}
      />
    );
  }

  if (kind === 'radio') {
    return (
      <Radio
        className={`h-4 w-4 shrink-0 ${selected ? 'text-white' : 'text-violet-400'}`}
      />
    );
  }

  return (
    <Tv
      className={`h-4 w-4 shrink-0 ${selected ? 'text-white' : 'text-slate-400'}`}
    />
  );
}

export function CategorySidebar({
  kind,
  topics,
  activeTopicId,
  loading,
  onSelectTopic,
}: CategorySidebarProps) {
  const [filterText, setFilterText] = useState('');

  const filteredTopics = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return topics;
    return topics.filter((t) => t.name.toLowerCase().includes(q) || t.id.toLowerCase().includes(q));
  }, [topics, filterText]);

  return (
    <section aria-label="الباقات" className="space-y-3 px-4 sm:px-0">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <h2 className="font-display text-sm sm:text-base font-bold text-white">
            {kind === 'tv' ? 'الباقات المباشرة' : 'الباقات الإذاعية'}
          </h2>
          {topics.length > 0 && (
            <span className="text-xs text-slate-400 font-mono-num">
              · {topics.length}
            </span>
          )}
        </div>

        <div className="relative w-full sm:w-56">
          <Search className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder={kind === 'tv' ? 'تصفية الباقات...' : 'تصفية الإذاعات...'}
            className="w-full rounded-xl border border-white/10 bg-[#121320] py-2 pr-8 pl-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-violet-400 focus:outline-none"
          />
        </div>
      </div>

      {/* Smart TV Leanback Horizontal Bouquets Rail */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1.5 scrollbar-none">
        {loading && topics.length === 0 ? (
          Array.from({ length: 8 }).map((_, idx) => (
            <div
              key={idx}
              className="h-11 w-32 shrink-0 animate-pulse rounded-xl bg-white/5"
            />
          ))
        ) : filteredTopics.length === 0 ? (
          <div className="flex items-center gap-2 py-2 text-xs text-slate-400">
            <FolderOpen className="h-4 w-4 text-slate-500" />
            <span>لا توجد باقات مطابقة</span>
          </div>
        ) : (
          filteredTopics.map((topic) => {
            const selected = topic.id === activeTopicId;
            const isBein = topic.id === 'bein_sport' || topic.id === 'bein_entir';
            return (
              <button
                key={topic.id}
                type="button"
                data-topic-id={topic.id}
                onClick={() => onSelectTopic(topic.id)}
                className={`ui-moment-btn flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2 text-xs font-bold min-h-[44px] transition-all duration-150 border focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 focus-visible:scale-[1.03] ${
                  selected
                    ? 'border-violet-400 bg-violet-600 text-white shadow-lg shadow-violet-950/60'
                    : isBein
                      ? 'border-violet-500/35 bg-[#17152B] text-violet-100 hover:border-violet-400/70 hover:bg-[#201C3B]'
                      : 'border-white/8 bg-[#121320] text-slate-300 hover:border-white/20 hover:bg-[#191B2C] hover:text-white'
                }`}
              >
                <TopicTileIcon topic={topic} kind={kind} selected={selected} />
                <span>{topic.name}</span>
              </button>
            );
          })
        )}
      </div>
    </section>
  );
}
