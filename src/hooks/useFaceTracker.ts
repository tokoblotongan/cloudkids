import { useEffect, useRef, useState } from 'react';
import type { FaceAnchor } from '../types/game';

const DEFAULT_ANCHOR: FaceAnchor = {
  x: 0.5,
  y: 0.45,
  scale: 1,
  detected: false,
};

const SEND_INTERVAL_MS = 100;

interface WorkerResultMessage {
  type: 'result';
  ts: number;
  anchor: FaceAnchor;
}

interface WorkerReadyMessage {
  type: 'ready';
}

interface WorkerErrorMessage {
  type: 'error';
  message: string;
}

type WorkerMessage = WorkerResultMessage | WorkerReadyMessage | WorkerErrorMessage;

export interface UseFaceTrackerResult {
  anchor: FaceAnchor;
  isWorkerReady: boolean;
}

export function useFaceTracker(
  videoRef: React.RefObject<HTMLVideoElement | null>,
  enabled: boolean
): UseFaceTrackerResult {
  const [anchor, setAnchor] = useState<FaceAnchor>(DEFAULT_ANCHOR);
  const [isWorkerReady, setIsWorkerReady] = useState(false);

  const workerRef = useRef<Worker | null>(null);
  const intervalRef = useRef<number | null>(null);
  const busyRef = useRef(false);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  useEffect(() => {
    if (!enabled) {
      if (intervalRef.current !== null) {
        window.clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      setAnchor(DEFAULT_ANCHOR);
      return;
    }

    let cancelled = false;

    const startWorker = () => {
      if (workerRef.current) return;
      try {
        console.log('[CloudKids FaceTracker] Menjalankan vision worker...');
        const worker = new Worker(
          new URL('../engine/vision.worker.ts', import.meta.url),
          { type: 'module' }
        );
        workerRef.current = worker;

        worker.onmessage = (ev: MessageEvent<WorkerMessage>) => {
          const msg = ev.data;
          if (!msg || typeof msg !== 'object') return;
          if (msg.type === 'ready') {
            console.log('[CloudKids FaceTracker] Vision worker siap digunakan.');
            if (!cancelled) setIsWorkerReady(true);
            return;
          }
          if (msg.type === 'error') {
            console.error('[CloudKids FaceTracker] Error dari vision worker:', msg.message);
            if (!cancelled) setIsWorkerReady(false);
            return;
          }
          if (msg.type === 'result') {
            busyRef.current = false;
            if (cancelled) return;
            const a = msg.anchor;
            if (
              a &&
              typeof a.x === 'number' &&
              typeof a.y === 'number' &&
              typeof a.scale === 'number' &&
              typeof a.detected === 'boolean'
            ) {
              setAnchor(a);
            } else {
              setAnchor(DEFAULT_ANCHOR);
            }
          }
        };

        worker.onerror = (err) => {
          console.error('[CloudKids FaceTracker] Worker crash/onerror:', err.message || err);
          busyRef.current = false;
          if (!cancelled) setIsWorkerReady(false);
        };
      } catch (err) {
        console.error(
          '[CloudKids FaceTracker] Gagal membuat vision worker:',
          err instanceof Error ? err.message : String(err)
        );
        if (!cancelled) setIsWorkerReady(false);
      }
    };

    startWorker();

    const sendFrame = () => {
      if (cancelled || busyRef.current) return;
      const video = videoRef.current;
      const worker = workerRef.current;
      if (!video || !worker) return;
      if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
        return;
      }
      busyRef.current = true;
      createImageBitmap(video)
        .then((bitmap) => {
          if (cancelled || !workerRef.current) {
            bitmap.close();
            busyRef.current = false;
            return;
          }
          const ts = performance.now();
          workerRef.current.postMessage(
            { type: 'frame', bitmap, ts },
            [bitmap]
          );
        })
        .catch(() => {
          busyRef.current = false;
        });
    };

    intervalRef.current = window.setInterval(sendFrame, SEND_INTERVAL_MS);

    return () => {
      cancelled = true;
      if (intervalRef.current !== null) {
        window.clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      if (workerRef.current) {
        try {
          workerRef.current.terminate();
        } catch {
          // abaikan
        }
        workerRef.current = null;
      }
      busyRef.current = false;
      setIsWorkerReady(false);
    };
  }, [enabled, videoRef]);

  return { anchor, isWorkerReady };
}
