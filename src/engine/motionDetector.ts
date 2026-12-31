import type { RoiBox } from '../types/game';

const SMALL_W = 64;
const SMALL_H = 48;
const PIXEL_DIFF_THRESHOLD = 38;
const RATIO_THRESHOLD = 0.14;
const COOLDOWN_MS = 600;

export class WaveMotionDetector {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly prev: Uint8ClampedArray;
  private lastTriggerAt = 0;
  private hasPrev = false;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = SMALL_W;
    this.canvas.height = SMALL_H;
    const ctx = this.canvas.getContext('2d', {
      willReadFrequently: true,
      alpha: false,
    });
    if (!ctx) {
      throw new Error('WaveMotionDetector: 2D context tidak tersedia');
    }
    this.ctx = ctx;
    this.prev = new Uint8ClampedArray(SMALL_W * SMALL_H * 4);
  }

  /**
   * Bandingkan frame video saat ini dengan frame sebelumnya pada ROI.
   * Mengembalikan true bila rata-rata perubahan piksel melewati threshold
   * dan cooldown sudah lewat.
   */
  detectWave(video: HTMLVideoElement, roiNormalized: RoiBox): boolean {
    if (!video || video.readyState < 2) return false;

    const now = performance.now();
    if (now - this.lastTriggerAt < COOLDOWN_MS) {
      // tetap gambar supaya tidak menumpuk perbedaan
      this.drawSmall(video, roiNormalized);
      const cooldownData = this.ctx.getImageData(0, 0, SMALL_W, SMALL_H).data;
      this.prev.set(cooldownData);
      this.hasPrev = true;
      return false;
    }

    this.drawSmall(video, roiNormalized);
    const img = this.ctx.getImageData(0, 0, SMALL_W, SMALL_H);
    const data = img.data;

    if (!this.hasPrev) {
      this.prev.set(data);
      this.hasPrev = true;
      return false;
    }

    let changed = 0;
    const total = SMALL_W * SMALL_H;
    for (let i = 0; i < total; i++) {
      const idx = i * 4;
      const dr = Math.abs(data[idx] - this.prev[idx]);
      const dg = Math.abs(data[idx + 1] - this.prev[idx + 1]);
      const db = Math.abs(data[idx + 2] - this.prev[idx + 2]);
      const diff = (dr + dg + db) / 3;
      if (diff > PIXEL_DIFF_THRESHOLD) changed++;
      this.prev[idx] = data[idx];
      this.prev[idx + 1] = data[idx + 1];
      this.prev[idx + 2] = data[idx + 2];
      this.prev[idx + 3] = data[idx + 3];
    }

    const ratio = changed / total;
    if (ratio >= RATIO_THRESHOLD) {
      this.lastTriggerAt = now;
      return true;
    }
    return false;
  }

  private drawSmall(video: HTMLVideoElement, roi: RoiBox): void {
    const vw = video.videoWidth || 1;
    const vh = video.videoHeight || 1;
    const sx = Math.max(0, Math.floor(roi.x * vw));
    const sy = Math.max(0, Math.floor(roi.y * vh));
    const sw = Math.max(1, Math.floor(roi.w * vw));
    const sh = Math.max(1, Math.floor(roi.h * vh));
    this.ctx.drawImage(video, sx, sy, sw, sh, 0, 0, SMALL_W, SMALL_H);
  }
}
