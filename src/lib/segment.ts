import { AppError } from './errors';

// Automatic background removal for still pictures: U²-Net small in a Web Worker (local only).
// Video: investigated and not offered — see PROGRESS.md (per-frame runs are slow on phones and
// the mask flickers between frames without temporal smoothing).

const SEG = 320;
let worker: Worker | null = null;
let seq = 0;

export interface SegmentResult {
  /** Keep-mask in source pixels: white with alpha = foreground. */
  mask: HTMLCanvasElement;
  inferMs: number;
  loadMs: number;
}

// The model and its runtime take tens of MB in the worker: keep them for repeated use, then let
// them go after a quiet minute (the next run loads them again from the browser cache).
const IDLE_MS = 60_000;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleRelease() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(disposeSegmenter, IDLE_MS);
}

function getWorker() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = null;
  worker ??= new Worker(new URL('../workers/segment.worker.ts', import.meta.url), { type: 'module' });
  return worker;
}

export function disposeSegmenter() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = null;
  worker?.terminate();
  worker = null;
}

/** Soft threshold that keeps edges smooth but removes faint background haze. */
export function maskAlpha(v: number) {
  const a = (v - 0.12) / 0.76;
  return a <= 0 ? 0 : a >= 1 ? 255 : Math.round(a * 255);
}

export async function segmentForeground(src: CanvasImageSource, w: number, h: number, signal?: AbortSignal, timeoutMs = 120_000): Promise<SegmentResult> {
  const small = document.createElement('canvas');
  small.width = small.height = SEG;
  const sc = small.getContext('2d', { willReadFrequently: true })!;
  sc.drawImage(src, 0, 0, SEG, SEG);
  const rgba = sc.getImageData(0, 0, SEG, SEG).data;
  const w0 = getWorker();
  const id = ++seq;
  const threads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;
  const res = await new Promise<{ mask: Float32Array; ms: number; loadMs: number }>((resolve, reject) => {

    const timer = setTimeout(() => {
      cleanup();
      // A stuck model run cannot be interrupted; drop the worker so the next try starts clean.
      disposeSegmenter();
      reject(new AppError('segment-failed', 'timeout'));
    }, timeoutMs);
    const onAbort = () => {
      cleanup();
      disposeSegmenter();
      reject(new DOMException('aborted', 'AbortError'));
    };
    const onMsg = (e: MessageEvent) => {
      if (e.data?.id !== id) return;
      cleanup();
      if (e.data.type === 'done') resolve(e.data);
      else reject(new AppError('segment-failed', e.data.message));
    };
    const onErr = (e: ErrorEvent) => {
      cleanup();
      disposeSegmenter();
      reject(new AppError('segment-failed', e.message || 'worker error'));
    };
    function cleanup() {
      clearTimeout(timer);
      w0.removeEventListener('message', onMsg);
      w0.removeEventListener('error', onErr);
      signal?.removeEventListener('abort', onAbort);
    }
    w0.addEventListener('message', onMsg);
    w0.addEventListener('error', onErr);
    signal?.addEventListener('abort', onAbort);
    w0.postMessage({ type: 'run', id, rgba, ortBase: new URL(import.meta.env.BASE_URL + 'ort/', location.origin).href, modelUrl: new URL(import.meta.env.BASE_URL + 'models/u2netp.onnx', location.origin).href, threads });
  });

  scheduleRelease();
  const m = sc.createImageData(SEG, SEG);
  for (let i = 0; i < SEG * SEG; i++) {
    m.data[i * 4] = m.data[i * 4 + 1] = m.data[i * 4 + 2] = 255;
    m.data[i * 4 + 3] = maskAlpha(res.mask[i]);
  }
  sc.putImageData(m, 0, 0);
  const mask = document.createElement('canvas');
  mask.width = w;
  mask.height = h;
  const mc = mask.getContext('2d')!;
  mc.imageSmoothingEnabled = true;
  mc.imageSmoothingQuality = 'high';
  mc.drawImage(small, 0, 0, w, h);
  return { mask, inferMs: Math.round(res.ms), loadMs: Math.round(res.loadMs) };
}
