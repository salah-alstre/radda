import type { Adjust } from './types';

// Picture adjustments done in plain JS on RGBA pixels, identical in every browser
// (canvas `filter` is missing in older Safari), so preview and export always match.

export const isNeutral = (a: Adjust) =>
  !a.brightness && !a.contrast && !a.saturation && !a.exposure && !a.temperature && !a.hue && !a.sharpness && !a.blur && !a.grayscale && !a.vintage;

/** 3×3 colour matrix (row-major) for hue rotation, saturation and sepia, combined once per frame. */
function colourMatrix(a: Adjust): number[] {
  const id = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const mul = (m: number[], n: number[]) => {
    const o = new Array(9).fill(0);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) for (let k = 0; k < 3; k++) o[r * 3 + c] += m[r * 3 + k] * n[k * 3 + c];
    return o;
  };
  let m = id;
  // Saturation then grayscale, both as a mix toward luma (Rec. 601 weights).
  const lr = 0.299,
    lg = 0.587,
    lb = 0.114;
  const sat = Math.max(0, (1 + a.saturation / 100) * (1 - a.grayscale / 100));
  m = mul(
    [lr * (1 - sat) + sat, lg * (1 - sat), lb * (1 - sat), lr * (1 - sat), lg * (1 - sat) + sat, lb * (1 - sat), lr * (1 - sat), lg * (1 - sat), lb * (1 - sat) + sat],
    m,
  );
  if (a.hue) {
    const th = (a.hue * Math.PI) / 180;
    const c = Math.cos(th),
      s = Math.sin(th);
    m = mul(
      [
        0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928,
        0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283,
        0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072,
      ],
      m,
    );
  }
  if (a.vintage) {
    const v = a.vintage / 100;
    const sep = [0.393, 0.769, 0.189, 0.349, 0.686, 0.168, 0.272, 0.534, 0.131];
    m = mul(
      sep.map((x, i) => x * v + id[i] * (1 - v)),
      m,
    );
  }
  return m;
}

/** In-place box blur of premultiplied RGBA, one pass per axis. */
function boxBlur(px: Float32Array, w: number, h: number, r: number) {
  if (r < 1) return;
  const tmp = new Float32Array(px.length);
  const line = new Float32Array(Math.max(w, h) * 4);
  const pass = (src: Float32Array, dst: Float32Array, horizontal: boolean) => {
    const n = horizontal ? w : h;
    const m = horizontal ? h : w;
    const norm = 1 / (2 * r + 1);
    for (let j = 0; j < m; j++) {
      for (let i = 0; i < n; i++) {
        const idx = horizontal ? (j * w + i) * 4 : (i * w + j) * 4;
        line[i * 4] = src[idx];
        line[i * 4 + 1] = src[idx + 1];
        line[i * 4 + 2] = src[idx + 2];
        line[i * 4 + 3] = src[idx + 3];
      }
      let s0 = 0,
        s1 = 0,
        s2 = 0,
        s3 = 0;
      for (let k = -r; k <= r; k++) {
        const q = Math.min(n - 1, Math.max(0, k)) * 4;
        s0 += line[q];
        s1 += line[q + 1];
        s2 += line[q + 2];
        s3 += line[q + 3];
      }
      for (let i = 0; i < n; i++) {
        const idx = horizontal ? (j * w + i) * 4 : (i * w + j) * 4;
        dst[idx] = s0 * norm;
        dst[idx + 1] = s1 * norm;
        dst[idx + 2] = s2 * norm;
        dst[idx + 3] = s3 * norm;
        const out = Math.max(0, i - r) * 4;
        const inn = Math.min(n - 1, i + r + 1) * 4;
        s0 += line[inn] - line[out];
        s1 += line[inn + 1] - line[out + 1];
        s2 += line[inn + 2] - line[out + 2];
        s3 += line[inn + 3] - line[out + 3];
      }
    }
  };
  pass(px, tmp, true);
  pass(tmp, px, false);
}

/**
 * Apply adjustments to RGBA pixels in place.
 * @param scale output size / 512, so blur and sharpen radii look the same at every export size.
 */
export function applyAdjust(data: Uint8ClampedArray, w: number, h: number, a: Adjust, scale = 1) {
  if (isNeutral(a)) return;
  const n = w * h;
  const cm = colourMatrix(a);
  const exp = Math.pow(2, (a.exposure / 100) * 2);
  const bright = (a.brightness / 100) * 0.4;
  const cf = a.contrast >= 0 ? 1 + (a.contrast / 100) * 1.5 : 1 + a.contrast / 100;
  const temp = (a.temperature / 100) * 0.12;
  const fade = (a.vintage / 100) * 0.08;

  const needBlur = a.blur > 0 || a.sharpness > 0;
  const px = needBlur ? new Float32Array(n * 4) : null;

  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const al = data[o + 3];
    if (al === 0) continue;
    let r = data[o] / 255,
      g = data[o + 1] / 255,
      b = data[o + 2] / 255;
    r *= exp;
    g *= exp;
    b *= exp;
    r = (r + bright - 0.5) * cf + 0.5;
    g = (g + bright - 0.5) * cf + 0.5;
    b = (b + bright - 0.5) * cf + 0.5;
    r += temp;
    b -= temp;
    const nr = cm[0] * r + cm[1] * g + cm[2] * b;
    const ng = cm[3] * r + cm[4] * g + cm[5] * b;
    const nb = cm[6] * r + cm[7] * g + cm[8] * b;
    r = nr * (1 - fade) + fade;
    g = ng * (1 - fade) + fade;
    b = nb * (1 - fade) + fade;
    data[o] = r * 255;
    data[o + 1] = g * 255;
    data[o + 2] = b * 255;
  }

  if (!px) return;
  // Premultiply so blurring never pulls dark fringes in from transparent pixels.
  for (let i = 0; i < n * 4; i += 4) {
    const al = data[i + 3] / 255;
    px[i] = data[i] * al;
    px[i + 1] = data[i + 1] * al;
    px[i + 2] = data[i + 2] * al;
    px[i + 3] = data[i + 3];
  }
  if (a.blur > 0) {
    const r = Math.max(1, Math.round((a.blur * scale) / 1.7));
    for (let k = 0; k < 3; k++) boxBlur(px, w, h, r);
  }
  if (a.sharpness > 0) {
    // Unsharp mask: original + amount × (original − blurred).
    const soft = px.slice();
    boxBlur(soft, w, h, Math.max(1, Math.round(1.5 * scale)));
    const amt = (a.sharpness / 100) * 1.6;
    for (let i = 0; i < px.length; i++) px[i] += amt * (px[i] - soft[i]);
  }
  for (let i = 0; i < n * 4; i += 4) {
    const al = Math.max(0, Math.min(255, px[i + 3]));
    data[i + 3] = al;
    if (al < 0.5) continue;
    const k = 255 / al;
    data[i] = px[i] * k;
    data[i + 1] = px[i + 1] * k;
    data[i + 2] = px[i + 2] * k;
  }
}
