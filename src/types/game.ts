export type LessonCategory = 'huruf' | 'angka';

export interface LessonItem {
  id: string;
  label: string;
  category: LessonCategory;
  speechText: string;
  color: string;
}

/** Titik anchor wajah, dinormalisasi 0..1 terhadap ukuran video. */
export interface FaceAnchor {
  x: number;
  y: number;
  scale: number;
  detected: boolean;
}

export type CloudPhase = 'idle' | 'forming' | 'holding' | 'dissolving';

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetX: number;
  targetY: number;
  size: number;
  alpha: number;
  color: string;
}

/** Kotak ROI ternormalisasi 0..1 untuk deteksi kibasan tangan. */
export interface RoiBox {
  x: number;
  y: number;
  w: number;
  h: number;
}
