import { parseGIF, decompressFrames } from 'gifuct-js';
import type { SourceKind } from './types';
import { AppError } from './errors';

export interface LoadedSource {
  kind: SourceKind;
  name: string;
  /** Original bytes, kept only in memory unless the user saves the project. */
  file: Blob;
  width: number;
  height: number;
  /** Seconds; 0 for still images. For frame sources this is one loop. */
  duration: number;
  hasAlpha: boolean;
  isExample?: boolean;
  /** Current frame for live preview (video: whatever the element shows). */
  frameSync(t: number): CanvasImageSource | null;
  /** Exact frame at source time t (seeks video). Used by export and scrubbing. */
  seekFrame(t: number): Promise<CanvasImageSource | null>;
  video?: HTMLVideoElement;
  dispose(): void;
}

const MAX_IMAGE_SIDE = 1280;
const MAX_VIDEO_SIDE = 1024;

export interface DecodeLimits {
  frameSide: number;
  maxFrames: number;
}
export const limitsFor = (lowMemory: boolean): DecodeLimits =>
  lowMemory ? { frameSide: 256, maxFrames: 120 } : { frameSide: 400, maxFrames: 300 };

function fitSize(w: number, h: number, max: number) {
  const s = Math.min(1, max / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * s)), height: Math.max(1, Math.round(h * s)) };
}

function canvasOf(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function detectAlpha(src: CanvasImageSource, w: number, h: number): boolean {
  const c = canvasOf(64, 64);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return false;
  ctx.drawImage(src, 0, 0, w, h, 0, 0, 64, 64);
  const d = ctx.getImageData(0, 0, 64, 64).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
  return false;
}

export function classify(file: File | Blob, name: string): 'image' | 'gif' | 'video' | 'audio' | 'heic' | 'unknown' {
  const t = (file.type || '').toLowerCase();
  const n = name.toLowerCase();
  if (t === 'image/gif' || n.endsWith('.gif')) return 'gif';
  if (t.includes('heic') || t.includes('heif') || /\.(heic|heif)$/.test(n)) return 'heic';
  if (t.startsWith('image/') || /\.(png|jpe?g|webp|avif|bmp)$/.test(n)) return 'image';
  if (t.startsWith('video/') || /\.(mp4|mov|m4v|webm|mkv|3gp)$/.test(n)) return 'video';
  if (t.startsWith('audio/') || /\.(mp3|wav|m4a|aac|ogg|oga|opus|flac)$/.test(n)) return 'audio';
  return 'unknown';
}

export async function loadVisual(file: File | Blob, name: string, limits: DecodeLimits): Promise<LoadedSource> {
  const kind = classify(file, name);
  if (kind === 'gif') return loadGif(file, name, limits);
  if (kind === 'image' || kind === 'heic') {
    const anim = await tryAnimatedImage(file, name, limits);
    if (anim) return anim;
    return loadImage(file, name, kind === 'heic');
  }
  if (kind === 'video') return loadVideo(file, name);
  if (kind === 'audio') throw new AppError('audio-as-visual');
  throw new AppError('unsupported-type');
}

async function loadImage(file: Blob, name: string, heic: boolean): Promise<LoadedSource> {
  let bmp: ImageBitmap;
  try {
    // Honour EXIF orientation from phone cameras.
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    bmp = await imageViaElement(file).catch(() => {
      throw new AppError(heic ? 'heic' : 'image-decode');
    });
  }
  const { width, height } = fitSize(bmp.width, bmp.height, MAX_IMAGE_SIDE);
  let src: CanvasImageSource = bmp;
  if (width !== bmp.width) {
    const c = canvasOf(width, height);
    c.getContext('2d')!.drawImage(bmp, 0, 0, width, height);
    bmp.close();
    src = c;
  }
  const hasAlpha = detectAlpha(src, width, height);
  return {
    kind: 'image',
    name,
    file,
    width,
    height,
    duration: 0,
    hasAlpha,
    frameSync: () => src,
    seekFrame: async () => src,
    dispose: () => {
      if ('close' in src && typeof src.close === 'function') src.close();
    },
  };
}

async function imageViaElement(file: Blob): Promise<ImageBitmap> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return await createImageBitmap(img);
  } finally {
    URL.revokeObjectURL(url);
  }
}

