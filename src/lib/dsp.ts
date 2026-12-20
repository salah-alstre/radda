// Offline audio processing for the sound studio. Pure, deterministic functions on mono Float32
// samples: the same code renders the preview mix and every exported file.
import type { VoiceFx } from './types';

// ── Resampling ──

/** Linear-interpolation resampling; `ratio` = input samples per output sample. */
export function resampleBy(x: Float32Array, ratio: number): Float32Array {
  if (ratio === 1) return x.slice();
  const n = Math.max(1, Math.floor(x.length / ratio));
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * ratio;
    const i0 = Math.floor(p);
    const f = p - i0;
    const a = x[i0] ?? 0;
    const b = x[i0 + 1] ?? a;
    out[i] = a + (b - a) * f;
  }
  return out;
}

// ── FFT / STFT ──

/** In-place iterative radix-2 complex FFT (n must be a power of two). */
export function fft(re: Float64Array, im: Float64Array, inverse = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inverse ? 2 : -2) * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ar = re[i + k];
        const ai = im[i + k];
        const br = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const bi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ar + br;
        im[i + k] = ai + bi;
        re[i + k + len / 2] = ar - br;
        im[i + k + len / 2] = ai - bi;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
  if (inverse)
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
}

const hann = (n: number) => Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));

/**
 * Short-time Fourier processing with weighted overlap-add. `fn` edits each frame's spectrum
 * (bins 0..N/2 are given; the mirror half is rebuilt), `frame` is the frame index.
 */
function stftProcess(x: Float32Array, N: number, hop: number, fn: (re: Float64Array, im: Float64Array, frame: number) => void): Float32Array {
  const w = hann(N);
  const pad = N;
  const total = x.length + pad * 2;
  const out = new Float64Array(total);
  const norm = new Float64Array(total);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  let frame = 0;
  for (let pos = 0; pos + N <= total; pos += hop, frame++) {
    for (let i = 0; i < N; i++) {
      const s = pos + i - pad;
      re[i] = (s >= 0 && s < x.length ? x[s] : 0) * w[i];
      im[i] = 0;
    }
    fft(re, im);
    fn(re, im, frame);
    for (let k = 1; k < N / 2; k++) {
      re[N - k] = re[k];
      im[N - k] = -im[k];
    }
    im[0] = 0;
    im[N / 2] = 0;
    fft(re, im, true);
    for (let i = 0; i < N; i++) {
      out[pos + i] += re[i] * w[i];
      norm[pos + i] += w[i] * w[i];
    }
  }
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) {
    const nn = norm[i + pad];
    y[i] = nn > 1e-6 ? out[i + pad] / nn : 0;
  }
  return y;
}

// ── Noise reduction (spectral subtraction with a minimum-statistics noise floor) ──

export function denoise(x: Float32Array, amount: number, sr: number): Float32Array {
  if (amount <= 0 || x.length < 2048) return x.slice();
  const N = sr > 32000 ? 2048 : 1024;
  const hop = N / 4;
  const bins = N / 2 + 1;
  // Pass 1: magnitudes per frame → per-bin noise estimate from the quietest frames.
  const mags: Float32Array[] = [];
  stftProcess(x, N, hop, (re, im) => {
    const m = new Float32Array(bins);
    for (let k = 0; k < bins; k++) m[k] = Math.hypot(re[k], im[k]);
    mags.push(m);
  });
  const noise = new Float32Array(bins);
  const col = new Float32Array(mags.length);
  for (let k = 0; k < bins; k++) {
    for (let f = 0; f < mags.length; f++) col[f] = mags[f][k];
    const sorted = Array.from(col).sort((a, b) => a - b);
    noise[k] = sorted[Math.floor(sorted.length * 0.15)] ?? 0;
  }
  // Pass 2: smoothed gain per bin; over-subtraction grows with `amount`, a floor avoids "musical noise".
  const over = 1 + 2.5 * amount;
  const floor = 0.12 - 0.08 * amount;
  const prev = new Float32Array(bins).fill(1);
  return stftProcess(x, N, hop, (re, im) => {
    for (let k = 0; k < bins; k++) {
      const m = Math.hypot(re[k], im[k]) + 1e-12;
      let g = Math.max(floor, 1 - (over * noise[k]) / m);
      g = prev[k] * 0.4 + g * 0.6;
      prev[k] = g;
      re[k] *= g;
      im[k] *= g;
    }
  });
}

// ── Time stretch (WSOLA) and pitch shift ──

