/**
 * RGBA → I420 (4:2:0) with BT.601 limited ("TV") range, the same format x264 writes for yuv420p.
 * Handing the encoder ready-made limited-range frames avoids WebCodecs encoders that would
 * otherwise produce full-range (yuvj420p) video from a canvas.
 */
export function rgbaToI420(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number, out?: Uint8Array): Uint8Array {
  const cw = (w + 1) >> 1;
  const ch = (h + 1) >> 1;
  const size = w * h + 2 * cw * ch;
  const buf = out && out.length >= size ? out : new Uint8Array(size);
  const Y = 0;
  const U = w * h;
  const V = U + cw * ch;
  for (let y = 0; y < h; y++) {
    let p = y * w * 4;
    let o = Y + y * w;
    for (let x = 0; x < w; x++, p += 4) {
      buf[o++] = (16.5 + 0.256788 * rgba[p] + 0.504129 * rgba[p + 1] + 0.097906 * rgba[p + 2]) | 0;
    }
  }
  for (let y = 0; y < ch; y++) {
    const y0 = y * 2;
    const y1 = Math.min(h - 1, y0 + 1);
    for (let x = 0; x < cw; x++) {
      const x0 = x * 2;
      const x1 = Math.min(w - 1, x0 + 1);
      const a = (y0 * w + x0) * 4;
      const b = (y0 * w + x1) * 4;
      const c = (y1 * w + x0) * 4;
      const d = (y1 * w + x1) * 4;
      const r = (rgba[a] + rgba[b] + rgba[c] + rgba[d]) / 4;
      const g = (rgba[a + 1] + rgba[b + 1] + rgba[c + 1] + rgba[d + 1]) / 4;
      const bl = (rgba[a + 2] + rgba[b + 2] + rgba[c + 2] + rgba[d + 2]) / 4;
      buf[U + y * cw + x] = (128.5 - 0.148223 * r - 0.290993 * g + 0.439216 * bl) | 0;
      buf[V + y * cw + x] = (128.5 + 0.439216 * r - 0.367788 * g - 0.071427 * bl) | 0;
    }
  }
  return buf;
}

/** Colour description matching rgbaToI420. */
export const BT601_LIMITED = { primaries: 'smpte170m', transfer: 'smpte170m', matrix: 'smpte170m', fullRange: false } as const;
