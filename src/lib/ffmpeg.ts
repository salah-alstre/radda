import { FFmpeg } from '@ffmpeg/ffmpeg';
import { AppError, toAppError } from './errors';

// Self-hosted FFmpeg.wasm, loaded lazily on the first export. Media never leaves the device:
// the core files come from this site's own /ffmpeg folder and nothing is fetched elsewhere.

export type CoreMode = 'mt' | 'st';

let ff: FFmpeg | null = null;
let ffMode: CoreMode | null = null;
let loading: Promise<FFmpeg> | null = null;
let logSink: ((line: string) => void) | null = null;
const recentLogs: string[] = [];

// Bump with the @ffmpeg/core version so stale cores are dropped.
const CORE_CACHE = 'radda-ffmpeg-core-0.12.10';
const blobUrls = new Map<string, string>();

/**
 * Same-origin core files, kept in Cache Storage so the ~30 MB core is downloaded once per device,
 * whatever the host's HTTP cache headers are. Falls back to the plain URL if Cache Storage is unavailable.
 */
async function cachedUrl(url: string, type: string): Promise<string> {
  const known = blobUrls.get(url);
  if (known) return known;
  try {
    if (typeof caches === 'undefined') return url;
    const cache = await caches.open(CORE_CACHE);
    let res = await cache.match(url);
    if (!res) {
      res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await cache.put(url, res.clone()).catch(() => undefined);
    }
    const blobUrl = URL.createObjectURL(new Blob([await res.blob()], { type }));
    blobUrls.set(url, blobUrl);
    return blobUrl;
  } catch {
    return url;
  }
}

/** Remove cores cached by older versions. */
async function pruneCoreCaches() {
  try {
    for (const k of await caches.keys()) if (k.startsWith('radda-ffmpeg-core-') && k !== CORE_CACHE) await caches.delete(k);
  } catch {
    /* ignore */
  }
}

const coreUrls = async (mode: CoreMode) => {
  const base = new URL(`${import.meta.env.BASE_URL}ffmpeg/${mode}/`, location.origin).href;
  const [coreURL, wasmURL, workerURL] = await Promise.all([
    cachedUrl(base + 'ffmpeg-core.js', 'text/javascript'),
    cachedUrl(base + 'ffmpeg-core.wasm', 'application/wasm'),
    mode === 'mt' ? cachedUrl(base + 'ffmpeg-core.worker.js', 'text/javascript') : Promise.resolve(undefined),
  ]);
  return { coreURL, wasmURL, ...(workerURL ? { workerURL } : {}) };
};

export type EncoderStatus = 'idle' | 'loading' | 'ready' | 'error';
let status: EncoderStatus = 'idle';
const statusListeners = new Set<(s: EncoderStatus) => void>();
const setStatus = (s: EncoderStatus) => {
  status = s;
  statusListeners.forEach((l) => l(s));
};
export const encoderStatus = () => status;
export function onEncoderStatus(l: (s: EncoderStatus) => void) {
  statusListeners.add(l);
  return () => {
    statusListeners.delete(l);
  };
}
/** Time the last load took (ms), for diagnostics. */
export let lastLoadMs = 0;

export function preferredMode(lowMemory: boolean): CoreMode {
  const forced = new URLSearchParams(location.search).get('core');
  if (forced === 'st' || forced === 'mt') return forced === 'mt' && !globalThis.crossOriginIsolated ? 'st' : forced;
  // Multi-thread needs SharedArrayBuffer (cross-origin isolation) and costs more memory.
  let stalled = false;
  try {
    stalled = localStorage.getItem('radda.mtStalled') === '1';
  } catch {
    /* ignore */
  }
  return globalThis.crossOriginIsolated && !lowMemory && !stalled && (navigator.hardwareConcurrency ?? 1) >= 4 ? 'mt' : 'st';
}

async function loadMode(mode: CoreMode): Promise<FFmpeg> {
  const inst = new FFmpeg();
  inst.on('log', ({ message }) => {
    recentLogs.push(message);
    if (recentLogs.length > 200) recentLogs.shift();
    logSink?.(message);
  });
  let timer = 0;
  const timeout = new Promise<never>((_, rej) => {
    timer = window.setTimeout(() => rej(new Error('load-timeout')), 90000);
  });
  try {
    await Promise.race([coreUrls(mode).then((u) => inst.load(u)), timeout]);
  } catch (e) {
    inst.terminate();
    throw e;
  } finally {
    clearTimeout(timer);
  }
  return inst;
}

