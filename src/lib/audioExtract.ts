import type { Pcm } from './types';
import { SAMPLE_RATE } from './types';
import { AppError, toAppError } from './errors';
import { toMono } from './audioMix';
import { decodeWav } from './wav';
import { startJob, terminateFFmpeg } from './ffmpeg';

/**
 * Local audio extraction for videos and audio files.
 *
 * The browser's decodeAudioData() reports the same EncodingError for "no audio track", "codec not
 * supported" and "first track unsupported but another one is fine", so it cannot be the only path.
 * Here the container is inspected first (real streams and codecs, not the file extension), then:
 *   1. WebCodecs via mediabunny: decodes only the requested interval of a decodable track.
 *   2. The browser's own decoder (whole file, only for reasonable sizes).
 *   3. FFmpeg.wasm with the file mounted read-only (no copy into memory), one audio stream at a time,
 *      seeking straight to the interval.
 * Nothing leaves the device.
 */

export type ExtractMethod = 'webcodecs' | 'native' | 'ffmpeg';

export interface AudioTrackInfo {
  /** Position among the file's audio tracks (0-based), as FFmpeg's 0:a:N. */
  index: number;
  codec: string;
  channels: number;
  sampleRate: number;
  /** Whether WebCodecs says it can decode this track (null when unknown). */
  decodable: boolean | null;
}

export interface Attempt {
  method: ExtractMethod;
  track?: number;
  ok: boolean;
  ms: number;
  error?: string;
}

export interface AudioDiagnostics {
  fileName: string;
  sizeMB: number;
  container: string | null;
  tracks: AudioTrackInfo[];
  attempts: Attempt[];
  window: { start: number; end: number } | null;
}

export type ExtractOutcome =
  | { status: 'ok'; pcm: Pcm; method: ExtractMethod; track: number; diagnostics: AudioDiagnostics }
  | { status: 'none'; diagnostics: AudioDiagnostics }
  | { status: 'unsupported'; codec: string; diagnostics: AudioDiagnostics }
  | { status: 'failed'; error: AppError; diagnostics: AudioDiagnostics };

export type ExtractStage = 'probe' | 'decode' | 'ffmpeg';

export interface ExtractOptions {
  /** Interval to extract, in source seconds. Omit for the whole file. */
  window?: { start: number; end: number } | null;
  lowMemory: boolean;
  signal?: AbortSignal;
  onProgress?: (stage: ExtractStage, ratio: number) => void;
  /** Skip straight to FFmpeg (used by tests and by "try the local decoder"). */
  forceFfmpeg?: boolean;
}

/** Above this size the browser's whole-file decoder is not attempted (it needs the file plus the PCM in memory). */
const NATIVE_MAX_BYTES = 150 * 1024 * 1024;
const NATIVE_MAX_BYTES_LOW = 40 * 1024 * 1024;
/** Hard upper bound for decoded audio held in memory (seconds of mono PCM). */
export const MAX_DECODE_SECONDS = 15 * 60;

const now = () => performance.now();
const abortCheck = (s?: AbortSignal) => {
  if (s?.aborted) throw new AppError('cancelled');
};

function msg(e: unknown) {
  const ae = toAppError(e, 'audio-decode');
  return ae.detail ? `${ae.code}: ${ae.detail}`.slice(0, 300) : ae.code;
}

/** Choose which part of a source's audio to keep in memory. Short sources are kept whole. */
export function audioWindow(duration: number, focus: number, keepWholeUpTo = 120, span = 75): { start: number; end: number } | null {
  if (!Number.isFinite(duration) || duration <= keepWholeUpTo) return null;
  const start = Math.max(0, Math.min(duration - span, focus - 15));
  return { start, end: Math.min(duration, start + span) };
}

/** True when [from, to] lies inside the window kept in memory (or the whole file is kept). */
export function windowCovers(pcm: Pcm | null | undefined, from: number, to: number, duration: number): boolean {
  if (!pcm) return false;
  const s = pcm.start ?? 0;
  const e = s + pcm.data.length / pcm.sampleRate;
  return from >= s - 0.01 && (to <= e + 0.05 || e >= duration - 0.05);
}

