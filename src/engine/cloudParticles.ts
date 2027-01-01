import type { CloudPhase, FaceAnchor } from '../types/game';

interface RGB {
  r: number;
  g: number;
  b: number;
}

interface WispyParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetX: number;
  targetY: number;
  size: number;
  alpha: number;
  baseAlpha: number;
  rotation: number;
  rotSpeed: number;
  spriteIndex: number;
  isCoreAccent: boolean;
  seed: number;
}

interface MicroDust {
  x: number;
  y: number;
  vx: number;
  vy: number;
  orbitAngle: number;
  orbitRadius: number;
  orbitSpeed: number;
  size: number;
  alpha: number;
  twinklePhase: number;
  twinkleSpeed: number;
  color: string;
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

function mixRgb(a: RGB, b: RGB, ratio: number): RGB {
  const t = Math.max(0, Math.min(1, ratio));
  const inv = 1 - t;
  return {
    r: Math.round(a.r * inv + b.r * t),
    g: Math.round(a.g * inv + b.g * t),
    b: Math.round(a.b * inv + b.b * t),
  };
}

function rgbCss(rgb: RGB, alpha = 1): string {
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
}

const ICE_WHITE_RGB: RGB = { r: 215, g: 238, b: 255 };
const ICE_BLUE_RGB: RGB = { r: 130, g: 202, b: 255 };

const SPRITE_SIZE = 64;
const WISPY_VARIANT_COUNT = 3;
const MAX_PARTICLES = 190;
const MIN_PARTICLES = 68;
const MICRO_DUST_COUNT = 52;
const SAMPLE_STEP = 7;
const TARGET_JITTER = 9;
const ANCHOR_LERP = 0.08;
const CLEAN_FONT_STACK = "system-ui, -apple-system, 'Segoe UI', Roboto, 'Nunito', sans-serif";

export class CloudParticleEngine {
  private parts: WispyParticle[] = [];
  private dusts: MicroDust[] = [];
  private phase: CloudPhase = 'idle';
  private activeText = '';
  private activeColor = '#74C0FC';
  private baseRgb: RGB = { r: 116, g: 192, b: 252 };
  private accentRgb: RGB = ICE_BLUE_RGB;
  private baseFontSize = 180;
  private coreAlpha = 0;

  // Smoothing posisi anchor (mengalir lembut mengikuti anak)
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

  private lastTintedColor = '';
  private readonly offscreen: HTMLCanvasElement;
  private readonly octx: CanvasRenderingContext2D;
  /** 3 variasi sprite asap berserat putih-biru es (pre-rendered sekali). */
  private readonly baseWispySprites: HTMLCanvasElement[] = [];
  /** 3 variasi sprite asap inti dengan aksen lembut warna item.color. */
  private readonly tintedWispySprites: HTMLCanvasElement[] = [];

  constructor() {
    this.offscreen = document.createElement('canvas');
    const ctx = this.offscreen.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('CloudParticleEngine: 2D context offscreen tidak tersedia');
    }
    this.octx = ctx;

    // 1. Buat 3 variasi sprite asap berserat (procedural wispy smoke) sekali saat init
    for (let v = 0; v < WISPY_VARIANT_COUNT; v++) {
      this.baseWispySprites.push(this.createWispySmokeSprite(v));

      const tinted = document.createElement('canvas');
      tinted.width = SPRITE_SIZE;
      tinted.height = SPRITE_SIZE;
      this.tintedWispySprites.push(tinted);
    }

    this.initMicroDust(320, 240);
    this.rebuildTintedSprites(this.activeColor);
  }

