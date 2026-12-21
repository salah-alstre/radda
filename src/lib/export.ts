import type { AudioClip, EditState } from './types';
import { OUTPUT_SIZE, SAMPLE_RATE } from './types';
import type { LoadedSource } from './media';
import { createScratch, drawComposition, prepareAssets } from './compose';
import { renderMix, renderProjectMix } from './audioMix';
import { encodeWav } from './wav';
import { frameTimes, selectionDuration } from './timeline';
import { hasMotion } from './motion';
import { MT_STALL, currentCoreMode, startJob, terminateFFmpeg, type Job } from './ffmpeg';
import { AppError, toAppError } from './errors';
import { inspectOggOpus, inspectWebp, markAnimatedAlpha } from './inspect';
import { openFrameReader, type FrameReader } from './frames';
import { BT601_LIMITED, rgbaToI420 } from './yuv';

export interface ExportInput {
  source: LoadedSource;
  edit: EditState;
  mask: HTMLCanvasElement | null;
  clip: AudioClip | null;
  /** All clips the sound layers use (absent: only `clip`, mixed as the main sound). */
  clips?: AudioClip[];
  lowMemory: boolean;
  baseName: string;
  /** Speed/quality trade-off for the MP4. Defaults to 'balanced'. */
  preset?: QualityPreset;
}

export type QualityPreset = 'fast' | 'balanced' | 'max';
export type Mp4Engine = 'webcodecs' | 'ffmpeg-mt' | 'ffmpeg-st';
export interface Mp4Result {
  file: File;
  engine: Mp4Engine;
  frames: 'webcodecs' | 'seek' | 'still';
  ms: number;
  size: number;
  fps: number;
  /** Measured time split: composing frames vs. handing them to the encoder (ms). */
  timings: { load: number; render: number; encode: number; finish: number };
}

export type Stage = 'load' | 'audio' | 'frames' | 'encode' | 'finish';
export type OnProgress = (stage: Stage, ratio: number) => void;

export interface VideoSettings {
  size: number;
  fps: number;
  /** x264 settings (FFmpeg path). */
  crf: number;
  x264: string;
  /** Target bitrate for the WebCodecs path (bits/s). */
  bitrate: number;
  /** Whether the hardware/WebCodecs encoder may be used. 'max' always uses x264. */
  webcodecs: boolean;
}

export function videoSettings(lowMemory: boolean, preset: QualityPreset = 'balanced'): VideoSettings {
  if (lowMemory) return { size: 384, fps: 15, crf: 23, x264: 'ultrafast', bitrate: 900_000, webcodecs: preset !== 'max' };
  if (preset === 'fast') return { size: OUTPUT_SIZE, fps: 24, crf: 24, x264: 'ultrafast', bitrate: 1_500_000, webcodecs: true };
  if (preset === 'max') return { size: OUTPUT_SIZE, fps: 30, crf: 17, x264: 'medium', bitrate: 0, webcodecs: false };
  return { size: OUTPUT_SIZE, fps: 30, crf: 20, x264: 'veryfast', bitrate: 2_500_000, webcodecs: true };
}

/** The exported sound: every layer mixed exactly as the preview plays it. */
export function mixFor(input: Pick<ExportInput, 'clip' | 'clips' | 'edit'>, sampleRate = SAMPLE_RATE): Float32Array {
  const D = selectionDuration(input.edit);
  if (input.clips) return renderProjectMix(input.clips, input.edit, D, sampleRate);
  return renderMix(input.clip?.pcm ?? null, input.edit.audio, D, sampleRate);
}

export function makeBaseName(projectName: string, now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
  // ASCII file names survive every Files/Gallery app; the project name stays in the library.
  const slug = projectName
    .normalize('NFKD')
    .replace(/[^\w-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
    .slice(0, 40);
  return `radda-${slug ? slug + '-' : ''}${stamp}`;
}

function checkAbort(signal?: AbortSignal) {
  if (signal?.aborted) throw new AppError('cancelled');
}

function canvas(size: number) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  return c;
}

function toBlob(c: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new AppError('out-of-memory'))), type, quality));
}

const bytesOf = async (b: Blob) => new Uint8Array(await b.arrayBuffer());

/**
 * Render one composed frame at output time t (seconds from selection start).
 * `atRest` draws every layer plainly (single still pictures: PNG, static WebP).
 */
