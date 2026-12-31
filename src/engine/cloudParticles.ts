import type { CloudPhase, FaceAnchor, Particle } from '../types/game';

interface RGB {
  r: number;
  g: number;
  b: number;
}

interface OrbitStar {
  angle: number;
  speed: number;
  radiusRatio: number;
  bobPhase: number;
  size: number;
  color: string;
  spriteIndex: number;
  twinklePhase: number;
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
  spriteIndex: number;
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

/** Campur warna dengan putih agar menjadi pastel lembut ramah anak. */
function mixWithWhite(rgb: RGB, whiteRatio: number): RGB {
  const w = Math.max(0, Math.min(1, whiteRatio));
  const c = 1 - w;
  return {
    r: Math.round(rgb.r * c + 255 * w),
    g: Math.round(rgb.g * c + 255 * w),
    b: Math.round(rgb.b * c + 255 * w),
  };
}

function rgbCss(rgb: RGB, alpha = 1): string {
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
}

const MAX_PARTICLES = 220;
const MIN_PARTICLES = 64;
const MAX_SPARKLES = 56;
const ORBIT_STAR_COUNT = 10;
const SAMPLE_STEP = 6;
const TARGET_JITTER = 2;
const SPRITE_SIZE = 64;
const SPARKLE_SPRITE_SIZE = 40;
/** Faktor lerp posisi mengikuti wajah anak seperti balon udara lembut. */
const ANCHOR_LERP = 0.08;
const ROUNDED_FONT_STACK = "'Fredoka', 'Nunito', 'Comic Sans MS', sans-serif";

/** Palet bintang/sparkle warna-warni ceria ramah anak. */
const RAINBOW_STAR_COLORS: string[] = [
  '#FFE066',
  '#FF8FAB',
  '#72EFDD',
  '#A5D8FF',
  '#C8B6FF',
  '#FFC078',
];

export class CloudParticleEngine {
  private parts: Particle[] = [];
  private orbitStars: OrbitStar[] = [];
  private sparkles: Sparkle[] = [];
  private phase: CloudPhase = 'idle';
  private activeText = '';
  private activeColor = '#4DABF7';
  private baseRgb: RGB = { r: 77, g: 171, b: 247 };
  private pastelTopRgb: RGB = { r: 235, g: 246, b: 255 };
  private pastelBottomRgb: RGB = { r: 120, g: 190, b: 255 };
  private baseFontSize = 180;
  private coreAlpha = 0;

  // Lokasi sudut kiri atas aktual glyph (relatif pusat) agar kilauan glossy selalu menempel pas
  private highlightX = -32;
  private highlightY = -56;

  // Smoothing posisi anchor
  private currentX = 0;
  private currentY = 0;
  private hasAnchorPos = false;

  // Rotasi saat dissolve
  private dissolveAngle = 0;
  private dissolveSpin = 0;

  // Waktu & audio reactivity
  private timeMs = 0;
  private pulse = 0;
  private smoothVolume = 0;
  private sparkleCooldown = 0;

  private lastTintedColor = '';
  private readonly offscreen: HTMLCanvasElement;
  private readonly octx: CanvasRenderingContext2D;
  private readonly cloudSprite: HTMLCanvasElement;
  private readonly tintedSprite: HTMLCanvasElement;
  private readonly tctx: CanvasRenderingContext2D;
  private readonly starSprites: HTMLCanvasElement[] = [];

  constructor() {
    this.offscreen = document.createElement('canvas');
    const ctx = this.offscreen.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('CloudParticleEngine: 2D context offscreen tidak tersedia');
    }
    this.octx = ctx;

    // Sprite puff awan putih lembut dibuat sekali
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

    // Sprite puff pastel (diperbarui hanya saat warna pelajaran berubah)
    this.tintedSprite = document.createElement('canvas');
    this.tintedSprite.width = SPRITE_SIZE;
    this.tintedSprite.height = SPRITE_SIZE;
    const tctx = this.tintedSprite.getContext('2d');
    if (!tctx) {
      throw new Error('CloudParticleEngine: 2D context tinted sprite tidak tersedia');
    }
    this.tctx = tctx;

    // Buat sprite bintang warna-warni sekali saat init
    for (let i = 0; i < RAINBOW_STAR_COLORS.length; i++) {
      const c = document.createElement('canvas');
      c.width = SPARKLE_SPRITE_SIZE;
      c.height = SPARKLE_SPRITE_SIZE;
      const sc = c.getContext('2d');
      if (sc) {
        const rgb = hexToRgb(RAINBOW_STAR_COLORS[i]);
        const soft = mixWithWhite(rgb, 0.35);
        this.drawStarSprite(sc, rgbCss(soft, 0.98), rgbCss(rgb, 0.55));
      }
      this.starSprites.push(c);
    }