/** Change duration by `factor` (output length / input length) without changing pitch. */
export function timeStretch(x: Float32Array, factor: number, sr: number): Float32Array {
  if (Math.abs(factor - 1) < 1e-4) return x.slice();
  const N = Math.round(sr * 0.04) & ~1; // 40 ms frames suit voices
  const Hs = N / 2;
  const Ha = Hs / factor;
  const tol = Math.round(sr * 0.012);
  const w = hann(N);
  const M = Math.max(1, Math.round(x.length * factor));
  const out = new Float64Array(M + N);
  const norm = new Float64Array(M + N);
  const at = (i: number) => (i >= 0 && i < x.length ? x[i] : 0);
  let prev = 0;
  for (let k = 0; k * Hs < M; k++) {
    const nominal = Math.round(k * Ha);
    let best = nominal;
    if (k > 0) {
      // Pick the frame start whose waveform best continues the previous frame (cross-correlation).
      const target = prev + Hs;
      let bestScore = -Infinity;
      for (let d = -tol; d <= tol; d += 2) {
        const cand = nominal + d;
        let s = 0;
        for (let i = 0; i < Hs; i += 4) s += at(cand + i) * at(target + i);
        if (s > bestScore) {
          bestScore = s;
          best = cand;
        }
      }
    }
    const o = k * Hs;
    for (let i = 0; i < N; i++) {
      out[o + i] += at(best + i) * w[i];
      norm[o + i] += w[i];
    }
    prev = best;
  }
  const y = new Float32Array(M);
  for (let i = 0; i < M; i++) y[i] = norm[i] > 1e-3 ? out[i] / norm[i] : 0;
  return y;
}

/** Tempo `speed` (pitch kept) and `semitones` of pitch (duration kept), in one stretch. */
export function speedPitch(x: Float32Array, speed: number, semitones: number, sr: number): Float32Array {
  const p = 2 ** (semitones / 12);
  if (Math.abs(p - 1) < 1e-4) return timeStretch(x, 1 / speed, sr);
  // Read faster/slower to move the pitch, then stretch back to the wanted duration.
  return timeStretch(resampleBy(x, p), p / speed, sr);
}

// ── Filters (RBJ biquads) ──

type Biquad = { b0: number; b1: number; b2: number; a1: number; a2: number };
function shelf(kind: 'low' | 'high', f0: number, dB: number, sr: number): Biquad {
  const A = 10 ** (dB / 40);
  const w0 = (2 * Math.PI * f0) / sr;
  const cw = Math.cos(w0);
  const alpha = (Math.sin(w0) / 2) * Math.SQRT2; // shelf slope S = 1
  const sA = 2 * Math.sqrt(A) * alpha;
  let b0, b1, b2, a0, a1, a2;
  if (kind === 'low') {
    b0 = A * (A + 1 - (A - 1) * cw + sA);
    b1 = 2 * A * (A - 1 - (A + 1) * cw);
    b2 = A * (A + 1 - (A - 1) * cw - sA);
    a0 = A + 1 + (A - 1) * cw + sA;
    a1 = -2 * (A - 1 + (A + 1) * cw);
    a2 = A + 1 + (A - 1) * cw - sA;
  } else {
    b0 = A * (A + 1 + (A - 1) * cw + sA);
    b1 = -2 * A * (A - 1 + (A + 1) * cw);
    b2 = A * (A + 1 + (A - 1) * cw - sA);
    a0 = A + 1 - (A - 1) * cw + sA;
    a1 = 2 * (A - 1 - (A + 1) * cw);
    a2 = A + 1 - (A - 1) * cw - sA;
  }
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}
function pass(kind: 'low' | 'high', f0: number, sr: number, q = Math.SQRT1_2): Biquad {
  const w0 = (2 * Math.PI * f0) / sr;
  const cw = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  const b = kind === 'low' ? [(1 - cw) / 2, 1 - cw, (1 - cw) / 2] : [(1 + cw) / 2, -(1 + cw), (1 + cw) / 2];
  return { b0: b[0] / a0, b1: b[1] / a0, b2: b[2] / a0, a1: (-2 * cw) / a0, a2: (1 - alpha) / a0 };
}
function biquad(x: Float32Array, c: Biquad): Float32Array {
  const y = new Float32Array(x.length);
  let x1 = 0,
    x2 = 0,
    y1 = 0,
    y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = c.b0 * x[i] + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    x2 = x1;
    x1 = x[i];
    y2 = y1;
    y1 = v;
    y[i] = v;
  }
  return y;
}

/** Bass (low shelf at 180 Hz) and treble (high shelf at 3.5 kHz) in dB. */
export function eq(x: Float32Array, bass: number, treble: number, sr: number): Float32Array {
  let y = x;
  if (bass) y = biquad(y, shelf('low', 180, bass, sr));
  if (treble) y = biquad(y, shelf('high', 3500, treble, sr));
  return y === x ? x.slice() : y;
}