export async function renderFrame(input: ExportInput, c: HTMLCanvasElement, t: number, background: string | null, scratch = createScratch(), reader?: FrameReader, atRest = false) {
  const { source, edit, mask } = input;
  const img = await (reader ? reader.at(edit.trim.start + t) : source.seekFrame(edit.trim.start + t));
  const ctx = c.getContext('2d')!;
  drawComposition(ctx, c.width, img, source.width, source.height, edit, { background, mask, scratch, time: atRest ? undefined : t });
}

/**
 * The edit an opaque video is drawn with. A transparent project (no background of its own) gets the
 * fill chosen for video: the matte colour, the picture blurred behind itself, or the picture cropped
 * to cover the square. Erased areas then show the matte. The project itself is never changed.
 */
export function opaqueEdit(edit: EditState): EditState {
  if (edit.background.kind !== 'none') return edit;
  if (edit.matteMode === 'blur') return { ...edit, background: { ...edit.background, kind: 'blur' } };
  if (edit.matteMode === 'cover') return { ...edit, fit: 'fill' };
  return edit;
}

/**
 * Whether the composed sticker shows anything see-through (margins, erased areas, gaps around text)
 * at output time `at`. Rendered small; any pixel under full opacity counts.
 */
export async function hasTransparency(input: ExportInput, at = 0): Promise<boolean> {
  if (input.edit.background.kind !== 'none') return false;
  await prepareAssets(input.edit);
  const c = canvas(128);
  await renderFrame(input, c, Math.max(0, Math.min(at, selectionDuration(input.edit) - 0.001)), null, undefined, undefined, isStaticSticker(input));
  const d = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, 128, 128).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
  return false;
}

/** A still picture with no timed or animated layer: one frame represents the whole sticker. */
export function isStaticSticker(input: Pick<ExportInput, 'source' | 'edit'>): boolean {
  return input.source.kind === 'image' && !hasMotion(input.edit, selectionDuration(input.edit));
}
/** Frames come from a decoder only for moving sources; a still picture with animated layers reuses its one image. */
const needsReader = (input: Pick<ExportInput, 'source'>) => input.source.kind !== 'image';

async function withJob<T>(input: ExportInput, onProgress: OnProgress, signal: AbortSignal | undefined, fn: (job: Job) => Promise<T>): Promise<T> {
  try {
    return await withJobOnce(input, onProgress, signal, fn);
  } catch (e) {
    // The multi-thread core stalled: retry once on the single-thread core (now preferred).
    if (e instanceof AppError && e.detail === MT_STALL && !signal?.aborted) return withJobOnce(input, onProgress, signal, fn);
    throw e;
  }
}

async function withJobOnce<T>(input: ExportInput, onProgress: OnProgress, signal: AbortSignal | undefined, fn: (job: Job) => Promise<T>): Promise<T> {
  onProgress('load', 0);
  const onAbort = () => terminateFFmpeg();
  signal?.addEventListener('abort', onAbort);
  let job: Job | null = null;
  try {
    job = await startJob(input.lowMemory);
    checkAbort(signal);
    return await fn(job);
  } catch (e) {
    if (signal?.aborted) throw new AppError('cancelled');
    if (e instanceof AppError && e.detail === MT_STALL) throw e;
    const err = toAppError(e, 'encoder-failed');
    // A crashed worker cannot be reused; the next attempt reloads a fresh one.
    if (err.code !== 'cancelled') terminateFFmpeg();
    throw err;
  } finally {
    signal?.removeEventListener('abort', onAbort);
    await job?.cleanup().catch(() => undefined);
  }
}

let mp4Running = false;

/**
 * Square H.264/AAC MP4 with fast start: the clip for WhatsApp's in-app sticker maker.
 * Fast path: WebCodecs (hardware encoder, no 30 MB download). Fallback and "max" preset: FFmpeg x264.
 */
