// Native inspection of exported files: ffprobe for container/codec facts,
// ffmpeg decoding for picture and sound cues. Used by the E2E tests and verify script.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ffmpeg: string = require('ffmpeg-static');
const ffprobe: string = require('ffprobe-static').path;

export interface Probe {
  format: { duration: string; format_name: string; tags?: Record<string, string> };
  streams: Array<{
    codec_type: string;
    codec_name: string;
    width?: number;
    height?: number;
    pix_fmt?: string;
    channels?: number;
    sample_rate?: string;
    duration?: string;
    r_frame_rate?: string;
    tags?: Record<string, string>;
  }>;
}

export function probe(file: string): Probe {
  const out = execFileSync(ffprobe, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]);
  return JSON.parse(out.toString());
}

/** Mono float32 PCM at the given rate. */
export function decodeAudio(file: string, rate = 48000): Float32Array {
  const buf = execFileSync(ffmpeg, ['-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', String(rate), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 });
  return new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
}

/** Mean luma of each decoded frame (frames scaled to 16×16 gray), with frame times. */
export function frameLuma(file: string): { t: number; luma: number }[] {
  const p = probe(file);
  const v = p.streams.find((s) => s.codec_type === 'video')!;
  const [n, d] = (v.r_frame_rate ?? '30/1').split('/').map(Number);
  const fps = n / d;
  const buf = execFileSync(ffmpeg, ['-v', 'error', '-i', file, '-an', '-vf', 'scale=16:16,format=gray', '-f', 'rawvideo', '-'], { maxBuffer: 1 << 28 });
  const out: { t: number; luma: number }[] = [];
  for (let i = 0; i * 256 < buf.length; i++) {
    let s = 0;
    for (let k = 0; k < 256; k++) s += buf[i * 256 + k];
    out.push({ t: i / fps, luma: s / 256 });
  }
  return out;
}

/** Time of the first frame whose luma jumps well above the running baseline. */
export function flashTime(file: string, minJump = 40): number | null {
  const frames = frameLuma(file);
  for (let i = 1; i < frames.length; i++) {
    const base = Math.min(...frames.slice(Math.max(0, i - 5), i).map((f) => f.luma));
    if (frames[i].luma - base > minJump) return frames[i].t;
  }
  return null;
}

/** Time of the first 5 ms window whose RMS crosses the threshold. */
export function onsetTime(pcm: Float32Array, rate = 48000, threshold = 0.1): number | null {
  const win = Math.round(rate * 0.005);
  for (let i = 0; i + win <= pcm.length; i += win) {
    let s = 0;
    for (let k = i; k < i + win; k++) s += pcm[k] * pcm[k];
    if (Math.sqrt(s / win) > threshold) return i / rate;
  }
  return null;
}

export function peak(pcm: Float32Array) {
  let p = 0;
  for (const v of pcm) p = Math.max(p, Math.abs(v));
  return p;
}

/** Goertzel power of one frequency, normalised by length. */
export function tonePower(pcm: Float32Array, freq: number, rate = 48000): number {
  const k = (2 * Math.cos((2 * Math.PI * freq) / rate));
  let s1 = 0, s2 = 0;
  for (const x of pcm) {
    const s0 = x + k * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  return (s1 * s1 + s2 * s2 - k * s1 * s2) / (pcm.length * pcm.length);
}

/** Top-level MP4 boxes in order; fast start means moov comes before mdat. */
export function mp4Boxes(file: string): string[] {
  const b = readFileSync(file);
  const out: string[] = [];
  let off = 0;
  while (off + 8 <= b.length) {
    let size = b.readUInt32BE(off);
    const type = b.toString('latin1', off + 4, off + 8);
    if (size === 1) size = Number(b.readBigUInt64BE(off + 8));
    if (size === 0) size = b.length - off;
    out.push(type);
    if (size < 8) break;
    off += size;
  }
  return out;
}

export function containsBox(file: string, type: string): boolean {
  return readFileSync(file).includes(Buffer.from(type, 'latin1'));
}

/** RGBA pixel at (x, y) of a PNG, via ffmpeg decoding. */
export function pngPixel(file: string, x: number, y: number): number[] {
  const p = probe(file).streams[0];
  const buf = execFileSync(ffmpeg, ['-v', 'error', '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 1 << 26 });
  const o = (y * p.width! + x) * 4;
  return [buf[o], buf[o + 1], buf[o + 2], buf[o + 3]];
}

export { ffmpeg as ffmpegPath };

/** Whole PNG as raw RGBA. */
export function pngRaw(file: string): Buffer {
  return execFileSync(ffmpeg, ['-v', 'error', '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 1 << 26 });
}
