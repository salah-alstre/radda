import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Pause, Play, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { useEditor } from '../state/editor';
import { useI18n } from '../i18n';
import { clampTrim, formatTime, round3, sourceAxisLength, waveformShift } from '../lib/timeline';
import { waveformColumns } from '../lib/audioMix';
import { seekVideo } from '../lib/media';
import { IconButton, cx } from './ui';
import { layerWindow } from '../lib/motion';
import { clipTimeOf, trackRegion } from '../lib/audioMix';
import { clipLabel } from './SoundLayers';
import type { AudioTrack, Caption, Pcm } from '../lib/types';

function useThumbnails(count: number) {
  const { source } = useEditor();
  const [thumbs, setThumbs] = useState<string[]>([]);
  useEffect(() => {
    if (!source) return;
    let cancelled = false;
    const out: string[] = [];
    const c = document.createElement('canvas');
    const h = 56;
    c.height = h;
    c.width = Math.max(1, Math.round((h * source.width) / source.height));
    const ctx = c.getContext('2d')!;
    const snap = (img: CanvasImageSource | null) => {
      ctx.clearRect(0, 0, c.width, c.height);
      if (img) ctx.drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.7);
    };
    (async () => {
      if (source.kind === 'video') {
        // A separate element so thumbnails never fight with preview playback.
        const url = URL.createObjectURL(source.file);
        const v = document.createElement('video');
        v.muted = true;
        v.playsInline = true;
        v.preload = 'auto';
        v.src = url;
        try {
          await new Promise<void>((res, rej) => {
            v.onloadeddata = () => res();
            v.onerror = () => rej(new Error('thumb'));
            setTimeout(() => rej(new Error('thumb-timeout')), 10000);
          });
          for (let i = 0; i < count && !cancelled; i++) {
            await seekVideo(v, ((i + 0.5) / count) * source.duration);
            out.push(snap(v));
            setThumbs([...out]);
          }
        } catch {
          /* thumbnails are optional */
        } finally {
          v.removeAttribute('src');
          v.load();
          URL.revokeObjectURL(url);
        }
      } else {
        for (let i = 0; i < count && !cancelled; i++) {
          const axis = source.kind === 'image' ? 1 : source.duration;
          out.push(snap(source.frameSync(((i + 0.5) / count) * axis)));
        }
        if (!cancelled) setThumbs(out);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [source, count]);
  return thumbs;
}

/**
 * Selection and playhead as shown: the dragged values while a timeline drag is in progress (nothing
 * is committed until release), otherwise the player's own. Re-renders only when they change.
 */
function usePlayerView() {
  const { player } = useEditor();
  const key = useSyncExternalStore(
    (cb) => player.subscribe(cb),
    () => {
      const v = player.view;
      return `${v.trimStart}|${v.duration}|${Math.round(v.t * 1000) / 1000}|${player.intent ? 1 : 0}`;
    },
  );
  const [trimStart, duration, t, intent] = key.split('|');
  return { trimStart: +trimStart, duration: +duration, t: +t, intent: intent === '1' };
}

function PlayheadTime() {
  const v = usePlayerView();
  return (
    <span className="tabular" data-testid="playhead-time">
      {formatTime(v.trimStart + Math.min(v.t, v.duration))}
    </span>
  );
}
function PlayheadLine({ axis, children }: { axis: number; children?: React.ReactNode }) {
  const v = usePlayerView();
  return (
    <div className="pointer-events-none absolute -bottom-1 top-0 w-0.5 rounded bg-white shadow" style={{ left: `${((v.trimStart + Math.min(v.t, v.duration)) / axis) * 100}%` }} data-testid="playhead">
      {children}
    </div>
  );
}

export function Transport({ compact }: { compact?: boolean }) {
  const { player, source } = useEditor();
  const { t } = useI18n();
  const v = usePlayerView();
  // Play intent (including a drag that resumes on release) decides the icon, so it never flickers.
  const playing = v.intent;
  return (
    <div className="ltr flex items-center gap-1">
      <IconButton dark label={playing ? t.pause : t.play} onClick={() => player.toggle()} disabled={!source} data-testid="play-toggle">
        {playing ? <Pause size={22} /> : <Play size={22} />}
      </IconButton>
      {!compact && (
        <IconButton dark label={t.replay} onClick={() => player.replay()} disabled={!source}>
          <RotateCcw size={20} />
        </IconButton>
      )}
      <span className={cx('tabular whitespace-nowrap text-white/80', compact ? 'px-1 text-xs' : 'px-2 text-sm')} aria-live="off" data-testid="transport-time">
        {formatTime(Math.floor(Math.min(v.t, v.duration) * 100) / 100)} / {formatTime(v.duration)}
      </span>
    </div>
  );
}

type DragKind = 'start' | 'end' | 'both' | 'seek';

const TL_ZOOMS = [1, 1.5, 2, 3, 4, 6];
const TICK_STEPS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];

function tickLabel(s: number) {
  if (s < 60) return `${+s.toFixed(2)}s`;
  const m = Math.floor(s / 60);
  const r = Math.round(s - m * 60);
  return `${m}:${String(r).padStart(2, '0')}`;
}

/** Ruler ticks: the smallest step that keeps labels at least ~64 px apart. */
export function rulerTicks(axis: number, widthPx: number) {
  const pps = widthPx / Math.max(axis, 1e-6);
  const step = TICK_STEPS.find((st) => st * pps >= 64) ?? TICK_STEPS[TICK_STEPS.length - 1];
  const out: number[] = [];
  for (let k = 0; k * step <= axis + 1e-9 && out.length < 400; k++) out.push(+(k * step).toFixed(3));
  return { step, ticks: out };
}

/** One extra sound layer: its region as a bar with the clip's waveform inside. */
function SoundBar({ tr, pcm, axis, trimStart, selected, label, onDown }: { tr: AudioTrack; pcm: Pcm | null; axis: number; trimStart: number; selected: boolean; label: string; onDown: (which: 'move' | 'start' | 'end') => (e: React.PointerEvent) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const r = trackRegion(tr, pcm);
  useEffect(() => {
    const c = ref.current;
    if (!c || !pcm) return;
    const W = Math.max(8, Math.round(c.clientWidth));
    const H = c.clientHeight || 24;
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, W, H);
    const sp = tr.speed ?? 1;
    const cols = waveformColumns(pcm, W, (col) => [tr.start + ((r.start - tr.offset + (col / W) * r.length) * sp), tr.start + ((r.start - tr.offset + ((col + 1) / W) * r.length) * sp)], false);
    ctx.fillStyle = selected ? 'rgba(10,40,30,0.75)' : 'rgba(62,224,166,0.85)';
    for (let x = 0; x < W; x++) {
      const y0 = H / 2 - Math.max(0.5, cols[x * 2 + 1] * tr.volume * H * 0.48);
      const y1 = H / 2 - Math.min(-0.5, cols[x * 2] * tr.volume * H * 0.48);
      ctx.fillRect(x, y0, 1, y1 - y0);
    }
  }, [pcm, tr, r.start, r.length, selected, axis]);
  return (
    <div className="relative h-7 shrink-0">
      <div
        role="button"
        tabIndex={-1}
        aria-label={label}
        className={cx('absolute inset-y-0 cursor-grab overflow-hidden rounded-md', selected ? 'bg-mint' : 'bg-white/12 hover:bg-white/20', tr.mute && 'opacity-40')}
        style={{ left: `${((trimStart + r.start) / axis) * 100}%`, width: `${(Math.max(0.02, r.length) / axis) * 100}%` }}
        onPointerDown={onDown('move')}
        data-testid="sound-track"
        data-id={tr.id}
      >
        <canvas ref={ref} className="pointer-events-none absolute inset-0 h-full w-full" />
        <span className={cx('pointer-events-none absolute start-3 top-0.5 max-w-[80%] truncate text-[10px] font-bold', selected ? 'text-on-mint' : 'text-white/80')} dir="auto">
          {(tr.voice?.length || tr.speed || tr.pitch) && '✦ '}
          {label}
        </span>
        <span className="absolute inset-y-0 left-0 w-[min(10px,22%)] cursor-ew-resize bg-black/25" onPointerDown={onDown('start')} data-testid="sound-track-start" />
        <span className="absolute inset-y-0 right-0 w-[min(10px,22%)] cursor-ew-resize bg-black/25" onPointerDown={onDown('end')} data-testid="sound-track-end" />
      </div>
    </div>
  );
}

export function Timeline({
  compact,
  selected,
  onSelect,
  audioSelected,
  onSelectAudio,
}: {
  compact?: boolean;
  selected?: string | null;
  onSelect?: (id: string) => void;
  audioSelected?: string;
  onSelectAudio?: (id: string) => void;
}) {
  const ed = useEditor();
  const { t, lang } = useI18n();
  const { source, edit, player, clip, duration } = ed;
  const trackRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [tz, setTz] = useState(1);
  const waveRef = useRef<HTMLCanvasElement>(null);
  const selRef = useRef<HTMLDivElement>(null);
  const startRef = useRef<HTMLButtonElement>(null);
  const endRef = useRef<HTMLButtonElement>(null);
  const dimLRef = useRef<HTMLDivElement>(null);
  const dimRRef = useRef<HTMLDivElement>(null);
  const rowsRef = useRef<HTMLDivElement>(null);
  /** The drag in progress (its latest selection), so a stray re-render or unmount can see it. */
  const dragRef = useRef<{ trim: { start: number; end: number }; abort: () => void } | null>(null);
  const [width, setWidth] = useState(600);
  const thumbs = useThumbnails(compact ? 6 : 10);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [source]);

  // A new source starts unzoomed.
  useEffect(() => setTz(1), [source]);

  const axis = source ? sourceAxisLength(source.kind, source.duration, edit.cap) : 1;
  const pct = (s: number) => `${(s / axis) * 100}%`;

  // Waveform of the selected sound placed on the source axis, exactly as it will be mixed. Its
  // columns are computed once per committed state; a drag only repaints them (shifted when the
  // sound moves with the selection), so moving a handle never rescans the samples.
  const wave = useRef<{ cols: Float32Array; W: number; H: number; dpr: number; start0: number } | null>(null);
  const isOrig = clip?.origin === 'original' || edit.audio.clipId === 'original';
  const paintWave = (sel: { start: number; end: number }) => {
    const c = waveRef.current;
    const w = wave.current;
    if (!c || !w) return;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(w.dpr, 0, 0, w.dpr, 0, 0);
    ctx.clearRect(0, 0, w.W, w.H);
    if (!w.cols.length) return;
    // Columns were computed for the selection start `w.start0`; shift them to `sel.start`.
    const shift = Math.round((waveformShift(edit.audio, w.start0, sel.start, isOrig) / axis) * w.W);
    const mid = w.H / 2;
    const vol = edit.audio.volume;
    for (let x = 0; x < w.W; x++) {
      const k = x - shift;
      if (k < 0 || k >= w.W) continue;
      const s = (x / w.W) * axis;
      ctx.fillStyle = s >= sel.start && s <= sel.end ? '#3ee0a6' : 'rgba(255,255,255,0.25)';
      const mn = w.cols[k * 2] * vol;
      const mx = w.cols[k * 2 + 1] * vol;
      const y0 = mid - Math.max(0.5, mx * mid * 0.95);
      const y1 = mid - Math.min(-0.5, mn * mid * 0.95);
      ctx.fillRect(x, y0, 1, y1 - y0);
    }
  };
  useEffect(() => {
    const c = waveRef.current;
    if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.max(50, Math.round(width));
    const H = compact ? 28 : 44;
    c.width = W * dpr;
    c.height = H * dpr;
    let cols: Float32Array = new Float32Array(0);
    if (clip) {
      const a = edit.audio;
      const colTime = (col: number): [number, number] => {
        const s0 = (col / W) * axis;
        const s1 = ((col + 1) / W) * axis;
        // Speed-aware; nothing is drawn past the region end of the main sound.
        const map = (s: number) => {
          const ct = clipTimeOf(a, s - edit.trim.start);
          return a.end !== undefined && ct >= a.end ? -1e9 : ct;
        };
        return [map(s0), map(s1)];
      };
      cols = waveformColumns(clip.pcm, W, colTime, a.loop);
    }
    wave.current = { cols, W, H, dpr, start0: edit.trim.start };
    if (!dragRef.current) paintWave(edit.trim);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clip, edit.audio, edit.trim.start, axis, width, compact]);
  // Only the end moved: repaint the colours, the columns stay valid.
  useEffect(() => {
    if (!dragRef.current) paintWave(edit.trim);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edit.trim.end]);

  // An interrupted drag (unmount, source change) is abandoned without a commit.
  useEffect(() => () => dragRef.current?.abort(), [source]);

  if (!source) return null;

  /** Move the selection overlay, handles, dimming, sound/layer rows and waveform to `tr` directly. */
  const paintTrim = (tr: { start: number; end: number }, trackPx: number, rows = true) => {
    const L = (tr.start / axis) * 100;
    const R = (tr.end / axis) * 100;
    if (selRef.current) {
      selRef.current.style.left = `${L}%`;
      selRef.current.style.width = `${R - L}%`;
    }
    if (startRef.current) startRef.current.style.left = `${L}%`;
    if (endRef.current) endRef.current.style.left = `${R}%`;
    if (dimLRef.current) dimLRef.current.style.width = `${L}%`;
    if (dimRRef.current) dimRRef.current.style.width = `${100 - R}%`;
    const dx = ((tr.start - edit.trim.start) / axis) * trackPx;
    if (rowsRef.current) rowsRef.current.style.transform = rows && dx ? `translateX(${dx}px)` : '';
    paintWave(tr);
  };

  /**
   * Trim handles, the whole selection and the playhead. Pointer moves are coalesced to one update per
   * display frame; the preview frame follows through the player (one seek in flight, newest wins);
   * the release is applied immediately and committed once, as a single undo step.
   */
  const beginDrag = (kind: DragKind) => (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.stopPropagation();
    if (dragRef.current) return; // one drag at a time (a second finger is ignored)
    const rect = trackRef.current!.getBoundingClientRect(); // the only layout read of the drag
    const secAt = (x: number) => ((x - rect.left) / rect.width) * axis;
    const tr0 = { ...edit.trim };
    const len0 = tr0.end - tr0.start;
    const s0 = secAt(e.clientX);
    if (kind === 'seek' && (s0 < tr0.start || s0 > tr0.end)) return;
    const el = e.currentTarget as Element;
    const id = e.pointerId;
    try {
      el.setPointerCapture(id);
    } catch {
      /* capture is best effort */
    }
    // Handles keep the point that was grabbed under the finger (no jump on touch).
    const grab = kind === 'start' ? tr0.start - s0 : kind === 'end' ? tr0.end - s0 : 0;
    player.beginScrub();
    const t0 = Math.min(player.scrubStartT, len0);
    const resume = player.intent;
    const frame = source.kind === 'video' ? 1 / 30 : 0;
    const compute = (x: number) => {
      const s = secAt(x) + grab;
      if (kind === 'seek') {
        const t = Math.max(0, Math.min(len0, s - tr0.start));
        return { trim: tr0, t, at: tr0.start + t };
      }
      const req = kind === 'start' ? { start: s, end: tr0.end } : kind === 'end' ? { start: tr0.start, end: s } : { start: tr0.start + (s - s0), end: tr0.end + (s - s0) };
      const trim = clampTrim(req, axis, edit.cap, kind, source.kind);
      const dur = trim.end - trim.start;
      // Preview: the frame under the moved edge (or at the playhead for the whole range).
      const at = kind === 'start' ? trim.start : kind === 'end' ? Math.max(trim.start, trim.end - frame) : trim.start + Math.min(t0, dur);
      // Where the playhead lands: same place for a moved range, the new edge for a moved handle
      // while paused (that is the frame on screen), the same place when playback resumes.
      const t = kind === 'start' ? 0 : kind === 'end' ? (resume ? Math.min(t0, dur) : Math.max(0, dur - frame)) : Math.min(t0, dur);
      return { trim, t, at };
    };
    let lastX = e.clientX;
    let raf = 0;
    let done = false;
    const apply = () => {
      raf = 0;
      const r = compute(lastX);
      if (dragRef.current) dragRef.current.trim = r.trim;
      if (kind !== 'seek') paintTrim(r.trim, rect.width);
      player.scrubTo({ trimStart: r.trim.start, duration: r.trim.end - r.trim.start, t: r.t }, r.at);
    };
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      lastX = ev.clientX;
      if (!raf) raf = requestAnimationFrame(apply);
    };
    const finish = (ev: PointerEvent | null, commit: boolean) => {
      if (done) return;
      done = true;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      el.removeEventListener('lostpointercapture', onLost);
      cancelAnimationFrame(raf);
      dragRef.current = null;
      if (!commit) {
        paintTrim(tr0, rect.width);
        player.cancelScrub();
        return;
      }
      // The release position counts even if no frame was drawn for it yet.
      if (ev) lastX = ev.clientX;
      const r = compute(lastX);
      const changed = r.trim.start !== tr0.start || r.trim.end !== tr0.end;
      // React repaints the committed values; the rows' transient shift (not React's) is cleared.
      if (changed) {
        paintTrim(r.trim, rect.width, false);
        ed.setTrim(r.trim, kind === 'seek' ? 'both' : kind, null);
      } else paintTrim(tr0, rect.width);
      player.endScrub(r.t, changed);
    };
    const onUp = (ev: PointerEvent) => ev.pointerId === id && finish(ev, true);
    const onCancel = (ev: PointerEvent) => ev.pointerId === id && finish(null, false);
    // Capture lost without a release (e.g. the page lost focus): keep what was shown last.
    const onLost = () => finish(null, true);
    dragRef.current = { trim: tr0, abort: () => finish(null, false) };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    el.addEventListener('lostpointercapture', onLost);
    if (kind === 'seek') apply();
  };

  const keyHandle = (which: 'start' | 'end') => (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 0.5 : 0.05;
    const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? step : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -step : 0;
    if (!d) return;
    e.preventDefault();
    if (which === 'start') ed.setTrim({ start: edit.trim.start + d, end: edit.trim.end }, 'start');
    else ed.setTrim({ start: edit.trim.start, end: edit.trim.end + d }, 'end');
  };

  // Layer bars: drag the body to move a layer in time, the ends to change when it appears/disappears.
  const layerDrag = (c: Caption, which: 'move' | 'start' | 'end') => (e: React.PointerEvent) => {
    e.stopPropagation();
    onSelect?.(c.id);
    if (c.locked) return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const D = duration;
    const [s0, e0] = layerWindow(c, D);
    const secPerPx = axis / trackRef.current!.getBoundingClientRect().width;
    const x0 = e.clientX;
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const move = (ev: PointerEvent) => {
      const d = (ev.clientX - x0) * secPerPx;
      let s1 = s0;
      let e1 = e0;
      if (which === 'move') {
        const len = e0 - s0;
        s1 = Math.max(0, Math.min(D - len, s0 + d));
        e1 = s1 + len;
      } else if (which === 'start') s1 = Math.max(0, Math.min(e0 - 0.1, s0 + d));
      else e1 = Math.max(s0 + 0.1, Math.min(D, e0 + d));
      s1 = r2(s1);
      e1 = r2(e1);
      ed.setEdit((x) => ({ ...x, captions: x.captions.map((k) => (k.id === c.id ? { ...k, start: s1 <= 0 ? undefined : s1, end: e1 >= D - 0.005 ? undefined : e1 } : k)) }), `ltime-${c.id}`);
    };
    const up = (ev: PointerEvent) => {
      move(ev);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const layerRows = compact ? [] : [...edit.captions].reverse();
  const soundRows = compact ? [] : (edit.tracks ?? []);

  // Sound layer bars: body moves the layer, ends trim its region (the clip/output mapping is kept).
  const soundDrag = (tr0: AudioTrack, which: 'move' | 'start' | 'end') => (e: React.PointerEvent) => {
    e.stopPropagation();
    onSelectAudio?.(tr0.id);
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const pcm = ed.clips.find((c) => c.id === tr0.clipId)?.pcm ?? null;
    if (!pcm) return;
    const r0 = trackRegion(tr0, pcm);
    const base = pcm.start ?? 0;
    const clipEnd = base + pcm.data.length / pcm.sampleRate;
    const secPerPx = axis / trackRef.current!.getBoundingClientRect().width;
    const x0 = e.clientX;
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const move = (ev: PointerEvent) => {
      const d = (ev.clientX - x0) * secPerPx;
      let p: Partial<AudioTrack>;
      if (which === 'move') p = { offset: r2(Math.max(-10, Math.min(duration, tr0.offset + d))) };
      else if (which === 'start') {
        const T = Math.max(r0.start - (tr0.start - base) / (tr0.speed ?? 1), Math.min(r0.start + r0.length - 0.05, r0.start + d));
        p = { start: r2(clipTimeOf(tr0, T)), offset: r2(T) };
      } else {
        const end = clipTimeOf(tr0, r0.start + r0.length + d);
        p = { end: end >= clipEnd - 0.005 ? undefined : r2(Math.max(tr0.start + 0.05, end)) };
      }
      ed.setEdit((x) => ({ ...x, tracks: (x.tracks ?? []).map((k) => (k.id === tr0.id ? { ...k, ...p } : k)) }), `atrack-${tr0.id}`);
    };
    const up = (ev: PointerEvent) => {
      move(ev);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const isImage = source.kind === 'image';
  // Only the playhead and its clock follow playback; the rest of the timeline does not re-render per frame.
  const playheadNow = () => edit.trim.start + Math.min(player.time, duration);

  const zoomTo = (z: number) => {
    setTz(z);
    // Keep the playhead in view after the track width changes.
    requestAnimationFrame(() => {
      const sc = scrollRef.current;
      if (!sc) return;
      const x = (playheadNow() / axis) * sc.scrollWidth;
      sc.scrollLeft = Math.max(0, x - sc.clientWidth / 2);
    });
  };
  const zi = TL_ZOOMS.indexOf(tz);
  const { ticks } = rulerTicks(axis, width);

  return (
    <div className="ltr flex flex-col gap-2 text-white" data-testid="timeline">
      {!compact && (
        <div className="flex items-center gap-1 text-xs text-white/60">
          <PlayheadTime />
          <div className="ms-auto flex items-center rounded-xl bg-stage-2" aria-label={t.timelineZoom} role="group">
            <IconButton dark label={`${t.timelineZoom} −`} onClick={() => zoomTo(TL_ZOOMS[Math.max(0, zi - 1)])} disabled={zi <= 0} data-testid="tl-zoom-out" className="h-9 min-w-9">
              <ZoomOut size={16} />
            </IconButton>
            <span className="tabular w-10 text-center font-bold text-white/80" data-testid="tl-zoom">
              {tz}×
            </span>
            <IconButton
              dark
              label={`${t.timelineZoom} +`}
              onClick={() => zoomTo(TL_ZOOMS[Math.min(TL_ZOOMS.length - 1, zi + 1)])}
              disabled={zi >= TL_ZOOMS.length - 1}
              data-testid="tl-zoom-in"
              className="h-9 min-w-9"
            >
              <ZoomIn size={16} />
            </IconButton>
          </div>
        </div>
      )}
      <div className="flex gap-2">
        {!compact && (
          <div className="flex w-14 shrink-0 flex-col gap-1 text-[11px] font-bold text-white/55" aria-hidden>
            <div className="h-5" />
            <div className="flex h-14 items-center">{t.trackVideo}</div>
            <div className="flex h-11 items-center">{t.trackAudio}</div>
            {soundRows.length > 0 && <div className="flex h-7 items-center leading-3">{t.soundLayers}</div>}
            {soundRows.length > 1 && <div style={{ height: `${Math.min(soundRows.length - 1, 3) * 32}px` }} />}
            {layerRows.length > 0 && <div className="flex h-6 items-center">{t.trackLayers}</div>}
          </div>
        )}
        <div
          ref={scrollRef}
          className="min-w-0 flex-1 overflow-x-auto overflow-y-hidden pb-1"
          onWheel={(e) => {
            if (compact || !(e.ctrlKey || e.metaKey)) return;
            e.preventDefault();
            zoomTo(TL_ZOOMS[Math.max(0, Math.min(TL_ZOOMS.length - 1, zi + (e.deltaY < 0 ? 1 : -1)))]);
          }}
        >
          {/* Side padding leaves room for the trim handles at 0 and at the end. */}
          <div className="px-6" style={{ width: `${tz * 100}%` }}>
            <div ref={trackRef} className="relative select-none touch-none" onPointerDown={beginDrag('seek')} data-testid="timeline-track" data-axis={axis}>
              {!compact && (
                <div className="relative mb-1 h-5" aria-hidden data-testid="ruler">
                  {ticks.map((s) => (
                    <div key={s} className="absolute bottom-0 flex flex-col items-start" style={{ left: pct(s) }}>
                      <span className="tabular -translate-x-1/2 text-[10px] leading-3 text-white/55">{tickLabel(s)}</span>
                      <span className="mt-0.5 h-1.5 w-px bg-white/30" />
                    </div>
                  ))}
                </div>
              )}
              <div className="relative">
                <div className={cx('flex overflow-hidden rounded-xl bg-stage-2', compact ? 'h-9' : 'h-14')} aria-label={t.thumbnails} role="img">
                  {thumbs.map((src, i) => (
                    <img key={i} src={src} alt="" className="h-full min-w-0 flex-1 object-cover opacity-90" draggable={false} />
                  ))}
                </div>
                <canvas ref={waveRef} className={cx('mt-1 block w-full rounded-lg bg-stage-2', compact ? 'h-7' : 'h-11')} aria-label={t.waveform} role="img" data-testid="waveform" />
                {/* dimmed outside selection */}
                <div ref={dimLRef} className="pointer-events-none absolute inset-y-0 left-0 rounded-l-xl bg-black/55" style={{ width: pct(edit.trim.start) }} />
                <div ref={dimRRef} className="pointer-events-none absolute inset-y-0 right-0 rounded-r-xl bg-black/55" style={{ width: `${100 - (edit.trim.end / axis) * 100}%` }} />
                <div
                  ref={selRef}
                  className="absolute inset-y-0 cursor-grab rounded-lg border-y-[3px] border-mint"
                  style={{
                    left: pct(edit.trim.start),
                    width: pct(edit.trim.end - edit.trim.start),
                  }}
                  onPointerDown={isImage ? undefined : beginDrag('both')}
                  data-testid="trim-range"
                />
                {!isImage && (
                  <button
                    ref={startRef}
                    type="button"
                    aria-label={t.start}
                    className="absolute inset-y-0 w-6 -translate-x-full cursor-ew-resize rounded-l-lg bg-mint focus-visible:outline-white"
                    style={{ left: pct(edit.trim.start) }}
                    onPointerDown={beginDrag('start')}
                    onKeyDown={keyHandle('start')}
                    data-testid="trim-start"
                  >
                    <span className="mx-auto block h-6 w-1 rounded bg-on-mint/60" />
                  </button>
                )}
                <button
                  ref={endRef}
                  type="button"
                  aria-label={isImage ? t.holdDuration : t.end}
                  className="absolute inset-y-0 w-6 cursor-ew-resize rounded-r-lg bg-mint focus-visible:outline-white"
                  style={{ left: pct(edit.trim.end) }}
                  onPointerDown={beginDrag('end')}
                  onKeyDown={keyHandle('end')}
                  data-testid="trim-end"
                >
                  <span className="mx-auto block h-6 w-1 rounded bg-on-mint/60" />
                </button>
              </div>
              {/* Rows that sit relative to the selection; a drag shifts them with one transform. */}
              <div ref={rowsRef}>
              {soundRows.length > 0 && (
                <div className="mt-1 flex max-h-[124px] flex-col gap-1 overflow-y-auto" data-testid="sound-tracks">
                  {soundRows.map((tr) => {
                    const c = ed.clips.find((x) => x.id === tr.clipId);
                    return <SoundBar key={tr.id} tr={tr} pcm={c?.pcm ?? null} axis={axis} trimStart={edit.trim.start} selected={audioSelected === tr.id} label={clipLabel(t, lang, c)} onDown={(w) => soundDrag(tr, w)} />;
                  })}
                </div>
              )}
              {layerRows.length > 0 && (
                <div className="mt-1 flex max-h-[104px] flex-col gap-1 overflow-y-auto" data-testid="layer-tracks">
                  {layerRows.map((c) => {
                    const [ls, le] = layerWindow(c, duration);
                    const sel = selected === c.id;
                    const name = (c.kind === 'shape' ? c.shape : c.text.trim()) || '…';
                    return (
                      <div key={c.id} className="relative h-6 shrink-0">
                        <div
                          role="button"
                          tabIndex={-1}
                          aria-label={`${t.trackLayers}: ${name}`}
                          className={cx(
                            'absolute inset-y-0 flex cursor-grab items-center overflow-hidden rounded-md text-[11px] font-bold',
                            sel ? 'bg-mint text-on-mint' : 'bg-white/15 text-white/85 hover:bg-white/25',
                            c.hidden && 'opacity-40',
                          )}
                          style={{ left: pct(edit.trim.start + ls), width: pct(Math.max(0.02, le - ls)) }}
                          onPointerDown={layerDrag(c, 'move')}
                          data-testid="layer-track"
                          data-id={c.id}
                        >
                          <span className="pointer-events-none truncate px-3" dir="auto">
                            {(c.animIn || c.animLoop) && '✦ '}
                            {name}
                          </span>
                          <span className="absolute inset-y-0 left-0 w-2.5 cursor-ew-resize bg-black/20" onPointerDown={layerDrag(c, 'start')} data-testid="layer-track-start" />
                          <span className="absolute inset-y-0 right-0 w-2.5 cursor-ew-resize bg-black/20" onPointerDown={layerDrag(c, 'end')} data-testid="layer-track-end" />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              </div>
              <PlayheadLine axis={axis}>
                {!compact && <span className="absolute -top-0.5 left-1/2 h-2.5 w-2.5 -translate-x-1/2 rotate-45 rounded-[2px] bg-white" />}
              </PlayheadLine>
            </div>
          </div>
        </div>
      </div>
      {!compact && <TrimFields />}
    </div>
  );
}

export function TrimFields() {
  const ed = useEditor();
  const { t } = useI18n();
  const { source, player } = ed;
  // During a timeline drag the fields show the dragged selection (committed on release).
  const draft = useSyncExternalStore(
    (cb) => player.subscribe(cb),
    () => {
      const v = player.scrubbing ? player.view : null;
      return v ? `${v.trimStart}|${v.trimStart + v.duration}` : '';
    },
  );
  const edit = draft ? { ...ed.edit, trim: { start: +draft.split('|')[0], end: +draft.split('|')[1] } } : ed.edit;
  const duration = edit.trim.end - edit.trim.start;
  if (!source) return null;
  const isImage = source.kind === 'image';
  const num = (label: string, value: number, onChange: (v: number) => void, testid: string, min = 0, max = 600) => (
    <label className="flex flex-col gap-1 text-xs text-white/70">
      {label}
      <input
        type="number"
        inputMode="decimal"
        step={0.01}
        min={min}
        max={max}
        value={round3(value)}
        data-testid={testid}
        onChange={(e) => {
          const v = parseFloat(e.target.value);
          if (Number.isFinite(v)) onChange(v);
        }}
        className="ltr tabular h-10 w-24 rounded-xl border border-white/15 bg-stage-2 px-2 text-[16px] text-white"
      />
    </label>
  );
  return (
    <div className="ltr flex flex-wrap items-end gap-3">
      {!isImage &&
        num(
          t.start,
          edit.trim.start,
          (v) => {
            // Typing a start beyond the end moves the whole selection (keeps its length).
            const len = edit.trim.end - edit.trim.start;
            if (v >= edit.trim.end) ed.setTrim({ start: v, end: v + len }, 'both');
            else ed.setTrim({ start: v, end: edit.trim.end }, 'start');
          },
          'field-start',
          0,
          Math.max(600, Math.ceil(source.duration)),
        )}
      {num(isImage ? t.holdDuration : t.end, edit.trim.end, (v) => ed.setTrim({ start: edit.trim.start, end: v }, 'end'), 'field-end', 0, Math.max(600, Math.ceil(source.duration)))}
      <div className="flex flex-col gap-1 text-xs text-white/70">
        {t.duration}
        <span className="tabular flex h-10 items-center text-[15px] text-white">{duration.toFixed(2)}s</span>
      </div>
      {num(t.cap, edit.cap, (v) => ed.setCap(v), 'field-cap', 1, 10)}
      <p className="w-full text-xs text-white/50" dir="auto">
        {t.capNote}
      </p>
    </div>
  );
}
