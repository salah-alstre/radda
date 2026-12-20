import type { AudioClip, AudioSettings, EditState, Pcm } from './types';
import { denoise, eq, normalizePeak, resampleBy, speedPitch, voiceFx, VOICE_PITCH } from './dsp';

const HEADROOM_PEAK = 0.89; // about -1 dBFS
const DECLICK = 0.004; // 4 ms ramps at clip edges avoid clicks without moving cues.

export const MAIN_TRACK = 'main';
/** A track as the mixer sees it: the main sound or an extra layer. */
export type TrackLike = AudioSettings & { id: string };

/** The main sound (when chosen) followed by the extra layers, in mixing order. */
export function projectTracks(edit: Pick<EditState, 'audio' | 'tracks'>): TrackLike[] {
  const list: TrackLike[] = [];
  if (edit.audio.clipId) list.push({ ...edit.audio, id: MAIN_TRACK });
  for (const t of edit.tracks ?? []) list.push(t);
  return list;
}

/** Any setting that needs the processing chain (otherwise samples are mapped directly). */
export function isProcessed(a: AudioSettings): boolean {
  return (a.speed ?? 1) !== 1 || (a.pitch ?? 0) !== 0 || !!a.bass || !!a.treble || !!a.normalize || (a.denoise ?? 0) > 0 || (a.voice?.length ?? 0) > 0;
}

/** Output-time placement of a track's region (without effect tails). */
export function trackRegion(a: AudioSettings, pcm: Pcm | null): { start: number; length: number } {
  const speed = a.speed ?? 1;
  if (!pcm) return { start: a.offset, length: 0 };
  const base = pcm.start ?? 0;
  const srcEnd = base + pcm.data.length / pcm.sampleRate;
  const s0 = Math.max(base, a.start);
  const e0 = Math.min(srcEnd, a.end ?? srcEnd);
  return { start: a.offset + (s0 - a.start) / speed, length: Math.max(0, e0 - s0) / speed };
}

/** Clip time played at output time t (speed-aware). */
export function clipTimeOf(a: AudioSettings, t: number): number {
  return a.start + (t - a.offset) * (a.speed ?? 1);
}

/**
 * Render the single audio timeline used by preview and export: every audible track mixed,
 * then a whole-mix headroom scale and a soft limiter. Short audio is padded with silence, excess
 * is trimmed, and looping only happens when asked.
 */
export function renderProjectMix(clips: Pick<AudioClip, 'id' | 'pcm'>[], edit: Pick<EditState, 'audio' | 'tracks'>, duration: number, sampleRate: number): Float32Array {
  const n = Math.max(1, Math.round(duration * sampleRate));
  const out = new Float32Array(n);
  const tracks = projectTracks(edit);
  const solo = tracks.some((t) => t.solo && !t.mute);
  for (const tr of tracks) {
    if (tr.mute || (solo && !tr.solo) || tr.volume <= 0) continue;
    const pcm = clips.find((c) => c.id === tr.clipId)?.pcm ?? null;
    if (!pcm || pcm.data.length === 0) continue;
    addTrack(out, pcm, tr, tr.id === MAIN_TRACK, duration, sampleRate);
  }
  return finishMix(out);
}

/** Single-track render (the v1 mixer): kept for callers and tests that mix one clip. */
export function renderMix(pcm: Pcm | null, audio: AudioSettings, duration: number, sampleRate: number): Float32Array {
  const n = Math.max(1, Math.round(duration * sampleRate));
  const out = new Float32Array(n);
  if (pcm && pcm.data.length > 0 && audio.volume > 0 && !audio.mute) addTrack(out, pcm, audio, true, duration, sampleRate);
  return finishMix(out);
}

function finishMix(out: Float32Array) {
  // Keep 1 dB of headroom for the AAC/Opus encoders: scale loud mixes down as a whole
  // (preserves the waveform), then a soft knee catches anything left.
  const p = peak(out);
  const scale = p > HEADROOM_PEAK ? HEADROOM_PEAK / p : 1;
  for (let i = 0; i < out.length; i++) out[i] = softLimit(out[i] * scale);
  return out;
}

/** Gain with fades: the main sound fades over the whole sticker, layers over their own region. */
function gainCurve(a: AudioSettings, isMain: boolean, n: number, sampleRate: number, region: { start: number; length: number }) {
  const [w0, w1] = isMain || a.loop ? [0, n] : [Math.max(0, Math.round(region.start * sampleRate)), Math.min(n, Math.round((region.start + region.length) * sampleRate))];
  const fi = Math.max(0, a.fadeIn) * sampleRate;
  const fo = Math.max(0, a.fadeOut) * sampleRate;
  return (i: number) => {
    let g = a.volume;
    if (fi > 0 && i - w0 < fi) g *= Math.max(0, (i - w0) / fi);
    if (fo > 0 && i > w1 - fo) g *= Math.max(0, (w1 - i) / fo);
    return g;
  };
}

