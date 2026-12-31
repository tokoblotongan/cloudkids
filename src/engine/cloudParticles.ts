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

const MAX_PARTICLES = 240;
const MIN_PARTICLES = 70;
const SAMPLE_STEP = 6;
/** Jitter maksimal ±2px dari garis huruf agar bentuk huruf selalu tajam & organik. */
const TARGET_JITTER = 2;
const SPRITE_SIZE = 64;
const ROUNDED_FONT_STACK = "'Fredoka', 'Nunito', 'Quicksand', system-ui, sans-serif";

export class CloudParticleEngine {
  private parts: Particle[] = [];
  private phase: CloudPhase = 'idle';
  private activeText = '';
  private activeColor = '#ffffff';
  private baseFontSize = 180;
  private coreAlpha = 0;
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

    // Sprite puff awan putih lembut dibuat sekali saat inisialisasi (ringan di HP low-spec)
    this.cloudSprite = document.createElement('canvas');
    this.cloudSprite.width = SPRITE_SIZE;
    this.cloudSprite.height = SPRITE_SIZE;
    const sctx = this.cloudSprite.getContext('2d');
    if (sctx) {
      const half = SPRITE_SIZE / 2;
      const grad = sctx.createRadialGradient(half, half, 0, half, half, half);
      grad.addColorStop(0, 'rgba(255, 255, 255, 0.30)');
      grad.addColorStop(0.45, 'rgba(255, 255, 255, 0.14)');
      grad.addColorStop(0.75, 'rgba(255, 255, 255, 0.04)');
      grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      sctx.fillStyle = grad;
      sctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
    }

    // Sprite pastel di-cache dan diperbarui hanya saat warna pelajaran berubah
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
    this.pastelRgb = mixWithWhite(base, 0.55);
    const { r, g, b } = this.pastelRgb;
    const half = SPRITE_SIZE / 2;
    const tctx = this.tctx;

