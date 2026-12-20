import { describe, expect, it } from 'vitest';
import { clampTrim, defaultTrim, frameTimes, linkAudio, sourceAxisLength, formatTime, waveformShift } from '../../src/lib/timeline';
import { defaultEdit } from '../../src/lib/types';

describe('timeline', () => {
  it('defaults to at most 5 s from the start', () => {
    expect(defaultTrim('video', 42, 5)).toEqual({ start: 0, end: 5 });
    expect(defaultTrim('video', 2.4, 5)).toEqual({ start: 0, end: 2.4 });
    expect(defaultTrim('image', 0, 5)).toEqual({ start: 0, end: 3 });
  });
  it('lets long inputs be trimmed anywhere but never beyond the cap', () => {
    expect(clampTrim({ start: 30, end: 45 }, 60, 10, 'end', 'video')).toEqual({ start: 30, end: 40 });
    expect(clampTrim({ start: 20, end: 40 }, 60, 10, 'start', 'video')).toEqual({ start: 30, end: 40 });
    expect(clampTrim({ start: 55, end: 70 }, 60, 10, 'both', 'video')).toEqual({ start: 50, end: 60 });
    expect(clampTrim({ start: 1, end: 1.05 }, 60, 10, 'end', 'video').end).toBeCloseTo(1.2);
  });
  it('keeps still images starting at 0 and holds up to the cap', () => {
    expect(clampTrim({ start: 2, end: 12 }, sourceAxisLength('image', 0, 10), 10, 'end', 'image')).toEqual({ start: 0, end: 10 });
  });
  it('lets frame sources loop to fill the cap', () => {
    expect(sourceAxisLength('frames', 1.2, 5)).toBe(5);
  });
  it('links original audio to the video selection', () => {
    const a = { ...defaultEdit().audio, linked: true, offset: 0.3 };
    expect(linkAudio(a, 2.5, true)).toMatchObject({ start: 2.5, offset: 0 });
    expect(linkAudio({ ...a, linked: false }, 2.5, true)).toMatchObject({ offset: 0.3 });
    expect(linkAudio(a, 2.5, false)).toBe(a);
  });
  it('produces frame times and LTR timecodes', () => {
    expect(frameTimes(1, 30)).toHaveLength(30);
    expect(frameTimes(3, 15)[15]).toBeCloseTo(1);
    expect(formatTime(65.5)).toBe('1:05.50');
  });
});

describe('waveform shift during a selection drag', () => {
  const base = defaultEdit().audio;
  const clipTime = (a: typeof base, selStart: number, s: number) => a.start + (s - selStart - a.offset) * (a.speed ?? 1);
  it('keeps linked original audio under the picture', () => {
    const a = linkAudio({ ...base, clipId: 'original', linked: true }, 2, true);
    expect(waveformShift(a, 2, 3.5, true)).toBeCloseTo(0, 9);
  });
  it('moves a sound that starts with the selection by the whole distance, at any speed and offset', () => {
    for (const speed of [0.5, 1, 1.5]) {
      const a = { ...base, clipId: 'x', linked: false, start: 0.7, offset: 0.25, speed };
      const d = waveformShift(a, 2, 3.2, false);
      expect(d).toBeCloseTo(1.2, 9);
      // Source time s after the drag plays what s − d played before it.
      for (const s of [3.3, 4, 5.1]) expect(clipTime(a, 3.2, s)).toBeCloseTo(clipTime(a, 2, s - d), 9);
    }
  });
});
