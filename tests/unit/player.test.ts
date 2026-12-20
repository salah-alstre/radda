import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Player } from '../../src/state/player';
import type { LoadedSource } from '../../src/lib/media';

// A scripted AudioContext: tests decide when it runs, stops or gets interrupted (as iOS does on a
// call or another app's sound), and count the source nodes that actually start.
class FakeCtx {
  static instances: FakeCtx[] = [];
  static autoRun = true;
  state: string = 'suspended';
  currentTime = 0;
  sampleRate = 48000;
  baseLatency = 0;
  destination = {};
  started: { offset: number; stopped: boolean }[] = [];
  private listeners = new Set<() => void>();
  onstatechange: (() => void) | null = null;
  constructor() {
    FakeCtx.instances.push(this);
  }
  resume() {
    if (FakeCtx.autoRun) queueMicrotask(() => this.set('running'));
    return Promise.resolve();
  }
  suspend() {
    this.set('suspended');
    return Promise.resolve();
  }
  close() {
    this.set('closed');
    return Promise.resolve();
  }
  set(s: string) {
    if (this.state === s) return;
    this.state = s;
    this.onstatechange?.();
    this.listeners.forEach((l) => l());
  }
  addEventListener(_: string, l: () => void) {
    this.listeners.add(l);
  }
  removeEventListener(_: string, l: () => void) {
    this.listeners.delete(l);
  }
  createGain() {
    return { connect() {}, disconnect() {} };
  }
  createAnalyser() {
    return { fftSize: 2048, frequencyBinCount: 1024, connect() {}, getFloatTimeDomainData() {}, getFloatFrequencyData() {} };
  }
  createBuffer(_c: number, n: number) {
    return { duration: n / 48000, copyToChannel() {}, getChannelData: () => new Float32Array(n) };
  }
  createBufferSource() {
    const rec = { offset: -1, stopped: false };
    return {
      buffer: null as unknown,
      connect() {},
      disconnect() {},
      start: (_when: number, offset: number) => {
        rec.offset = offset;
        this.started.push(rec);
      },
      stop: () => {
        rec.stopped = true;
      },
    };
  }
}

const live = (c: FakeCtx) => c.started.filter((s) => !s.stopped);
const flush = () => new Promise((r) => setTimeout(r, 0));

function framesSource(duration = 10): LoadedSource {
  return {
    kind: 'frames',
    name: 'x',
    file: new Blob([]),
    width: 10,
    height: 10,
    duration,
    hasAlpha: false,
    frameSync: () => null,
    seekFrame: async () => null,
    dispose() {},
  };
}

function setup() {
  const p = new Player();
  p.configure({ source: framesSource(), duration: 5, trimStart: 2, getMix: () => new Float32Array(48000 * 5), mixKey: 'a' });
  return p;
}

beforeEach(() => {
  FakeCtx.instances = [];
  FakeCtx.autoRun = true;
  vi.stubGlobal('window', { AudioContext: FakeCtx, setTimeout, clearTimeout, addEventListener() {}, removeEventListener() {} });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
});
afterEach(() => vi.unstubAllGlobals());

