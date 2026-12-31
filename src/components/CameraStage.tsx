import { useEffect, useRef, useState } from 'react';
import type { FaceAnchor, LessonItem, RoiBox } from '../types/game';
import { CloudParticleEngine } from '../engine/cloudParticles';
import { WaveMotionDetector } from '../engine/motionDetector';
import { useFaceTracker } from '../hooks/useFaceTracker';

export interface CameraStageProps {
  activeLesson: LessonItem | null;
  replayTrigger: number;
  isSpeaking: boolean;
  onWaveDissolve?: () => void;
}

type CameraStatus = 'idle' | 'requesting' | 'ready' | 'denied' | 'error';

export default function CameraStage({
  activeLesson,
  replayTrigger,
  isSpeaking,
  onWaveDissolve,
}: CameraStageProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const engineRef = useRef<CloudParticleEngine | null>(null);
  const detectorRef = useRef<WaveMotionDetector | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const anchorRef = useRef<FaceAnchor>({
    x: 0.5,
    y: 0.45,
    scale: 1,
    detected: false,
  });
  const isSpeakingRef = useRef(isSpeaking);
  isSpeakingRef.current = isSpeaking;
  const onWaveRef = useRef(onWaveDissolve);
  onWaveRef.current = onWaveDissolve;

  const [status, setStatus] = useState<CameraStatus>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const { anchor, isWorkerReady } = useFaceTracker(videoRef, status === 'ready');
  anchorRef.current = anchor;
  void isWorkerReady;

  // Init engine & detector sekali
  useEffect(() => {
    try {
      engineRef.current = new CloudParticleEngine();
    } catch {
      engineRef.current = null;
    }
    try {
      detectorRef.current = new WaveMotionDetector();
    } catch {
      detectorRef.current = null;
    }
    return () => {
      engineRef.current = null;
      detectorRef.current = null;
    };
  }, []);

  // Start camera
  useEffect(() => {
    let cancelled = false;

    const start = async () => {
      setStatus('requesting');
      setErrorMsg(null);
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
      ) {
        setStatus('error');
        setErrorMsg('Kamera tidak tersedia di perangkat ini.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: 'user',
            width: { ideal: 640 },
            height: { ideal: 480 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        video.srcObject = stream;
        await video.play();
        if (!cancelled) setStatus('ready');
      } catch (err) {
        if (cancelled) return;
        const e = err as { name?: string; message?: string };
        if (
          e.name === 'NotAllowedError' ||
          e.name === 'PermissionDeniedError'
        ) {
          setStatus('denied');
          setErrorMsg(
            'Izin kamera belum diberikan. Minta orang tua mengizinkan kamera ya.'
          );
        } else if (e.name === 'NotFoundError') {
          setStatus('error');
          setErrorMsg('Kamera tidak ditemukan di perangkat ini.');
        } else {
          setStatus('error');
          setErrorMsg('Kamera belum bisa dinyalakan. Coba lagi ya.');
        }
      }
    };

    void start();

    return () => {
      cancelled = true;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      const video = videoRef.current;
      if (video) video.srcObject = null;
    };
  }, [retryCount]);

  // Set target text ketika lesson atau replayTrigger berubah
  const lastLessonIdRef = useRef<string | null>(null);
  const lastReplayRef = useRef<number>(-1);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (!activeLesson) {
      engine.dissolve(1);
      lastLessonIdRef.current = null;
      lastReplayRef.current = replayTrigger;
      return;
    }
    const changedLesson = lastLessonIdRef.current !== activeLesson.id;
    const changedReplay = lastReplayRef.current !== replayTrigger;
    if (!changedLesson && !changedReplay) return;
    lastLessonIdRef.current = activeLesson.id;
    lastReplayRef.current = replayTrigger;
    const canvas = canvasRef.current;
    const w = canvas?.width ?? 640;
    const h = canvas?.height ?? 480;
    engine.setTargetText(activeLesson.label, activeLesson.color, w, h);
  }, [activeLesson, replayTrigger]);

  // Loop rAF
  useEffect(() => {
    const loop = (now: number) => {
      const canvas = canvasRef.current;
      const container = containerRef.current;
      const video = videoRef.current;
      if (!canvas || !container) {
        rafRef.current = requestAnimationFrame(loop);
        return;
      }

      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(1, Math.round(rect.width * dpr));
      const targetH = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        rafRef.current = requestAnimationFrame(loop);
        return;
      }

      const prev = lastTsRef.current;
      lastTsRef.current = now;
      const dt = prev !== null ? Math.min(0.05, (now - prev) / 1000) : 0;
      void dt;

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const engine = engineRef.current;
      const detector = detectorRef.current;
      const anchorNow = anchorRef.current;
      // Mirror sumbu X anchor agar posisi huruf selaras dengan video selfie yang di-mirror,
      // sementara canvas sendiri tidak di-mirror sehingga bentuk huruf/angka tidak terbalik.
      const displayAnchor: FaceAnchor = anchorNow.detected
        ? { ...anchorNow, x: 1 - anchorNow.x }
        : anchorNow;

      if (engine) {
        engine.updateAndDraw(
          ctx,
          canvas.width,
          canvas.height,
          displayAnchor,
          isSpeakingRef.current
        );

        if (
          detector &&
          video &&
          status === 'ready' &&
          engine.getPhase() === 'holding'
        ) {
          const roi: RoiBox = {
            x: Math.max(0, anchorNow.x - 0.225),
            y: Math.max(0, anchorNow.y - 0.175),
            w: 0.45,
            h: 0.35,
          };
          const wave = detector.detectWave(video, roi);
          if (wave) {
            engine.dissolve(1);
            onWaveRef.current?.();
          }
        }
      }

      rafRef.current = requestAnimationFrame(loop);
    };

    rafRef.current = requestAnimationFrame(loop);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      lastTsRef.current = null;
    };
  }, [status]);

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full overflow-hidden bg-slate-900"
    >
      {/* Hanya video selfie yang di-mirror; canvas partikel tetap normal agar huruf/angka terbaca benar */}
      <video
        ref={videoRef}
        className="absolute inset-0 h-full w-full object-cover scale-x-[-1]"
        autoPlay
        playsInline
        muted
      />
      <canvas
        ref={canvasRef}
        className="absolute inset-0 h-full w-full pointer-events-none"
      />

      {status === 'requesting' && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-900/70 text-white text-center px-6">
          <div>
            <div className="text-lg font-semibold">Menyiapkan kamera…</div>
            <div className="text-sm opacity-80 mt-1">
              Izinkan kamera agar awan ajaib bisa muncul.
            </div>
          </div>
        </div>
      )}

      {(status === 'denied' || status === 'error') && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-900/80 text-white text-center px-6">
          <div>
            <div className="text-lg font-semibold">Kamera belum aktif</div>
            <div className="text-sm opacity-90 mt-2">
              {errorMsg ?? 'Terjadi kendala saat menyalakan kamera.'}
            </div>
            <button
              type="button"
              className="mt-4 rounded-xl bg-sky-500 px-4 py-2 text-sm font-semibold text-white shadow hover:bg-sky-600"
              onClick={() => {
                setErrorMsg(null);
                setRetryCount((c) => c + 1);
              }}
            >
              Coba Lagi
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