interface Frame {
  img: CanvasImageSource;
  start: number;
  dur: number;
}

function framesSource(kind: SourceKind, name: string, file: Blob, frames: Frame[], width: number, height: number, hasAlpha: boolean): LoadedSource {
  const total = frames.reduce((a, f) => a + f.dur, 0) || 0.1;
  const at = (t: number) => {
    const tt = ((t % total) + total) % total;
    let lo = 0;
    let hi = frames.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (frames[mid].start <= tt + 1e-6) lo = mid;
      else hi = mid - 1;
    }
    return frames[lo]?.img ?? null;
  };
  return {
    kind,
    name,
    file,
    width,
    height,
    duration: total,
    hasAlpha,
    frameSync: at,
    seekFrame: async (t) => at(t),
    dispose: () => frames.forEach((f) => 'close' in f.img && typeof f.img.close === 'function' && f.img.close()),
  };
}

async function loadGif(file: Blob, name: string, limits: DecodeLimits): Promise<LoadedSource> {
  let parsed;
  try {
    parsed = parseGIF(await file.arrayBuffer());
  } catch {
    throw new AppError('image-decode');
  }
  const raw = decompressFrames(parsed, true);
  if (!raw.length) throw new AppError('image-decode');
  const W = parsed.lsd.width;
  const H = parsed.lsd.height;
  const full = canvasOf(W, H);
  const fctx = full.getContext('2d', { willReadFrequently: true })!;
  const patch = canvasOf(1, 1);
  const pctx = patch.getContext('2d')!;
  const { width, height } = fitSize(W, H, limits.frameSide);
  const frames: Frame[] = [];
  let t = 0;
  let hasAlpha = false;
  for (let i = 0; i < raw.length && frames.length < limits.maxFrames && t < 10.5; i++) {
    const f = raw[i];
    const before = f.disposalType === 3 ? fctx.getImageData(0, 0, W, H) : null;
    patch.width = f.dims.width;
    patch.height = f.dims.height;
    const id = new ImageData(new Uint8ClampedArray(f.patch), f.dims.width, f.dims.height);
    pctx.putImageData(id, 0, 0);
    fctx.drawImage(patch, f.dims.left, f.dims.top);
    const out = canvasOf(width, height);
    out.getContext('2d')!.drawImage(full, 0, 0, width, height);
    if (i === 0) hasAlpha = detectAlpha(out, width, height);
    // Browsers treat tiny GIF delays as 100 ms; match them so preview equals playback elsewhere.
    const delay = !f.delay || f.delay < 20 ? 100 : f.delay;
    const img = typeof createImageBitmap === 'function' ? await createImageBitmap(out) : out;
    frames.push({ img, start: t, dur: delay / 1000 });
    t += delay / 1000;
    if (f.disposalType === 2) fctx.clearRect(f.dims.left, f.dims.top, f.dims.width, f.dims.height);
    else if (before) fctx.putImageData(before, 0, 0);
  }
  return framesSource('frames', name, file, frames, width, height, hasAlpha);
}

/** Animated WebP/APNG through WebCodecs ImageDecoder when the browser has it. */
async function tryAnimatedImage(file: Blob, name: string, limits: DecodeLimits): Promise<LoadedSource | null> {
  const type = file.type || (name.toLowerCase().endsWith('.webp') ? 'image/webp' : name.toLowerCase().endsWith('.png') ? 'image/png' : '');
  if (!/image\/(webp|png|apng)/.test(type)) return null;
  const ID = (globalThis as unknown as { ImageDecoder?: typeof ImageDecoder }).ImageDecoder;
  if (!ID) return null;
  try {
    if (!(await ID.isTypeSupported(type))) return null;
    const dec = new ID({ data: await file.arrayBuffer(), type });
    await dec.tracks.ready;
    const track = dec.tracks.selectedTrack;
    if (!track || !track.animated || track.frameCount < 2) {
      dec.close();
      return null;
    }
    const frames: Frame[] = [];
    let t = 0;
    let width = 0, height = 0, hasAlpha = false;
    for (let i = 0; i < Math.min(track.frameCount, limits.maxFrames) && t < 10.5; i++) {
      const { image } = await dec.decode({ frameIndex: i });
      if (!width) ({ width, height } = fitSize(image.displayWidth, image.displayHeight, limits.frameSide));
      const c = canvasOf(width, height);
      c.getContext('2d')!.drawImage(image, 0, 0, width, height);
      if (i === 0) hasAlpha = detectAlpha(c, width, height);
      const dur = Math.max(0.02, (image.duration ?? 100000) / 1e6);
      image.close();
      frames.push({ img: await createImageBitmap(c), start: t, dur });
      t += dur;
    }
    dec.close();
    return framesSource('frames', name, file, frames, width, height, hasAlpha);
  } catch {
    return null;
  }
}

