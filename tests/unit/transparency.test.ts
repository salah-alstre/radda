import { describe, expect, it } from 'vitest';
import { markAnimatedAlpha, inspectWebp } from '../../src/lib/inspect';
import { opaqueEdit } from '../../src/lib/export';
import { defaultEdit } from '../../src/lib/types';
import { MediaError, validateWebpAlpha } from '../../server/media';

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
function chunk(id: string, body: number[]) {
  const size = body.length;
  return ascii(id).concat([size & 255, (size >> 8) & 255, (size >> 16) & 255, 0], body, size % 2 ? [0] : []);
}
const u24 = (v: number) => [v & 255, (v >> 8) & 255, (v >> 16) & 255];
function riff(...chunks: number[][]) {
  const body = ascii('WEBP').concat(...chunks);
  const n = body.length;
  return new Uint8Array([...ascii('RIFF'), n & 255, (n >> 8) & 255, (n >> 16) & 255, 0, ...body]);
}
const vp8x = (flags: number, w = 512, h = 512) => chunk('VP8X', [flags, 0, 0, 0, ...u24(w - 1), ...u24(h - 1)]);
const anim = (bgAlpha: number) => chunk('ANIM', [255, 255, 255, bgAlpha, 0, 0]);
/** A frame of w×h at (x, y) holding the given sub-chunks. */
const anmf = (x: number, y: number, w: number, h: number, dur: number, sub: number[]) => chunk('ANMF', [...u24(x / 2), ...u24(y / 2), ...u24(w - 1), ...u24(h - 1), ...u24(dur), 0, ...sub]);
const vp8 = chunk('VP8 ', new Array(20).fill(0));
const alph = chunk('ALPH', [0, 1, 2, 3]);

/** What the encoder writes for a portrait clip: first frame only over the picture, white hint, no flag. */
const encoderLike = () => riff(vp8x(0x02), anim(255), anmf(112, 0, 288, 512, 66, vp8), anmf(200, 300, 48, 48, 67, vp8));

describe('markAnimatedAlpha', () => {
  it('marks a cropped first frame as transparent and clears the white background hint', () => {
    const b = encoderLike();
    expect(inspectWebp(b).hasAlpha).toBe(false);
    markAnimatedAlpha(b);
    expect(inspectWebp(b).hasAlpha).toBe(true);
    const at = b.indexOf(65 /* A */, 30); // ANIM body follows its 8-byte header
    expect([...b.subarray(at + 8, at + 12)]).toEqual([0, 0, 0, 0]);
    expect(() => validateWebpAlpha(b)).not.toThrow();
  });
  it('keeps an opaque full-canvas animation opaque (only the hint changes)', () => {
    const b = riff(vp8x(0x02), anim(255), anmf(0, 0, 512, 512, 66, vp8));
    const before = b.length;
    markAnimatedAlpha(b);
    expect(b.length).toBe(before);
    expect(inspectWebp(b).hasAlpha).toBe(false);
  });
  it('recognises alpha data in a full-canvas frame', () => {
    const b = riff(vp8x(0x02), anim(255), anmf(0, 0, 512, 512, 66, [...alph, ...vp8]));
    markAnimatedAlpha(b);
    expect(inspectWebp(b).hasAlpha).toBe(true);
  });
  it('leaves other bytes alone', () => {
    const junk = new Uint8Array([1, 2, 3, 4, 5]);
    expect(markAnimatedAlpha(junk)).toEqual(new Uint8Array([1, 2, 3, 4, 5]));
  });
});

describe('validateWebpAlpha (server)', () => {
  const reason = (b: Uint8Array) => {
    try {
      validateWebpAlpha(b);
      return 'ok';
    } catch (e) {
      return (e as MediaError).reason;
    }
  };
  const good = () => markAnimatedAlpha(encoderLike());
  it('accepts a real transparent animation and a still with alpha data', () => {
    expect(reason(good())).toBe('ok');
    expect(validateWebpAlpha(good())).toMatchObject({ width: 512, height: 512, frames: 2, durationMs: 133 });
    expect(reason(riff(vp8x(0x10), alph, vp8))).toBe('ok');
  });
  it('refuses a flag without transparency, a white background hint, and no flag', () => {
    expect(reason(riff(vp8x(0x12), anim(0), anmf(0, 0, 512, 512, 66, vp8)))).toBe('webp-alpha');
    const b = good();
    const at = b.indexOf(65, 30);
    b[at + 11] = 255; // background hint opaque again
    expect(reason(b)).toBe('webp-alpha');
    expect(reason(encoderLike())).toBe('webp-alpha');
    expect(reason(riff(chunk('VP8 ', new Array(20).fill(0))))).toBe('webp-alpha');
  });
  it('refuses metadata, wrong sizes, too long, and broken structure', () => {
    expect(reason(riff(vp8x(0x10 | 0x08), alph, vp8))).toBe('metadata'); // EXIF flag
    expect(reason(riff(vp8x(0x10), alph, vp8, chunk('EXIF', [1, 2])))).toBe('metadata');
    expect(reason(riff(vp8x(0x10, 256, 256), alph, vp8))).toBe('dimensions');
    expect(reason(riff(vp8x(0x12), anim(0), anmf(112, 0, 288, 512, 11_000, vp8)))).toBe('duration');
    const cut = good().subarray(0, 60);
    expect(reason(cut)).toBe('webp-structure');
    expect(reason(new Uint8Array(600 * 1024))).toBe('size');
  });
});

describe('opaqueEdit (MP4 fill)', () => {
  it('only changes a transparent composition, and never the project itself', () => {
    const e = defaultEdit();
    expect(opaqueEdit(e)).toBe(e); // colour: the matte colour fills, as before
    const blur = opaqueEdit({ ...e, matteMode: 'blur' });
    expect(blur.background.kind).toBe('blur');
    const cover = opaqueEdit({ ...e, matteMode: 'cover' });
    expect(cover.fit).toBe('fill');
    expect(e.background.kind).toBe('none');
    const solid = { ...e, matteMode: 'cover' as const, background: { ...e.background, kind: 'solid' as const } };
    expect(opaqueEdit(solid)).toBe(solid); // an opaque background needs no fill
  });
});
