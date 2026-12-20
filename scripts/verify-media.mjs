// Inspect exported Radda files: node scripts/verify-media.mjs <file> [...]
// Prints container/codec facts (ffprobe) and decodes sound and picture to check they are real.
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ffmpeg = require('ffmpeg-static');
const ffprobe = require('ffprobe-static').path;

const files = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync('fixtures/out').map((n) => join('fixtures/out', n));
let failed = 0;

for (const file of files) {
  const out = { file, bytes: statSync(file).size };
  const ext = file.split('.').pop().toLowerCase();
  if (ext === 'webp') {
    // FFmpeg cannot decode animated WebP; read the RIFF chunks directly.
    const b = readFileSync(file);
    const u24 = (o) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);
    const w = { width: 0, height: 0, animated: false, frames: 0, minFrameMs: Infinity, totalMs: 0 };
    for (let off = 12; off + 8 <= b.length; ) {
      const id = b.toString('latin1', off, off + 4);
      const size = b.readUInt32LE(off + 4);
      if (id === 'VP8X') Object.assign(w, { animated: !!(b[off + 8] & 2), width: u24(off + 12) + 1, height: u24(off + 15) + 1 });
      if (id === 'ANMF') {
        const d = u24(off + 8 + 12);
        w.frames++;
        w.totalMs += d;
        w.minFrameMs = Math.min(w.minFrameMs, d);
      }
      off += 8 + size + (size % 2);
    }
    const limit = w.animated ? 500 * 1024 : 100 * 1024;
    Object.assign(out, w, { withinPackLimits: w.width === 512 && w.height === 512 && out.bytes <= limit && (!w.animated || (w.minFrameMs >= 8 && w.totalMs <= 10000)) });
    if (!out.withinPackLimits) failed++;
    console.log(JSON.stringify(out));
    continue;
  }
  try {
    const p = JSON.parse(execFileSync(ffprobe, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]).toString());
    out.duration = +(+p.format.duration || 0).toFixed(3);
    out.streams = p.streams.map((s) => [s.codec_type, s.codec_name, s.width ? `${s.width}x${s.height}` : `${s.channels}ch@${s.sample_rate}`, s.pix_fmt].filter(Boolean).join(' '));
    const a = p.streams.find((s) => s.codec_type === 'audio');
    if (a) {
      const buf = execFileSync(ffmpeg, ['-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', '48000', '-f', 'f32le', '-'], { maxBuffer: 1 << 28 });
      const pcm = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
      let peak = 0, onset = null;
      for (let i = 0; i < pcm.length; i++) {
        const v = Math.abs(pcm[i]);
        if (v > peak) peak = v;
        if (onset === null && v > 0.1) onset = i / 48000;
      }
      out.audioPeak = +peak.toFixed(3);
      out.audioOnset = onset;
      out.silent = peak < 0.003;
    }
    if (ext === 'mp4' || ext === 'm4a') {
      const b = readFileSync(file);
      const boxes = [];
      for (let off = 0; off + 8 <= b.length; ) {
        let size = b.readUInt32BE(off);
        boxes.push(b.toString('latin1', off + 4, off + 8));
        if (size === 1) size = Number(b.readBigUInt64BE(off + 8));
        if (size < 8) break;
        off += size;
      }
      out.fastStart = boxes.indexOf('moov') < boxes.indexOf('mdat');
      out.editList = b.includes(Buffer.from('elst'));
    }
    if (ext === 'opus') {
      const a0 = p.streams[0];
      out.withinPackLimits = a0.codec_name === 'opus' && a0.channels === 1 && out.bytes <= 256 * 1024 && out.duration <= 10.05;
      if (!out.withinPackLimits) failed++;
    }
    if (ext === 'mp4') {
      const v = p.streams.find((s) => s.codec_type === 'video');
      const ok = v?.codec_name === 'h264' && v?.pix_fmt === 'yuv420p' && v.width === v.height && a?.codec_name === 'aac' && out.fastStart && !out.silent;
      out.whatsappClipReady = ok;
      if (!ok) failed++;
    }
  } catch (e) {
    out.error = String(e.message || e).split('\n')[0];
    failed++;
  }
  console.log(JSON.stringify(out));
}
process.exit(failed ? 1 : 0);
