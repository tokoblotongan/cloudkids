import { useCallback, useEffect, useRef, useState } from 'react';
import AudioControls from './components/AudioControls';
import CameraStage from './components/CameraStage';
import LessonBar from './components/LessonBar';
import { LESSONS } from './data/lessons';
import { useVoiceMeter } from './hooks/useVoiceMeter';
import type { LessonCategory, LessonItem } from './types/game';
import { playLessonAudio } from './utils/audioPlayer';

const WAVE_FEEDBACK_MS = 1500;

export default function App() {
  const [category, setCategory] = useState<LessonCategory>('huruf');
  const [activeLesson, setActiveLesson] = useState<LessonItem | null>(null);
  const [replayTrigger, setReplayTrigger] = useState<number>(0);
  const [waveFeedback, setWaveFeedback] = useState<boolean>(false);

  const { volume, isSpeaking, micStatus } = useVoiceMeter(true);

  const feedbackTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
        feedbackTimerRef.current = null;
      }
    };
  }, []);

  const showWaveFeedback = useCallback(() => {
    setWaveFeedback(true);
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setWaveFeedback(false);
      feedbackTimerRef.current = null;
    }, WAVE_FEEDBACK_MS);
  }, []);

  const handleSelectLesson = useCallback((item: LessonItem) => {
    setActiveLesson(item);
    setReplayTrigger((n) => n + 1);
    playLessonAudio(item);
  }, []);

  const handleReplay = useCallback(() => {
    if (!activeLesson) return;
    setReplayTrigger((n) => n + 1);
    playLessonAudio(activeLesson);
  }, [activeLesson]);

  const handleWaveDissolve = useCallback(() => {
    showWaveFeedback();
  }, [showWaveFeedback]);

  const filteredItems = LESSONS.filter((it) => it.category === category);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-slate-900">
      {/* Latar kamera AR full-screen */}
      <CameraStage
        activeLesson={activeLesson}
        replayTrigger={replayTrigger}
        isSpeaking={isSpeaking}
        volume={volume}
        onWaveDissolve={handleWaveDissolve}
      />

      {/* Kontrol atas: kategori + ulangi suara + indikator mic */}
      <AudioControls
        category={category}
        onCategoryChange={(cat) => {
          setCategory(cat);
          // Jangan hapus activeLesson; anak bisa tetap melihat huruf terakhir
          // sambil berpindah kategori. Bila ingin mengosongkan, tambahkan:
          // setActiveLesson(null);
        }}
        onReplay={handleReplay}
        hasActiveLesson={activeLesson !== null}
        micStatus={micStatus}
      />

      {/* Petunjuk singkat saat belum ada huruf dipilih */}
      {activeLesson === null && (
        <div className="pointer-events-none absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 text-center">
          <div className="rounded-2xl bg-white/25 px-5 py-3 text-white shadow-lg backdrop-blur-md">
            <div className="text-lg font-bold">Pilih huruf atau angka di bawah!</div>
            <div className="text-sm opacity-90">
              Nanti awan ajaib akan membentuk hurufnya di depan wajahmu.
            </div>
          </div>
        </div>
      )}

      {/* Badge pujian saat kibasan tangan melarutkan awan */}
      {waveFeedback && (
        <div className="pointer-events-none absolute left-1/2 top-24 z-30 -translate-x-1/2">
          <div className="animate-bounce rounded-full bg-amber-400/95 px-5 py-2 text-base font-extrabold text-white shadow-xl">
            Hebat! ☁️✨
          </div>
        </div>
      )}

      {/* Bar huruf/angka di bawah */}
      <LessonBar
        items={filteredItems}
        activeId={activeLesson ? activeLesson.id : null}
        onSelect={handleSelectLesson}
      />
    </main>
  );
}
