import type { CloudPhase, FaceAnchor, Particle } from '../types/game';

interface RGB {
  r: number;
  g: number;
  b: number;
}

function hexToRgb(hex: string): RGB {
  const h = hex.replace('#', '');
  const full =
    h.length === 3
      ? h.split('').map((c) => c + c).join('')
      : h.padEnd(6, '0').slice(0, 6);
  const n = parseInt(full, 16);
  return {
    r: (n >> 16) & 255,
    g: (n >> 8) & 255,
    b: n & 255,
  };
}

/** Campur warna pelajaran dengan putih agar menjadi pastel awan lembut. */
function mixWithWhite(rgb: RGB, whiteRatio: number): RGB {
  const w = Math.max(0, Math.min(1, whiteRatio));
  const c = 1 - w;
  return {
    r: Math.round(rgb.r * c + 255 * w),
    g: Math.round(rgb.g * c + 255 * w),
    b: Math.round(rgb.b * c + 255 * w),
  };
}

const MAX_PARTICLES = 180;
const MIN_PARTICLES = 60;
const SAMPLE_STEP = 9;
const TARGET_JITTER = 10;
const SPRITE_SIZE = 64;

export class CloudParticleEngine {
  private parts: Particle[] = [];
  private phase: CloudPhase = 'idle';
  private pastelRgb: RGB = { r: 255, g: 255, b: 255 };
  private time = 0;
  private pulse = 0;
  private lastTintedColor = '';
  private readonly offscreen: HTMLCanvasElement;
  private readonly octx: CanvasRenderingContext2D;
  private readonly cloudSprite: HTMLCanvasElement;
  private readonly tintedSprite: HTMLCanvasElement;
  private readonly tctx: CanvasRenderingContext2D;

  constructor() {
    this.offscreen = document.createElement('canvas');
    const ctx = this.offscreen.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('CloudParticleEngine: 2D context offscreen tidak tersedia');
    }
    this.octx = ctx;

    // 1. Sprite puff awan putih lembut dibuat sekali saat inisialisasi (ringan untuk HP low-spec)
    this.cloudSprite = document.createElement('canvas');
    this.cloudSprite.width = SPRITE_SIZE;
    this.cloudSprite.height = SPRITE_SIZE;
    const sctx = this.cloudSprite.getContext('2d');
    if (sctx) {
      const half = SPRITE_SIZE / 2;
      const grad = sctx.createRadialGradient(half, half, 0, half, half, half);
      grad.addColorStop(0, 'rgba(255, 255, 255, 0.28)');
      grad.addColorStop(0.45, 'rgba(255, 255, 255, 0.14)');
      grad.addColorStop(0.75, 'rgba(255, 255, 255, 0.04)');
      grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      sctx.fillStyle = grad;
      sctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
    }

