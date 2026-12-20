import { describe, expect, it } from 'vitest';
import { applyAdjust, isNeutral } from '../../src/lib/adjust';
import { neutralAdjust, type Adjust } from '../../src/lib/types';

const px = (...rgba: number[]) => new Uint8ClampedArray(rgba);
const adj = (p: Partial<Adjust>): Adjust => ({ ...neutralAdjust(), ...p });

describe('adjustments', () => {
  it('neutral leaves pixels untouched', () => {
    const d = px(10, 120, 250, 255);
    expect(isNeutral(neutralAdjust())).toBe(true);
    applyAdjust(d, 1, 1, neutralAdjust());
    expect([...d]).toEqual([10, 120, 250, 255]);
  });
  it('brightness and exposure brighten, contrast spreads around mid grey', () => {
    const a = px(100, 100, 100, 255);
    applyAdjust(a, 1, 1, adj({ brightness: 50 }));
    expect(a[0]).toBeGreaterThan(140);
    const b = px(100, 100, 100, 255);
    applyAdjust(b, 1, 1, adj({ exposure: 50 }));
    expect(b[0]).toBeGreaterThan(130);
    const c = px(200, 50, 128, 255);
    applyAdjust(c, 1, 1, adj({ contrast: 60 }));
    expect(c[0]).toBeGreaterThan(200);
    expect(c[1]).toBeLessThan(50);
  });
  it('grayscale makes channels equal; saturation −100 too', () => {
    for (const a of [adj({ grayscale: 100 }), adj({ saturation: -100 })]) {
      const d = px(200, 40, 90, 255);
      applyAdjust(d, 1, 1, a);
      expect(Math.abs(d[0] - d[1])).toBeLessThanOrEqual(1);
      expect(Math.abs(d[1] - d[2])).toBeLessThanOrEqual(1);
    }
  });
  it('temperature warms (more red, less blue); hue 180 swaps red toward cyan', () => {
    const d = px(128, 128, 128, 255);
    applyAdjust(d, 1, 1, adj({ temperature: 100 }));
    expect(d[0]).toBeGreaterThan(d[2] + 40);
    const h = px(220, 30, 30, 255);
    applyAdjust(h, 1, 1, adj({ hue: 180 }));
    expect(h[0]).toBeLessThan(h[1]);
  });
  it('transparent pixels stay transparent; blur spreads without dark fringes', () => {
    const w = 9;
    const d = new Uint8ClampedArray(w * 4);
    d.set([255, 255, 255, 255], 4 * 4); // one white opaque pixel in a transparent row
    applyAdjust(d, w, 1, adj({ blur: 6 }));
    // Neighbours gained some alpha, and their colour is still white (premultiplied blur).
    expect(d[3 * 4 + 3]).toBeGreaterThan(0);
    expect(d[3 * 4]).toBeGreaterThan(240);
    const e = px(0, 0, 0, 0);
    applyAdjust(e, 1, 1, adj({ brightness: 100 }));
    expect([...e]).toEqual([0, 0, 0, 0]);
  });
  it('vintage tints toward sepia', () => {
    const d = px(100, 100, 200, 255);
    applyAdjust(d, 1, 1, adj({ vintage: 100 }));
    expect(d[0]).toBeGreaterThan(d[2]);
  });
});
