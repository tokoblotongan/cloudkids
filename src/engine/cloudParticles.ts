import type { CloudPhase, FaceAnchor, Particle } from '../types/game';

interface RGB {
  r: number;
  g: number;
  b: number;
}

interface Sparkle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  life: number;
  maxLife: number;
  rotation: number;
  spin: number;
  tinted: boolean;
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
const MAX_SPARKLES = 52;
const SAMPLE_STEP = 6;
/** Jitter ketat maksimal ±2px dari garis huruf agar aura memeluk bentuk huruf. */
const TARGET_JITTER = 2;
const SPRITE_SIZE = 64;
const SPARKLE_SPRITE_SIZE = 32;
/** Faktor lerp posisi mengikuti wajah anak seperti balon udara lembut. */
const ANCHOR_LERP = 0.08;
const ROUNDED_FONT_STACK = "'Fredoka', 'Nunito', 'Quicksand', system-ui, sans-serif";

export class CloudParticleEngine {
  private parts: Particle[] = [];
  private sparkles: Sparkle[] = [];
  private phase: CloudPhase = 'idle';
  private activeText = '';
  private activeColor = '#ffffff';
  private baseFontSize = 180;
  private coreAlpha = 0;

  // Smoothing posisi anchor (balon udara mengikuti anak)
  private currentX = 0;
  private currentY = 0;
  private hasAnchorPos = false;

  // Rotasi saat dissolve (kibas tangan)
  private dissolveAngle = 0;
  private dissolveSpin = 0;

  // Waktu & audio reactivity
  private timeMs = 0;
  private pulse = 0;
  private smoothVolume = 0;
  private sparkleCooldown = 0;

  private pastelRgb: RGB = { r: 255, g: 255, b: 255 };
  private lastTintedColor = '';
  private readonly offscreen: HTMLCanvasElement;
  private readonly octx: CanvasRenderingContext2D;
  private readonly cloudSprite: HTMLCanvasElement;
  private readonly tintedSprite: HTMLCanvasElement;
  private readonly tctx: CanvasRenderingContext2D;
  private readonly whiteSparkleSprite: HTMLCanvasElement;
  private readonly colorSparkleSprite: HTMLCanvasElement;
  private readonly csctx: CanvasRenderingContext2D;

  constructor() {
    this.offscreen = document.createElement('canvas');
    const ctx = this.offscreen.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('CloudParticleEngine: 2D context offscreen tidak tersedia');
    }
    this.octx = ctx;

    // Sprite puff awan putih lembut (pre-rendered sekali)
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

    // Sprite puff pastel (diperbarui hanya saat warna huruf berubah)
    this.tintedSprite = document.createElement('canvas');
    this.tintedSprite.width = SPRITE_SIZE;
    this.tintedSprite.height = SPRITE_SIZE;
    const tctx = this.tintedSprite.getContext('2d');
    if (!tctx) {
      throw new Error('CloudParticleEngine: 2D context tinted sprite tidak tersedia');
    }
    this.tctx = tctx;

    // Sprite bintang/sparkle putih lembut
    this.whiteSparkleSprite = document.createElement('canvas');
    this.whiteSparkleSprite.width = SPARKLE_SPRITE_SIZE;
    this.whiteSparkleSprite.height = SPARKLE_SPRITE_SIZE;
    const wsctx = this.whiteSparkleSprite.getContext('2d');
    if (wsctx) {
      this.drawStarSprite(wsctx, 'rgba(255, 255, 255, 0.95)', 'rgba(255, 250, 210, 0.5)');
    }

    // Sprite bintang/sparkle berwarna lembut
    this.colorSparkleSprite = document.createElement('canvas');
    this.colorSparkleSprite.width = SPARKLE_SPRITE_SIZE;
    this.colorSparkleSprite.height = SPARKLE_SPRITE_SIZE;
    const csctx = this.colorSparkleSprite.getContext('2d');
    if (!csctx) {
      throw new Error('CloudParticleEngine: 2D context sparkle sprite tidak tersedia');
    }
    this.csctx = csctx;

