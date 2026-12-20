import type { LoadedSource } from '../lib/media';
import { seekVideo } from '../lib/media';
import { SAMPLE_RATE } from '../lib/types';

type Listener = () => void;
const MAX_CLOCK_SKEW = 0.35;

/**
 * Preview clock. Audio plays from the same rendered mix that export encodes,
 * and video frames follow the audio clock, so preview and file share one timeline.
 */
export class Player {
  t = 0;
  playing = false;
  duration = 1;
  trimStart = 0;
  source: LoadedSource | null = null;
  /** Frame to show while paused (exact seek result). */
  stillFrame: CanvasImageSource | null = null;
  private getMix: () => Float32Array = () => new Float32Array(1);
  private ctx: AudioContext | null = null;
  private node: AudioBufferSourceNode | null = null;
  private startedCtx = 0;
  private startedPerf = 0;
  private raf = 0;
  private listeners = new Set<Listener>();
  private seekToken = 0;
  private mixCache: { key: unknown; buf: AudioBuffer } | null = null;
  private mixKey: unknown = null;

  subscribe(fn: Listener) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }
  private emit() {
    this.listeners.forEach((l) => l());
  }

  configure(opts: { source: LoadedSource | null; duration: number; trimStart: number; getMix: () => Float32Array; mixKey: unknown }) {
    const changedTiming = opts.trimStart !== this.trimStart || opts.duration !== this.duration || opts.source !== this.source;
    this.source = opts.source;
    this.duration = Math.max(0.05, opts.duration);
    this.trimStart = opts.trimStart;
    this.getMix = opts.getMix;
    const mixChanged = opts.mixKey !== this.mixKey;
    this.mixKey = opts.mixKey;
    if (this.t > this.duration) this.t = 0;
    if (this.playing && (changedTiming || mixChanged)) {
      // Restart from the same point so the new mix/selection is heard immediately.
      const t = this.t;
      this.pause();
      this.t = t;
      void this.play();
    } else if (changedTiming || !this.stillFrame) {
      void this.seek(this.t);
    }
  }

  private ensureCtx(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    try {
      this.ctx = new AC({ sampleRate: SAMPLE_RATE, latencyHint: 'interactive' });
    } catch {
      this.ctx = new AC();
    }
    return this.ctx;
  }

  private mixBuffer(ctx: AudioContext): AudioBuffer {
    if (this.mixCache && this.mixCache.key === this.mixKey) return this.mixCache.buf;
    const data = this.getMix();
    const buf = ctx.createBuffer(1, data.length, SAMPLE_RATE);
    buf.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
    this.mixCache = { key: this.mixKey, buf };
    return buf;
  }

  get time(): number {
    if (!this.playing) return this.t;
    const wall = (performance.now() - this.startedPerf) / 1000;
    if (this.ctx && this.node) {
      const lat = (this.ctx.baseLatency || 0) + ((this.ctx as AudioContext & { outputLatency?: number }).outputLatency || 0);
      const audio = this.ctx.currentTime - this.startedCtx - lat;
      // Follow the audio clock (what is heard), bounded by the wall clock in case a device clock misbehaves.
      return Math.max(0, Math.min(wall + MAX_CLOCK_SKEW, Math.max(wall - MAX_CLOCK_SKEW, audio)));
    }
    return Math.max(0, wall);
  }

  async play() {
    if (this.playing) return;
    if (this.t >= this.duration - 0.02) this.t = 0;
    const ctx = this.ensureCtx();
    this.playing = true;
    if (ctx) {
      if (ctx.state === 'suspended') await ctx.resume().catch(() => undefined);
      const node = ctx.createBufferSource();
      node.buffer = this.mixBuffer(ctx);
      node.connect(ctx.destination);
      const when = ctx.currentTime + 0.03;
      node.start(when, this.t);
      this.startedCtx = when - this.t;
      this.node = node;
    }
    this.startedPerf = performance.now() + (this.node ? 30 : 0) - this.t * 1000;
    const v = this.source?.video;
    if (v) {
      v.currentTime = this.trimStart + this.t;
      v.playbackRate = 1;
      await v.play().catch(() => undefined);
    }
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
    if (v && !v.paused) {
      const target = this.trimStart + now;
      if (Math.abs(v.currentTime - target) > 0.12) v.currentTime = target;
    }
    this.emit();
    this.raf = requestAnimationFrame(this.tick);
  };

  pause() {
    if (!this.playing) return;
    this.t = Math.min(this.duration, this.time);
    this.playing = false;
    cancelAnimationFrame(this.raf);
    try {
      this.node?.stop();
    } catch {
      /* already stopped */
    }
    this.node?.disconnect();
    this.node = null;
    this.source?.video?.pause();
    void this.seek(this.t);
  }

  toggle() {
    if (this.playing) this.pause();
    else void this.play();
  }

  replay() {
    this.pause();
    this.t = 0;
    void this.play();
  }

  /** Exact frame for paused preview and scrubbing (latest request wins). */
  async seek(t: number) {
    const tt = Math.max(0, Math.min(this.duration, t));
    this.t = tt;
    if (this.playing) {
      const was = true;
      this.pause();
      this.t = tt;
      if (was) void this.play();
      return;
    }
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
    this.emit();
  }

  currentFrame(): CanvasImageSource | null {
    const src = this.source;
    if (!src) return null;
    if (src.video) return this.playing ? src.video : (this.stillFrame ?? src.video);
    return src.frameSync(this.trimStart + this.time);
  }

  invalidateMix() {
    this.mixCache = null;
  }

  dispose() {
    this.pause();
    cancelAnimationFrame(this.raf);
    this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.listeners.clear();
  }
}
