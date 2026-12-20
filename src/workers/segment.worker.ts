/// <reference lib="webworker" />
// Salient-object segmentation (U²-Net small) with ONNX Runtime Web, WASM backend.
// Runs entirely in this worker; nothing leaves the device.
import * as ort from 'onnxruntime-web/wasm';

export const SEG_SIZE = 320;

type Req = { type: 'run'; id: number; rgba: Uint8ClampedArray; ortBase: string; modelUrl: string; threads: number };
type Res = { type: 'done'; id: number; mask: Float32Array; ms: number; loadMs: number } | { type: 'error'; id: number; message: string };

let session: ort.InferenceSession | null = null;
let loading: Promise<ort.InferenceSession> | null = null;

async function getSession(ortBase: string, modelUrl: string, threads: number) {
  if (session) return session;
  loading ??= (async () => {
    ort.env.wasm.wasmPaths = ortBase;
    ort.env.wasm.numThreads = threads;
    const buf = await (await fetch(modelUrl)).arrayBuffer();
    session = await ort.InferenceSession.create(buf, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    return session;
  })();
  try {
    return await loading;
  } catch (e) {
    loading = null;
    throw e;
  }
}

self.onmessage = async (ev: MessageEvent<Req>) => {
  const m = ev.data;
  if (m.type !== 'run') return;
  try {
    const t0 = performance.now();
    const s = await getSession(m.ortBase, m.modelUrl, m.threads);
    const loadMs = performance.now() - t0;
    const n = SEG_SIZE * SEG_SIZE;
    // Same preprocessing as the reference implementation: scale by the max value, ImageNet mean/std.
    let max = 1;
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      max = Math.max(max, m.rgba[o], m.rgba[o + 1], m.rgba[o + 2]);
    }
    const mean = [0.485, 0.456, 0.406];
    const std = [0.229, 0.224, 0.225];
    const input = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < 3; c++) input[c * n + i] = (m.rgba[i * 4 + c] / max - mean[c]) / std[c];
    }
    const t1 = performance.now();
    const out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, SEG_SIZE, SEG_SIZE]) });
    const pred = out[s.outputNames[0]].data as Float32Array;
    let lo = Infinity,
      hi = -Infinity;
    for (let i = 0; i < n; i++) {
      lo = Math.min(lo, pred[i]);
      hi = Math.max(hi, pred[i]);
    }
    const mask = new Float32Array(n);
    const span = hi - lo || 1;
    for (let i = 0; i < n; i++) mask[i] = (pred[i] - lo) / span;
    const res: Res = { type: 'done', id: m.id, mask, ms: performance.now() - t1, loadMs };
    (self as unknown as Worker).postMessage(res, [mask.buffer]);
  } catch (e) {
    const res: Res = { type: 'error', id: m.id, message: e instanceof Error ? e.message : String(e) };
    (self as unknown as Worker).postMessage(res);
  }
};
