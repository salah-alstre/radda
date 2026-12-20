import { type AudioSettings, type EditState, type SourceKind, MAX_CAP } from './types';

export const MIN_DURATION = 0.2;

export const round3 = (v: number) => Math.round(v * 1000) / 1000;
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function selectionDuration(edit: Pick<EditState, 'trim'>): number {
  return Math.max(0, edit.trim.end - edit.trim.start);
}

/** Total length of the source timeline shown in the trim UI. */
export function sourceAxisLength(kind: SourceKind, sourceDuration: number, cap: number): number {
  if (kind === 'image') return cap;
  // GIF/frame sources loop naturally, so a short loop can be held for the whole cap.
  if (kind === 'frames') return Math.max(sourceDuration, Math.min(cap, MAX_CAP));
  return sourceDuration;
}

/** Default selection: up to `cap` seconds (5 by default) from the start. */
export function defaultTrim(kind: SourceKind, sourceDuration: number, cap: number) {
  if (kind === 'image') return { start: 0, end: Math.min(3, cap) };
  const len = kind === 'frames' ? Math.min(Math.max(sourceDuration, 1), cap) : Math.min(sourceDuration, cap);
  return { start: 0, end: round3(Math.max(MIN_DURATION, len)) };
}

/**
 * Clamp a requested selection to the source and the project cap.
 * `moved` says which handle the user moved so the other one stays put when possible.
 */
export function clampTrim(
  req: { start: number; end: number },
  axis: number,
  cap: number,
  moved: 'start' | 'end' | 'both',
  kind: SourceKind,
): { start: number; end: number } {
  let { start, end } = req;
  if (kind === 'image') start = 0;
  const maxLen = Math.min(cap, axis);
  if (moved === 'both') {
    const len = clamp(end - start, MIN_DURATION, maxLen);
    start = clamp(start, 0, axis - len);
    end = start + len;
  } else if (moved === 'start') {
    start = clamp(start, 0, end - MIN_DURATION);
    if (end - start > maxLen) start = end - maxLen;
  } else {
    end = clamp(end, start + MIN_DURATION, axis);
    if (end - start > maxLen) end = start + maxLen;
  }
  start = clamp(start, 0, axis);
  end = clamp(end, start + Math.min(MIN_DURATION, axis), axis);
  return { start: round3(start), end: round3(end) };
}

/** Apply the link rule: linked original audio starts where the video selection starts. */
export function linkAudio(audio: AudioSettings, trimStart: number, isOriginal: boolean): AudioSettings {
  if (isOriginal && audio.linked) return { ...audio, start: trimStart, offset: 0 };
  return audio;
}

/**
 * How far (seconds on the source axis) the main sound's waveform moves when the selection start
 * goes from `start0` to `start`: 0 for linked original audio (it stays under the picture), the
 * full distance for a sound that starts with the selection.
 */
export function waveformShift(audio: AudioSettings, start0: number, start: number, isOriginal: boolean): number {
  const sp = audio.speed ?? 1;
  const before = linkAudio(audio, start0, isOriginal);
  const after = linkAudio(audio, start, isOriginal);
  // Source time s plays clip time a.start + (s − selStart − a.offset)·speed; solve for the shift.
  return before.start / sp - after.start / sp - start0 - before.offset + start + after.offset;
}

/** Map an output time to the clip time it plays (may be outside the clip). */
export function clipTimeAt(audio: AudioSettings, t: number): number {
  return audio.start + (t - audio.offset);
}

/** Frame times for a given duration and fps, sampling the centre-left of each frame interval. */
export function frameTimes(duration: number, fps: number): number[] {
  const n = Math.max(1, Math.round(duration * fps));
  return Array.from({ length: n }, (_, i) => i / fps);
}

export function formatTime(s: number): string {
  const sign = s < 0 ? '-' : '';
  const a = Math.abs(s);
  const m = Math.floor(a / 60);
  const sec = a - m * 60;
  return `${sign}${m}:${sec.toFixed(2).padStart(5, '0')}`;
}
