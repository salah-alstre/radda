import { describe, expect, it } from 'vitest';
import { hasMotion, kashida, layerState, layerWindow, REST } from '../../src/lib/motion';
import { captionFont } from '../../src/lib/fonts';
import type { Caption } from '../../src/lib/types';

const cap = (p: Partial<Caption> = {}): Caption => ({ id: 'a', text: 'x', x: 0.5, y: 0.5, size: 0.1, color: '#fff', strokeColor: '#000', stroke: 0, ...p });
const T = '\u0640';

describe('layer timing', () => {
  it('a still render shows every layer at rest', () => {
    expect(layerState(cap({ start: 2, animIn: 'pop' }), undefined, 3)).toEqual(REST);
  });
  it('hides a layer outside its window and clamps the window to the sticker', () => {
    const c = cap({ start: 1, end: 2 });
    expect(layerState(c, 0.5, 3)).toBeNull();
    expect(layerState(c, 1.5, 3)).toEqual(REST);
    expect(layerState(c, 2, 3)).toBeNull();
    expect(layerWindow(cap({ start: -1, end: 9 }), 3)).toEqual([0, 3]);
    // A layer running to the end is still shown on the last instant.
    expect(layerState(cap(), 3, 3)).not.toBeNull();
  });
  it('entrance animations start from their initial pose and settle at rest', () => {
    const fade = cap({ animIn: 'fade' });
    expect(layerState(fade, 0, 3)!.alpha).toBe(0);
    expect(layerState(fade, 0.225, 3)!.alpha).toBeCloseTo(0.5, 2);
    expect(layerState(fade, 1, 3)).toEqual(REST);
    expect(layerState(cap({ animIn: 'pop' }), 0, 3)!.scale).toBeCloseTo(0, 5);
    expect(layerState(cap({ animIn: 'pop' }), 0.3, 3)!.scale).toBeGreaterThan(1); // overshoot
    expect(layerState(cap({ animIn: 'slide' }), 0, 3)!.dy).toBeGreaterThan(0.3);
    expect(layerState(cap({ animIn: 'bounce' }), 0, 3)!.dy).toBeLessThan(-0.25);
    expect(layerState(cap({ animIn: 'zoom' }), 0, 3)!.scale).toBeCloseTo(0.3, 5);
  });
  it('reverses the entrance on exit when asked', () => {
    const c = cap({ animIn: 'fade', animOut: true, end: 2 });
    expect(layerState(c, 1.9, 3)!.alpha).toBeLessThan(0.3);
    expect(layerState(cap({ animIn: 'fade', end: 2 }), 1.9, 3)!.alpha).toBe(1);
  });
  it('entrance never takes more than half of a short window', () => {
    const c = cap({ animIn: 'fade', start: 1, end: 1.4 });
    expect(layerState(c, 1.2, 3)!.alpha).toBeCloseTo(1, 5);
  });
  it('loops move the layer continuously', () => {
    const shake = cap({ animLoop: 'shake' });
    const rots = [0.03, 0.08, 0.13].map((t) => layerState(shake, t, 3)!.rot);
    expect(new Set(rots.map((r) => r.toFixed(2))).size).toBe(3);
    const pulse = cap({ animLoop: 'pulse' });
    expect(layerState(pulse, 0.125, 3)!.scale).toBeGreaterThan(1.05);
  });
  it('knows when a still picture needs per-frame rendering', () => {
    expect(hasMotion({ captions: [cap()] }, 3)).toBe(false);
    expect(hasMotion({ captions: [cap({ end: 3 })] }, 3)).toBe(false);
    expect(hasMotion({ captions: [cap({ start: 1 })] }, 3)).toBe(true);
    expect(hasMotion({ captions: [cap({ animLoop: 'pulse' })] }, 3)).toBe(true);
    expect(hasMotion({ captions: [cap({ animLoop: 'pulse', hidden: true })] }, 3)).toBe(false);
  });
});

describe('kashida letter spacing keeps Arabic joined', () => {
  it('stretches joins only between letters that connect', () => {
    expect(kashida('محمد', 2)).toBe(`م${T}${T}ح${T}${T}م${T}${T}د`);
    // ا and د do not join to the next letter; لا stays one ligature.
    expect(kashida('سلام', 1)).toBe(`س${T}لام`);
    expect(kashida('ورد', 1)).toBe('ورد');
    // Hamza on its own does not join.
    expect(kashida('شيء', 1)).toBe(`ش${T}يء`);
  });
  it('keeps vowel marks on their letter and leaves other scripts alone', () => {
    expect(kashida('بَيت', 1)).toBe(`بَ${T}ي${T}ت`);
    expect(kashida('hi يا', 1)).toBe(`hi ي${T}ا`);
    expect(kashida('abc', 3)).toBe('abc');
    expect(kashida('محمد', 0)).toBe('محمد');
  });
  it('never joins across a space', () => {
    expect(kashida('من في', 1)).toBe(`م${T}ن ف${T}ي`);
  });
});

describe('caption fonts', () => {
  it('keeps the v1 look by default and uses real weights only', () => {
    expect(captionFont(cap(), 50)).toMatch(/^800 50px "Tajawal"/);
    expect(captionFont(cap({ bold: false }), 50)).toMatch(/^400 50px "Tajawal"/);
    expect(captionFont(cap({ font: 'lalezar' }), 50)).toMatch(/^400 50px "Lalezar"/);
    expect(captionFont(cap({ font: 'reem-kufi' }), 50)).toMatch(/^700 50px "Reem Kufi"/);
    expect(captionFont(cap({ font: 'amiri', italic: true }), 50)).toMatch(/^italic 700 50px "Amiri"/);
  });
  it('resolves imported fonts and falls back for unknown ids', () => {
    const fonts = [{ id: 'u1', name: 'Mine', data: new Blob() }];
    expect(captionFont(cap({ font: 'u1' }), 40, fonts)).toMatch(/^700 40px "RaddaUser-u1"/);
    expect(captionFont(cap({ font: 'gone' }), 40, fonts)).toMatch(/"Tajawal"/);
  });
});