export async function exportMp4(input0: ExportInput, onProgress: OnProgress, signal?: AbortSignal): Promise<Mp4Result> {
  const input = { ...input0, edit: opaqueEdit(input0.edit) };
  if (mp4Running) throw new AppError('encoder-failed', 'an export is already running');
  mp4Running = true;
  const t0 = performance.now();
  try {
    await prepareAssets(input.edit);
    const vs = videoSettings(input.lowMemory, input.preset);
    if (vs.webcodecs && (await webCodecsMp4Supported(vs))) {
      try {
        const r = await exportMp4WebCodecs(input, vs, onProgress, signal);
        return { ...r, engine: 'webcodecs', ms: Math.round(performance.now() - t0), size: vs.size, fps: vs.fps };
      } catch (e) {
        const ae = toAppError(e, 'encoder-failed');
        if (ae.code === 'cancelled' || signal?.aborted) throw new AppError('cancelled');
        // Hardware encoder refused or failed mid-way: the FFmpeg path still produces the file.
        console.warn('WebCodecs export failed, falling back to FFmpeg', ae);
      }
    }
    const r = await exportMp4Ffmpeg(input, vs, onProgress, signal);
    return { ...r, engine: currentCoreMode() === 'mt' ? 'ffmpeg-mt' : 'ffmpeg-st', ms: Math.round(performance.now() - t0), size: vs.size, fps: vs.fps };
  } finally {
    mp4Running = false;
  }
}

let wcSupport: Map<string, Promise<boolean>> | null = null;
export function webCodecsMp4Supported(vs: VideoSettings): Promise<boolean> {
  if (typeof VideoEncoder === 'undefined' || typeof AudioEncoder === 'undefined') return Promise.resolve(false);
  if (new URLSearchParams(location.search).get('encoder') === 'ffmpeg') return Promise.resolve(false);
  wcSupport ??= new Map();
  const key = `${vs.size}@${vs.bitrate}`;
  let p = wcSupport.get(key);
  if (!p) {
    p = (async () => {
      try {
        const mb = await import('mediabunny');
        const [v, a] = await Promise.all([
          mb.canEncodeVideo('avc', { width: vs.size, height: vs.size, bitrate: vs.bitrate }),
          mb.canEncodeAudio('aac', { numberOfChannels: 1, sampleRate: SAMPLE_RATE, bitrate: 128_000 }),
        ]);
        return v && a;
      } catch {
        return false;
      }
    })();
    wcSupport.set(key, p);
  }
  return p;
}

async function exportMp4WebCodecs(input: ExportInput, vs: VideoSettings, onProgress: OnProgress, signal?: AbortSignal): Promise<Pick<Mp4Result, 'file' | 'frames' | 'timings'>> {
  const tm = { load: 0, render: 0, encode: 0, finish: 0 };
  let mark = performance.now();
  const lap = (k: keyof typeof tm) => {
    const n = performance.now();
    tm[k] += n - mark;
    mark = n;
  };
  const mb = await import('mediabunny');
  onProgress('load', 0.5);
  const D = selectionDuration(input.edit);
  const isStill = isStaticSticker(input);
  const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new mb.BufferTarget() });
  const c = canvas(vs.size);
  // Frames are converted to limited-range I420 here: from a canvas some encoders emit full range (yuvj420p).
  const video = new mb.VideoSampleSource({ codec: 'avc', bitrate: vs.bitrate, keyFrameInterval: 2 });
  const cctx = c.getContext('2d', { willReadFrequently: true })!;
  const audio = new mb.AudioSampleSource({ codec: 'aac', bitrate: 128_000 });
  output.setMetadataTags({ creationTime: null }); // no timestamps or other metadata in the file
  output.addVideoTrack(video, { frameRate: vs.fps });
  output.addAudioTrack(audio);
  const onAbort = () => void output.cancel().catch(() => undefined);
  signal?.addEventListener('abort', onAbort);
  const times = frameTimes(D, vs.fps);
  const reader = !isStill && needsReader(input) ? await openFrameReader(input.source, times.map((t) => input.edit.trim.start + t)) : null;
  try {
    await output.start();
    lap('load');
    onProgress('audio', 0);
    const mix = mixFor(input, SAMPLE_RATE);
    const sample = new mb.AudioSample({ data: mix, format: 'f32', numberOfChannels: 1, sampleRate: SAMPLE_RATE, timestamp: 0 });
    await audio.add(sample);
    sample.close();
    audio.close();
    lap('encode');
    const scratch = createScratch();
    if (isStill) await renderFrame(input, c, 0, input.edit.matte, scratch, undefined, true);
    for (let i = 0; i < times.length; i++) {
      checkAbort(signal);
      if (!isStill) await renderFrame(input, c, times[i], input.edit.matte, scratch, reader ?? undefined);
      lap('render');
      const dur = Math.min(1 / vs.fps, D - times[i]);
      // A fresh buffer per frame: the encoder may still read the previous one asynchronously.
      const yuv = rgbaToI420(cctx.getImageData(0, 0, vs.size, vs.size).data, vs.size, vs.size);
      const frame = new mb.VideoSample(yuv, { format: 'I420', codedWidth: vs.size, codedHeight: vs.size, timestamp: times[i], duration: dur, colorSpace: BT601_LIMITED });
      try {
        await video.add(frame, i === 0 ? { keyFrame: true } : undefined);
      } finally {
        frame.close();
      }
      lap('encode');
      onProgress('frames', (i + 1) / times.length);
    }
    checkAbort(signal);
    onProgress('finish', 0.5);
    video.close();
    await output.finalize();
    const buf = (output.target as InstanceType<typeof mb.BufferTarget>).buffer;
    if (!buf) throw new AppError('encoder-failed', 'empty output');
    lap('finish');
    onProgress('finish', 1);
    const timings = { load: Math.round(tm.load), render: Math.round(tm.render), encode: Math.round(tm.encode), finish: Math.round(tm.finish) };
    return { file: new File([buf], `${input.baseName}.mp4`, { type: 'video/mp4' }), frames: isStill ? 'still' : (reader?.method ?? 'seek'), timings };
  } catch (e) {
    if (signal?.aborted) throw new AppError('cancelled');
    await output.cancel().catch(() => undefined);
    throw e;
  } finally {
    signal?.removeEventListener('abort', onAbort);
    reader?.dispose();
  }
}