export async function getFFmpeg(lowMemory: boolean): Promise<FFmpeg> {
  if (ff) return ff;
  if (loading) return loading;
  setStatus('loading');
  const t0 = performance.now();
  void pruneCoreCaches();
  loading = (async () => {
    const mode = preferredMode(lowMemory);
    try {
      ff = await loadMode(mode);
      ffMode = mode;
    } catch (e) {
      try {
        // Multi-thread failed: single-thread works without cross-origin isolation. A single-thread
        // failure (e.g. a dropped connection) gets one more attempt.
        ff = await loadMode('st');
        ffMode = 'st';
      } catch (e2) {
        throw new AppError('encoder-load', String((e2 as Error)?.message ?? (e as Error)?.message ?? e2));
      }
    }
    lastLoadMs = Math.round(performance.now() - t0);
    setStatus('ready');
    return ff!;
  })()
    .catch((e) => {
      setStatus('error');
      throw e;
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

export const currentCoreMode = () => ffMode;
export const lastLogs = () => recentLogs.slice(-30).join('\n');

/**
 * Warm the encoder up in the background (idle time, not on data saver) so the first export does
 * not wait for it. Safe to call repeatedly; the instance is shared and reused across exports.
 */
export function preloadFFmpeg(lowMemory: boolean) {
  if (ff || loading) return;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (conn?.saveData || new URLSearchParams(location.search).get('preload') === '0') return;
  const go = () => void getFFmpeg(lowMemory).catch(() => undefined);
  const ric = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  if (ric) ric(go, { timeout: 3000 });
  else setTimeout(go, 1000);
}

/** Stop any running job right away. The next job reloads the encoder. */
export function terminateFFmpeg() {
  if (ff) {
    try {
      ff.terminate();
    } catch {
      /* already gone */
    }
  }
  ff = null;
  ffMode = null;
  loading = null;
  setStatus('idle');
}

/** Parse "time=00:00:01.23" from FFmpeg logs into seconds. */
export function parseLogTime(line: string): number | null {
  const m = /time=\s*(-?)(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(line);
  if (!m || m[1] === '-') return null;
  return +m[2] * 3600 + +m[3] * 60 + +m[4];
}

export interface Job {
  ff: FFmpeg;
  dir: string;
  write(name: string, data: Uint8Array): Promise<void>;
  run(args: string[], onTime?: (s: number) => void): Promise<void>;
  /** Run a command that is expected to exit non-zero (e.g. `-i file` alone) and return its log. */
  probe(args: string[]): Promise<string>;
  read(name: string): Promise<Uint8Array>;
  cleanup(): Promise<void>;
}

export const MT_STALL = 'mt-stall';
const MT_STALL_MS = 15000;
const ST_STALL_MS = 90000;
let jobSeq = 0;
/** A job works in its own folder in the in-memory FS and always cleans it up. */
// Low-memory mode: the encoder (its WASM heap is large) is released after two quiet minutes
// instead of staying loaded for the next export.
const LOWMEM_IDLE_MS = 120_000;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let activeJobs = 0;

export async function startJob(lowMemory: boolean): Promise<Job> {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = null;
  const inst = await getFFmpeg(lowMemory);
  activeJobs++;
  const dir = `/job${++jobSeq}`;
  await inst.createDir(dir);
  const written = new Set<string>();
  return {
    ff: inst,
    dir,
    async write(name, data) {
      await inst.writeFile(`${dir}/${name}`, data);
      written.add(name);
    },
    async run(args, onTime) {
      let lastActivity = performance.now();
      logSink = (line) => {
        lastActivity = performance.now();
        const s = parseLogTime(line);
        if (s !== null) onTime?.(s);
      };
      const mt = ffMode === 'mt';
      // Bound encoder threads so they fit the multi-thread core's worker pool.
      const finalArgs = mt ? [...args.slice(0, -1), '-threads', '4', args[args.length - 1]] : args;
      let stalled = false;
      let hung = false;
      // Watchdog: a multi-thread run that goes silent is stopped so the caller can retry single-thread;
      // a single-thread run silent for much longer is stopped so the user gets an error and a retry,
      // never an endless spinner.
      const watchdog = setInterval(() => {
        const quiet = performance.now() - lastActivity;
        if (mt && quiet > MT_STALL_MS) {
          stalled = true;
          try {
            localStorage.setItem('radda.mtStalled', '1');
          } catch {
            /* ignore */
          }
          terminateFFmpeg();
        } else if (!mt && quiet > ST_STALL_MS) {
          hung = true;
          terminateFFmpeg();
        }
      }, 1000);
      try {
        const code = await inst.exec(finalArgs);
        if (code !== 0) throw new AppError('encoder-failed', `exit ${code}\n${lastLogs()}`);
      } catch (e) {
        if (stalled) throw new AppError('encoder-failed', MT_STALL);
        if (hung) throw new AppError('encoder-failed', 'no progress for ' + ST_STALL_MS / 1000 + ' s');
        throw toAppError(e, 'encoder-failed');
      } finally {
        clearInterval(watchdog);
        logSink = null;
      }
    },
    async probe(args) {
      const lines: string[] = [];
      logSink = (line) => lines.push(line);
      try {
        await inst.exec(args, 20000);
      } catch {
        /* exit code / timeout is expected; the log is what we want */
      } finally {
        logSink = null;
      }
      return lines.join('\n');
    },
    async read(name) {
      const d = await inst.readFile(`${dir}/${name}`);
      written.add(name);
      if (typeof d === 'string') return new TextEncoder().encode(d);
      return d;
    },
    async cleanup() {
      activeJobs = Math.max(0, activeJobs - 1);
      if (lowMemory && activeJobs === 0) {
        if (idleTimer) clearTimeout(idleTimer);
        idleTimer = setTimeout(() => {
          if (activeJobs === 0) terminateFFmpeg();
        }, LOWMEM_IDLE_MS);
      }
      if (ff !== inst) return; // terminated; memory is gone with the worker
      try {
        const list = await inst.listDir(dir);
        for (const n of list) if (!n.isDir) await inst.deleteFile(`${dir}/${n.name}`).catch(() => undefined);
        await inst.deleteDir(dir).catch(() => undefined);
      } catch {
        for (const n of written) await inst.deleteFile(`${dir}/${n}`).catch(() => undefined);
      }
    },
  };
}