// --- Stage 1: container inspection + WebCodecs ------------------------------------------------

type MB = typeof import('mediabunny');
let mbPromise: Promise<MB> | null = null;
const loadMediabunny = () => (mbPromise ??= import('mediabunny'));

interface Probe {
  container: string | null;
  tracks: AudioTrackInfo[];
  /** Parsed by mediabunny: a track list we can trust ("no audio" is real). */
  trusted: boolean;
  input?: InstanceType<MB['Input']>;
  mbTracks?: InstanceType<MB['InputAudioTrack']>[];
}

async function probeWithMediabunny(file: Blob): Promise<Probe> {
  const mb = await loadMediabunny();
  const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
  try {
    const format = await input.getFormat();
    const mbTracks = await input.getAudioTracks();
    const tracks: AudioTrackInfo[] = [];
    for (let i = 0; i < mbTracks.length; i++) {
      const t = mbTracks[i];
      let decodable: boolean | null = null;
      try {
        decodable = await t.canDecode();
      } catch {
        decodable = null;
      }
      tracks.push({ index: i, codec: t.codec ?? String((await t.getInternalCodecId().catch(() => null)) ?? 'unknown'), channels: t.numberOfChannels, sampleRate: t.sampleRate, decodable });
    }
    return { container: format.name, tracks, trusted: true, input, mbTracks };
  } catch (e) {
    input.dispose();
    throw e;
  }
}

async function decodeWithWebCodecs(
  track: InstanceType<MB['InputAudioTrack']>,
  win: { start: number; end: number },
  signal: AbortSignal | undefined,
  onRatio: (r: number) => void,
): Promise<Pcm> {
  const mb = await loadMediabunny();
  const sink = new mb.AudioSampleSink(track);
  const rate = track.sampleRate;
  const span = win.end - win.start;
  const channels = Math.max(1, track.numberOfChannels);
  const out = new Float32Array(Math.max(1, Math.ceil(span * rate)));
  let scratch = new Float32Array(0);
  let got = 0;
  for await (const sample of sink.samples(win.start, win.end)) {
    try {
      abortCheck(signal);
      const frames = sample.numberOfFrames;
      const chs = Math.min(channels, sample.numberOfChannels);
      if (scratch.length < frames) scratch = new Float32Array(frames);
      // Place by timestamp so gaps, priming and edit lists keep the original sync.
      const at = Math.round((sample.timestamp - win.start) * rate);
      for (let c = 0; c < chs; c++) {
        sample.copyTo(scratch, { planeIndex: c, format: 'f32-planar', frameCount: frames });
        for (let i = 0; i < frames; i++) {
          const k = at + i;
          if (k >= 0 && k < out.length) out[k] += scratch[i] / chs;
        }
      }
      got += frames;
      onRatio(Math.min(1, (sample.timestamp + sample.duration - win.start) / Math.max(0.001, span)));
    } finally {
      sample.close();
    }
  }
  if (!got) throw new AppError('audio-decode', 'webcodecs produced no samples');
  return { sampleRate: rate, data: out, start: win.start };
}

// --- Stage 2: the browser's whole-file decoder -------------------------------------------------

async function decodeNative(file: Blob, signal?: AbortSignal): Promise<{ channels: Float32Array[]; sampleRate: number }> {
  const buf = await file.arrayBuffer();
  abortCheck(signal);
  const Offline = (globalThis.OfflineAudioContext ||
    (globalThis as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext) as typeof OfflineAudioContext | undefined;
  if (!Offline) throw new AppError('audio-decode', 'no OfflineAudioContext');
  let ctx: OfflineAudioContext;
  try {
    ctx = new Offline(1, 1, SAMPLE_RATE);
  } catch {
    ctx = new Offline(1, 1, 44100);
  }
  const audio = await new Promise<AudioBuffer>((resolve, reject) => {
    // Some engines never settle on odd files: bound it.
    const timer = setTimeout(() => reject(new AppError('audio-decode', 'native decoder timeout')), 30000);
    const done = (fn: () => void) => {
      clearTimeout(timer);
      fn();
    };
    const p = ctx.decodeAudioData(
      buf,
      (b) => done(() => resolve(b)),
      (e) => done(() => reject(e ?? new AppError('audio-decode'))),
    );
    if (p && typeof p.then === 'function') p.then((b) => done(() => resolve(b)), (e) => done(() => reject(e)));
  });
  return { channels: Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i)), sampleRate: audio.sampleRate };
}