    // Inisialisasi 10 bintang orbit ceria di sekeliling huruf
    for (let i = 0; i < ORBIT_STAR_COUNT; i++) {
      const baseAngle = (i / ORBIT_STAR_COUNT) * Math.PI * 2;
      this.orbitStars.push({
        angle: baseAngle,
        speed: (i % 2 === 0 ? 1 : -1) * (0.45 + (i % 3) * 0.16),
        radiusRatio: 0.56 + (i % 3) * 0.11,
        bobPhase: i * 1.15,
        size: 16 + (i % 3) * 6,
        color: RAINBOW_STAR_COLORS[i % RAINBOW_STAR_COLORS.length],
        spriteIndex: i % RAINBOW_STAR_COLORS.length,
        twinklePhase: i * 0.9,
      });
    }

    this.rebuildTintedSprites(this.activeColor);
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
    grad.addColorStop(0.55, glowColor.replace(/[\d.]+\)$/, '0.18)'));
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    // Bintang 4 sudut montok ramah anak
    const outer = c * 0.72;
    const inner = c * 0.24;
    ctx.fillStyle = coreColor;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const r = i % 2 === 0 ? outer : inner;
      const angle = (i * Math.PI) / 4 - Math.PI / 2;
      const x = c + Math.cos(angle) * r;
      const y = c + Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();

