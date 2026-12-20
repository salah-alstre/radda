import type { LoadedSource } from '../lib/media';
import { seekVideo } from '../lib/media';
import { SAMPLE_RATE } from '../lib/types';

type Listener = () => void;
const MAX_CLOCK_SKEW = 0.35;
/** How long Play waits for the audio context before running silently with a "tap for sound" action. */
const RESUME_WAIT_MS = 1200;
/** Releasing a drag this close to the end restarts playback from the selection start. */
const END_GUARD = 0.25;

/** Why the live preview cannot be heard while it plays (null: nothing stops it). */
export type SoundIssue = 'blocked' | 'interrupted' | 'unsupported' | null;

/** What the timeline shows while a trim or the playhead is being dragged (not yet committed). */
export interface ScrubView {
  trimStart: number;
  duration: number;
  /** Playhead, seconds into the selection. */
  t: number;
}

/** Local-only diagnostics for the live sound (no media, no file names). */
export interface PlayerDiagnostics {
  context: string;
  session: string;
  sampleRate: number;
  latencyMs: number;
  clockAudio: number;
  clockUi: number;
  mixPeak: number;
  mixRmsHere: number;
  outputRms: number;
  starts: number;
  issue: SoundIssue;
  lastError: string | null;
}

type AudioSessionLike = { type: string };
const audioSession = (): AudioSessionLike | null => (typeof navigator !== 'undefined' && (navigator as unknown as { audioSession?: AudioSessionLike }).audioSession) || null;

/**
 * Preview clock. Audio plays from the same rendered mix that export encodes (the video element is
 * always muted), and video frames follow the audio clock, so preview and file share one timeline.
 */
export class Player {
  t = 0;
  playing = false;
  /** Play was tapped and the audio output is still starting. */
  starting = false;
  duration = 1;
  trimStart = 0;
  source: LoadedSource | null = null;
  /** Frame to show while paused (exact seek result). */
  stillFrame: CanvasImageSource | null = null;
  /** Bumped whenever the frame to draw may have changed while paused. */
  frameSeq = 0;
  soundIssue: SoundIssue = null;
  /** Count of audio source starts (each Play or restart); tests and diagnostics read it. */
  starts = 0;
  lastError: string | null = null;
  private getMix: () => Float32Array = () => new Float32Array(1);
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private meter: AnalyserNode | null = null;
  private node: AudioBufferSourceNode | null = null;
  private startedCtx = 0;
  private startedPerf = 0;
  private raf = 0;
  private listeners = new Set<Listener>();
  private seekToken = 0;
  private gen = 0;
  private mixCache: { key: unknown; buf: AudioBuffer; peak: number } | null = null;
  private mixKey: unknown = null;
  private scrub: { resume: boolean; t0: number; view: ScrubView | null; settle: { t: number; timer: number } | null } | null = null;
  private preview = { want: null as number | null, busy: false };
  private detach: (() => void) | null = null;
  private lastResync = 0;