    tctx.clearRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);

    const grad = tctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.32)`);
    grad.addColorStop(0.45, `rgba(${r}, ${g}, ${b}, 0.16)`);
    grad.addColorStop(0.78, `rgba(${r}, ${g}, ${b}, 0.05)`);
    grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
    tctx.fillStyle = grad;
    tctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);

    tctx.globalAlpha = 0.72;
    tctx.drawImage(this.cloudSprite, 0, 0);
    tctx.globalAlpha = 1;

    this.lastTintedColor = color;
  }

  getPhase(): CloudPhase {
    return this.phase;
  }

  /**
   * Render teks ke offscreen menggunakan font rounded tebal agar posisi partikel
   * presisi mengikuti garis huruf lapisan inti.
   */
  setTargetText(
    text: string,
    color: string,
    width: number,
    height: number
  ): void {
    this.activeText = text;
    this.activeColor = color;
    this.coreAlpha = 0;

    if (this.lastTintedColor !== color) {
      this.rebuildTintedSprite(color);
    }

    const w = Math.max(64, Math.floor(width));
    const h = Math.max(64, Math.floor(height));
    if (this.offscreen.width !== w || this.offscreen.height !== h) {
      this.offscreen.width = w;
      this.offscreen.height = h;
    }

    const fontSize = Math.floor(Math.min(w, h) * 0.52);
    this.baseFontSize = fontSize;

    const ctx = this.octx;
    ctx.clearRect(0, 0, w, h);
    ctx.font = `700 ${fontSize}px ${ROUNDED_FONT_STACK}`;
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

    const targets: { x: number; y: number }[] = [];
    const need = Math.min(
      MAX_PARTICLES,
      Math.max(MIN_PARTICLES, Math.floor(candidates.length * 0.7))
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
        x: w / 2 + (Math.random() - 0.5) * w * 0.85,
        y: h / 2 + (Math.random() - 0.5) * h * 0.85,
        vx: 0,
        vy: 0,
        targetX: w / 2,
        targetY: h / 2,
        size: 8 + Math.random() * 6,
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
      // Jitter ketat maksimal ±2px agar aura awan memeluk bentuk huruf
      p.targetX = t.x + (Math.random() * 2 - 1) * TARGET_JITTER;
      p.targetY = t.y + (Math.random() * 2 - 1) * TARGET_JITTER;
      p.color = color;
      // Ukuran sprite puff kecil 8–14px agar tidak mengaburkan huruf
      p.size = 8 + Math.random() * 6;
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
      const speed = 1.8 + Math.random() * 2.6;
      p.vx += (nx * 0.55 + (Math.random() - 0.5) * 1.15) * speed * k;
      p.vy += (ny * 0.35 - 1.15 - Math.random() * 0.7) * speed * k;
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
    if (this.phase === 'idle') return;

    const dt = 1 / 60;
    this.time += dt;

    const anchorCx = anchor.x * width;
    const anchorCy = anchor.y * height;

    let offsetX = anchorCx - width / 2;
    let offsetY = anchorCy - height / 2;
    if (!anchor.detected) {
      offsetX = 0;
      offsetY = 0;
    }

    // Denyut lembut saat anak berbicara / meniup
    const targetPulse = isSpeaking ? 1 : 0;
    this.pulse += (targetPulse - this.pulse) * Math.min(1, dt * 5);

    const t = this.time;

    // Update opacity lapisan inti huruf (Clear Letter) sesuai fase
    if (this.phase === 'forming') {
      // Hitung rata-rata jarak partikel agar lapisan inti fade-in halus saat huruf mulai terbentuk
      let sum = 0;
      for (let i = 0; i < this.parts.length; i++) {
        const p = this.parts[i];
        sum += Math.hypot(p.targetX + offsetX - p.x, p.targetY + offsetY - p.y);
      }
      const avgDist = sum / Math.max(1, this.parts.length);
      const formProgress = Math.max(0, Math.min(1, 1 - (avgDist - 10) / 85));
      const targetCore = formProgress * 0.65;
      this.coreAlpha += (targetCore - this.coreAlpha) * Math.min(1, dt * 5);

      if (avgDist < 12) {
        this.phase = 'holding';
      }
    } else if (this.phase === 'holding') {
      const targetCore = 0.65 + this.pulse * 0.16;
      this.coreAlpha += (targetCore - this.coreAlpha) * Math.min(1, dt * 4);
    } else if (this.phase === 'dissolving') {
      // Lapisan inti langsung memudar keluar cepat sementara partikel terbang ke udara
      this.coreAlpha -= dt * 3.8;
      if (this.coreAlpha < 0) this.coreAlpha = 0;
    }

    // --- LAPISAN 1: INTI HURUF (CLEAR LETTER) ---
    if (this.coreAlpha > 0.01 && this.activeText) {
      const floatY = Math.sin(t * 1.4) * 2.5;
      const drawX = width / 2 + offsetX;
      const drawY = height / 2 + offsetY + floatY;
      const fontSize = Math.floor(
        this.baseFontSize * (1 + this.pulse * 0.04 * Math.sin(t * 7))
      );

      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = Math.max(0, Math.min(1, this.coreAlpha));
      ctx.font = `700 ${fontSize}px ${ROUNDED_FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = this.activeColor;
      ctx.shadowBlur = 18 + this.pulse * 8;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(this.activeText, drawX, drawY);
      ctx.restore();
    }

    // --- LAPISAN 2: PARTIKEL AWAN (AURA LEMBUT) ---
    if (this.parts.length > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      const sprite = this.tintedSprite;

      for (let i = 0; i < this.parts.length; i++) {
        const p = this.parts[i];
        const seed = i * 1.73;

        if (this.phase === 'forming' || this.phase === 'holding') {
          const wobbleAmp = this.phase === 'holding' ? 1.8 : 0.8;
          const wx = Math.sin(t * 1.3 + seed) * wobbleAmp;
          const wy = Math.cos(t * 1.1 + seed * 1.2) * wobbleAmp;

          const tx = p.targetX + offsetX + wx;
          const ty = p.targetY + offsetY + wy;
          const dx = tx - p.x;
          const dy = ty - p.y;
          const stiffness = this.phase === 'forming' ? 0.095 : 0.14;

          p.vx += dx * stiffness * dt * 12;
          p.vy += dy * stiffness * dt * 12;
          p.vx *= 0.85;
          p.vy *= 0.85;

          if (isSpeaking) {
            p.vx += (Math.random() - 0.5) * 0.4;
            p.vy += (Math.random() - 0.5) * 0.4;
          }

          p.x += p.vx;
          p.y += p.vy;

          // Alpha tipis 0.18–0.32 saat holding agar aura terasa lembut tanpa menutupi huruf
          const baseAuraAlpha = 0.18 + ((i * 29) % 15) * 0.01;
          const shimmer = 0.03 * Math.sin(t * 2.1 + seed);
          const speakBoost = this.pulse * 0.08;
          const targetAlpha = Math.max(
            0.16,
            Math.min(0.4, baseAuraAlpha + shimmer + speakBoost)
          );
          p.alpha += (targetAlpha - p.alpha) * Math.min(1, dt * 4.5);
        } else if (this.phase === 'dissolving') {
          p.vx += Math.sin(t * 2.6 + seed) * 0.04;
          p.vy -= 0.065;
          p.vx *= 0.985;
          p.vy *= 0.985;
          p.x += p.vx;
          p.y += p.vy;
          p.alpha -= dt * 0.78;
          if (p.alpha < 0) p.alpha = 0;
        }

        if (p.alpha <= 0.01) continue;

        const breathScale =
          1 +
          0.05 * Math.sin(t * 1.9 + seed) +
          this.pulse * 0.16 * Math.sin(t * 7 + seed * 0.5);
        // Ukuran puff partikel 8–14px (drawSize ~16–28px dengan tepi radial lembut ke 0)
        const drawSize = p.size * 2 * breathScale;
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
    }

    // Selesai fase dissolving
    if (this.phase === 'dissolving') {
      let anyVisible = this.coreAlpha > 0.02;
      if (!anyVisible) {
        for (let i = 0; i < this.parts.length; i++) {
          const p = this.parts[i];
          if (p.alpha > 0.02 && p.y > -60 && p.y < height + 60) {
            anyVisible = true;
            break;
          }
        }
      }
      if (!anyVisible) {
        this.parts.length = 0;
        this.activeText = '';
        this.coreAlpha = 0;
        this.phase = 'idle';
      }
    }
  }
}
