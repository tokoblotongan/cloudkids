import { useEffect, useRef, useState } from 'react';
import type { FaceAnchor, LessonItem, RoiBox } from '../types/game';
import { CloudParticleEngine } from '../engine/cloudParticles';
import { WaveMotionDetector } from '../engine/motionDetector';
import { useFaceTracker } from '../hooks/useFaceTracker';

export interface CameraStageProps {
  activeLesson: LessonItem | null;
  replayTrigger: number;
  isSpeaking: boolean;
  volume: number;
  onWaveDissolve?: () => void;
}

type CameraStatus = 'idle' | 'requesting' | 'ready' | 'denied' | 'error';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext ||
    null
  );
}

/** Efek suara pop/boing lembut saat huruf muncul. */
function playPopSfx(ctx: AudioContext | null): void {
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.085);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.14);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.09, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);
  } catch {
    // abaikan jika audio diblokir browser
  }
}

/** Efek suara whoosh/sparkle lembut saat huruf dikibas & larut. */
function playSparkleWhooshSfx(ctx: AudioContext | null): void {
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const now = ctx.currentTime;

    // 1. Whoosh lembut dari white noise berfilter
    const dur = 0.28;
    const bufLen = Math.floor(ctx.sampleRate * dur);
    const buffer = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufLen);
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(550, now);
    filter.frequency.exponentialRampToValueAtTime(2200, now + dur);
    filter.Q.value = 1.6;

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.001, now);
    nGain.gain.linearRampToValueAtTime(0.07, now + 0.04);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + dur + 0.02);

    // 2. Nada sparkle lembut menaik
    const notes = [880, 1175, 1568];
    notes.forEach((freq, idx) => {
      const t0 = now + idx * 0.055;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.045, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.2);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.22);
    });
  } catch {
    // abaikan jika audio diblokir browser
  }
}

export default function CameraStage({
  activeLesson,
  replayTrigger,
  isSpeaking,
  volume,
  onWaveDissolve,
}: CameraStageProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const engineRef = useRef<CloudParticleEngine | null>(null);
  const detectorRef = useRef<WaveMotionDetector | null>(null);
  const sfxCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const anchorRef = useRef<FaceAnchor>({
    x: 0.5,
    y: 0.45,
    scale: 1,
    detected: false,
  });
  const isSpeakingRef = useRef(isSpeaking);
  isSpeakingRef.current = isSpeaking;
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const onWaveRef = useRef(onWaveDissolve);
  onWaveRef.current = onWaveDissolve;

  const [status, setStatus] = useState<CameraStatus>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const { anchor, isWorkerReady } = useFaceTracker(videoRef, status === 'ready');
  anchorRef.current = anchor;
  void isWorkerReady;

  const getSfxCtx = (): AudioContext | null => {
    if (sfxCtxRef.current) return sfxCtxRef.current;
    const Ctor = getAudioContextCtor();
    if (!Ctor) return null;
    try {
      sfxCtxRef.current = new Ctor();
    } catch {
      sfxCtxRef.current = null;
    }
    return sfxCtxRef.current;
  };

  // Init engine & detector sekali, bersihkan audio ctx saat unmount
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
      if (sfxCtxRef.current) {
        try {
          void sfxCtxRef.current.close();
        } catch {
          // abaikan
        }
        sfxCtxRef.current = null;
      }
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
    playPopSfx(getSfxCtx());
  }, [activeLesson, replayTrigger]);

  // Loop rAF
  useEffect(() => {
    const loop = () => {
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

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const engine = engineRef.current;
      const detector = detectorRef.current;
      const anchorNow = anchorRef.current;

      // Mirror sumbu X anchor agar selaras dengan video selfie yang di-mirror,
      // lalu geser ke samping atas bahu/kepala agar tengah wajah anak tetap terlihat jelas.
      let displayX = 0.68;
      let displayY = 0.34;
      if (anchorNow.detected) {
        const mirroredX = 1 - anchorNow.x;
        displayX = clamp(mirroredX + 0.18, 0.2, 0.8);
        displayY = Math.max(0.2, anchorNow.y - 0.18);
      }

      const displayAnchor: FaceAnchor = {
        x: displayX,
        y: displayY,
        scale: anchorNow.scale,
        detected: anchorNow.detected,
      };

      if (engine) {
        engine.updateAndDraw(
          ctx,
          canvas.width,
          canvas.height,
          displayAnchor,
          isSpeakingRef.current,
          volumeRef.current
        );

        if (
          detector &&
          video &&
          status === 'ready' &&
          engine.getPhase() === 'holding'
        ) {
          // ROI pada video mentah (unmirrored) diselaraskan dengan posisi baru huruf di samping atas bahu
          const roiW = 0.38;
          const roiH = 0.34;
          const rawCenterX = 1 - displayX;
          const rawCenterY = displayY;
          const roi: RoiBox = {
            x: clamp(rawCenterX - roiW / 2, 0, 1 - roiW),
            y: clamp(rawCenterY - roiH / 2, 0, 1 - roiH),
            w: roiW,
            h: roiH,
          };
          const wave = detector.detectWave(video, roi);
          if (wave) {
            engine.dissolve(1);
            playSparkleWhooshSfx(getSfxCtx());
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

      {/* Indikator debug kecil pelacakan wajah di pojok kiri atas */}
      {status === 'ready' && (
        <div
          className="pointer-events-none absolute left-3 top-3 z-30 flex items-center gap-1.5 rounded-full bg-slate-900/35 px-2 py-1 backdrop-blur-sm"
          title={anchor.detected ? 'Wajah terdeteksi' : 'Mencari wajah...'}
          aria-label={anchor.detected ? 'Wajah terdeteksi' : 'Mencari wajah'}
        >
          <span
            className={
              'h-2.5 w-2.5 rounded-full transition-colors duration-200 ' +
              (anchor.detected
                ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]'
                : 'animate-pulse bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.8)]')
            }
          />
        </div>
      )}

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