// ── Voice effects ──

/** Seconds of tail some effects ring on after the sound ends. */
export const FX_TAIL: Partial<Record<VoiceFx, number>> = { echo: 1.4, reverb: 1.6 };

function withTail(x: Float32Array, seconds: number, sr: number) {
  const y = new Float32Array(x.length + Math.round(seconds * sr));
  y.set(x);
  return y;
}

/** Robot: every frame keeps its spectrum but loses its phase, giving a flat buzzing pitch. */
function robot(x: Float32Array, sr: number): Float32Array {
  const N = sr > 32000 ? 1024 : 512;
  const hop = Math.round(sr / 110); // ~110 Hz monotone
  const y = stftProcess(x, N, hop, (re, im) => {
    // Zero phase puts each frame's pulse at its edge, where the window is 0: a linear phase of
    // (-1)^k moves it to the centre of the frame.
    for (let k = 0; k <= N / 2; k++) {
      re[k] = Math.hypot(re[k], im[k]) * (k & 1 ? -1 : 1);
      im[k] = 0;
    }
  });
  return y;
}

function echo(x: Float32Array, sr: number): Float32Array {
  const y = withTail(x, FX_TAIL.echo!, sr);
  const d = Math.round(0.26 * sr);
  const dry = Float32Array.from(y);
  for (let i = d; i < y.length; i++) y[i] = dry[i] + 0.45 * y[i - d];
  return y;
}

function reverb(x: Float32Array, sr: number): Float32Array {
  const k = sr / 44100;
  const y = withTail(x, FX_TAIL.reverb!, sr);
  const combs = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617].map((d) => Math.round(d * k));
  const wet = new Float32Array(y.length);
  for (const d of combs) {
    const buf = new Float32Array(d);
    let idx = 0;
    let lp = 0;
    for (let i = 0; i < y.length; i++) {
      const out = buf[idx];
      lp = out * 0.8 + lp * 0.2; // damping
      buf[idx] = y[i] + lp * 0.84;
      idx = (idx + 1) % d;
      wet[i] += out / combs.length;
    }
  }
  for (const d of [556, 441, 341, 225].map((v) => Math.round(v * k))) {
    const buf = new Float32Array(d);
    let idx = 0;
    for (let i = 0; i < wet.length; i++) {
      const b = buf[idx];
      const o = -wet[i] + b;
      buf[idx] = wet[i] + b * 0.5;
      idx = (idx + 1) % d;
      wet[i] = o;
    }
  }
  for (let i = 0; i < y.length; i++) y[i] = y[i] * 0.75 + wet[i] * 1.6;
  return y;
}

function distortion(x: Float32Array, sr: number): Float32Array {
  const g = 9;
  const n = Math.tanh(g);
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) y[i] = (Math.tanh(g * x[i]) / n) * 0.7;
  return biquad(y, pass('low', 5000, sr));
}

function telephone(x: Float32Array, sr: number): Float32Array {
  let y = biquad(biquad(x, pass('high', 320, sr)), pass('high', 320, sr));
  y = biquad(biquad(y, pass('low', 3300, sr)), pass('low', 3300, sr));
  for (let i = 0; i < y.length; i++) y[i] = Math.tanh(y[i] * 2.2) * 0.75;
  return y;
}

/** Semitones the pitch-type voice effects add. */
export const VOICE_PITCH: Partial<Record<VoiceFx, number>> = { deep: -5, high: 6 };

/** Apply the non-pitch voice effects in a fixed, documented order. */
export function voiceFx(x: Float32Array, fx: VoiceFx[], sr: number): Float32Array {
  let y = x;
  if (fx.includes('robot')) y = robot(y, sr);
  if (fx.includes('distortion')) y = distortion(y, sr);
  if (fx.includes('telephone')) y = telephone(y, sr);
  if (fx.includes('echo')) y = echo(y, sr);
  if (fx.includes('reverb')) y = reverb(y, sr);
  return y;
}

export function peakOf(x: Float32Array) {
  let p = 0;
  for (let i = 0; i < x.length; i++) p = Math.max(p, Math.abs(x[i]));
  return p;
}

/** Scale to the given peak (default about -1 dBFS); silence stays silence. */
export function normalizePeak(x: Float32Array, target = 0.89): Float32Array {
  const p = peakOf(x);
  if (p < 1e-4) return x;
  const g = target / p;
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) y[i] = x[i] * g;
  return y;
}
