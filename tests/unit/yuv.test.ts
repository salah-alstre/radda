import { describe, expect, it } from 'vitest';
import { rgbaToI420 } from '../../src/lib/yuv';

const solid = (r: number, g: number, b: number, w = 4, h = 4) => {
  const a = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) a.set([r, g, b, 255], i * 4);
  return a;
};

describe('RGBA → I420 limited range', () => {
  it('maps black and white to 16 and 235 with neutral chroma', () => {
    const k = rgbaToI420(solid(0, 0, 0), 4, 4);
    expect(k[0]).toBe(16);
    expect(k[16]).toBe(128);
    expect(k[20]).toBe(128);
    const w = rgbaToI420(solid(255, 255, 255), 4, 4);
    expect(w[0]).toBe(235);
    expect(w[16]).toBe(128);
  });
  it('matches the BT.601 reference for pure red', () => {
    const r = rgbaToI420(solid(255, 0, 0), 4, 4);
    expect(r[0]).toBe(81); // 16 + 65.481
    expect(r[16]).toBe(90);
    expect(r[20]).toBe(240);
  });
  it('handles odd sizes', () => {
    const out = rgbaToI420(solid(10, 20, 30, 3, 3), 3, 3);
    expect(out.length).toBe(9 + 2 * 4);
  });
});
