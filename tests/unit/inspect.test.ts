import { describe, expect, it } from 'vitest';
import { inspectWebp, inspectOggOpus, mp4TopBoxes, hasEditList } from '../../src/lib/inspect';
import { makeBaseName } from '../../src/lib/export';
import { parseLogTime } from '../../src/lib/ffmpeg';
import { hasArabic } from '../../src/lib/compose';
import { toAppError } from '../../src/lib/errors';
import { classify } from '../../src/lib/media';

function chunk(id: string, body: number[]) {
  const size = body.length;
  return [...id].map((c) => c.charCodeAt(0)).concat([size & 255, (size >> 8) & 255, 0, 0], body, size % 2 ? [0] : []);
}
const u24 = (v: number) => [v & 255, (v >> 8) & 255, (v >> 16) & 255];

describe('inspectWebp', () => {
  it('reads animated canvas size and frame durations', () => {
    const vp8x = chunk('VP8X', [0x12, 0, 0, 0, ...u24(511), ...u24(511)]);
    const anmf = (dur: number) => chunk('ANMF', [...u24(0), ...u24(0), ...u24(511), ...u24(511), ...u24(dur), 0]);
    const body = [...'WEBP'].map((c) => c.charCodeAt(0)).concat(vp8x, anmf(66), anmf(67));
    const bytes = new Uint8Array([...[...'RIFF'].map((c) => c.charCodeAt(0)), ...u24(body.length), 0, ...body]);
    const info = inspectWebp(bytes);
    expect(info).toMatchObject({ ok: true, width: 512, height: 512, animated: true, frames: 2, minFrameMs: 66, totalMs: 133, hasAlpha: true });
  });
  it('rejects non-WebP bytes', () => {
    expect(inspectWebp(new Uint8Array(40)).ok).toBe(false);
  });
});

describe('inspectOggOpus', () => {
  it('rejects non-Ogg', () => expect(inspectOggOpus(new Uint8Array(100)).ok).toBe(false));
});

describe('mp4', () => {
  it('lists top-level boxes and spots edit lists', () => {
    const box = (t: string, n = 8) => {
      const b = new Uint8Array(n);
      new DataView(b.buffer).setUint32(0, n);
      b.set([...t].map((c) => c.charCodeAt(0)), 4);
      return b;
    };
    const file = new Uint8Array([...box('ftyp', 16), ...box('moov', 12), ...box('mdat', 8)]);
    expect(mp4TopBoxes(file)).toEqual(['ftyp', 'moov', 'mdat']);
    expect(hasEditList(file)).toBe(false);
    expect(hasEditList(new Uint8Array([0, 0, 0, 0, 0x65, 0x6c, 0x73, 0x74]))).toBe(true);
  });
});

describe('misc', () => {
  it('names files with ASCII and a timestamp', () => {
    const n = makeBaseName('ملصقي My Sticker!', new Date(2026, 11, 18, 9, 5, 7));
    expect(n).toBe('radda-my-sticker-20261218-090507');
    expect(makeBaseName('', new Date(2026, 0, 2, 3, 4, 5))).toBe('radda-20260102-030405');
  });
  it('parses ffmpeg progress', () => {
    expect(parseLogTime('frame= 10 fps=0 time=00:00:01.50 bitrate')).toBe(1.5);
    expect(parseLogTime('time=-577014:32:22.77')).toBeNull();
  });
  it('detects Arabic', () => {
    expect(hasArabic('ضحكتني')).toBe(true);
    expect(hasArabic('LOL')).toBe(false);
  });
  it('maps browser errors to codes', () => {
    expect(toAppError(new DOMException('x', 'NotAllowedError')).code).toBe('mic-denied');
    expect(toAppError(new DOMException('x', 'QuotaExceededError')).code).toBe('storage-full');
    expect(toAppError(new DOMException('x', 'AbortError')).code).toBe('cancelled');
  });
  it('classifies inputs', () => {
    const b = new Blob([]);
    expect(classify(b, 'a.HEIC')).toBe('heic');
    expect(classify(b, 'a.gif')).toBe('gif');
    expect(classify(b, 'clip.MOV')).toBe('video');
    expect(classify(b, 'voice.m4a')).toBe('audio');
    expect(classify(b, 'x.txt')).toBe('unknown');
  });
});
