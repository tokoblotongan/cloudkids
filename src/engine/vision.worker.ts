/// <reference lib="webworker" />
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import type { FaceAnchor } from '../types/game';

/** Harus cocok dengan versi @mediapipe/tasks-vision di package.json (1.5.0). */
const WASM_VERSION = '1.5.0';
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${WASM_VERSION}/wasm`;
const FACE_MODEL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

export interface VisionFrameMessage {
  type: 'frame';
  bitmap: ImageBitmap;
  ts: number;
}

export interface VisionResultMessage {
  type: 'result';
  ts: number;
  anchor: FaceAnchor;
}

export interface VisionErrorMessage {
  type: 'error';
  message: string;
}

export interface VisionReadyMessage {
  type: 'ready';
}

type MainToWorker = VisionFrameMessage;
type WorkerToMain = VisionResultMessage | VisionErrorMessage | VisionReadyMessage;

let landmarker: FaceLandmarker | null = null;
let lastTs = 0;
let loggedFirstFace = false;

function post(msg: WorkerToMain): void {
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(msg);
}

async function init(): Promise<void> {
  try {
    console.log(
      `[CloudKids Vision] Memuat WASM MediaPipe v${WASM_VERSION} (module) dari ${WASM_URL}`
    );
    // useModule = true WAJIB untuk Web Worker { type: 'module' } agar tidak memanggil importScripts()
    const fileset = await FilesetResolver.forVisionTasks(WASM_URL, true);
    console.log('[CloudKids Vision] WASM berhasil dimuat. Memuat model FaceLandmarker...');

    const commonOptions = {
      runningMode: 'VIDEO' as const,
      numFaces: 1,
      minFaceDetectionConfidence: 0.3,
      minFacePresenceConfidence: 0.3,
      minTrackingConfidence: 0.3,
    };

    let lm: FaceLandmarker;
    try {
      lm = await FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: FACE_MODEL, delegate: 'GPU' },
        ...commonOptions,
      });
      console.log('[CloudKids Vision] FaceLandmarker siap (delegate: GPU).');
    } catch (gpuErr) {
      console.warn(
        '[CloudKids Vision] Delegate GPU gagal, beralih ke CPU:',
        gpuErr instanceof Error ? gpuErr.message : String(gpuErr)
      );
      lm = await FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: FACE_MODEL, delegate: 'CPU' },
        ...commonOptions,
      });
      console.log('[CloudKids Vision] FaceLandmarker siap (delegate: CPU).');
    }

    landmarker = lm;
    post({ type: 'ready' });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[CloudKids Vision] Gagal memuat FaceLandmarker:', msg, err);
    post({ type: 'error', message: msg });
  }
}

function computeAnchor(
  lm: FaceLandmarker,
  bitmap: ImageBitmap,
  ts: number
): FaceAnchor {
  let tsUse = ts;
  if (tsUse <= lastTs) tsUse = lastTs + 1;
  lastTs = tsUse;

  const res = lm.detectForVideo(bitmap, tsUse);
  const faces = res.faceLandmarks;
  if (!faces || faces.length === 0) {
    return { x: 0.5, y: 0.5, scale: 0.5, detected: false };
  }
  const fm = faces[0];
  // 13 = bibir atas, 14 = bibir bawah
  const upper = fm[13];
  const lower = fm[14];
  if (!upper || !lower) {
    return { x: 0.5, y: 0.5, scale: 0.5, detected: false };
  }
  const mouthX = (upper.x + lower.x) / 2;
  const mouthY = (upper.y + lower.y) / 2;
  // scale dari tinggi wajah (10 -> 152) agar ukuran huruf proporsional.
  const top = fm[10];
  const bottom = fm[152];
  let scale = 0.5;
  if (top && bottom) {
    const faceH = Math.hypot(bottom.x - top.x, bottom.y - top.y);
    scale = Math.max(0.15, Math.min(1, faceH * 2.2));
  }

  if (!loggedFirstFace) {
    loggedFirstFace = true;
    console.log('[CloudKids Vision] Wajah pertama terdeteksi!', {
      x: Number(mouthX.toFixed(2)),
      y: Number(mouthY.toFixed(2)),
      scale: Number(scale.toFixed(2)),
    });
  }

  return {
    x: Math.max(0, Math.min(1, mouthX)),
    y: Math.max(0, Math.min(1, mouthY)),
    scale,
    detected: true,
  };
}

init().catch((err) => {
  const msg = err instanceof Error ? err.message : String(err);
  console.error('[CloudKids Vision] Error inisialisasi tak terduga:', msg, err);
  post({ type: 'error', message: msg });
});

self.onmessage = (ev: MessageEvent<MainToWorker>) => {
  const msg = ev.data;
  if (msg.type !== 'frame') {
    return;
  }
  const { bitmap, ts } = msg;
  try {
    if (!landmarker) {
      post({
        type: 'result',
        ts,
        anchor: { x: 0.5, y: 0.5, scale: 0.5, detected: false },
      });
      return;
    }
    const anchor = computeAnchor(landmarker, bitmap, ts);
    post({ type: 'result', ts, anchor });
  } catch (err) {
    console.warn(
      '[CloudKids Vision] Error memproses frame:',
      err instanceof Error ? err.message : String(err)
    );
    post({
      type: 'result',
      ts,
      anchor: { x: 0.5, y: 0.5, scale: 0.5, detected: false },
    });
  } finally {
    try {
      bitmap.close();
    } catch {
      // abaikan
    }
  }
};
