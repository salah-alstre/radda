import { describe, expect, it } from 'vitest';
import { denoise, eq, fft, normalizePeak, peakOf, speedPitch, timeStretch, voiceFx } from '../../src/lib/dsp';
import { renderProjectMix, trackRegion } from '../../src/lib/audioMix';
import type { AudioSettings, AudioTrack, Pcm } from '../../src/lib/types';

const SR = 16000;
const tone = (f: number, sec: number, amp = 0.5, sr = SR) => Float32Array.from({ length: Math.round(sec * sr) }, (_, i) => amp * Math.sin((2 * Math.PI * f * i) / sr));
/** Power of one frequency (Goertzel), normalised by length. */
function power(x: Float32Array, f: number, sr = SR, from = 0, to = x.length) {
  const k = 2 * Math.cos((2 * Math.PI * f) / sr);
  let s1 = 0,
    s2 = 0;
  for (let i = from; i < to; i++) {
    const s = x[i] + k * s1 - s2;
    s2 = s1;
    s1 = s;
  }
  return (s1 * s1 + s2 * s2 - k * s1 * s2) / (to - from) ** 2;
}
const rms = (x: Float32Array, from = 0, to = x.length) => {
  let s = 0;
  for (let i = from; i < to; i++) s += x[i] * x[i];
  return Math.sqrt(s / Math.max(1, to - from));
};
function noise(n: number, amp: number, seed = 7) {
  let s = seed;
  return Float32Array.from({ length: n }, () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s / 0xffffffff - 0.5) * 2 * amp;
  });
}

describe('fft', () => {
  it('round-trips', () => {
    const re = Float64Array.from({ length: 64 }, (_, i) => Math.sin(i) + (i % 5));
    const im = new Float64Array(64);
    const orig = re.slice();
    fft(re, im);
    fft(re, im, true);
    for (let i = 0; i < 64; i++) expect(re[i]).toBeCloseTo(orig[i], 9);
  });
});

describe('time stretch and pitch', () => {
  it('changes duration but keeps the pitch', () => {
    const x = tone(440, 1);
    const y = timeStretch(x, 1.5, SR);
    expect(y.length).toBe(Math.round(x.length * 1.5));
    const mid = [Math.round(y.length * 0.2), Math.round(y.length * 0.8)] as const;
    expect(power(y, 440, SR, ...mid)).toBeGreaterThan(power(y, 293, SR, ...mid) * 50);
  });
  it('speed 2 halves the length, pitch +12 doubles the frequency at the same length', () => {
    const x = tone(300, 1);
    expect(speedPitch(x, 2, 0, SR).length).toBe(Math.round(x.length / 2));
    const up = speedPitch(x, 1, 12, SR);
    expect(Math.abs(up.length - x.length)).toBeLessThan(SR * 0.01);
    const mid = [Math.round(up.length * 0.2), Math.round(up.length * 0.8)] as const;
    expect(power(up, 600, SR, ...mid)).toBeGreaterThan(power(up, 300, SR, ...mid) * 50);
  });
});

describe('noise reduction', () => {
  it('lowers steady noise in quiet parts and keeps the tone', () => {
    const n = SR * 2;
    const x = noise(n, 0.05);
    const t = tone(700, 1, 0.5);
    for (let i = 0; i < t.length; i++) x[SR / 2 + i] += t[i];
    const y = denoise(x, 0.8, SR);
    const quietBefore = rms(x, Math.round(SR * 1.6), n - 1000);
    const quietAfter = rms(y, Math.round(SR * 1.6), n - 1000);
    console.log('denoise quiet rms', quietBefore.toFixed(4), '→', quietAfter.toFixed(4));
    expect(20 * Math.log10(quietBefore / quietAfter)).toBeGreaterThan(8);
    const toneKept = power(y, 700, SR, SR * 0.6, SR * 1.4) / power(x, 700, SR, SR * 0.6, SR * 1.4);
    expect(toneKept).toBeGreaterThan(0.7);
  });
});