function cropPcm(pcm: Pcm, win: { start: number; end: number } | null): Pcm {
  if (!win) return pcm;
  const a = Math.max(0, Math.floor(win.start * pcm.sampleRate));
  const b = Math.min(pcm.data.length, Math.ceil(win.end * pcm.sampleRate));
  return { sampleRate: pcm.sampleRate, data: pcm.data.slice(a, Math.max(a, b)), start: a / pcm.sampleRate };
}

// --- Stage 3: FFmpeg ----------------------------------------------------------------------------

/** Parse "Stream #0:1[0x2](und): Audio: ac3 (ac-3 / 0x332D6361), 48000 Hz, stereo" lines. */
export function parseFfmpegStreams(log: string): { audio: { codec: string; sampleRate: number; channels: number; known?: false }[]; container: string | null; hasVideo: boolean } {
  const audio: { codec: string; sampleRate: number; channels: number; known?: false }[] = [];
  let hasVideo = false;
  for (const line of log.split('\n')) {
    const m = /Stream #\d+:\d+.*?: (Audio|Video): ([\w-]+)/.exec(line);
    if (!m) continue;
    if (m[1] === 'Video') {
      if (!/attached pic/.test(line)) hasVideo = true;
      continue;
    }
    const sr = /(\d+) Hz/.exec(line);
    const ch = /Hz, (mono|stereo|[\d.]+(?:\(\w+\))?|\d+ channels)/.exec(line);
    const ch2 = ch ? ch : /(\d+) channels/.exec(line);
    const chans = !ch2 ? 0 : ch2[1] === 'mono' ? 1 : ch2[1] === 'stereo' ? 2 : parseInt(ch2[1], 10) || 0;
    if (m[2] === 'none') {
      // FFmpeg has no decoder for this stream; name it by its fourcc, e.g. "apac" (Apple spatial audio).
      const tag = /Audio: none \((\w+) \//.exec(line);
      audio.push({ codec: tag ? tag[1] : 'unknown', sampleRate: sr ? +sr[1] : 0, channels: chans, known: false });
    } else audio.push({ codec: m[2], sampleRate: sr ? +sr[1] : 0, channels: chans });
  }
  const c = /Input #0, ([^,\n]+(?:,[^,\n]+)*?), from/.exec(log);
  return { audio, container: c ? c[1] : null, hasVideo };
}

async function extractWithFfmpeg(
  file: Blob,
  name: string,
  win: { start: number; end: number } | null,
  opts: ExtractOptions,
  diag: AudioDiagnostics,
  only?: number[],
): Promise<ExtractOutcome> {
  const onAbort = () => terminateFFmpeg();
  opts.signal?.addEventListener('abort', onAbort);
  let job: Awaited<ReturnType<typeof startJob>> | null = null;
  const mnt = `/in${Math.random().toString(36).slice(2, 8)}`;
  try {
    opts.onProgress?.('ffmpeg', 0);
    job = await startJob(opts.lowMemory);
    abortCheck(opts.signal);
    const safe = 'src' + (/\.[\w]{1,5}$/.exec(name)?.[0] ?? '');
    await job.ff.createDir(mnt);
    // WORKERFS reads the file lazily from the Blob: large videos are never copied into wasm memory.
    await job.ff.mount('WORKERFS' as never, { blobs: [{ name: safe, data: file }] }, mnt);
    const input = `${mnt}/${safe}`;
    const probeLog = await job.probe(['-hide_banner', '-i', input]);
    const info = parseFfmpegStreams(probeLog);
    diag.container ??= info.container;
    if (!diag.tracks.length) diag.tracks = info.audio.map((a, i) => ({ index: i, codec: a.codec, channels: a.channels, sampleRate: a.sampleRate, decodable: null }));
    if (!info.audio.length) {
      if (/Invalid data found|could not find codec parameters|moov atom not found/i.test(probeLog) && !info.hasVideo) {
        return { status: 'failed', error: new AppError('audio-decode', 'unreadable container'), diagnostics: diag };
      }
      return { status: 'none', diagnostics: diag };
    }
    const span = win ? win.end - win.start : 0;
    let lastErr = '';
    let unsupported: string | null = null;
    const order = (only ?? info.audio.map((_, k) => k)).filter((k) => k < info.audio.length);
    for (const k of order) {
      abortCheck(opts.signal);
      if (info.audio[k].known === false) {
        unsupported ??= info.audio[k].codec;
        diag.attempts.push({ method: 'ffmpeg', track: k, ok: false, ms: 0, error: `no decoder for ${info.audio[k].codec}` });
        continue;
      }
      const t0 = now();
      const out = `${job.dir}/a${k}.wav`;
      const args = [
        ...(win ? ['-ss', win.start.toFixed(3), '-t', span.toFixed(3)] : ['-t', String(MAX_DECODE_SECONDS)]),
        '-i', input, '-map', `0:a:${k}`, '-vn', '-sn', '-dn', '-ac', '1', '-ar', String(SAMPLE_RATE), '-c:a', 'pcm_s16le', out,
      ];
      try {
        await job.run(args, (s) => opts.onProgress?.('ffmpeg', Math.min(1, s / Math.max(1, span || MAX_DECODE_SECONDS))));
        const wav = decodeWav(await job.ff.readFile(out) as Uint8Array);
        await job.ff.deleteFile(out).catch(() => undefined);
        if (!wav || !wav.channels[0]?.length) throw new AppError('audio-decode', 'empty output');
        diag.attempts.push({ method: 'ffmpeg', track: k, ok: true, ms: Math.round(now() - t0) });
        const pcm = toMono(wav.channels, wav.sampleRate);
        pcm.start = win?.start ?? 0;
        return { status: 'ok', pcm, method: 'ffmpeg', track: k, diagnostics: diag };
      } catch (e) {
        abortCheck(opts.signal);
        lastErr = msg(e);
        diag.attempts.push({ method: 'ffmpeg', track: k, ok: false, ms: Math.round(now() - t0), error: lastErr });
        if (/Decoder .* not found|Decoding requested, but no decoder|unsupported codec|Unknown decoder/i.test(lastErr)) unsupported ??= info.audio[k].codec;
      }
    }
    if (unsupported) return { status: 'unsupported', codec: unsupported, diagnostics: diag };
    return { status: 'failed', error: new AppError('audio-decode', lastErr), diagnostics: diag };
  } finally {
    opts.signal?.removeEventListener('abort', onAbort);
    if (job) {
      await job.ff.unmount(mnt).catch(() => undefined);
      await job.ff.deleteDir(mnt).catch(() => undefined);
      await job.cleanup();
    }
  }
}

// --- Orchestration --------------------------------------------------------------------------------

/**
 * Extract the sound of a video or audio file as mono PCM (native sample rate, `start` set to the
 * window start). Distinguishes "no audio track" from "unsupported codec" from other failures.
 */
export async function extractAudio(file: Blob, name: string, opts: ExtractOptions): Promise<ExtractOutcome> {
  const diag: AudioDiagnostics = { fileName: name, sizeMB: Math.round((file.size / 1048576) * 10) / 10, container: null, tracks: [], attempts: [], window: opts.window ?? null };
  const win = opts.window ?? null;
  opts.onProgress?.('probe', 0);

  let probe: Probe | null = null;
  let primary = 0;
  if (!opts.forceFfmpeg) {
    const t0 = now();
    try {
      probe = await probeWithMediabunny(file);
      diag.container = probe.container;
      diag.tracks = probe.tracks;
      const p = await probe.input!.getPrimaryAudioTrack().catch(() => null);
      const k = p ? probe.mbTracks!.indexOf(p) : -1;
      if (k >= 0) primary = k;
    } catch (e) {
      diag.attempts.push({ method: 'webcodecs', ok: false, ms: Math.round(now() - t0), error: 'probe: ' + msg(e) });
    }
  }
  abortCheck(opts.signal);

  const webcodecs = async (index: number): Promise<ExtractOutcome | null> => {
    const info = probe?.tracks[index];
    if (!probe?.mbTracks || !info || info.decodable !== true || typeof AudioDecoder === 'undefined') return null;
    const t0 = now();
    try {
      opts.onProgress?.('decode', 0);
      const track = probe.mbTracks[index];
      let range = win;
      if (!range) {
        const d = await track.computeDuration().catch(() => 0);
        range = { start: 0, end: Math.min(MAX_DECODE_SECONDS, Math.max(0.05, d)) };
      }
      const pcm = await decodeWithWebCodecs(track, range, opts.signal, (r) => opts.onProgress?.('decode', r));
      diag.attempts.push({ method: 'webcodecs', track: index, ok: true, ms: Math.round(now() - t0) });
      return { status: 'ok', pcm, method: 'webcodecs', track: index, diagnostics: diag };
    } catch (e) {
      abortCheck(opts.signal);
      diag.attempts.push({ method: 'webcodecs', track: index, ok: false, ms: Math.round(now() - t0), error: msg(e) });
      return null;
    }
  };

  const ffmpeg = async (only?: number[]): Promise<ExtractOutcome> => {
    try {
      return await extractWithFfmpeg(file, name, win, opts, diag, only);
    } catch (e) {
      const ae = toAppError(e, 'audio-decode');
      if (ae.code === 'cancelled') throw ae;
      diag.attempts.push({ method: 'ffmpeg', ok: false, ms: 0, error: msg(e) });
      return { status: 'failed', error: ae, diagnostics: diag };
    }
  };

  // The primary track (what players play) is preferred by every route before any other track is
  // considered, so the result is the same on every browser.
  try {
    if (probe?.trusted && probe.tracks.length === 0) return { status: 'none', diagnostics: diag };

    // 1. WebCodecs, primary track.
    const a = await webcodecs(primary);
    if (a) return a;

    // 2. The browser's whole-file decoder: it reads the first track only.
    const nativeMax = opts.lowMemory ? NATIVE_MAX_BYTES_LOW : NATIVE_MAX_BYTES;
    if (!opts.forceFfmpeg && primary === 0 && file.size <= nativeMax) {
      const t0 = now();
      try {
        opts.onProgress?.('decode', 0);
        const d = await decodeNative(file, opts.signal);
        const pcm = cropPcm(toMono(d.channels, d.sampleRate), win);
        if (!pcm.data.length) throw new AppError('audio-decode', 'empty');
        diag.attempts.push({ method: 'native', track: 0, ok: true, ms: Math.round(now() - t0) });
        return { status: 'ok', pcm, method: 'native', track: 0, diagnostics: diag };
      } catch (e) {
        abortCheck(opts.signal);
        diag.attempts.push({ method: 'native', track: 0, ok: false, ms: Math.round(now() - t0), error: msg(e) });
      }
    }

    // 3. Local FFmpeg decoder. With a trusted track list: primary first, then other tracks through
    //    WebCodecs, then the rest through FFmpeg. Without one, FFmpeg lists and tries every stream.
    if (!probe?.trusted) return await ffmpeg();
    const first = await ffmpeg([primary]);
    if (first.status === 'ok' || first.status === 'none' || probe.tracks.length === 1) return first;
    const others = probe.tracks.map((t) => t.index).filter((k) => k !== primary);
    for (const k of others) {
      const r = await webcodecs(k);
      if (r) return r;
    }
    const rest = await ffmpeg(others);
    if (rest.status === 'ok') return rest;
    return first.status === 'unsupported' ? first : rest;
  } finally {
    probe?.input?.dispose();
  }
}

/** Decode an imported audio file or a mic take (whole file). Throws AppError on failure. */
export async function decodeAudioFile(file: Blob, name: string, lowMemory: boolean): Promise<Pcm> {
  const r = await extractAudio(file, name, { lowMemory });
  if (r.status === 'ok') return { ...r.pcm, start: undefined };
  if (r.status === 'none') throw new AppError('no-audio-track');
  if (r.status === 'unsupported') throw new AppError('audio-codec', r.codec);
  throw r.error;
}