  /**
   * Gambar 12–18 elips/guratan tipis tak beraturan yang diputar & digeser acak
   * membentuk tekstur serat uap/kabut organik (bukan lingkaran polos).
   */
  private createWispySmokeSprite(variantSeed: number): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = SPRITE_SIZE;
    canvas.height = SPRITE_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) return canvas;

    const half = SPRITE_SIZE / 2;
    // PRNG deterministik ringan per variasi agar setiap sprite unik dan seimbang
    let s = (variantSeed + 1) * 9301 + 49297;
    const rand = (): number => {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };

    const strokeCount = 12 + Math.floor(rand() * 7); // 12–18 guratan serat

    for (let i = 0; i < strokeCount; i++) {
      const offsetAngle = rand() * Math.PI * 2;
      const offsetDist = rand() * (SPRITE_SIZE * 0.16);
      const cx = half + Math.cos(offsetAngle) * offsetDist;
      const cy = half + Math.sin(offsetAngle) * offsetDist;
      const rot = rand() * Math.PI * 2;

      // Guratan elips sangat pipih dan memanjang agar tampak berserat seperti asap/nebula
      const rx = SPRITE_SIZE * (0.24 + rand() * 0.22);
      const ry = SPRITE_SIZE * (0.045 + rand() * 0.065);
      const alpha = 0.065 + rand() * 0.035; // sekitar ~0.08

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot);
      ctx.scale(1, ry / rx);

      const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
      grad.addColorStop(0, `rgba(210, 235, 255, ${alpha})`);
      grad.addColorStop(0.42, `rgba(195, 228, 255, ${alpha * 0.55})`);
      grad.addColorStop(0.78, `rgba(165, 212, 255, ${alpha * 0.18})`);
      grad.addColorStop(1, 'rgba(150, 200, 255, 0)');

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    return canvas;
  }

  private rebuildTintedSprites(color: string): void {
    this.baseRgb = hexToRgb(color);
    // Padukan biru-putih es dengan sedikit aksen warna tombol (item.color)
    this.accentRgb = mixRgb(ICE_WHITE_RGB, this.baseRgb, 0.42);
    const tintCss = rgbCss(this.accentRgb, 1);

    for (let i = 0; i < WISPY_VARIANT_COUNT; i++) {
      const target = this.tintedWispySprites[i];
      const tctx = target.getContext('2d');
      if (!tctx) continue;
      tctx.clearRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
      tctx.globalCompositeOperation = 'source-over';
      tctx.drawImage(this.baseWispySprites[i], 0, 0);
      tctx.globalCompositeOperation = 'source-atop';
      tctx.fillStyle = tintCss;
      tctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
      tctx.globalCompositeOperation = 'source-over';
    }

    this.lastTintedColor = color;
  }

  private initMicroDust(cx: number, cy: number): void {
    this.dusts = [];
    for (let i = 0; i < MICRO_DUST_COUNT; i++) {
      const angle = Math.random() * Math.PI * 2;
      const radius = 0.25 + Math.random() * 0.95;
      const isIce = Math.random() < 0.72;
      this.dusts.push({
        x: cx + Math.cos(angle) * radius * 90,
        y: cy + Math.sin(angle) * radius * 90,
        vx: 0,
        vy: 0,
        orbitAngle: angle,
        orbitRadius: radius,
        orbitSpeed: (Math.random() < 0.5 ? -1 : 1) * (0.12 + Math.random() * 0.28),
        size: 1 + Math.random() * 1.5, // 1–2.5 px
        alpha: 0,
        twinklePhase: Math.random() * Math.PI * 2,
        twinkleSpeed: 1.5 + Math.random() * 2.5,
        color: isIce ? '#F0F9FF' : '#BAE6FD',
      });
    }
  }

  getPhase(): CloudPhase {
    return this.phase;
  }

  /**
   * Render teks ke offscreen untuk sampling posisi serat awan nebula
   * relatif terhadap pusat huruf (0, 0).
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
    ctx.font = `700 ${fontSize}px ${CLEAN_FONT_STACK}`;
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

    const originX = this.hasAnchorPos ? this.currentX : w * 0.68;
    const originY = this.hasAnchorPos ? this.currentY : h * 0.36;

    // Sesuaikan jumlah partikel asap berserat
    while (this.parts.length < targets.length) {
      this.parts.push({
        x: originX + (Math.random() - 0.5) * fontSize * 2.8,
        y: originY + (Math.random() - 0.5) * fontSize * 2.4,
        vx: 0,
        vy: 0,
        targetX: 0,
        targetY: 0,
        size: 30 + Math.random() * 28,
        alpha: 0,
        baseAlpha: 0.42 + Math.random() * 0.28,
        rotation: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() < 0.5 ? -1 : 1) * (0.12 + Math.random() * 0.22),
        spriteIndex: Math.floor(Math.random() * WISPY_VARIANT_COUNT),
        isCoreAccent: false,
        seed: Math.random() * 100,
      });
    }
    if (this.parts.length > targets.length) {
      this.parts.length = targets.length;
    }

    for (let i = 0; i < targets.length; i++) {
      const p = this.parts[i];
      const t = targets[i];
      // Bagian inti (~40%) diberi sentuhan aksen warna tombol, sisanya kabut putih-biru es
      const isCore = i % 5 < 2;
      const spread = isCore ? TARGET_JITTER * 0.7 : TARGET_JITTER * 1.9;
      p.targetX = t.x + (Math.random() * 2 - 1) * spread;
      p.targetY = t.y + (Math.random() * 2 - 1) * spread;
      p.size = isCore ? 26 + Math.random() * 24 : 38 + Math.random() * 34;
      p.baseAlpha = isCore ? 0.5 + Math.random() * 0.24 : 0.36 + Math.random() * 0.24;
      p.isCoreAccent = isCore;
      p.spriteIndex = i % WISPY_VARIANT_COUNT;
    }

    // Reset micro-dust di sekitar huruf baru
    for (let i = 0; i < this.dusts.length; i++) {
      const d = this.dusts[i];
      const dist = fontSize * (0.35 + d.orbitRadius * 0.85);
      d.x = originX + Math.cos(d.orbitAngle) * dist;
      d.y = originY + Math.sin(d.orbitAngle) * dist;
      d.vx = 0;
      d.vy = 0;
      d.alpha = 0;
    }

    this.phase = 'forming';
  }

  dissolve(intensity: number = 1): void {
    if (this.phase === 'idle' || this.phase === 'dissolving') return;
    const k = Math.max(0.2, Math.min(2, intensity));

    this.dissolveSpin =
      (Math.random() < 0.5 ? -1 : 1) * (0.32 + Math.random() * 0.22) * k;

    for (const p of this.parts) {
      const dx = p.x - this.currentX;
      const dy = p.y - this.currentY;
      const len = Math.hypot(dx, dy) || 1;
      const nx = dx / len;
      const ny = dy / len;
      const speed = 1.6 + Math.random() * 2.8;
      p.vx += (nx * 0.7 + (Math.random() - 0.5) * 1.1) * speed * k;
      p.vy += (ny * 0.45 - 0.9 - Math.random() * 0.7) * speed * k;
      p.rotSpeed *= 1.8;
    }

    // Sebarkan 52 partikel micro-dust ke udara saat dikibas
    for (const d of this.dusts) {
      const dx = d.x - this.currentX;
      const dy = d.y - this.currentY;
      const len = Math.hypot(dx, dy) || 1;
      const speed = 1.8 + Math.random() * 3.6;
      d.vx = ((dx / len) * 0.75 + (Math.random() - 0.5) * 0.9) * speed * k;
      d.vy = ((dy / len) * 0.55 - 1.15 - Math.random() * 0.8) * speed * k;
    }

    this.phase = 'dissolving';
  }

  /**
   * Gambar teks huruf/angka dengan gaya Cinematic Glow:
   * putih semi-transparan dengan 2 lapis shadowBlur (biru es + aksen item.color).
   */
  private drawCinematicGlowLetter(
    ctx: CanvasRenderingContext2D,
    centerX: number,
    centerY: number,
    rotation: number,
    scale: number,
    alpha: number
  ): void {
    const fs = this.baseFontSize;
    const clampedAlpha = Math.max(0, Math.min(1, alpha));
    const volGlow = this.smoothVolume * 26 + this.pulse * 8;

    ctx.save();
    ctx.translate(centerX, centerY);
    if (rotation !== 0) ctx.rotate(rotation);
    if (scale !== 1) ctx.scale(scale, scale);

    ctx.font = `700 ${fs}px ${CLEAN_FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Lapisan glow 1: halo biru es lembut yang luas (menyatu dengan kabut nebula)
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = clampedAlpha * 0.9;
    ctx.shadowColor = rgbCss(ICE_BLUE_RGB, 0.92);
    ctx.shadowBlur = 34 + volGlow;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.fillStyle = 'rgba(215, 240, 255, 0.55)';
    ctx.fillText(this.activeText, 0, 0);

    // Lapisan glow 2: pendaran inti berwarna item.color + teks putih semi-transparan (0.9)
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = clampedAlpha;
    ctx.shadowColor = this.activeColor;
    ctx.shadowBlur = 14 + this.smoothVolume * 18;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.fillText(this.activeText, 0, 0);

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

    const targetAnchorX = anchor.detected ? anchor.x * width : width * 0.68;
    const targetAnchorY = anchor.detected ? anchor.y * height : height * 0.36;

    if (!this.hasAnchorPos) {
      this.currentX = targetAnchorX;
      this.currentY = targetAnchorY;
      this.hasAnchorPos = true;
    } else if (this.phase !== 'dissolving') {
      this.currentX += (targetAnchorX - this.currentX) * ANCHOR_LERP;
      this.currentY += (targetAnchorY - this.currentY) * ANCHOR_LERP;
    }

    // Audio-reactive volume smoothing
    const clampedVol = Math.max(0, Math.min(1, volume));
    this.smoothVolume += (clampedVol - this.smoothVolume) * 0.22;
    const targetPulse = isSpeaking || clampedVol > 0.08 ? 1 : 0;
    this.pulse += (targetPulse - this.pulse) * Math.min(1, dt * 6);

    if (this.phase === 'idle') return;

    // Gerakan mengambang lembut seperti kabut di udara
    const bobOffsetY = Math.sin(this.timeMs * 0.0028) * 10;
    const idleTilt = Math.sin(this.timeMs * 0.0017) * 0.05;
    const breathScale = 1 + Math.sin(this.timeMs * 0.0022) * 0.025;
    const audioScale = 1 + this.smoothVolume * 0.3;
    const totalScale = breathScale * audioScale;

    const drawCenterX = this.currentX;
    const drawCenterY = this.currentY + bobOffsetY;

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
      const progress = Math.max(0, Math.min(1, 1 - (avgDist - 14) / 96));
      const targetCore = progress * 0.88;
      this.coreAlpha += (targetCore - this.coreAlpha) * Math.min(1, dt * 5);

      if (avgDist < 16) {
        this.phase = 'holding';
      }
    } else if (this.phase === 'holding') {
      const targetCore = Math.min(1, 0.88 + this.smoothVolume * 0.12);
      this.coreAlpha += (targetCore - this.coreAlpha) * Math.min(1, dt * 4.5);
    } else if (this.phase === 'dissolving') {
      this.dissolveAngle += this.dissolveSpin * dt;
      this.coreAlpha -= dt * 2.1;
      if (this.coreAlpha < 0) this.coreAlpha = 0;
    }

    // --- LAPISAN 1: ASAP BERSERAT / WISPY NEBULA (globalCompositeOperation = 'screen') ---
    if (this.parts.length > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';

      for (let i = 0; i < this.parts.length; i++) {
        const p = this.parts[i];
        p.rotation += p.rotSpeed * dt;

        if (this.phase === 'forming' || this.phase === 'holding') {
          const driftAmp = p.isCoreAccent ? 2.6 : 5.5;
          const wx = Math.sin(tSec * 1.15 + p.seed) * driftAmp;
          const wy = Math.cos(tSec * 0.92 + p.seed * 1.27) * driftAmp;

          const tx = drawCenterX + p.targetX * totalScale + wx;
          const ty = drawCenterY + p.targetY * totalScale + wy;
          const dx = tx - p.x;
          const dy = ty - p.y;
          const stiffness = this.phase === 'forming' ? 0.085 : 0.12;

          p.vx += dx * stiffness * dt * 12;
          p.vy += dy * stiffness * dt * 12;
          p.vx *= 0.85;
          p.vy *= 0.85;

          if (isSpeaking || this.smoothVolume > 0.08) {
            const swell = 0.25 + this.smoothVolume * 0.6;
            p.vx += (Math.random() - 0.5) * swell;
            p.vy += (Math.random() - 0.5) * swell;
          }

          p.x += p.vx;
          p.y += p.vy;

          const shimmer = 0.08 * Math.sin(tSec * 1.7 + p.seed);
          const speakBoost = this.smoothVolume * 0.2;
          const targetAlpha = Math.max(
            0.22,
            Math.min(0.85, p.baseAlpha + shimmer + speakBoost)
          );
          p.alpha += (targetAlpha - p.alpha) * Math.min(1, dt * 4);
        } else if (this.phase === 'dissolving') {
          p.vx += Math.sin(tSec * 2.1 + p.seed) * 0.035;
          p.vy -= 0.045;
          p.vx *= 0.988;
          p.vy *= 0.988;
          p.x += p.vx;
          p.y += p.vy;
          p.alpha -= dt * 0.58;
          if (p.alpha < 0) p.alpha = 0;
        }

        if (p.alpha <= 0.01) continue;

        const sizePulse =
          1 +
          0.08 * Math.sin(tSec * 1.4 + p.seed) +
          this.smoothVolume * 0.26;
        const drawSize = p.size * 1.95 * sizePulse;
        const half = drawSize / 2;

        if (
          p.x + half < 0 ||
          p.x - half > width ||
          p.y + half < 0 ||
          p.y - half > height
        ) {
          continue;
        }

        const sprite = p.isCoreAccent
          ? this.tintedWispySprites[p.spriteIndex]
          : this.baseWispySprites[p.spriteIndex];

        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, p.alpha));
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.drawImage(sprite, -half, -half, drawSize, drawSize);
        ctx.restore();
      }

      ctx.restore();
    }

    // --- LAPISAN 2: HURUF/ANGKA CINEMATIC GLOW ---
    if (this.coreAlpha > 0.01 && this.activeText) {
      const dissolveScale =
        this.phase === 'dissolving' ? 0.94 + this.coreAlpha * 0.08 : 1;
      this.drawCinematicGlowLetter(
        ctx,
        drawCenterX,
        drawCenterY,
        idleTilt + this.dissolveAngle,
        totalScale * dissolveScale,
        this.coreAlpha
      );
    }

    // --- LAPISAN 3: MICRO-DUST (40–60 debu cahaya kecil 1–2.5 px) ---
    if (this.dusts.length > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';

      for (let i = 0; i < this.dusts.length; i++) {
        const d = this.dusts[i];
        d.twinklePhase += d.twinkleSpeed * dt;

        if (this.phase === 'forming' || this.phase === 'holding') {
          d.orbitAngle += d.orbitSpeed * dt;
          const baseRadius = this.baseFontSize * (0.4 + d.orbitRadius * 0.72) * totalScale;
          const tx = drawCenterX + Math.cos(d.orbitAngle) * baseRadius;
          const ty =
            drawCenterY +
            Math.sin(d.orbitAngle) * baseRadius * 0.82 +
            Math.sin(tSec * 1.6 + d.twinklePhase) * 6;

          d.vx += (tx - d.x) * 0.04;
          d.vy += (ty - d.y) * 0.04;
          d.vx *= 0.86;
          d.vy *= 0.86;
          d.x += d.vx;
          d.y += d.vy;

          const twinkle = 0.38 + 0.54 * (0.5 + 0.5 * Math.sin(d.twinklePhase));
          const targetAlpha = twinkle * (0.75 + this.smoothVolume * 0.35);
          d.alpha += (targetAlpha - d.alpha) * Math.min(1, dt * 4);
        } else if (this.phase === 'dissolving') {
          d.vx += Math.sin(tSec * 3.0 + d.twinklePhase) * 0.03;
          d.vy -= 0.035;
          d.vx *= 0.99;
          d.vy *= 0.99;
          d.x += d.vx;
          d.y += d.vy;
          d.alpha -= dt * 0.52;
          if (d.alpha < 0) d.alpha = 0;
        }

        if (d.alpha <= 0.02) continue;

        const r = d.size * 0.5 * (1 + this.smoothVolume * 0.28);
        ctx.globalAlpha = Math.max(0, Math.min(1, d.alpha));
        ctx.fillStyle = d.color;
        ctx.beginPath();
        ctx.arc(d.x, d.y, r, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }

    // Selesai fase dissolving
    if (this.phase === 'dissolving') {
      let anyVisible = this.coreAlpha > 0.02;
      if (!anyVisible) {
        for (let i = 0; i < this.parts.length; i++) {
          const p = this.parts[i];
          if (p.alpha > 0.02 && p.y > -80 && p.y < height + 80) {
            anyVisible = true;
            break;
          }
        }
      }
      if (!anyVisible) {
        for (let i = 0; i < this.dusts.length; i++) {
          if (this.dusts[i].alpha > 0.02) {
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