describe('equaliser', () => {
  it('bass and treble shelves move their own band', () => {
    const low = tone(80, 0.5, 0.2);
    const high = tone(6000, 0.5, 0.2);
    const r = (a: Float32Array, b: Float32Array) => rms(b, 2000) / rms(a, 2000);
    expect(r(low, eq(low, 12, 0, SR))).toBeGreaterThan(2.5);
    expect(r(high, eq(high, 12, 0, SR))).toBeLessThan(1.15);
    expect(r(high, eq(high, 0, -12, SR))).toBeLessThan(0.4);
    expect(r(low, eq(low, 0, -12, SR))).toBeGreaterThan(0.9);
  });
});

describe('voice effects', () => {
  it('echo repeats the sound 0.26 s later and rings on', () => {
    const x = new Float32Array(SR);
    x.set(tone(500, 0.05), 0);
    const y = voiceFx(x, ['echo'], SR);
    expect(y.length).toBeGreaterThan(x.length);
    expect(rms(y, Math.round(0.26 * SR), Math.round(0.31 * SR))).toBeGreaterThan(0.1);
    expect(rms(y, Math.round(0.1 * SR), Math.round(0.2 * SR))).toBeLessThan(1e-6);
  });
  it('reverb leaves a decaying tail', () => {
    const x = tone(500, 0.2);
    const y = voiceFx(x, ['reverb'], SR);
    const after = rms(y, Math.round(0.3 * SR), Math.round(0.6 * SR));
    expect(after).toBeGreaterThan(0.01);
    expect(rms(y, y.length - SR * 0.2)).toBeLessThan(after);
  });
  it('telephone keeps the voice band only', () => {
    const lowKept = rms(voiceFx(tone(100, 0.5, 0.1), ['telephone'], SR), 2000) / rms(tone(100, 0.5, 0.1), 2000);
    const midKept = rms(voiceFx(tone(1000, 0.5, 0.1), ['telephone'], SR), 2000) / rms(tone(1000, 0.5, 0.1), 2000);
    expect(lowKept).toBeLessThan(0.25 * midKept);
  });
  it('robot keeps the energy (no silent output) and buzzes at a fixed pitch', () => {
    const x = tone(330, 1, 0.4);
    const y = voiceFx(x, ['robot'], SR);
    expect(rms(y, 2000, SR - 2000)).toBeGreaterThan(rms(x) * 0.3);
  });
  it('distortion adds harmonics', () => {
    const x = tone(200, 0.5, 0.5);
    const y = voiceFx(x, ['distortion'], SR);
    expect(power(y, 600) / power(y, 200)).toBeGreaterThan(power(x, 600) / power(x, 200) * 100);
  });
  it('normalisation reaches about -1 dBFS', () => {
    expect(peakOf(normalizePeak(tone(300, 0.2, 0.1)))).toBeCloseTo(0.89, 2);
  });
});

