/// <reference lib="webworker" />
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import type { FaceAnchor } from '../types/game';

const WASM_VERSION = '0.10.14';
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

async function init(): Promise<void> {
  try {
    const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
    let lm: FaceLandmarker;
    try {
      lm = await FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: FACE_MODEL, delegate: 'GPU' },
        runningMode: 'VIDEO',
        numFaces: 1,
      });
    } catch {
      lm = await FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: FACE_MODEL, delegate: 'CPU' },
        runningMode: 'VIDEO',
        numFaces: 1,
      });
    }
    landmarker = lm;
    const ready: VisionReadyMessage = { type: 'ready' };
    (self as unknown as DedicatedWorkerGlobalScope).postMessage(ready);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const out: VisionErrorMessage = { type: 'error', message: msg };
    (self as unknown as DedicatedWorkerGlobalScope).postMessage(out);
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
  return {
    x: Math.max(0, Math.min(1, mouthX)),
    y: Math.max(0, Math.min(1, mouthY)),
    scale,
    detected: true,
  };
}

init().catch((err) => {
  const msg = err instanceof Error ? err.message : String(err);
  const out: VisionErrorMessage = { type: 'error', message: msg };
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(out);
});

self.onmessage = (ev: MessageEvent<MainToWorker>) => {
  const msg = ev.data;
  if (msg.type !== 'frame') {
    return;
  }
  const { bitmap, ts } = msg;
  try {
    if (!landmarker) {
      const out: VisionResultMessage = {
        type: 'result',
        ts,
        anchor: { x: 0.5, y: 0.5, scale: 0.5, detected: false },
      };
      (self as unknown as DedicatedWorkerGlobalScope).postMessage(out);
      return;
    }
    const anchor = computeAnchor(landmarker, bitmap, ts);
    const out: VisionResultMessage = { type: 'result', ts, anchor };
    (self as unknown as DedicatedWorkerGlobalScope).postMessage(out);
  } catch {
    const out: VisionResultMessage = {
      type: 'result',
      ts,
      anchor: { x: 0.5, y: 0.5, scale: 0.5, detected: false },
    };
    (self as unknown as DedicatedWorkerGlobalScope).postMessage(out);
  } finally {
    try {
      bitmap.close();
    } catch {
      // abaikan
    }
  }
};