async function exportMp4Ffmpeg(input: ExportInput, vs: VideoSettings, onProgress: OnProgress, signal?: AbortSignal): Promise<Pick<Mp4Result, 'file' | 'frames' | 'timings'>> {
  const { size, fps } = vs;
  const tm = { load: 0, render: 0, encode: 0, finish: 0 };
  let mark = performance.now();
  const lap = (k: keyof typeof tm) => {
    const n = performance.now();
    tm[k] += n - mark;
    mark = n;
  };
  const D = selectionDuration(input.edit);
  const isStill = isStaticSticker(input);
  let framesMethod: Mp4Result['frames'] = 'still';
  const file = await withJob(input, onProgress, signal, async (job) => {
    lap('load');
    onProgress('audio', 0);
    const wav = encodeWav(mixFor(input, SAMPLE_RATE), SAMPLE_RATE);
    await job.write('a.wav', wav);
    checkAbort(signal);

    const c = canvas(size);
    const scratch = createScratch();
    const times = isStill ? [0] : frameTimes(D, fps);
    const reader = !isStill && needsReader(input) ? await openFrameReader(input.source, times.map((t) => input.edit.trim.start + t)) : null;
    framesMethod = isStill ? 'still' : (reader?.method ?? 'seek');
    try {
      for (let i = 0; i < times.length; i++) {
        checkAbort(signal);
        await renderFrame(input, c, times[i], input.edit.matte, scratch, reader ?? undefined);
        const jpg = await toBlob(c, 'image/jpeg', 0.92);
        await job.write(`f${String(i).padStart(5, '0')}.jpg`, await bytesOf(jpg));
        onProgress('frames', (i + 1) / times.length);
      }
    } finally {
      reader?.dispose();
    }
    lap('render');
    checkAbort(signal);
    onProgress('encode', 0);
    const d = job.dir;
    const videoIn = isStill
      ? ['-loop', '1', '-framerate', String(fps), '-t', D.toFixed(3), '-i', `${d}/f00000.jpg`]
      : ['-framerate', String(fps), '-i', `${d}/f%05d.jpg`];
    await job.run(
      [
        ...videoIn,
        '-i', `${d}/a.wav`,
        '-map', '0:v:0', '-map', '1:a:0',
        '-c:v', 'libx264', '-preset', vs.x264, '-crf', String(vs.crf),
        ...(isStill ? ['-tune', 'stillimage'] : []),
        '-pix_fmt', 'yuv420p', '-r', String(fps),
        '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-ac', '1',
        '-t', D.toFixed(3),
        '-movflags', '+faststart',
        '-map_metadata', '-1', '-map_chapters', '-1',
        `${d}/out.mp4`,
      ],
      (s) => onProgress('encode', Math.min(1, s / D)),
    );
    lap('encode');
    onProgress('finish', 1);
    const out = await job.read('out.mp4');
    lap('finish');
    return new File([out as BlobPart], `${input.baseName}.mp4`, { type: 'video/mp4' });
  });
  const timings = { load: Math.round(tm.load), render: Math.round(tm.render), encode: Math.round(tm.encode), finish: Math.round(tm.finish) };
  return { file, frames: framesMethod, timings };
}

