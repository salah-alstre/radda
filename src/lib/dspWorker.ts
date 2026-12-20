import { cacheProcessed, type ProcessJob } from './audioMix';

// Client of the DSP worker. Results go into the mixer's cache, so the next mix (preview or
// export) uses them without computing again. When workers are unavailable, nothing is done
// here and the mixer computes on the main thread as before.

let worker: Worker | null = null;
let seq = 0;
const waiting = new Map<number, { resolve: () => void; key: string }>();

function getWorker(): Worker | null {
  if (worker) return worker;
  if (typeof Worker === 'undefined') return null;
  try {
    worker = new Worker(new URL('../workers/dsp.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }
  worker.onmessage = (ev: MessageEvent<{ id: number; data?: Float32Array; period?: number; error?: string }>) => {
    const w = waiting.get(ev.data.id);
    if (!w) return;
    waiting.delete(ev.data.id);
    if (ev.data.data) cacheProcessed(w.key, { data: ev.data.data, period: ev.data.period! });
    w.resolve();
  };
  worker.onerror = () => {
    // A broken worker: release everyone; the mixer falls back to computing in place.
    waiting.forEach((w) => w.resolve());
    waiting.clear();
    worker?.terminate();
    worker = null;
  };
  return worker;
}

/** Process the jobs in the worker; resolves when all are cached (or could not be). */
export function processInWorker(jobs: ProcessJob[]): Promise<boolean> {
  const w = getWorker();
  if (!w || !jobs.length) return Promise.resolve(false);
  return Promise.all(
    jobs.map(
      (j) =>
        new Promise<void>((resolve) => {
          const id = ++seq;
          waiting.set(id, { resolve, key: j.key });
          w.postMessage({ id, slice: j.slice, pcmRate: j.pcmRate, settings: j.settings, sampleRate: j.sampleRate }, [j.slice.buffer]);
        }),
    ),
  ).then(() => true);
}

export function disposeDspWorker() {
  worker?.terminate();
  worker = null;
  waiting.forEach((w) => w.resolve());
  waiting.clear();
}