  constructor() {
    if (typeof document === 'undefined') return;
    // A page sent to the background stops its sound on phones; pause so both resume together.
    const onHide = () => {
      if (document.visibilityState === 'hidden' && (this.playing || this.starting)) this.pause();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onHide);
    this.detach = () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onHide);
    };
  }

  subscribe(fn: Listener) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }
  private emit() {
    this.listeners.forEach((l) => l());
  }

  /** Playing, or about to (including a drag that will resume playback on release). */
  get intent(): boolean {
    return this.playing || this.starting || !!this.scrub?.resume;
  }

  /** Selection and playhead to display: the dragged values during a drag, otherwise the real ones. */
  get view(): ScrubView {
    return this.scrub?.view ?? { trimStart: this.trimStart, duration: this.duration, t: Math.min(this.time, this.duration) };
  }

  configure(opts: { source: LoadedSource | null; duration: number; trimStart: number; getMix: () => Float32Array; mixKey: unknown }) {
    const changedTiming = opts.trimStart !== this.trimStart || opts.duration !== this.duration || opts.source !== this.source;
    if (opts.source !== this.source) this.gen++;
    this.source = opts.source;
    this.duration = Math.max(0.05, opts.duration);
    this.trimStart = opts.trimStart;
    this.getMix = opts.getMix;
    const mixChanged = opts.mixKey !== this.mixKey;
    this.mixKey = opts.mixKey;
    if (this.scrub?.settle) {
      // The drag's single commit has arrived: settle once on it.
      this.finishScrub();
      return;
    }
    if (this.scrub) return; // nothing restarts while a drag is in progress
    if (this.t > this.duration) this.t = 0;
    if ((this.playing || this.starting) && (changedTiming || mixChanged)) {
      // Restart from the same point so the new mix/selection is heard immediately.
      const t = this.time;
      this.halt();
      this.t = Math.min(t, this.duration);
      void this.play();
    } else if (changedTiming || !this.stillFrame) {
      void this.seek(this.t);
    }
  }

  // --- Audio output -----------------------------------------------------------------------------

  private ensureCtx(): AudioContext | null {
    if (this.ctx && this.ctx.state !== 'closed') return this.ctx;
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    let ctx: AudioContext;
    try {
      ctx = new AC({ sampleRate: SAMPLE_RATE, latencyHint: 'interactive' });
    } catch {
      try {
        ctx = new AC();
      } catch (e) {
        this.lastError = errName(e);
        return null;
      }
    }
    // mix → master gain → meter → speakers. The meter is how diagnostics and tests read the level
    // that actually reaches the output.
    const out = ctx.createGain();
    const meter = ctx.createAnalyser();
    meter.fftSize = 2048;
    out.connect(meter);
    meter.connect(ctx.destination);
    ctx.onstatechange = () => this.onContextState(ctx);
    this.ctx = ctx;
    this.out = out;
    this.meter = meter;
    this.mixCache = null;
    return ctx;
  }

  /**
   * Everything that needs the user's tap, done synchronously inside it: on iPhone, Web Audio is
   * silenced by the ring/silent switch unless the page declares media playback, and a context only
   * starts from a gesture.
   */
  private unlock(): AudioContext | null {
    const s = audioSession();
    if (s && s.type !== 'playback') {
      try {
        s.type = 'playback';
      } catch (e) {
        this.lastError = errName(e);
      }
    }
    const ctx = this.ensureCtx();
    if (ctx && ctx.state !== 'running') {
      ctx.resume().catch((e) => {
        this.lastError = errName(e);
      });
    }
    return ctx;
  }

  private onContextState(ctx: AudioContext) {
    if (ctx !== this.ctx) return;
    if (!this.playing) {
      this.emit();
      return;
    }
    if (ctx.state === 'running') {
      if (!this.node) this.startNode(this.time);
    } else {
      // Interrupted (call, alarm, another app) or suspended: keep the picture going and offer a tap.
      this.soundIssue = (ctx.state as string) === 'interrupted' ? 'interrupted' : 'blocked';
      this.stopNode();
    }
    this.emit();
  }

  private mixBuffer(ctx: AudioContext): AudioBuffer {
    if (this.mixCache && this.mixCache.key === this.mixKey) return this.mixCache.buf;
    const data = this.getMix();
    const buf = ctx.createBuffer(1, Math.max(1, data.length), SAMPLE_RATE);
    buf.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
    let peak = 0;
    for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
    this.mixCache = { key: this.mixKey, buf, peak };
    return buf;
  }

  /**
   * Start the mix 30 ms from now at selection time `at + lead`. Play uses lead 0 (its wall clock
   * starts at `at` in 30 ms); a mid-playback restart uses 0.03 so it joins the running clock.
   */
  private startNode(at: number, lead = 0.03) {
    const ctx = this.ctx;
    if (!ctx || !this.out || ctx.state !== 'running') return;
    this.stopNode();
    const node = ctx.createBufferSource();
    node.buffer = this.mixBuffer(ctx);
    node.connect(this.out);
    const when = ctx.currentTime + 0.03;
    const from = Math.min(Math.max(0, at + lead), node.buffer.duration);
    node.start(when, from);
    this.starts++;
    this.startedCtx = when - from;
    this.node = node;
    this.soundIssue = null;
  }

  private stopNode() {
    const n = this.node;
    if (!n) return;
    this.node = null;
    try {
      n.stop();
    } catch {
      /* already stopped */
    }
    n.disconnect();
  }

  /** "Tap for sound": must be called from the tap itself. */
  retrySound() {
    const ctx = this.unlock();
    if (!ctx) {
      this.soundIssue = 'unsupported';
      this.emit();
      return;
    }
    if (ctx.state === 'running' && this.playing && !this.node) this.startNode(this.time);
    this.emit();
  }

  get time(): number {
    if (!this.playing) return this.t;
    const wall = (performance.now() - this.startedPerf) / 1000;
    const ctx = this.ctx;
    if (ctx && this.node && ctx.state === 'running') {
      const lat = (ctx.baseLatency || 0) + ((ctx as AudioContext & { outputLatency?: number }).outputLatency || 0);
      const audio = ctx.currentTime - this.startedCtx - lat;
      // Follow the audio clock (what is heard), bounded by the wall clock in case a device clock misbehaves.
      return Math.max(0, Math.min(wall + MAX_CLOCK_SKEW, Math.max(wall - MAX_CLOCK_SKEW, audio)));
    }
    return Math.max(0, wall);
  }

  // --- Transport --------------------------------------------------------------------------------

  /** Start playback. Call it from the Play tap: the gesture-dependent steps run before any await. */
  async play() {
    if (this.playing || this.starting) return;
    if (this.t >= this.duration - 0.02) this.t = 0;
    const gen = ++this.gen;
    const ctx = this.unlock();
    const v = this.source?.video;
    if (v) {
      v.playbackRate = 1;
      v.currentTime = this.trimStart + this.t;
      v.play().catch((e) => {
        if (gen === this.gen) this.lastError = errName(e);
      });
    }
    this.starting = true;
    this.emit();
    if (ctx && ctx.state !== 'running') await waitRunning(ctx, RESUME_WAIT_MS);
    if (gen !== this.gen) return; // paused, restarted or the source changed meanwhile
    this.starting = false;
    this.playing = true;
    this.startedPerf = performance.now() + 30 - this.t * 1000;
    if (ctx?.state === 'running') this.startNode(this.t, 0);
    else this.soundIssue = ctx ? ((ctx.state as string) === 'interrupted' ? 'interrupted' : 'blocked') : 'unsupported';
    this.tick();
    this.emit();
  }

  private tick = () => {
    cancelAnimationFrame(this.raf);
    if (!this.playing) return;
    const now = this.time;
    if (now >= this.duration) {
      this.pause();
      this.t = this.duration;
      void this.seek(this.duration - 1 / 60);
      return;
    }
    this.t = now;
    const v = this.source?.video;
    if (v && !v.paused && !v.seeking) {
      // Re-align the picture with the sound when it drifts. Never while a seek is still running
      // and not more than every 0.4 s: a slow decoder (large clips) would otherwise be sent from
      // seek to seek and never show a moving picture.
      const target = this.trimStart + now;
      const at = performance.now();
      if (Math.abs(v.currentTime - target) > 0.12 && at - this.lastResync > 400) {
        this.lastResync = at;
        v.currentTime = target;
      }
    }
    this.emit();
    this.raf = requestAnimationFrame(this.tick);
  };

  /** Stop sound and picture without seeking (internal; keeps `t`). */
  private halt() {
    this.gen++;
    if (this.playing) this.t = Math.min(this.duration, this.time);
    this.playing = false;
    this.starting = false;
    cancelAnimationFrame(this.raf);
    this.stopNode();
    this.source?.video?.pause();
  }

  pause() {
    if (!this.playing && !this.starting) return;
    this.halt();
    this.soundIssue = null;
    void this.seek(this.t);
  }

  toggle() {
    if (this.scrub) return;
    if (this.playing || this.starting) this.pause();
    else void this.play();
  }

  replay() {
    if (this.scrub) return;
    this.halt();
    this.t = 0;
    void this.play();
  }

  /** Exact frame for paused preview (latest request wins). While playing, jumps there. */
  async seek(t: number) {
    const tt = Math.max(0, Math.min(this.duration, t));
    if (this.playing || this.starting) {
      this.halt();
      this.t = tt;
      void this.play();
      return;
    }
    this.t = tt;
    const token = ++this.seekToken;
    const src = this.source;
    this.emit();
    if (!src) return;
    if (src.video) {
      await seekVideo(src.video, this.trimStart + tt).catch(() => undefined);
      if (token !== this.seekToken) return;
      this.stillFrame = src.video;
    } else {
      this.stillFrame = src.frameSync(this.trimStart + tt);
    }
    this.frameSeq++;
    this.emit();
  }

  // --- Interactive drags (trim handles, whole selection, playhead) --------------------------------

  /** A drag starts: playback pauses once (to resume on release); nothing is committed meanwhile. */
  beginScrub() {
    if (this.scrub) return;
    const resume = this.playing || this.starting;
    if (resume) this.halt();
    this.scrub = { resume, t0: this.t, view: null, settle: null };
    this.emit();
  }

  /** Where the playhead was when the drag began (seconds into the selection). */
  get scrubStartT(): number {
    return this.scrub?.t0 ?? this.t;
  }

  /** Show the dragged selection and the frame at source time `at` (one seek in flight, newest wins). */
  scrubTo(view: ScrubView, at: number) {
    if (!this.scrub) return;
    this.scrub.view = view;
    const src = this.source;
    if (src?.video) this.requestPreview(at);
    else if (src) {
      this.stillFrame = src.frameSync(at);
      this.frameSeq++;
    }
    this.emit();
  }

  private requestPreview(at: number) {
    this.preview.want = at;
    if (!this.preview.busy) void this.pumpPreview();
  }

  private async pumpPreview() {
    const v = this.source?.video;
    if (!v) return;
    this.preview.busy = true;
    try {
      while (this.preview.want !== null && this.source?.video === v) {
        const at = this.preview.want;
        this.preview.want = null;
        const token = ++this.seekToken;
        // Return at `seeked` so the next target is not held up; the frame callback repaints once
        // the decoded picture is actually presented (Safari can still show the previous one).
        await seekVideo(v, at, { waitFrame: false }).catch(() => undefined);
        if (token !== this.seekToken) continue; // a newer exact seek took over
        this.stillFrame = v;
        this.frameSeq++;
        this.emit();
        // Only for the frame that stays on screen: a newer target will be drawn anyway.
        if ('requestVideoFrameCallback' in v && this.preview.want === null)
          v.requestVideoFrameCallback(() => {
            if (token !== this.seekToken || this.playing) return;
            this.frameSeq++;
            this.emit();
          });
      }
    } finally {
      this.preview.busy = false;
    }
  }

  /**
   * The drag ended. `t` is the playhead (seconds into the selection) to land on. When `committed`
   * is true the editor is about to apply one trim change: the player settles when it arrives
   * (or shortly after, should nothing change); otherwise it settles now.
   */
  endScrub(t: number, committed: boolean) {
    const s = this.scrub;
    if (!s) return;
    this.preview.want = null;
    s.view = null;
    if (!committed) {
      s.settle = { t, timer: 0 };
      this.finishScrub();
      return;
    }
    s.settle = { t, timer: window.setTimeout(() => this.finishScrub(), 250) };
    this.emit();
  }

  private finishScrub() {
    const s = this.scrub;
    if (!s?.settle) return;
    clearTimeout(s.settle.timer);
    this.scrub = null;
    let t = Math.max(0, Math.min(this.duration, s.settle.t));
    if (s.resume) {
      // Resume once. A release at the very end plays the selection again from its start.
      if (t >= this.duration - END_GUARD) t = 0;
      this.t = t;
      void this.play();
    } else void this.seek(t);
  }

  /** Abandon a drag without a commit (cancelled pointer, unmount). */
  cancelScrub() {
    const s = this.scrub;
    if (!s) return;
    if (s.settle) clearTimeout(s.settle.timer);
    s.settle = { t: s.t0, timer: 0 };
    s.view = null;
    this.preview.want = null;
    this.finishScrub();
  }

  get scrubbing(): boolean {
    return !!this.scrub;
  }

  // --- Frames -----------------------------------------------------------------------------------

  currentFrame(): CanvasImageSource | null {
    const src = this.source;
    if (!src) return null;
    if (src.video) return this.playing ? src.video : (this.stillFrame ?? src.video);
    if (!this.playing && this.scrub && this.stillFrame) return this.stillFrame;
    return src.frameSync(this.trimStart + this.time);
  }

  invalidateMix() {
    this.mixCache = null;
  }

  /** Levels and states for the opt-in diagnostics readout. */
  diagnostics(): PlayerDiagnostics {
    const ctx = this.ctx;
    let outputRms = 0;
    if (this.meter) {
      const buf = new Float32Array(this.meter.fftSize);
      this.meter.getFloatTimeDomainData(buf);
      let s = 0;
      for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
      outputRms = Math.sqrt(s / buf.length);
    }
    let mixRmsHere = 0;
    const mc = this.mixCache;
    if (mc && mc.key === this.mixKey) {
      const d = mc.buf.getChannelData(0);
      const i0 = Math.max(0, Math.floor(this.time * SAMPLE_RATE));
      const i1 = Math.min(d.length, i0 + 4800);
      let s = 0;
      for (let i = i0; i < i1; i++) s += d[i] * d[i];
      mixRmsHere = i1 > i0 ? Math.sqrt(s / (i1 - i0)) : 0;
    }
    return {
      context: ctx?.state ?? 'none',
      session: audioSession()?.type ?? 'n/a',
      sampleRate: ctx?.sampleRate ?? 0,
      latencyMs: ctx ? Math.round(((ctx.baseLatency || 0) + ((ctx as AudioContext & { outputLatency?: number }).outputLatency || 0)) * 1000) : 0,
      clockAudio: ctx ? +ctx.currentTime.toFixed(3) : 0,
      clockUi: +this.time.toFixed(3),
      mixPeak: mc?.peak ?? 0,
      mixRmsHere,
      outputRms,
      starts: this.starts,
      issue: this.soundIssue,
      lastError: this.lastError,
    };
  }

  /** Dominant frequency (Hz) and level reaching the output right now; for tests and diagnostics. */
  outputSpectrumPeak(): { hz: number; db: number } {
    const m = this.meter;
    if (!m || !this.ctx) return { hz: 0, db: -Infinity };
    const bins = new Float32Array(m.frequencyBinCount);
    m.getFloatFrequencyData(bins);
    let k = 0;
    for (let i = 1; i < bins.length; i++) if (bins[i] > bins[k]) k = i;
    return { hz: (k * this.ctx.sampleRate) / m.fftSize, db: bins[k] };
  }

  dispose() {
    this.halt();
    if (this.scrub?.settle) clearTimeout(this.scrub.settle.timer);
    this.scrub = null;
    cancelAnimationFrame(this.raf);
    this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.detach?.();
    this.listeners.clear();
  }
}

function errName(e: unknown): string {
  return e instanceof Error ? e.name || 'Error' : typeof e === 'string' ? e : 'Error';
}

/** Resolves when the context runs, or after `ms` (whichever is first). */
function waitRunning(ctx: AudioContext, ms: number): Promise<void> {
  if (ctx.state === 'running') return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      ctx.removeEventListener('statechange', check);
      resolve();
    };
    const check = () => ctx.state === 'running' && done();
    const timer = setTimeout(done, ms);
    ctx.addEventListener('statechange', check);
  });
}