/**
 * Transparent 512×512 PNG. A still sticker is drawn at rest; a moving one at output time `at`
 * (the frame shown in the preview), so the picture is the one the user picked.
 */
export async function exportPng(input: ExportInput, at?: number, size = OUTPUT_SIZE, name = `${input.baseName}.png`): Promise<File> {
  await prepareAssets(input.edit);
  const c = canvas(size);
  const still = at === undefined || isStaticSticker(input);
  await renderFrame(input, c, still ? 0 : Math.max(0, Math.min(at, selectionDuration(input.edit) - 0.001)), null, undefined, undefined, still);
  const blob = await toBlob(c, 'image/png');
  return new File([blob], name, { type: 'image/png' });
}

/** Trimmed mono AAC in M4A without an edit list. */
export async function exportM4a(input: ExportInput, onProgress: OnProgress, signal?: AbortSignal): Promise<File> {
  return withJob(input, onProgress, signal, async (job) => {
    onProgress('audio', 0.5);
    await job.write('a.wav', encodeWav(mixFor(input), SAMPLE_RATE));
    onProgress('encode', 0);
    const d = job.dir;
    await job.run(
      ['-i', `${d}/a.wav`, '-ac', '1', '-c:a', 'aac', '-b:a', '96k', '-use_editlist', '0', '-movflags', '+faststart', '-map_metadata', '-1', `${d}/out.m4a`],
      (s) => onProgress('encode', Math.min(1, s / selectionDuration(input.edit))),
    );
    onProgress('finish', 1);
    const out = await job.read('out.m4a');
    return new File([out as BlobPart], `${input.baseName}.m4a`, { type: 'audio/mp4' });
  });
}

export type AudioFormat = 'm4a' | 'opus' | 'wav';

/** Sound only: M4A (AAC), Ogg Opus (sticker-pack format) or uncompressed WAV (no encoder needed). */
export async function exportAudio(input: ExportInput, format: AudioFormat, onProgress: OnProgress, signal?: AbortSignal): Promise<File> {
  if (format === 'm4a') return exportM4a(input, onProgress, signal);
  if (format === 'wav') {
    onProgress('audio', 0.5);
    const bytes = encodeWav(mixFor(input), SAMPLE_RATE);
    onProgress('finish', 1);
    return new File([bytes as BlobPart], `${input.baseName}.wav`, { type: 'audio/wav' });
  }
  return withJob(input, onProgress, signal, async (job) => {
    const opus = await encodeOpus(job, input, onProgress);
    onProgress('finish', 1);
    return new File([opus as BlobPart], `${input.baseName}.opus`, { type: 'audio/ogg' });
  });
}

export interface WebpInfo {
  bytes: number;
  limit: number;
  animated: boolean;
  frames: number;
  fps: number;
  quality: number;
  minFrameMs: number;
  totalMs: number;
  width: number;
  height: number;
}

export const WEBP_STATIC_LIMIT = 100 * 1024;
export const WEBP_ANIMATED_LIMIT = 500 * 1024;
export const SOUND_LIMIT = 256 * 1024;
export const TRAY_LIMIT = 50 * 1024;