describe('Player sound start', () => {
  it('declares media playback (iPhone silent switch) and starts one node from the tap', async () => {
    const session = { type: 'auto' };
    vi.stubGlobal('navigator', { audioSession: session });
    const p = setup();
    const playing = p.play();
    // Synchronously inside the tap: session declared, context created and asked to resume.
    expect(session.type).toBe('playback');
    expect(FakeCtx.instances).toHaveLength(1);
    expect(p.playing).toBe(false);
    expect(p.intent).toBe(true);
    await playing;
    expect(p.playing).toBe(true);
    expect(live(FakeCtx.instances[0])).toHaveLength(1);
    expect(p.soundIssue).toBeNull();
  });

  it('pause during start-up and repeated taps never leave a stray or duplicate node', async () => {
    FakeCtx.autoRun = false;
    const p = setup();
    const a = p.play();
    p.pause(); // before the context runs
    const b = p.play();
    void p.play(); // ignored: already starting
    const ctx = FakeCtx.instances[0];
    ctx.set('running');
    await a;
    await b;
    await flush();
    expect(p.playing).toBe(true);
    expect(live(ctx)).toHaveLength(1);
    expect(ctx.started).toHaveLength(1);
  });

  it('a context that never runs plays silently with a retry that restarts the sound in place', async () => {
    vi.useFakeTimers();
    FakeCtx.autoRun = false;
    const p = setup();
    const done = p.play();
    await vi.advanceTimersByTimeAsync(1300);
    await done;
    expect(p.playing).toBe(true);
    expect(p.soundIssue).toBe('blocked');
    const ctx = FakeCtx.instances[0];
    expect(ctx.started).toHaveLength(0);
    // The user's tap on "tap for sound": the context runs and the mix joins at the current time.
    FakeCtx.autoRun = true;
    p.retrySound();
    await vi.advanceTimersByTimeAsync(0);
    expect(live(ctx)).toHaveLength(1);
    expect(p.soundIssue).toBeNull();
    vi.useRealTimers();
  });

  it('an interruption stops the node and flags it; running again restarts it once', async () => {
    const p = setup();
    await p.play();
    const ctx = FakeCtx.instances[0];
    ctx.set('interrupted');
    expect(p.soundIssue).toBe('interrupted');
    expect(live(ctx)).toHaveLength(0);
    expect(p.playing).toBe(true);
    ctx.set('running');
    expect(live(ctx)).toHaveLength(1);
    expect(p.soundIssue).toBeNull();
  });

  it('a closed context is replaced on the next Play', async () => {
    const p = setup();
    await p.play();
    p.pause();
    FakeCtx.instances[0].set('closed');
    await p.play();
    expect(FakeCtx.instances).toHaveLength(2);
    expect(live(FakeCtx.instances[1])).toHaveLength(1);
  });
});

describe('Player drags', () => {
  it('pauses once, restarts nothing while moving, resumes once on the committed change', async () => {
    const p = setup();
    await p.play();
    const ctx = FakeCtx.instances[0];
    p.beginScrub();
    expect(live(ctx)).toHaveLength(0);
    expect(p.intent).toBe(true);
    for (let i = 0; i < 50; i++) p.scrubTo({ trimStart: 2 + i / 50, duration: 5, t: 0 }, 2 + i / 50);
    expect(ctx.started).toHaveLength(1); // only the original Play
    expect(p.view.trimStart).toBeCloseTo(2.98, 5);
    p.endScrub(0.5, true);
    // The editor commits the trim once; that configure call is where playback resumes.
    p.configure({ source: p.source, duration: 5, trimStart: 3, getMix: () => new Float32Array(48000 * 5), mixKey: 'b' });
    await flush();
    expect(ctx.started).toHaveLength(2);
    expect(live(ctx)).toHaveLength(1);
    expect(p.playing).toBe(true);
    expect(p.trimStart).toBe(3);
  });

  it('a release at the very end resumes from the selection start', async () => {
    const p = setup();
    await p.play();
    p.beginScrub();
    p.endScrub(4.95, false);
    await flush();
    expect(p.playing).toBe(true);
    expect(p.time).toBeLessThan(0.2);
  });

  it('a paused drag stays paused; a cancelled drag restores the playhead', async () => {
    const p = setup();
    p.t = 1.5;
    p.beginScrub();
    p.scrubTo({ trimStart: 2.5, duration: 5, t: 1.5 }, 4);
    p.cancelScrub();
    await flush();
    expect(p.playing).toBe(false);
    expect(p.t).toBe(1.5);
    expect(p.scrubbing).toBe(false);
    expect(FakeCtx.instances).toHaveLength(0); // nothing touched the audio
  });

  it('falls back to settling on its own when no commit arrives', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('window', { AudioContext: FakeCtx, setTimeout, clearTimeout, addEventListener() {}, removeEventListener() {} });
    const p = setup();
    await p.play();
    p.beginScrub();
    p.endScrub(1, true);
    expect(p.playing).toBe(false);
    await vi.advanceTimersByTimeAsync(300);
    expect(p.playing).toBe(true);
    vi.useRealTimers();
  });
});