function addTrack(out: Float32Array, pcm: Pcm, a: AudioSettings, isMain: boolean, duration: number, sampleRate: number) {
  const n = out.length;
  const region = trackRegion(a, pcm);
  const gain = gainCurve(a, isMain, n, sampleRate, region);
  if (isProcessed(a)) {
    const pr = processedRegion(pcm, a, duration, sampleRate);
    const period = pr.period;
    const first = Math.round(region.start * sampleRate);
    let k0 = 0;
    let k1 = 0;
    if (a.loop && period > 0) {
      k0 = Math.floor(-first / period) - 1;
      k1 = Math.ceil((n - first) / period);
    }
    for (let k = k0; k <= k1; k++) {
      const at = first + k * period;
      const from = Math.max(0, -at);
      const to = Math.min(pr.data.length, n - at);
      for (let i = from; i < to; i++) out[at + i] += pr.data[i] * gain(at + i);
    }
    return;
  }
  const src = pcm.data;
  const srcLen = src.length;
  const srcDur = srcLen / pcm.sampleRate;
  const ratio = pcm.sampleRate / sampleRate;
  const declickSamples = DECLICK * pcm.sampleRate;
  const base = pcm.start ?? 0;
  // A region end turns the loop period into the region; without one the whole clip loops (v1).
  const loopFrom = a.end !== undefined ? a.start - base : 0;
  const loopLen = a.end !== undefined ? Math.max(0, Math.min(a.end, base + srcDur) - Math.max(a.start, base)) : srcDur;
  const endCt = a.end !== undefined ? a.end - base : srcDur;
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    let ct = clipTimeOf(a, t) - base;
    if (a.loop && loopLen > 0) ct = loopFrom + ((((ct - loopFrom) % loopLen) + loopLen) % loopLen);
    if (ct < 0 || ct >= srcDur || ct >= endCt) continue;
    const pos = ct * pcm.sampleRate;
    const i0 = Math.floor(pos);
    const frac = pos - i0;
    const s0 = src[i0] ?? 0;
    const s1 = src[Math.min(srcLen - 1, i0 + 1)] ?? s0;
    let v = ratio === 1 ? s0 : s0 + (s1 - s0) * frac;
    if (!a.loop) {
      // Ramps at the clip's own edges (v1) and at a region end.
      const edge = Math.min(pos, srcLen - pos, endCt * pcm.sampleRate - pos);
      if (edge < declickSamples) v *= Math.max(0, edge) / declickSamples;
    }
    out[i] += v * gain(i);
  }
}

// ── Processing chain, cached so volume/fade/position changes do not re-run it ──

export interface Processed {
  data: Float32Array;
  /** Samples of the region itself (the rest is effect tail). */
  period: number;
}
const pcmIds = new WeakMap<Pcm, number>();
let nextPcmId = 1;
const cache = new Map<string, Processed>();
const CACHE_MAX = 12;

/** Which samples of the clip a processed track needs, and the cache key of the result. */
export function regionPlan(pcm: Pcm, a: AudioSettings, duration: number, sampleRate: number) {
  let pid = pcmIds.get(pcm);
  if (!pid) pcmIds.set(pcm, (pid = nextPcmId++));
  const speed = Math.max(0.25, Math.min(4, a.speed ?? 1));
  const base = pcm.start ?? 0;
  const srcEnd = base + pcm.data.length / pcm.sampleRate;
  const s0 = Math.max(base, a.start);
  let e0 = Math.min(srcEnd, a.end ?? srcEnd);
  // A region that is not looped only needs what can still be heard before the sticker ends.
  if (!a.loop) e0 = Math.min(e0, s0 + Math.max(0, duration - a.offset) * speed + 0.25);
  const voice = [...(a.voice ?? [])].sort();
  const key = JSON.stringify([pid, sampleRate, +s0.toFixed(4), +e0.toFixed(4), speed, a.pitch ?? 0, a.bass ?? 0, a.treble ?? 0, !!a.normalize, a.denoise ?? 0, voice]);
  const i0 = Math.max(0, Math.floor((s0 - base) * pcm.sampleRate));
  const i1 = Math.max(i0, Math.min(pcm.data.length, Math.floor((e0 - base) * pcm.sampleRate)));
  return { key, i0, i1 };
}

/** The processing chain on a slice of samples (pure: also runs in the DSP worker). */
export function processSamples(slice: Float32Array, pcmRate: number, a: AudioSettings, sampleRate: number): Processed {
  const speed = Math.max(0.25, Math.min(4, a.speed ?? 1));
  const voice = [...(a.voice ?? [])].sort();
  let x = resampleBy(slice, pcmRate / sampleRate);
  if ((a.denoise ?? 0) > 0) x = denoise(x, Math.min(1, a.denoise!), sampleRate);
  const semis = (a.pitch ?? 0) + voice.reduce((s, v) => s + (VOICE_PITCH[v] ?? 0), 0);
  if (speed !== 1 || semis !== 0) x = speedPitch(x, speed, semis, sampleRate);
  const period = x.length;
  if (voice.length) x = voiceFx(x, voice, sampleRate);
  if (a.bass || a.treble) x = eq(x, a.bass ?? 0, a.treble ?? 0, sampleRate);
  if (a.normalize) x = normalizePeak(x);
  // Short ramps at both ends so a cut region never clicks.
  const r = Math.min(Math.round(DECLICK * sampleRate), Math.floor(x.length / 2));
  for (let i = 0; i < r; i++) {
    x[i] *= i / r;
    x[x.length - 1 - i] *= i / r;
  }
  return { data: x, period };
}

