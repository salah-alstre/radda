import { describe, expect, it } from 'vitest';
import { audioWindow, parseFfmpegStreams, windowCovers } from '../../src/lib/audioExtract';
import { renderMix, waveformColumns } from '../../src/lib/audioMix';
import type { AudioSettings } from '../../src/lib/types';

describe('audio window', () => {
  it('keeps short sources whole', () => {
    expect(audioWindow(30, 10)).toBeNull();
    expect(audioWindow(120, 100)).toBeNull();
  });
  it('windows long sources around the focus and stays inside the file', () => {
    expect(audioWindow(360, 239.5)).toEqual({ start: 224.5, end: 299.5 });
    expect(audioWindow(360, 5)).toEqual({ start: 0, end: 75 });
    expect(audioWindow(360, 359)).toEqual({ start: 285, end: 360 });
  });
  it('knows when a kept window covers a selection', () => {
    const pcm = { sampleRate: 1000, data: new Float32Array(75_000), start: 224.5 };
    expect(windowCovers(pcm, 239.5, 242.5, 360)).toBe(true);
    expect(windowCovers(pcm, 200, 203, 360)).toBe(false);
    expect(windowCovers(pcm, 298, 301, 360)).toBe(false);
    expect(windowCovers(null, 0, 1, 10)).toBe(false);
  });
});

describe('FFmpeg stream listing', () => {
  const log = `Input #0, mov,mp4,m4a,3gp,3g2,mj2, from '/in/src.mov':
  Duration: 00:00:03.00, start: 0.000000, bitrate: 160 kb/s
  Stream #0:0[0x1](und): Video: h264 (High) (avc1 / 0x31637661), yuv420p, 320x240, 30 fps
  Stream #0:1[0x2](und): Audio: ac3 (ac-3 / 0x332D6361), 48000 Hz, stereo, fltp, 192 kb/s (default)
  Stream #0:2[0x3](und): Audio: aac (LC) (mp4a / 0x6134706D), 48000 Hz, mono, fltp, 69 kb/s
At least one output file must be specified`;
  it('lists every audio stream with codec, rate and channels', () => {
    const r = parseFfmpegStreams(log);
    expect(r.hasVideo).toBe(true);
    expect(r.container).toBe('mov,mp4,m4a,3gp,3g2,mj2');
    expect(r.audio).toEqual([
      { codec: 'ac3', sampleRate: 48000, channels: 2 },
      { codec: 'aac', sampleRate: 48000, channels: 1 },
    ]);
  });
  it('reports no audio for a video-only file', () => {
    const r = parseFfmpegStreams(`Input #0, mov,mp4, from 'x':\n  Stream #0:0: Video: h264, yuv420p, 320x240`);
    expect(r.audio).toEqual([]);
    expect(r.hasVideo).toBe(true);
  });
  it('names undecodable streams by their fourcc', () => {
    const r = parseFfmpegStreams(`    Stream #0:1[0x2](und): Audio: none (apac / 0x63617061), 48000 Hz, 1 channels, 69 kb/s (default)`);
    expect(r.audio[0]).toEqual({ codec: 'apac', sampleRate: 48000, channels: 1, known: false });
  });
  it('reads 5.1 layouts', () => {
    const r = parseFfmpegStreams(`  Stream #0:1: Audio: eac3, 48000 Hz, 5.1(side), fltp, 384 kb/s`);
    expect(r.audio[0]).toEqual({ codec: 'eac3', sampleRate: 48000, channels: 5 });
  });
});

describe('windowed PCM in the mix', () => {
  const audio: AudioSettings = { clipId: 'original', start: 240, offset: 0, volume: 1, fadeIn: 0, fadeOut: 0, loop: false, linked: true };
  it('places a windowed clip at its real source time', () => {
    const rate = 1000;
    const data = new Float32Array(75 * rate);
    // An impulse at source time 240.5 s inside a window that starts at 224.5 s.
    data[(240.5 - 224.5) * rate] = 0.5;
    data[(240.5 - 224.5) * rate + 1] = 0.5;
    const mix = renderMix({ sampleRate: rate, data, start: 224.5 }, audio, 2, rate);
    const at = mix.findIndex((v) => Math.abs(v) > 0.1);
    expect(at / rate).toBeCloseTo(0.5, 2);
  });
  it('draws the waveform at the same place', () => {
    const rate = 1000;
    const data = new Float32Array(10 * rate).fill(0);
    data.fill(0.8, 5 * rate, 6 * rate); // source 105..106 s
    const cols = waveformColumns({ sampleRate: rate, data, start: 100 }, 10, (c) => [100 + c, 101 + c], false);
    expect(cols[5 * 2 + 1]).toBeCloseTo(0.8);
    expect(cols[2 * 2 + 1]).toBe(0);
  });
});
