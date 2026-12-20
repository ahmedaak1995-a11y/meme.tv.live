import { Radio, Tv } from 'lucide-react';
import type { BroadcastKind, BroadcastTopic } from '../types/broadcast';

interface CategorySidebarProps {
  kind: BroadcastKind;
  topics: BroadcastTopic[];
  activeTopicId: string;
  loading: boolean;
  onSelectTopic: (topicId: string) => void;
}

export function CategorySidebar({
  kind,
  topics,
  activeTopicId,
  loading,
  onSelectTopic,
}: CategorySidebarProps) {
  return (
    <nav
      aria-label={kind === 'radio' ? 'باقات الإذاعة' : 'باقات القنوات'}
      className="border-y border-white/[0.08] bg-[#0D0F14] px-4 sm:px-5 py-2.5"
    >
      <div className="flex items-center gap-2 overflow-x-auto scrollbar-none">
        <span className="inline-flex items-center gap-1.5 shrink-0 pl-2 ml-1 border-l border-white/[0.08] text-xs font-semibold text-slate-300 whitespace-nowrap">
          {kind === 'radio' ? <Radio className="h-3.5 w-3.5 text-blue-400" /> : <Tv className="h-3.5 w-3.5 text-blue-400" />}
          {kind === 'radio' ? 'الإذاعة' : 'الباقات'}
        </span>

        {loading && topics.length === 0 ? (
          Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-8 w-24 shrink-0 animate-pulse rounded-md bg-white/[0.06]" />
          ))
        ) : (
          topics.map((topic) => {
            const active = topic.id === activeTopicId;
            return (
              <button
                key={topic.id}
                type="button"
                onClick={() => onSelectTopic(topic.id)}
                className={`shrink-0 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
                }`}
              >
                {topic.id === 'bein_sport' ? 'beIN Sports' : topic.name}
              </button>
            );
          })
        )}
      </div>
    </nav>
  );
}