    // 2. Canvas sprite pastel yang diperbarui hanya saat warna huruf berubah
    this.tintedSprite = document.createElement('canvas');
    this.tintedSprite.width = SPRITE_SIZE;
    this.tintedSprite.height = SPRITE_SIZE;
    const tctx = this.tintedSprite.getContext('2d');
    if (!tctx) {
      throw new Error('CloudParticleEngine: 2D context tinted sprite tidak tersedia');
    }
    this.tctx = tctx;
    this.rebuildTintedSprite('#ffffff');
  }

  private rebuildTintedSprite(color: string): void {
    const base = hexToRgb(color);
    this.pastelRgb = mixWithWhite(base, 0.6);
    const { r, g, b } = this.pastelRgb;
    const half = SPRITE_SIZE / 2;
    const tctx = this.tctx;

    tctx.clearRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);

    // Lapisan dasar pastel lembut (alpha tengah ~0.28 -> luar 0.0)
    const grad = tctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.30)`);
    grad.addColorStop(0.45, `rgba(${r}, ${g}, ${b}, 0.16)`);
    grad.addColorStop(0.78, `rgba(${r}, ${g}, ${b}, 0.05)`);
    grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
    tctx.fillStyle = grad;
    tctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);

    // Sentuhan inti putih kapas dari sprite awan asli agar terasa ringan & mengambang
    tctx.globalAlpha = 0.7;
    tctx.drawImage(this.cloudSprite, 0, 0);
    tctx.globalAlpha = 1;

    this.lastTintedColor = color;
  }

  getPhase(): CloudPhase {
    return this.phase;
  }

  /**
   * Render teks ke offscreen, sampling piksel dengan jarak lebar (organik)
   * untuk membentuk posisi target partikel awan.
   */
  setTargetText(
    text: string,
    color: string,
    width: number,
    height: number
  ): void {
    if (this.lastTintedColor !== color) {
      this.rebuildTintedSprite(color);
    }

    const w = Math.max(64, Math.floor(width));
    const h = Math.max(64, Math.floor(height));
    if (this.offscreen.width !== w || this.offscreen.height !== h) {
      this.offscreen.width = w;
      this.offscreen.height = h;
    }

    const ctx = this.octx;
    ctx.clearRect(0, 0, w, h);

    const fontSize = Math.floor(Math.min(w, h) * 0.56);
    ctx.font = `900 ${fontSize}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text, w / 2, h / 2);

    const img = ctx.getImageData(0, 0, w, h);
    const data = img.data;
    const candidates: { x: number; y: number }[] = [];

    for (let y = 0; y < h; y += SAMPLE_STEP) {
      for (let x = 0; x < w; x += SAMPLE_STEP) {
        const a = data[(y * w + x) * 4 + 3];
        if (a > 128) {
          candidates.push({ x, y });
        }
      }
    }
    if (candidates.length === 0) {
      candidates.push({ x: w / 2, y: h / 2 });
    }

    // Ambil sampel merata agar jumlah partikel tetap ringan & awan tidak padat kaku
    const targets: { x: number; y: number }[] = [];
    const need = Math.min(
      MAX_PARTICLES,
      Math.max(MIN_PARTICLES, Math.floor(candidates.length * 0.65))
    );
    if (candidates.length >= need) {
      const stride = candidates.length / need;
      for (let i = 0; i < need; i++) {
        targets.push(candidates[Math.floor(i * stride)]);
      }
    } else {
      for (let i = 0; i < need; i++) {
        targets.push(candidates[i % candidates.length]);
      }
    }

    // Sesuaikan jumlah partikel
    while (this.parts.length < targets.length) {
      this.parts.push({
        x: w / 2 + (Math.random() - 0.5) * w * 0.9,
        y: h / 2 + (Math.random() - 0.5) * h * 0.9,
        vx: 0,
        vy: 0,
        targetX: w / 2,
        targetY: h / 2,
        size: 16 + Math.random() * 16,
        alpha: 0,
        color,
      });
    }
    if (this.parts.length > targets.length) {
      this.parts.length = targets.length;
    }

    for (let i = 0; i < targets.length; i++) {
      const p = this.parts[i];
      const t = targets[i];
      // Jitter organik agar pinggiran huruf terasa lembut seperti kapas/awan
      p.targetX = t.x + (Math.random() - 0.5) * TARGET_JITTER * 2;
      p.targetY = t.y + (Math.random() - 0.5) * TARGET_JITTER * 2;
      p.color = color;
      p.size = 16 + Math.random() * 16;
    }

    this.phase = 'forming';
  }

  dissolve(intensity: number = 1): void {
    if (this.phase === 'idle') return;
    const k = Math.max(0.2, Math.min(2, intensity));
    for (const p of this.parts) {
      const dx = p.x - (p.targetX || p.x);
      const dy = p.y - (p.targetY || p.y);
      const len = Math.hypot(dx, dy) || 1;
      const nx = dx / len;
      const ny = dy / len;
      const speed = 1.6 + Math.random() * 2.4;
      p.vx += (nx * 0.55 + (Math.random() - 0.5) * 1.1) * speed * k;
      p.vy += (ny * 0.35 - 1.1 - Math.random() * 0.7) * speed * k;
    }
    this.phase = 'dissolving';
  }

  updateAndDraw(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    anchor: FaceAnchor,
    isSpeaking: boolean
  ): void {
    if (this.phase === 'idle' || this.parts.length === 0) return;

    const dt = 1 / 60;
    this.time += dt;

    // Pusat anchor wajah di canvas
    const anchorCx = anchor.x * width;
    const anchorCy = anchor.y * height;
    const scale = anchor.scale;

    let offsetX = anchorCx - width / 2;
    let offsetY = anchorCy - height / 2;
    if (!anchor.detected) {
      offsetX = 0;
      offsetY = 0;
    }

    // Denyut halus saat mikrofon mendeteksi suara anak
    const targetPulse = isSpeaking ? 1 : 0;
    this.pulse += (targetPulse - this.pulse) * Math.min(1, dt * 5);

    ctx.save();
    // Blend normal (bukan 'lighter') agar tumpukan partikel tetap lembut pastel, bukan neon padat
    ctx.globalCompositeOperation = 'source-over';

    const t = this.time;
    const scaleFactor = 0.8 + 0.35 * scale;
    const sprite = this.tintedSprite;

    for (let i = 0; i < this.parts.length; i++) {
      const p = this.parts[i];
      const seed = i * 1.73;

      if (this.phase === 'forming' || this.phase === 'holding') {
        // Gerakan melayang halus (sine wave wobble) per partikel
        const wobbleAmp = this.phase === 'holding' ? 4.5 : 2;
        const wx = Math.sin(t * 1.4 + seed) * wobbleAmp;
        const wy = Math.cos(t * 1.1 + seed * 1.3) * wobbleAmp;

        const tx = p.targetX + offsetX + wx;
        const ty = p.targetY + offsetY + wy;
        const dx = tx - p.x;
        const dy = ty - p.y;
        const stiffness = this.phase === 'forming' ? 0.08 : 0.11;

        p.vx += dx * stiffness * dt * 12;
        p.vy += dy * stiffness * dt * 12;
        p.vx *= 0.86;
        p.vy *= 0.86;

        // Getaran lembut penuh keceriaan saat anak berbicara/meniup
        if (isSpeaking) {
          p.vx += (Math.random() - 0.5) * 0.45;
          p.vy += (Math.random() - 0.5) * 0.45;
        }

        p.x += p.vx;
        p.y += p.vy;

        // Alpha lembut 0.35 - 0.55 saat holding agar wajah anak tetap terlihat samar di balik awan
        const personalBaseAlpha = 0.35 + ((i * 37) % 21) * 0.01;
        const shimmer = 0.04 * Math.sin(t * 2.2 + seed);
        const speakBoost = this.pulse * 0.12;
        const targetAlpha = Math.max(
          0.32,
          Math.min(0.62, personalBaseAlpha + shimmer + speakBoost)
        );
        p.alpha += (targetAlpha - p.alpha) * Math.min(1, dt * 4);
      } else if (this.phase === 'dissolving') {
        // Larut mengambang ke atas dan samping seperti asap kapas tertiup angin
        p.vx += Math.sin(t * 2.5 + seed) * 0.04;
        p.vy -= 0.06;
        p.vx *= 0.985;
        p.vy *= 0.985;
        p.x += p.vx;
        p.y += p.vy;
        p.alpha -= dt * 0.72;
        if (p.alpha < 0) p.alpha = 0;
      }

      if (p.alpha <= 0.01) continue;

      const breathScale =
        1 +
        0.06 * Math.sin(t * 1.8 + seed) +
        this.pulse * 0.18 * Math.sin(t * 7 + seed * 0.5);
      // Diameter sprite: 2.2x ukuran dasar agar tepi radial transparan bertumpuk lembut
      const drawSize = p.size * 2.2 * breathScale * scaleFactor;
      const half = drawSize / 2;

      if (
        p.x + half < 0 ||
        p.x - half > width ||
        p.y + half < 0 ||
        p.y - half > height
      ) {
        continue;
      }

      ctx.globalAlpha = Math.max(0, Math.min(1, p.alpha));
      ctx.drawImage(sprite, p.x - half, p.y - half, drawSize, drawSize);
    }

    ctx.restore();

    // Transisi fase
    if (this.phase === 'forming') {
      let sum = 0;
      for (let i = 0; i < this.parts.length; i++) {
        const p = this.parts[i];
        const dx = p.targetX + offsetX - p.x;
        const dy = p.targetY + offsetY - p.y;
        sum += Math.hypot(dx, dy);
      }
      const avgDist = sum / Math.max(1, this.parts.length);
      if (avgDist < 12) {
        this.phase = 'holding';
      }
    } else if (this.phase === 'dissolving') {
      let anyVisible = false;
      for (let i = 0; i < this.parts.length; i++) {
        const p = this.parts[i];
        if (p.alpha > 0.02 && p.y > -60 && p.y < height + 60) {
          anyVisible = true;
          break;
        }
      }
      if (!anyVisible) {
        this.parts.length = 0;
        this.phase = 'idle';
      }
    }
  }
}
