import { describe, expect, it } from 'vitest';
import { renderMix, isSilent, peak, softLimit, toMono } from '../../src/lib/audioMix';
import { EFFECTS, effectPcm } from '../../src/lib/effects';
import { encodeWav, decodeWav } from '../../src/lib/wav';
import { defaultEdit } from '../../src/lib/types';

const SR = 48000;
const ones = (sec: number) => ({ sampleRate: SR, data: new Float32Array(Math.round(sec * SR)).fill(0.5) });
const base = () => ({ ...defaultEdit().audio, clipId: 'x' });

describe('renderMix (single timeline for preview and export)', () => {
  it('pads short audio with silence and trims excess', () => {
    const out = renderMix(ones(1), base(), 3, SR);
    expect(out.length).toBe(3 * SR);
    expect(out[SR / 2]).toBeCloseTo(0.5);
    expect(out[2 * SR]).toBe(0);
    expect(peak(renderMix(ones(1), { ...base(), volume: 2 }, 1, SR))).toBeLessThanOrEqual(0.9);
    const long = renderMix(ones(20), base(), 2, SR);
    expect(long.length).toBe(2 * SR);
  });
  it('places audio at its offset (positive delays the sound)', () => {
    const out = renderMix(ones(0.5), { ...base(), offset: 1 }, 3, SR);
    expect(out[Math.round(0.9 * SR)]).toBe(0);
    expect(out[Math.round(1.2 * SR)]).toBeCloseTo(0.5);
    expect(out[Math.round(1.6 * SR)]).toBe(0);
  });
  it('starts later in the clip for linked original audio', () => {
    const ramp = { sampleRate: SR, data: Float32Array.from({ length: 4 * SR }, (_, i) => (i / SR) * 0.1) };
    const out = renderMix(ramp, { ...base(), start: 2 }, 1, SR);
    expect(out[0]).toBeCloseTo(0.2, 2); // clip time 2 s plays at output 0
    expect(out[SR / 2]).toBeCloseTo(0.25, 2);
  });
  it('loops only when asked', () => {
    expect(renderMix(ones(1), base(), 3, SR)[Math.round(2.5 * SR)]).toBe(0);
    expect(renderMix(ones(1), { ...base(), loop: true }, 3, SR)[Math.round(2.5 * SR)]).toBeCloseTo(0.5);
  });
  it('applies volume, fades and the soft limit', () => {
    const out = renderMix(ones(3), { ...base(), volume: 4, fadeIn: 1, fadeOut: 1 }, 3, SR);
    expect(out[0]).toBe(0);
    expect(Math.abs(out[Math.round(1.5 * SR)])).toBeLessThanOrEqual(1);
    expect(out[out.length - 1]).toBeCloseTo(0, 3);
    expect(softLimit(0.5)).toBe(0.5);
    expect(softLimit(5)).toBeLessThanOrEqual(1);
  });
  it('treats no clip or zero volume as silent', () => {
    expect(isSilent(renderMix(null, base(), 2, SR))).toBe(true);
    expect(isSilent(renderMix(ones(1), { ...base(), volume: 0 }, 2, SR))).toBe(true);
  });
  it('downmixes to mono', () => {
    const m = toMono([new Float32Array([1, 0]), new Float32Array([0, 1])], SR);
    expect([...m.data]).toEqual([0.5, 0.5]);
  });
});

describe('effects', () => {
  it('are deterministic, audible and short', () => {
    for (const e of EFFECTS) {
      const a = effectPcm(e.id, SR)!;
      const b = effectPcm(e.id, SR)!;
      expect(a.data).toEqual(b.data);
      expect(peak(a.data)).toBeGreaterThan(0.2);
      expect(peak(a.data)).toBeLessThanOrEqual(1);
      expect(a.data.length / SR).toBeLessThan(2);
    }
  });
});

describe('wav', () => {
  it('round-trips', () => {
    const d = Float32Array.from({ length: 480 }, (_, i) => Math.sin(i / 10) * 0.8);
    const w = decodeWav(encodeWav(d, SR))!;
    expect(w.sampleRate).toBe(SR);
    expect(w.channels[0][100]).toBeCloseTo(d[100], 3);
  });
});
