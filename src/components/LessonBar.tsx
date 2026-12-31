import type { LessonItem } from '../types/game';

export interface LessonBarProps {
  items: LessonItem[];
  activeId: string | null;
  onSelect: (item: LessonItem) => void;
}

export default function LessonBar({
  items,
  activeId,
  onSelect,
}: LessonBarProps) {
  return (
    <div className="absolute bottom-0 left-0 right-0 z-20 px-3 pb-3">
      <div className="mx-auto max-w-2xl rounded-2xl border border-white/30 bg-white/25 p-2 shadow-lg backdrop-blur-md">
        <div
          className="flex gap-2 overflow-x-auto scroll-smooth px-1 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          role="listbox"
          aria-label="Pilih huruf atau angka"
        >
          {items.map((item) => {
            const isActive = item.id === activeId;
            return (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={isActive}
                onClick={() => onSelect(item)}
                className={
                  'flex h-16 min-w-16 shrink-0 items-center justify-center rounded-2xl text-2xl font-extrabold text-white shadow-md transition-transform duration-150 active:scale-95 ' +
                  (isActive
                    ? 'scale-110 ring-4 ring-white ring-offset-2 ring-offset-transparent'
                    : 'hover:scale-105')
                }
                style={{
                  backgroundColor: item.color,
                  textShadow: '0 1px 2px rgba(0,0,0,0.25)',
                }}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