function once<T extends keyof HTMLMediaElementEventMap>(el: HTMLMediaElement, ok: T, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = () => {
      clearTimeout(timer);
      el.removeEventListener(ok, onOk);
      el.removeEventListener('error', onErr);
    };
    const onOk = () => {
      done();
      resolve();
    };
    const onErr = () => {
      done();
      reject(new AppError('video-codec'));
    };
    const timer = setTimeout(() => {
      done();
      reject(new AppError('video-codec'));
    }, timeoutMs);
    el.addEventListener(ok, onOk);
    el.addEventListener('error', onErr);
  });
}

/**
 * Seek exactly to `t`. By default also waits (up to 120 ms) until the decoded frame has been
 * presented, so the next draw shows it; `waitFrame: false` returns at `seeked` (interactive
 * scrubbing draws then, and again when the frame callback arrives).
 */
export async function seekVideo(v: HTMLVideoElement, t: number, opts: { waitFrame?: boolean } = {}): Promise<void> {
  const target = Math.max(0, Math.min(t, (v.duration || 0) - 0.001));
  if (Math.abs(v.currentTime - target) < 0.0005 && v.readyState >= 2) return;
  const seeked = once(v, 'seeked', 8000);
  v.currentTime = target;
  await seeked;
  // Make sure the decoded frame for this time has been presented before drawing.
  if (opts.waitFrame !== false && 'requestVideoFrameCallback' in v) {
    await new Promise<void>((r) => {
      const timer = setTimeout(r, 120);
      v.requestVideoFrameCallback(() => {
        clearTimeout(timer);
        r();
      });
    });
  }
}

async function loadVideo(file: Blob, name: string): Promise<LoadedSource> {
  const url = URL.createObjectURL(file);
  const v = document.createElement('video');
  v.muted = true;
  v.playsInline = true;
  v.setAttribute('playsinline', '');
  v.preload = 'auto';
  v.crossOrigin = 'anonymous';
  v.src = url;
  try {
    await once(v, 'loadedmetadata', 15000);
    if (!Number.isFinite(v.duration)) {
      // MediaRecorder WebM files report Infinity until the end is visited.
      const s = once(v, 'durationchange', 5000).catch(() => undefined);
      v.currentTime = 1e9;
      await s;
      v.currentTime = 0;
    }
    if (!v.videoWidth || !v.videoHeight) throw new AppError('video-codec');
    if (v.readyState < 2) {
      // iOS loads frame data only after playback starts; muted inline playback is allowed.
      await v.play().catch(() => undefined);
      v.pause();
      if (v.readyState < 2) await once(v, 'loadeddata', 8000);
    }
    await seekVideo(v, Math.min(0.05, v.duration / 2));
    const probe = canvasOf(8, 8).getContext('2d', { willReadFrequently: true })!;
    probe.drawImage(v, 0, 0, 8, 8);
  } catch (e) {
    URL.revokeObjectURL(url);
    v.removeAttribute('src');
    v.load();
    throw e instanceof AppError ? e : new AppError('video-codec');
  }
  const { width, height } = fitSize(v.videoWidth, v.videoHeight, MAX_VIDEO_SIDE);
  return {
    kind: 'video',
    name,
    file,
    width,
    height,
    duration: v.duration,
    hasAlpha: false,
    video: v,
    frameSync: () => v,
    seekFrame: async (t) => {
      await seekVideo(v, t);
      return v;
    },
    dispose: () => {
      v.pause();
      v.removeAttribute('src');
      v.load();
      URL.revokeObjectURL(url);
    },
  };
}