/** 512×512 WebP; quality, then frame rate, are lowered until the official size limit is met. */
async function encodeWebp(job: Job, input: ExportInput, animated: boolean, onProgress: OnProgress, signal?: AbortSignal) {
  const D = selectionDuration(input.edit);
  const limit = animated ? WEBP_ANIMATED_LIMIT : WEBP_STATIC_LIMIT;
  const d = job.dir;
  const c = canvas(OUTPUT_SIZE);
  const scratch = createScratch();
  const fpsSteps = animated ? (input.lowMemory ? [10, 8] : [15, 12, 10, 8]) : [1];
  const qSteps = [75, 60, 45, 32, 22];
  let best: { bytes: Uint8Array; q: number; fps: number } | null = null;

  outer: for (const fps of fpsSteps) {
    const times = animated ? frameTimes(D, fps) : [0];
    const reader = animated && needsReader(input) ? await openFrameReader(input.source, times.map((t) => input.edit.trim.start + t)) : null;
    try {
      for (let i = 0; i < times.length; i++) {
        checkAbort(signal);
        await renderFrame(input, c, times[i], null, scratch, reader ?? undefined, !animated);
        await job.write(`p${String(i).padStart(5, '0')}.png`, await bytesOf(await toBlob(c, 'image/png')));
        onProgress('frames', (i + 1) / times.length);
      }
    } finally {
      reader?.dispose();
    }
    for (const q of qSteps) {
      checkAbort(signal);
      onProgress('encode', 0);
      await job.run(
        animated
          ? ['-framerate', String(fps), '-i', `${d}/p%05d.png`, '-c:v', 'libwebp_anim', '-pix_fmt', 'yuva420p', '-lossless', '0', '-q:v', String(q), '-compression_level', '6', '-loop', '0', '-an', '-map_metadata', '-1', '-y', `${d}/out.webp`]
          : ['-i', `${d}/p00000.png`, '-c:v', 'libwebp', '-pix_fmt', 'yuva420p', '-lossless', '0', '-q:v', String(q), '-compression_level', '6', '-frames:v', '1', '-map_metadata', '-1', '-y', `${d}/out.webp`],
        (s) => onProgress('encode', Math.min(1, s / D)),
      );
      const bytes = animated ? markAnimatedAlpha(await job.read('out.webp')) : await job.read('out.webp');
      best = { bytes, q, fps };
      if (bytes.length <= limit) break outer;
    }
    // Remove this frame-rate's frames before trying a lower one.
    for (let i = 0; i < times.length; i++) await job.ff.deleteFile(`${d}/p${String(i).padStart(5, '0')}.png`).catch(() => undefined);
  }
  if (!best) throw new AppError('encoder-failed');
  const w = inspectWebp(best.bytes);
  const info: WebpInfo = { bytes: best.bytes.length, limit, animated: w.animated, frames: w.frames, fps: best.fps, quality: best.q, minFrameMs: w.minFrameMs, totalMs: w.totalMs, width: w.width, height: w.height };
  return { bytes: best.bytes, info };
}

/** Mono Ogg Opus with normalised loudness and no timestamp gaps (sticker-sound rules). */
async function encodeOpus(job: Job, input: ExportInput, onProgress: OnProgress) {
  const d = job.dir;
  onProgress('audio', 0);
  await job.write('a.wav', encodeWav(mixFor(input), SAMPLE_RATE));
  let opus: Uint8Array | null = null;
  for (const br of ['32k', '24k', '16k']) {
    await job.run([
      '-i', `${d}/a.wav`, '-ac', '1',
      '-af', 'loudnorm,aresample=48000:async=1:first_pts=0',
      '-c:a', 'libopus', '-b:a', br, '-map_metadata', '-1', '-y', `${d}/out.opus`,
    ]);
    opus = await job.read('out.opus');
    if (opus.length <= SOUND_LIMIT) break;
  }
  return opus!;
}

/** WebP sticker alone: static (≤100 KB) or animated (≤500 KB). */
export async function exportWebp(input: ExportInput, animated: boolean, onProgress: OnProgress, signal?: AbortSignal): Promise<{ file: File; info: WebpInfo }> {
  await prepareAssets(input.edit);
  return withJob(input, onProgress, signal, async (job) => {
    const { bytes, info } = await encodeWebp(job, input, animated, onProgress, signal);
    onProgress('finish', 1);
    return { file: new File([bytes as BlobPart], `${input.baseName}.webp`, { type: 'image/webp' }), info };
  });
}

export interface TransparentResult {
  /** Real alpha: static WebP for a still sticker, animated WebP for a moving one. */
  visual: File;
  /** The selected sound as its own file (WebP cannot carry sound), or null when not wanted or silent. */
  sound: File | null;
  info: WebpInfo;
}

