import type { Pcm } from './types';

// Original, locally synthesised effects. Deterministic: same input, same samples.

export interface EffectDef {
  id: string;
  nameAr: string;
  nameEn: string;
  make: (sr: number) => Float32Array;
}

const TAU = Math.PI * 2;

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

function env(t: number, attack: number, decay: number) {
  return t < attack ? t / attack : Math.exp(-(t - attack) / decay);
}


/** RBJ band-pass biquad (constant peak gain), for simple formant voices. */
function bandpass(x: Float32Array, sr: number, freq: (i: number) => number, q: number) {
  const out = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const w = (TAU * freq(i)) / sr;
    const alpha = Math.sin(w) / (2 * q);
    const a0 = 1 + alpha;
    const b0 = alpha / a0, b2 = -alpha / a0, a1 = (-2 * Math.cos(w)) / a0, a2 = (1 - alpha) / a0;
    const y = b0 * x[i] + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x[i];
    y2 = y1;
    y1 = y;
    out[i] = y;
  }
  return out;
}

export const EFFECTS: EffectDef[] = [
  {
    id: 'pop',
    nameAr: 'فرقعة',
    nameEn: 'Pop',
    make: (sr) => {
      const n = Math.round(0.18 * sr);
      const out = new Float32Array(n);
      let ph = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        const f = 900 * Math.exp(-t * 28) + 180;
        ph += (TAU * f) / sr;
        out[i] = Math.sin(ph) * env(t, 0.002, 0.035) * 0.9;
      }
      return out;
    },
  },
  {
    id: 'whistle',
    nameAr: 'صفّارة منزلقة',
    nameEn: 'Slide whistle',
    make: (sr) => {
      const d = 1.1;
      const n = Math.round(d * sr);
      const out = new Float32Array(n);
      let ph = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        const f = 500 + 1300 * (t / d) ** 1.4 + 18 * Math.sin(TAU * 6 * t);
        ph += (TAU * f) / sr;
        const a = Math.min(1, t / 0.03) * Math.min(1, (d - t) / 0.08);
        out[i] = (Math.sin(ph) * 0.8 + Math.sin(ph * 2) * 0.08) * a * 0.7;
      }
      return out;
    },
  },
  {
    id: 'bell',
    nameAr: 'جرس',
    nameEn: 'Bell',
    make: (sr) => {
      const n = Math.round(1.6 * sr);
      const out = new Float32Array(n);
      const partials = [
        [1, 1, 0.5],
        [2.76, 0.5, 0.35],
        [5.4, 0.25, 0.2],
        [8.93, 0.12, 0.12],
      ];
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        let v = 0;
        for (const [m, a, dcy] of partials) v += Math.sin(TAU * 880 * m * t) * a * Math.exp(-t / dcy);
        out[i] = v * Math.min(1, t / 0.002) * 0.45;
      }
      return out;
    },
  },
  {
    id: 'boing',
    nameAr: 'بوينغ',
    nameEn: 'Boing',
    make: (sr) => {
      const n = Math.round(0.8 * sr);
      const out = new Float32Array(n);
      let ph = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        const f = 140 + 220 * Math.exp(-t * 4) * (1 + 0.35 * Math.sin(TAU * 11 * t));
        ph += (TAU * f) / sr;
        out[i] = Math.sin(ph + 0.6 * Math.sin(ph * 2)) * env(t, 0.005, 0.25) * 0.8;
      }
      return out;
    },
  },
  {
    id: 'beep',
    nameAr: 'تنبيه',
    nameEn: 'Beep',
    make: (sr) => {
      const n = Math.round(0.15 * sr);
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        out[i] = Math.sin(TAU * 1000 * t) * Math.min(1, t / 0.003, (0.15 - t) / 0.003) * 0.8;
      }
      return out;
    },
  },
  {
    id: 'tada',
    nameAr: 'تادا',
    nameEn: 'Ta-da',
    make: (sr) => {
      const n = Math.round(1.3 * sr);
      const out = new Float32Array(n);
      const notes = [
        [0, 523.25, 0.12],
        [0.13, 659.25, 1.1],
        [0.13, 783.99, 1.1],
        [0.13, 1046.5, 1.1],
      ];
      for (const [start, f, len] of notes) {
        const s0 = Math.round(start * sr);
        for (let i = 0; i < Math.round(len * sr) && s0 + i < n; i++) {
          const t = i / sr;
          const saw = 2 * ((f * t) % 1) - 1;
          out[s0 + i] += (saw * 0.35 + Math.sin(TAU * f * t) * 0.65) * env(t, 0.01, len * 0.45) * 0.28;
        }
      }
      return out;
    },
  },
  {
    id: 'drum',
    nameAr: 'طبلة',
    nameEn: 'Drum hit',
    make: (sr) => {
      const n = Math.round(0.6 * sr);
      const out = new Float32Array(n);
      const r = rng(7);
      let ph = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        ph += (TAU * (60 + 120 * Math.exp(-t * 30))) / sr;
        out[i] = Math.sin(ph) * env(t, 0.001, 0.18) * 0.9 + (r() * 2 - 1) * env(t, 0.001, 0.03) * 0.35;
      }
      return out;
    },
  },
  {
    id: 'meow',
    nameAr: 'مياو',
    nameEn: 'Meow',
    make: (sr) => {
      // A glottal buzz whose pitch rises then falls, shaped by two moving formants ("mi-aaw").
      const d = 0.62;
      const n = Math.round(d * sr);
      const src = new Float32Array(n);
      let ph = 0;
      for (let i = 0; i < n; i++) {
        const t = i / d / sr;
        const f0 = 520 + 330 * Math.sin(Math.PI * Math.min(1, t * 1.25)) - 120 * t;
        ph += f0 / sr;
        src[i] = (ph % 1) * 2 - 1;
      }
      const lerp = (a: number, b: number, i: number) => a + (b - a) * Math.min(1, i / n / 0.55);
      const f1 = bandpass(src, sr, (i) => lerp(380, 820, i), 6);
      const f2 = bandpass(src, sr, (i) => lerp(2400, 1250, i), 8);
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        const e = Math.min(1, t / 0.04) * Math.min(1, (d - t) / 0.18);
        out[i] = (f1[i] + f2[i] * 0.6) * e;
      }
      return out;
    },
  },
  {
    id: 'chirp',
    nameAr: 'زقزقة',
    nameEn: 'Chirp',
    make: (sr) => {
      const n = Math.round(0.5 * sr);
      const out = new Float32Array(n);
      let ph = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        const k = Math.floor(t / 0.14);
        const u = t - k * 0.14;
        if (k > 2 || u > 0.09) continue;
        const f = 2600 + 1500 * Math.sin((u / 0.09) * Math.PI) + k * 180;
        ph += (TAU * f) / sr;
        out[i] = Math.sin(ph) * Math.sin((u / 0.09) * Math.PI) * 0.8;
      }
      return out;
    },
  },
  {
    id: 'cheer',
    nameAr: 'تصفيق',
    nameEn: 'Applause',
    make: (sr) => {
      // Many short, randomly timed noise claps that swell and fade.
      const d = 1.6;
      const n = Math.round(d * sr);
      const out = new Float32Array(n);
      const r = rng(7);
      for (let c = 0; c < 70; c++) {
        const at = Math.floor(r() * (d - 0.15) * sr);
        const amp = 0.25 + r() * 0.5;
        const len = Math.round(0.03 * sr);
        for (let i = 0; i < len && at + i < n; i++) out[at + i] += (r() * 2 - 1) * Math.exp(-i / (0.006 * sr)) * amp;
      }
      const shaped = bandpass(out, sr, () => 1800, 0.9);
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        shaped[i] *= Math.min(1, t / 0.25) * Math.min(1, (d - t) / 0.5);
      }
      return shaped;
    },
  },
];

export function effectPcm(id: string, sr: number): Pcm | null {
  const def = EFFECTS.find((e) => e.id === id);
  if (!def) return null;
  const data = def.make(sr);
  // Normalise every effect to the same peak so none clips and all sit at a similar level.
  let p = 0;
  for (const v of data) p = Math.max(p, Math.abs(v));
  if (p > 0) for (let i = 0; i < data.length; i++) data[i] *= 0.85 / p;
  return { sampleRate: sr, data };
}