export function cacheProcessed(key: string, res: Processed) {
  cache.delete(key);
  cache.set(key, res);
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
}

export function processedRegion(pcm: Pcm, a: AudioSettings, duration: number, sampleRate: number): Processed {
  const plan = regionPlan(pcm, a, duration, sampleRate);
  const hit = cache.get(plan.key);
  if (hit) {
    cacheProcessed(plan.key, hit);
    return hit;
  }
  const res = processSamples(pcm.data.subarray(plan.i0, plan.i1), pcm.sampleRate, a, sampleRate);
  cacheProcessed(plan.key, res);
  return res;
}

export interface ProcessJob {
  key: string;
  slice: Float32Array;
  pcmRate: number;
  settings: AudioSettings;
  sampleRate: number;
}

/** Processed tracks of the project whose result is not cached yet (work for the DSP worker). */
export function pendingProcessing(clips: Pick<AudioClip, 'id' | 'pcm'>[], edit: Pick<EditState, 'audio' | 'tracks'>, duration: number, sampleRate: number): ProcessJob[] {
  const jobs: ProcessJob[] = [];
  const tracks = projectTracks(edit);
  const solo = tracks.some((t) => t.solo && !t.mute);
  for (const tr of tracks) {
    if (tr.mute || (solo && !tr.solo) || tr.volume <= 0 || !isProcessed(tr)) continue;
    const pcm = clips.find((c) => c.id === tr.clipId)?.pcm;
    if (!pcm || !pcm.data.length) continue;
    const plan = regionPlan(pcm, tr, duration, sampleRate);
    if (cache.has(plan.key) || jobs.some((j) => j.key === plan.key)) continue;
    jobs.push({ key: plan.key, slice: pcm.data.slice(plan.i0, plan.i1), pcmRate: pcm.sampleRate, settings: { ...tr }, sampleRate });
  }
  return jobs;
}

/** Transparent below 0.9, then a smooth knee that never exceeds 1.0 (leaves headroom for AAC). */
export function softLimit(v: number): number {
  const a = Math.abs(v);
  if (a <= 0.9) return v;
  return Math.sign(v) * (0.9 + 0.1 * Math.tanh((a - 0.9) / 0.1));
}

export function peak(data: Float32Array): number {
  let p = 0;
  for (let i = 0; i < data.length; i++) {
    const a = Math.abs(data[i]);
    if (a > p) p = a;
  }
  return p;
}

export const SILENCE_THRESHOLD = 0.003;
export const isSilent = (data: Float32Array) => peak(data) < SILENCE_THRESHOLD;

/** Min/max pairs for drawing a waveform across `columns`, sampled at the given clip times. */
export function waveformColumns(
  pcm: Pcm | null,
  columns: number,
  clipTimeForColumn: (col: number) => [number, number],
  loop: boolean,
): Float32Array {
  const out = new Float32Array(columns * 2);
  if (!pcm || pcm.data.length === 0) return out;
  const dur = pcm.data.length / pcm.sampleRate;
  const base = pcm.start ?? 0;
  for (let c = 0; c < columns; c++) {
    let [a, b] = clipTimeForColumn(c);
    a -= base;
    b -= base;
    if (b < a) [a, b] = [b, a];
    let mn = 0;
    let mx = 0;
    const steps = 24;
    for (let s = 0; s <= steps; s++) {
      let t = a + ((b - a) * s) / steps;
      if (loop && dur > 0) t = ((t % dur) + dur) % dur;
      if (t < 0 || t >= dur) continue;
      const i0 = Math.floor(t * pcm.sampleRate);
      // Inspect a small window so short transients are not missed.
      const win = Math.max(1, Math.floor(((b - a) * pcm.sampleRate) / steps));
      for (let k = i0; k < Math.min(pcm.data.length, i0 + win); k++) {
        const v = pcm.data[k];
        if (v < mn) mn = v;
        if (v > mx) mx = v;
      }
    }
    out[c * 2] = mn;
    out[c * 2 + 1] = mx;
  }
  return out;
}

/** Downmix any AudioBuffer-like object to mono PCM. */
export function toMono(channels: Float32Array[], sampleRate: number): Pcm {
  if (channels.length === 1) return { sampleRate, data: channels[0].slice() };
  const n = channels[0]?.length ?? 0;
  const data = new Float32Array(n);
  for (const ch of channels) for (let i = 0; i < n; i++) data[i] += ch[i] / channels.length;
  return { sampleRate, data };
}