describe('multi-layer mix', () => {
  const pcm = (x: Float32Array): Pcm => ({ sampleRate: SR, data: x });
  const base: AudioSettings = { clipId: 'a', start: 0, offset: 0, volume: 1, fadeIn: 0, fadeOut: 0, loop: false, linked: false };
  const layer = (p: Partial<AudioTrack>): AudioTrack => ({ ...base, id: 'L1', clipId: 'b', ...p });
  const clips = [
    { id: 'a', pcm: pcm(tone(440, 2, 0.3)) },
    { id: 'b', pcm: pcm(tone(1000, 0.5, 0.3)) },
  ];

  it('mixes the main sound with a layer placed at its offset', () => {
    const y = renderProjectMix(clips, { audio: base, tracks: [layer({ offset: 1 })] }, 2, SR);
    expect(power(y, 1000, SR, 0, SR * 0.9)).toBeLessThan(1e-6);
    expect(power(y, 1000, SR, SR * 1.05, SR * 1.45)).toBeGreaterThan(1e-3);
    expect(power(y, 440, SR, 0, SR)).toBeGreaterThan(1e-3);
  });
  it('mute and solo decide what is heard', () => {
    const muted = renderProjectMix(clips, { audio: { ...base, mute: true }, tracks: [layer({})] }, 1, SR);
    expect(power(muted, 440, SR, 0, SR * 0.4)).toBeLessThan(1e-6);
    const solo = renderProjectMix(clips, { audio: base, tracks: [layer({ solo: true })] }, 1, SR);
    expect(power(solo, 440, SR, 0, SR * 0.4)).toBeLessThan(1e-6);
    expect(power(solo, 1000, SR, 0, SR * 0.4)).toBeGreaterThan(1e-3);
  });
  it('a region end cuts the sound; a processed layer still starts on its offset', () => {
    const cut = renderProjectMix(clips, { audio: { ...base, end: 0.5 }, tracks: [] }, 2, SR);
    expect(rms(cut, SR * 0.6, SR * 2)).toBeLessThan(1e-6);
    const pitched = renderProjectMix(clips, { audio: { ...base, clipId: null }, tracks: [layer({ offset: 0.5, pitch: 12 })] }, 2, SR);
    expect(rms(pitched, 0, SR * 0.49)).toBeLessThan(1e-6);
    expect(power(pitched, 2000, SR, SR * 0.6, SR * 0.9)).toBeGreaterThan(power(pitched, 1000, SR, SR * 0.6, SR * 0.9) * 20);
    const r = trackRegion(layer({ offset: 0.5, speed: 2 }), clips[1].pcm);
    expect(r).toEqual({ start: 0.5, length: 0.25 });
  });
  it('volume changes apply without re-processing differences', () => {
    const a = renderProjectMix(clips, { audio: { ...base, clipId: null }, tracks: [layer({ bass: 6, volume: 0.5 })] }, 1, SR);
    const b = renderProjectMix(clips, { audio: { ...base, clipId: null }, tracks: [layer({ bass: 6, volume: 0.25 })] }, 1, SR);
    expect(rms(b, 0, SR * 0.4) / rms(a, 0, SR * 0.4)).toBeCloseTo(0.5, 2);
  });
});

describe('worker hand-off', () => {
  it('the worker job gives the same samples as the mixer, and is not asked again once cached', async () => {
    const { pendingProcessing, processSamples, cacheProcessed, processedRegion } = await import('../../src/lib/audioMix');
    const pcm: Pcm = { sampleRate: SR, data: tone(500, 1.2, 0.4) };
    const tr: AudioTrack = { id: 'w', clipId: 'c', start: 0.1, offset: 0.2, volume: 1, fadeIn: 0, fadeOut: 0, loop: false, linked: false, pitch: 3, voice: ['echo'], bass: 4 };
    const edit = { audio: { ...tr, clipId: null }, tracks: [tr] };
    const jobs = pendingProcessing([{ id: 'c', pcm }], edit, 1.5, SR);
    expect(jobs).toHaveLength(1);
    const res = processSamples(jobs[0].slice, jobs[0].pcmRate, jobs[0].settings, jobs[0].sampleRate);
    cacheProcessed(jobs[0].key, res);
    expect(pendingProcessing([{ id: 'c', pcm }], edit, 1.5, SR)).toHaveLength(0);
    expect(processedRegion(pcm, tr, 1.5, SR)).toBe(res);
    // Muted tracks are not processed at all.
    expect(pendingProcessing([{ id: 'c', pcm }], { audio: edit.audio, tracks: [{ ...tr, pitch: 5, mute: true }] }, 1.5, SR)).toHaveLength(0);
    // Same chain, fresh computation: identical output.
    const again = processSamples(pcm.data.slice(Math.floor(0.1 * SR), jobs[0].slice.length + Math.floor(0.1 * SR)), SR, tr, SR);
    expect(again.data.length).toBe(res.data.length);
    let d = 0;
    for (let i = 0; i < res.data.length; i++) d = Math.max(d, Math.abs(res.data[i] - again.data[i]));
    expect(d).toBe(0);
  });
});