    this.rebuildTintedSprites('#ffffff');
  }

  private drawStarSprite(
    ctx: CanvasRenderingContext2D,
    coreColor: string,
    glowColor: string
  ): void {
    const size = SPARKLE_SPRITE_SIZE;
    const c = size / 2;
    ctx.clearRect(0, 0, size, size);

    const grad = ctx.createRadialGradient(c, c, 0, c, c, c);
    grad.addColorStop(0, glowColor);
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    // Bintang 4 sudut kecil
    const outer = c * 0.72;
    const inner = c * 0.2;
    ctx.fillStyle = coreColor;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const r = i % 2 === 0 ? outer : inner;
      const angle = (i * Math.PI) / 4;
      const x = c + Math.cos(angle) * r;
      const y = c + Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
  }

  private rebuildTintedSprites(color: string): void {
    const base = hexToRgb(color);
    this.pastelRgb = mixWithWhite(base, 0.55);
    const { r, g, b } = this.pastelRgb;
    const half = SPRITE_SIZE / 2;
    const tctx = this.tctx;

    tctx.clearRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);

    const grad = tctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.34)`);
    grad.addColorStop(0.45, `rgba(${r}, ${g}, ${b}, 0.17)`);
    grad.addColorStop(0.78, `rgba(${r}, ${g}, ${b}, 0.05)`);
    grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
    tctx.fillStyle = grad;
    tctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);

    tctx.globalAlpha = 0.72;
    tctx.drawImage(this.cloudSprite, 0, 0);
    tctx.globalAlpha = 1;

    this.drawStarSprite(
      this.csctx,
      `rgba(${r}, ${g}, ${b}, 0.95)`,
      `rgba(${base.r}, ${base.g}, ${base.b}, 0.45)`
    );

    this.lastTintedColor = color;
  }

  private spawnSparkles(
    cx: number,
    cy: number,
    count: number,
    radiusSpread: number,
    upwardBias: number,
    speedMin: number,
    speedMax: number
  ): void {
    for (let i = 0; i < count; i++) {
      if (this.sparkles.length >= MAX_SPARKLES) {
        this.sparkles.shift();
      }
      const angle = Math.random() * Math.PI * 2;
      const startR = Math.random() * radiusSpread;
      const speed = speedMin + Math.random() * (speedMax - speedMin);
      this.sparkles.push({
        x: cx + Math.cos(angle) * startR,
        y: cy + Math.sin(angle) * startR,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - upwardBias,
        size: 10 + Math.random() * 14,
        alpha: 0.9,
        life: 0,
        maxLife: 0.55 + Math.random() * 0.5,
        rotation: Math.random() * Math.PI,
        spin: (Math.random() - 0.5) * 4,
        tinted: Math.random() < 0.5,
      });
    }
  }

  getPhase(): CloudPhase {
    return this.phase;
  }

  /**
   * Render teks ke offscreen dengan font rounded tebal untuk mengambil posisi
   * partikel awan relatif terhadap pusat huruf (0, 0).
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
    this.dissolveAngle = 0;
    this.dissolveSpin = 0;

    if (this.lastTintedColor !== color) {
      this.rebuildTintedSprites(color);
    }

    const w = Math.max(64, Math.floor(width));
    const h = Math.max(64, Math.floor(height));
    if (this.offscreen.width !== w || this.offscreen.height !== h) {
      this.offscreen.width = w;
      this.offscreen.height = h;
    }

    const fontSize = Math.floor(Math.min(w, h) * 0.44);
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
          // Simpan offset relatif terhadap pusat huruf (w/2, h/2)
          candidates.push({ x: x - w / 2, y: y - h / 2 });
        }
      }
    }
    if (candidates.length === 0) {
      candidates.push({ x: 0, y: 0 });
    }

    const targets: { x: number; y: number }[] = [];
    const need = Math.min(
      MAX_PARTICLES,
      Math.max(MIN_PARTICLES, Math.floor(candidates.length * 0.72))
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

    const originX = this.hasAnchorPos ? this.currentX : w / 2;
    const originY = this.hasAnchorPos ? this.currentY : h / 2;

    // Sesuaikan jumlah partikel
    while (this.parts.length < targets.length) {
      this.parts.push({
        x: originX + (Math.random() - 0.5) * fontSize * 2.2,
        y: originY + (Math.random() - 0.5) * fontSize * 2.2,
        vx: 0,
        vy: 0,
        targetX: 0,
        targetY: 0,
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
      // Jitter ketat ±2px dari garis huruf
      p.targetX = t.x + (Math.random() * 2 - 1) * TARGET_JITTER;
      p.targetY = t.y + (Math.random() * 2 - 1) * TARGET_JITTER;
      p.color = color;
      p.size = 8 + Math.random() * 6;
    }

    // Semburkan sedikit sparkle sambutan saat huruf baru muncul
    this.spawnSparkles(originX, originY, 8, fontSize * 0.45, 0.8, 0.8, 2.2);

    this.phase = 'forming';
  }

  dissolve(intensity: number = 1): void {
    if (this.phase === 'idle' || this.phase === 'dissolving') return;
    const k = Math.max(0.2, Math.min(2, intensity));

    // Putar & miringkan huruf secara lembut sebelum menghilang
    this.dissolveSpin = (Math.random() < 0.5 ? -1 : 1) * (0.6 + Math.random() * 0.35) * k;

    for (const p of this.parts) {
      const dx = p.x - this.currentX;
      const dy = p.y - this.currentY;
      const len = Math.hypot(dx, dy) || 1;
      const nx = dx / len;
      const ny = dy / len;
      const speed = 2 + Math.random() * 2.8;
      p.vx += (nx * 0.65 + (Math.random() - 0.5) * 1.1) * speed * k;
      p.vy += (ny * 0.35 - 1.25 - Math.random() * 0.8) * speed * k;
    }

    // Sparkle pecah menyebar ke atas dan samping
    this.spawnSparkles(
      this.currentX,
      this.currentY,
      18,
      this.baseFontSize * 0.35,
      2.2,
      1.6,
      4.0
    );

    this.phase = 'dissolving';
  }

  updateAndDraw(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    anchor: FaceAnchor,
    isSpeaking: boolean,
    volume: number = 0
  ): void {
    const dt = 1 / 60;
    this.timeMs += dt * 1000;

    // Posisi target anchor di koordinat canvas
    const targetAnchorX = anchor.detected ? anchor.x * width : width * 0.5;
    const targetAnchorY = anchor.detected ? anchor.y * height : height * 0.42;

    if (!this.hasAnchorPos) {
      this.currentX = targetAnchorX;
      this.currentY = targetAnchorY;
      this.hasAnchorPos = true;
    } else if (this.phase !== 'dissolving') {
      // Smoothing mengikuti wajah seperti balon udara (lerp ~0.08 per frame)
      this.currentX += (targetAnchorX - this.currentX) * ANCHOR_LERP;
      this.currentY += (targetAnchorY - this.currentY) * ANCHOR_LERP;
    }

    // Audio-reactive volume smoothing
    const clampedVol = Math.max(0, Math.min(1, volume));
    this.smoothVolume += (clampedVol - this.smoothVolume) * 0.22;
    const targetPulse = isSpeaking || clampedVol > 0.08 ? 1 : 0;
    this.pulse += (targetPulse - this.pulse) * Math.min(1, dt * 6);

    const hasSparkles = this.sparkles.length > 0;
    if (this.phase === 'idle' && !hasSparkles) return;

    // Efek melayang & bernapas saat holding
    const bobOffsetY =
      this.phase === 'holding' ? Math.sin(this.timeMs * 0.003) * 10 : Math.sin(this.timeMs * 0.0022) * 3;
    const breathScale =
      this.phase === 'holding' ? 1 + Math.sin(this.timeMs * 0.0024) * 0.03 : 1;
    const audioScale = 1 + this.smoothVolume * 0.35;
    const totalScale = breathScale * audioScale;

    const drawCenterX = this.currentX;
    const drawCenterY = this.currentY + bobOffsetY;

    // Munculkan sparkle kecil memancar keluar saat anak bersuara
    if (this.sparkleCooldown > 0) this.sparkleCooldown -= dt;
    if (
      (this.phase === 'holding' || this.phase === 'forming') &&
      (isSpeaking || this.smoothVolume > 0.09) &&
      this.sparkleCooldown <= 0
    ) {
      const burstCount = this.smoothVolume > 0.25 ? 3 : 2;
      this.spawnSparkles(
        drawCenterX,
        drawCenterY,
        burstCount,
        this.baseFontSize * 0.36 * totalScale,
        0.9,
        1.1,
        2.8 + this.smoothVolume * 1.8
      );
      this.sparkleCooldown = 0.085;
    }

    // Update fase & opacity inti huruf
    if (this.phase === 'forming') {
      let sum = 0;
      for (let i = 0; i < this.parts.length; i++) {
        const p = this.parts[i];
        const tx = drawCenterX + p.targetX * totalScale;
        const ty = drawCenterY + p.targetY * totalScale;
        sum += Math.hypot(tx - p.x, ty - p.y);
      }
      const avgDist = sum / Math.max(1, this.parts.length);
      const progress = Math.max(0, Math.min(1, 1 - (avgDist - 12) / 90));
      const targetCore = progress * 0.68;
      this.coreAlpha += (targetCore - this.coreAlpha) * Math.min(1, dt * 5);

      if (avgDist < 14) {
        this.phase = 'holding';
      }
    } else if (this.phase === 'holding') {
      const targetCore = Math.min(0.95, 0.72 + this.smoothVolume * 0.22);
      this.coreAlpha += (targetCore - this.coreAlpha) * Math.min(1, dt * 5);
    } else if (this.phase === 'dissolving') {
      // Putar & miringkan huruf sementara fade-out cepat
      this.dissolveAngle += this.dissolveSpin * dt;
      this.coreAlpha -= dt * 2.4;
      if (this.coreAlpha < 0) this.coreAlpha = 0;
    }

    // --- LAPISAN 1: INTI HURUF (CLEAR LETTER) ---
    if (this.coreAlpha > 0.01 && this.activeText) {
      const dissolveShrink = this.phase === 'dissolving' ? 0.92 + this.coreAlpha * 0.12 : 1;
      const finalScale = totalScale * dissolveShrink;

      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = Math.max(0, Math.min(1, this.coreAlpha));
      ctx.translate(drawCenterX, drawCenterY);
      if (this.dissolveAngle !== 0) {
        ctx.rotate(this.dissolveAngle);
      }
      if (finalScale !== 1) {
        ctx.scale(finalScale, finalScale);
      }
      ctx.font = `700 ${this.baseFontSize}px ${ROUNDED_FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = this.activeColor;
      ctx.shadowBlur = 18 + this.smoothVolume * 28 + this.pulse * 6;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(this.activeText, 0, 0);
      ctx.restore();
    }

    // --- LAPISAN 2: PARTIKEL AWAN (AURA LEMBUT 8-14px, jitter ±2px, alpha 0.2-0.35) ---
    if (this.parts.length > 0 && this.phase !== 'idle') {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      const sprite = this.tintedSprite;
      const tSec = this.timeMs * 0.001;

      for (let i = 0; i < this.parts.length; i++) {
        const p = this.parts[i];
        const seed = i * 1.73;

        if (this.phase === 'forming' || this.phase === 'holding') {
          const wobbleAmp = this.phase === 'holding' ? 1.8 : 0.9;
          const wx = Math.sin(tSec * 1.5 + seed) * wobbleAmp;
          const wy = Math.cos(tSec * 1.2 + seed * 1.2) * wobbleAmp;

          const tx = drawCenterX + p.targetX * totalScale + wx;
          const ty = drawCenterY + p.targetY * totalScale + wy;
          const dx = tx - p.x;
          const dy = ty - p.y;
          const stiffness = this.phase === 'forming' ? 0.1 : 0.16;

          p.vx += dx * stiffness * dt * 12;
          p.vy += dy * stiffness * dt * 12;
          p.vx *= 0.84;
          p.vy *= 0.84;

          if (isSpeaking || this.smoothVolume > 0.08) {
            const jitterKick = 0.28 + this.smoothVolume * 0.65;
            p.vx += (Math.random() - 0.5) * jitterKick;
            p.vy += (Math.random() - 0.5) * jitterKick;
          }

          p.x += p.vx;
          p.y += p.vy;

          // Alpha tipis 0.20–0.35 saat holding
          const baseAuraAlpha = 0.2 + ((i * 29) % 16) * 0.01;
          const shimmer = 0.03 * Math.sin(tSec * 2.2 + seed);
          const speakBoost = this.smoothVolume * 0.14;
          const targetAlpha = Math.max(
            0.18,
            Math.min(0.45, baseAuraAlpha + shimmer + speakBoost)
          );
          p.alpha += (targetAlpha - p.alpha) * Math.min(1, dt * 4.5);
        } else if (this.phase === 'dissolving') {
          p.vx += Math.sin(tSec * 2.8 + seed) * 0.045;
          p.vy -= 0.07;
          p.vx *= 0.985;
          p.vy *= 0.985;
          p.x += p.vx;
          p.y += p.vy;
          p.alpha -= dt * 0.8;
          if (p.alpha < 0) p.alpha = 0;
        }

        if (p.alpha <= 0.01) continue;

        const sizePulse =
          1 +
          0.05 * Math.sin(tSec * 2 + seed) +
          this.smoothVolume * 0.22;
        const drawSize = p.size * 2 * sizePulse;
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

    // --- LAPISAN 3: PARTIKEL BINTANG / SPARKLE ---
    if (this.sparkles.length > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      for (let i = this.sparkles.length - 1; i >= 0; i--) {
        const s = this.sparkles[i];
        s.life += dt;
        if (s.life >= s.maxLife) {
          this.sparkles.splice(i, 1);
          continue;
        }
        s.x += s.vx;
        s.y += s.vy;
        s.vx *= 0.97;
        s.vy -= 0.025;
        s.rotation += s.spin * dt;
        const progress = s.life / s.maxLife;
        s.alpha = Math.max(0, (1 - progress) * 0.92);

        const starSprite = s.tinted ? this.colorSparkleSprite : this.whiteSparkleSprite;
        const curSize = s.size * (0.65 + (1 - progress) * 0.55);
        const half = curSize / 2;

        ctx.save();
        ctx.globalAlpha = s.alpha;
        ctx.translate(s.x, s.y);
        ctx.rotate(s.rotation);
        ctx.drawImage(starSprite, -half, -half, curSize, curSize);
        ctx.restore();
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
        this.dissolveAngle = 0;
        this.dissolveSpin = 0;
        this.phase = 'idle';
      }
    }
  }
}