/**
 * Transparent sticker: the composition with its genuine alpha (nothing filled, no checkerboard) as
 * WebP, plus the trimmed mix as a separate M4A when asked for.
 */
export async function exportTransparent(input: ExportInput, withSound: boolean, onProgress: OnProgress, signal?: AbortSignal): Promise<TransparentResult> {
  const animated = !isStaticSticker(input);
  const { file, info } = await exportWebp(input, animated, onProgress, signal);
  const visual = new File([file], `${input.baseName}-sticker.webp`, { type: 'image/webp' });
  let sound: File | null = null;
  if (withSound) {
    const m4a = await exportM4a(input, onProgress, signal);
    sound = new File([m4a], `${input.baseName}-sound.m4a`, { type: 'audio/mp4' });
  }
  return { visual, sound, info };
}

export interface AdvancedResult {
  webp: File;
  opus: File;
  tray: File;
  report: {
    webpBytes: number;
    webpLimit: number;
    animated: boolean;
    frames: number;
    fps: number;
    quality: number;
    minFrameMs: number;
    totalMs: number;
    opusBytes: number;
    opusSeconds: number;
    opusChannels: number;
    trayBytes: number;
    withinLimits: boolean;
  };
}

/**
 * Native sticker-pack assets (for a sticker app built with WhatsApp's official sample apps):
 * 512×512 WebP (static or animated), mono Ogg Opus sound and a 96×96 PNG tray icon.
 */
export async function exportAdvanced(input: ExportInput, onProgress: OnProgress, signal?: AbortSignal): Promise<AdvancedResult> {
  await prepareAssets(input.edit);
  const animated = !isStaticSticker(input);
  const tray = await exportPng(input, undefined, 96, `${input.baseName}-tray.png`);
  return withJob(input, onProgress, signal, async (job) => {
    const { bytes, info: w } = await encodeWebp(job, input, animated, onProgress, signal);
    const opus = await encodeOpus(job, input, onProgress);
    onProgress('finish', 1);
    const o = inspectOggOpus(opus);
    return {
      webp: new File([bytes as BlobPart], `${input.baseName}.webp`, { type: 'image/webp' }),
      opus: new File([opus as BlobPart], `${input.baseName}.opus`, { type: 'audio/ogg' }),
      tray,
      report: {
        webpBytes: w.bytes,
        webpLimit: w.limit,
        animated: w.animated,
        frames: w.frames,
        fps: w.fps,
        quality: w.quality,
        minFrameMs: w.minFrameMs,
        totalMs: w.totalMs,
        opusBytes: opus.length,
        opusSeconds: o.durationS,
        opusChannels: o.channels,
        trayBytes: tray.size,
        withinLimits:
          w.width === 512 && w.height === 512 && w.bytes <= w.limit && (!w.animated || (w.minFrameMs >= 8 && w.totalMs <= 10000)) && opus.length <= SOUND_LIMIT && o.durationS <= 10.05 && o.continuous && tray.size <= TRAY_LIMIT,
      },
    };
  });
}

/** Local transcode for videos the browser cannot decode (e.g. HEVC on Windows Chrome). */
export async function transcodeToH264(file: Blob, lowMemory: boolean, onProgress: (r: number) => void, signal?: AbortSignal): Promise<File> {
  const dummy = { lowMemory } as ExportInput;
  return withJob(dummy, () => undefined, signal, async (job) => {
    const d = job.dir;
    // Mounted read-only from the Blob: the source is not copied into wasm memory.
    const mnt = `${d}m`;
    await job.ff.createDir(mnt);
    await job.ff.mount('WORKERFS' as never, { blobs: [{ name: 'in', data: file }] }, mnt);
    const max = lowMemory ? 480 : 720;
    try {
    await job.run(
      ['-i', `${mnt}/in`, '-t', '60', '-vf', `scale='min(${max},iw)':-2`, '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '22', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-map_metadata', '-1', '-movflags', '+faststart', `${d}/out.mp4`],
      (s) => onProgress(Math.min(1, s / 60)),
    );
    } finally {
      await job.ff.unmount(mnt).catch(() => undefined);
      await job.ff.deleteDir(mnt).catch(() => undefined);
    }
    const out = await job.read('out.mp4');
    return new File([out as BlobPart], 'converted.mp4', { type: 'video/mp4' });
  });
}

