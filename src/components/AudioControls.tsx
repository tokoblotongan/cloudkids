import type { LessonCategory } from '../types/game';

export type MicStatus = 'idle' | 'active' | 'denied' | 'unsupported';

export interface AudioControlsProps {
  category: LessonCategory;
  onCategoryChange: (cat: LessonCategory) => void;
  onReplay: () => void;
  hasActiveLesson: boolean;
  micStatus: MicStatus;
}

function MicIcon({ muted }: { muted: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0" />
      <path d="M12 18v3" />
      {muted && <path d="M4 4l16 16" />}
    </svg>
  );
}

function SpeakerIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 9v6h4l5 4V5L8 9H4z" />
      <path d="M16 8.5a5 5 0 0 1 0 7" />
      <path d="M19 6a9 9 0 0 1 0 12" />
    </svg>
  );
}

export default function AudioControls({
  category,
  onCategoryChange,
  onReplay,
  hasActiveLesson,
  micStatus,
}: AudioControlsProps) {
  const micActive = micStatus === 'active';
  const micMuted = micStatus === 'denied' || micStatus === 'unsupported';

  return (
    <div className="pointer-events-none absolute left-0 right-0 top-0 z-20 flex justify-center px-3 pt-3">
      <div className="pointer-events-auto flex w-full max-w-md items-center gap-2 rounded-2xl border border-white/30 bg-white/25 px-3 py-2 shadow-lg backdrop-blur-md">
        {/* Toggle kategori */}
        <div className="flex flex-1 items-center gap-1 rounded-xl bg-white/40 p-1">
          <button
            type="button"
            onClick={() => onCategoryChange('huruf')}
            aria-pressed={category === 'huruf'}
            className={
              'flex-1 rounded-lg px-3 py-2 text-sm font-bold transition ' +
              (category === 'huruf'
                ? 'bg-sky-500 text-white shadow'
                : 'text-slate-700 hover:bg-white/60')
            }
          >
            Huruf
          </button>
          <button
            type="button"
            onClick={() => onCategoryChange('angka')}
            aria-pressed={category === 'angka'}
            className={
              'flex-1 rounded-lg px-3 py-2 text-sm font-bold transition ' +
              (category === 'angka'
                ? 'bg-sky-500 text-white shadow'
                : 'text-slate-700 hover:bg-white/60')
            }
          >
            Angka
          </button>
        </div>

        {/* Tombol Ulangi Suara */}
        <button
          type="button"
          onClick={onReplay}
          disabled={!hasActiveLesson}
          aria-label="Ulangi suara"
          className={
            'flex h-11 items-center gap-1 rounded-xl px-3 text-sm font-bold shadow transition ' +
            (hasActiveLesson
              ? 'bg-amber-400 text-white hover:bg-amber-500 active:scale-95'
              : 'cursor-not-allowed bg-white/40 text-slate-400')
          }
        >
          <SpeakerIcon />
          <span className="hidden sm:inline">Ulangi</span>
        </button>

        {/* Indikator mikrofon */}
        <div
          className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/50 text-slate-700"
          title={
            micActive
              ? 'Mikrofon aktif'
              : micMuted
              ? 'Mikrofon tidak tersedia'
              : 'Mikrofon siap'
          }
          aria-label={
            micActive
              ? 'Mikrofon aktif'
              : micMuted
              ? 'Mikrofon tidak tersedia'
              : 'Mikrofon siap'
          }
        >
          {micActive ? (
            <span className="relative flex h-3 w-3">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex h-3 w-3 rounded-full bg-emerald-500" />
            </span>
          ) : (
            <span
              className={
                micMuted ? 'text-rose-500' : 'text-slate-500'
              }
            >
              <MicIcon muted={micMuted} />
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