    // Titik putih berkilau di tengah bintang
    ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.beginPath();
    ctx.arc(c, c, c * 0.16, 0, Math.PI * 2);
    ctx.fill();
  }

  private rebuildTintedSprites(color: string): void {
    this.baseRgb = hexToRgb(color);
    this.pastelTopRgb = mixWithWhite(this.baseRgb, 0.72);
    this.pastelBottomRgb = mixWithWhite(this.baseRgb, 0.18);

    const puff = mixWithWhite(this.baseRgb, 0.55);
    const half = SPRITE_SIZE / 2;
    const tctx = this.tctx;

    tctx.clearRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);

    const grad = tctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0, rgbCss(puff, 0.34));
    grad.addColorStop(0.45, rgbCss(puff, 0.16));
    grad.addColorStop(0.78, rgbCss(puff, 0.05));
    grad.addColorStop(1, rgbCss(puff, 0));
    tctx.fillStyle = grad;
    tctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);

    tctx.globalAlpha = 0.72;
    tctx.drawImage(this.cloudSprite, 0, 0);
    tctx.globalAlpha = 1;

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
      const startR = radiusSpread * (0.45 + Math.random() * 0.65);
      const speed = speedMin + Math.random() * (speedMax - speedMin);
      this.sparkles.push({
        x: cx + Math.cos(angle) * startR,
        y: cy + Math.sin(angle) * startR,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - upwardBias,
        size: 14 + Math.random() * 14,
        alpha: 0.95,
        life: 0,
        maxLife: 0.6 + Math.random() * 0.55,
        rotation: Math.random() * Math.PI,
        spin: (Math.random() - 0.5) * 4.5,
        spriteIndex: Math.floor(Math.random() * this.starSprites.length),
      });
    }
  }

  getPhase(): CloudPhase {
    return this.phase;
  }

  /**
   * Render teks ke offscreen dengan font rounded tebal untuk mengambil posisi
   * partikel awan serta titik sudut kiri atas huruf untuk kilauan glossy.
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

    let minY = h;
    let bestTopLeftX = w / 2;
    let foundTopBand = false;

    for (let y = 0; y < h; y += SAMPLE_STEP) {
      for (let x = 0; x < w; x += SAMPLE_STEP) {
        const a = data[(y * w + x) * 4 + 3];
        if (a > 128) {
          candidates.push({ x: x - w / 2, y: y - h / 2 });
          if (y < minY) minY = y;
        }
      }
    }

    // Cari posisi kiri-atas pada pita atas huruf untuk menempelkan 2 kilauan glossy
    const topBandLimit = minY + fontSize * 0.24;
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      const absY = c.y + h / 2;
      if (absY >= minY + fontSize * 0.04 && absY <= topBandLimit) {
        const absX = c.x + w / 2;
        if (!foundTopBand || absX < bestTopLeftX) {
          bestTopLeftX = absX;
          foundTopBand = true;
        }
      }
    }
    this.highlightX = foundTopBand ? bestTopLeftX - w / 2 + fontSize * 0.06 : -fontSize * 0.16;
    this.highlightY = minY < h ? minY - h / 2 + fontSize * 0.14 : -fontSize * 0.26;

    if (candidates.length === 0) {
      candidates.push({ x: 0, y: 0 });
    }

    const targets: { x: number; y: number }[] = [];
    const need = Math.min(
      MAX_PARTICLES,
      Math.max(MIN_PARTICLES, Math.floor(candidates.length * 0.68))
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
      p.targetX = t.x + (Math.random() * 2 - 1) * TARGET_JITTER;
      p.targetY = t.y + (Math.random() * 2 - 1) * TARGET_JITTER;
      p.color = color;
      p.size = 8 + Math.random() * 6;
    }

    // Sparkle sambutan saat huruf baru muncul
    this.spawnSparkles(originX, originY, 10, fontSize * 0.48, 0.9, 1.0, 2.5);

    this.phase = 'forming';
  }

  dissolve(intensity: number = 1): void {
    if (this.phase === 'idle' || this.phase === 'dissolving') return;
    const k = Math.max(0.2, Math.min(2, intensity));

    this.dissolveSpin =
      (Math.random() < 0.5 ? -1 : 1) * (0.65 + Math.random() * 0.35) * k;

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

    this.spawnSparkles(
      this.currentX,
      this.currentY,
      20,
      this.baseFontSize * 0.38,
      2.2,
      1.8,
      4.2
    );

    this.phase = 'dissolving';
  }

  /** Gambar huruf gaya Bubble Cloud 3D dengan gradient vertikal, stroke putih, glow, & 2 kilauan glossy. */
  private drawBubbleCloudLetter(
    ctx: CanvasRenderingContext2D,
    centerX: number,
    centerY: number,
    rotation: number,
    scale: number,
    alpha: number
  ): void {
    const fs = this.baseFontSize;
    const strokeW = Math.max(8, fs * 0.095);

    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.translate(centerX, centerY);
    if (rotation !== 0) {
      ctx.rotate(rotation);
    }
    if (scale !== 1) {
      ctx.scale(scale, scale);
    }

    ctx.font = `700 ${fs}px ${ROUNDED_FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;

    // 1. Stroke putih tebal lembut + pendaran warna item.color agar menonjol seperti permen/balon awan
    ctx.shadowColor = this.activeColor;
    ctx.shadowBlur = 22 + this.smoothVolume * 30 + this.pulse * 8;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = Math.max(4, fs * 0.025);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
    ctx.lineWidth = strokeW;
    ctx.strokeText(this.activeText, 0, 0);

    // 2. Isi huruf dengan linear gradient vertikal ceria (atas putih terang -> bawah pastel item.color)
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    const gradH = fs * 0.48;
    const fillGrad = ctx.createLinearGradient(0, -gradH, 0, gradH);
    fillGrad.addColorStop(0, '#FFFFFF');
    fillGrad.addColorStop(0.32, rgbCss(this.pastelTopRgb, 1));
    fillGrad.addColorStop(0.76, rgbCss(this.pastelBottomRgb, 1));
    fillGrad.addColorStop(1, rgbCss(this.baseRgb, 0.95));
    ctx.fillStyle = fillGrad;
    ctx.fillText(this.activeText, 0, 0);

    // 3. Dua kilauan cahaya (glossy highlight) oval putih transparan di sudut kiri atas huruf
    const hx = this.highlightX;
    const hy = this.highlightY;

    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(-0.55);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
    ctx.beginPath();
    ctx.ellipse(0, 0, fs * 0.095, fs * 0.042, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(hx - fs * 0.045, hy + fs * 0.095);
    ctx.rotate(-0.35);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
    ctx.beginPath();
    ctx.ellipse(0, 0, fs * 0.036, fs * 0.022, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.restore();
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
    const tSec = this.timeMs * 0.001;

    // Target posisi anchor di koordinat canvas
    const targetAnchorX = anchor.detected ? anchor.x * width : width * 0.68;
    const targetAnchorY = anchor.detected ? anchor.y * height : height * 0.36;

    if (!this.hasAnchorPos) {
      this.currentX = targetAnchorX;
      this.currentY = targetAnchorY;
      this.hasAnchorPos = true;
    } else if (this.phase !== 'dissolving') {
      // Smoothing mengikuti wajah anak seperti balon udara lembut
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

    // Selalu mengambang lembut naik-turun dan sedikit miring kiri-kanan meski sedang diam
    const bobOffsetY = Math.sin(this.timeMs * 0.003) * 11;
    const idleTilt = Math.sin(this.timeMs * 0.002) * 0.08;
    const breathScale = 1 + Math.sin(this.timeMs * 0.0025) * 0.032;
    const audioScale = 1 + this.smoothVolume * 0.35;
    const totalScale = breathScale * audioScale;

    const drawCenterX = this.currentX;
    const drawCenterY = this.currentY + bobOffsetY;

    // Semburkan bintang/sparkle ekstra saat anak bersuara (volume > 0.08)
    if (this.sparkleCooldown > 0) this.sparkleCooldown -= dt;
    if (
      (this.phase === 'holding' || this.phase === 'forming') &&
      (isSpeaking || clampedVol > 0.08) &&
      this.sparkleCooldown <= 0
    ) {
      const burstCount = clampedVol > 0.24 ? 3 : 2;
      this.spawnSparkles(
        drawCenterX,
        drawCenterY,
        burstCount,
        this.baseFontSize * 0.44 * totalScale,
        1.0,
        1.3,
        3.2 + this.smoothVolume * 1.8
      );
      this.sparkleCooldown = 0.09;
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
      const targetCore = progress * 0.94;
      this.coreAlpha += (targetCore - this.coreAlpha) * Math.min(1, dt * 5.5);

      if (avgDist < 14) {
        this.phase = 'holding';
      }
    } else if (this.phase === 'holding') {
      const targetCore = Math.min(1, 0.92 + this.smoothVolume * 0.08);
      this.coreAlpha += (targetCore - this.coreAlpha) * Math.min(1, dt * 5);
    } else if (this.phase === 'dissolving') {
      this.dissolveAngle += this.dissolveSpin * dt;
      this.coreAlpha -= dt * 2.4;
      if (this.coreAlpha < 0) this.coreAlpha = 0;
    }

    // --- LAPISAN 1: PARTIKEL AWAN LEMBUT DI SEKITAR GARIS HURUF ---
    if (this.parts.length > 0 && this.phase !== 'idle') {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      const sprite = this.tintedSprite;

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
            const kick = 0.3 + this.smoothVolume * 0.65;
            p.vx += (Math.random() - 0.5) * kick;
            p.vy += (Math.random() - 0.5) * kick;
          }

          p.x += p.vx;
          p.y += p.vy;

          const baseAuraAlpha = 0.2 + ((i * 29) % 16) * 0.01;
          const shimmer = 0.03 * Math.sin(tSec * 2.2 + seed);
          const speakBoost = this.smoothVolume * 0.14;
          const targetAlpha = Math.max(
            0.18,
            Math.min(0.42, baseAuraAlpha + shimmer + speakBoost)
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
          1 + 0.05 * Math.sin(tSec * 2 + seed) + this.smoothVolume * 0.22;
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

    // --- LAPISAN 2: HURUF BUBBLE CLOUD 3D ---
    if (this.coreAlpha > 0.01 && this.activeText) {
      const dissolveShrink =
        this.phase === 'dissolving' ? 0.9 + this.coreAlpha * 0.12 : 1;
      const rotation = idleTilt + this.dissolveAngle;
      this.drawBubbleCloudLetter(
        ctx,
        drawCenterX,
        drawCenterY,
        rotation,
        totalScale * dissolveShrink,
        this.coreAlpha
      );
    }

    // --- LAPISAN 3: 10 BINTANG/SPARKLE WARNA-WARNI MENGORBIT PELAN ---
    if (this.phase !== 'idle' && this.coreAlpha > 0.05) {
      const orbitVisibility = Math.max(0, Math.min(1, this.coreAlpha * 1.1));
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      for (let i = 0; i < this.orbitStars.length; i++) {
        const star = this.orbitStars[i];
        star.angle += star.speed * dt;
        const radius =
          this.baseFontSize *
          star.radiusRatio *
          totalScale *
          (1 + this.smoothVolume * 0.22);
        const sx = drawCenterX + Math.cos(star.angle) * radius;
        const sy =
          drawCenterY +
          Math.sin(star.angle) * radius * 0.78 +
          Math.sin(tSec * 2.2 + star.bobPhase) * 6;
        const twinkle = 0.65 + 0.35 * Math.sin(tSec * 3.4 + star.twinklePhase);
        const starSize = star.size * twinkle * (1 + this.smoothVolume * 0.3);
        const half = starSize / 2;

        const sprite = this.starSprites[star.spriteIndex];
        ctx.save();
        ctx.globalAlpha = orbitVisibility * (0.68 + 0.3 * twinkle);
        ctx.translate(sx, sy);
        ctx.rotate(tSec * 0.9 * (i % 2 === 0 ? 1 : -1));
        ctx.drawImage(sprite, -half, -half, starSize, starSize);
        ctx.restore();
      }
      ctx.restore();
    }

    // --- LAPISAN 4: PARTIKEL SPARKLE MEMANCAR (SUARA / DISSOLVE) ---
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
        s.vy -= 0.03;
        s.rotation += s.spin * dt;
        const progress = s.life / s.maxLife;
        s.alpha = Math.max(0, (1 - progress) * 0.95);

        const starSprite = this.starSprites[s.spriteIndex];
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
