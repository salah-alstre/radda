// Timeline drag profiler: drives real pointer input against a production build and reports
// input-to-overlay latency, preview-frame lag, video seeks, playback restarts and the final state.
//
//   node scripts/measure-timeline.mjs [baseURL] [--file <video>] [--throttle 4] [--label name] [--out file.json]
//
// The default clip is fixtures/timeline/portrait-12s.mp4, whose frames carry their own index as a
// barcode, so the final frame can be checked exactly. Any other local file can be passed with --file;
// it is only opened in the local browser and never copied anywhere.
import { chromium } from '@playwright/test';
import { resolve } from 'node:path';
import { writeFileSync, mkdirSync } from 'node:fs';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const base = args[0] && !args[0].startsWith('--') ? args[0] : 'http://localhost:4173';
const file = resolve(opt('--file', 'fixtures/timeline/portrait-12s.mp4'));
const throttle = Number(opt('--throttle', '1'));
const label = opt('--label', 'run');
const out = opt('--out', null);
const only = opt('--only', null);
const profile = opt('--profile', null);
const barcoded = /fixtures[\\/]timeline[\\/]/.test(file);

const INSTRUMENT = () => {
  const M = (window.__m = { rec: false, moves: [], frames: [], sets: [], seeked: [], starts: [], rvfc: [], longtasks: [], track: null });
  addEventListener('pointermove', (e) => M.rec && M.moves.push({ t: e.timeStamp, x: e.clientX }), { capture: true, passive: true });
  const player = () => window.__raddaPlayer;
  const isPreview = (el) => el === player()?.source?.video;
  const desc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime');
  const hooked = new WeakSet();
  Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', {
    configurable: true,
    get() {
      return desc.get.call(this);
    },
    set(v) {
      if (isPreview(this)) {
        if (!hooked.has(this)) {
          hooked.add(this);
          this.addEventListener('seeked', () => M.rec && M.seeked.push({ t: performance.now(), ct: desc.get.call(this) }));
        }
        if (M.rec) M.sets.push({ t: performance.now(), v, overlapped: this.seeking });
      }
      desc.set.call(this, v);
    },
  });
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...a) {
    if (M.rec) M.starts.push(performance.now());
    return start.apply(this, a);
  };
  if ('requestVideoFrameCallback' in HTMLVideoElement.prototype) {
    const rv = HTMLVideoElement.prototype.requestVideoFrameCallback;
    HTMLVideoElement.prototype.requestVideoFrameCallback = function (cb) {
      if (!M.rec || !isPreview(this)) return rv.call(this, cb);
      const rec = { t: performance.now(), done: null };
      M.rvfc.push(rec);
      return rv.call(this, (...a) => {
        rec.done = performance.now();
        cb(...a);
      });
    };
  }
  try {
    new PerformanceObserver((l) => l.getEntries().forEach((e) => M.rec && M.longtasks.push(e.duration))).observe({ type: 'longtask', buffered: false });
  } catch {
    /* not supported */
  }
  const loop = (ts) => {
    // Read after this frame's callbacks and style work, i.e. what was painted for the frame at `ts`.
    setTimeout(() => {
      if (!M.rec || !M.track) return;
      const el = document.querySelector(M.track.sel);
      if (!el) return;
      const r = el.getBoundingClientRect();
      M.frames.push({ t: ts, x: M.track.edge === 'right' ? r.right : r.left });
    }, 0);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (a, p) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  return +s[Math.min(s.length - 1, Math.floor(p * (s.length - 1) + 0.5))].toFixed(1);
};

async function openStudio(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 } });
  await ctx.addInitScript(INSTRUMENT);
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await page.goto(base + '/studio/?debug');
  await page.getByTestId('file-input').setInputFiles(file);
  await page.getByTestId('stage-canvas').waitFor({ timeout: 60_000 });
  await page.getByTestId('tab-audio').click();
  await page.getByTestId('audio-ok').waitFor({ timeout: 90_000 });
  if (throttle > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
  return { ctx, page, cdp };
}

async function setTrim(page, start, end) {
  await page.getByTestId('field-end').fill(String(end));
  await page.getByTestId('field-start').fill(String(start));
  await page.getByTestId('field-end').fill(String(end));
  await page.waitForFunction(([s, e]) => {
    const p = window.__raddaPlayer;
    return Math.abs(p.trimStart - s) < 0.002 && Math.abs(p.duration - (e - s)) < 0.002;
  }, [start, end]);
  await sleep(400);
}

async function readFrameIndex(page) {
  return page.evaluate(() => {
    const v = window.__raddaPlayer.source.video;
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(v, 0, 0);
    let n = 0;
    for (let k = 0; k < 10; k++) {
      const d = g.getImageData(8 + 34 * k + 14, 22, 1, 1).data;
      if (d[0] + d[1] + d[2] > 384) n |= 1 << k;
    }
    return n;
  });
}

async function scenario(browser, name, which, playing, nearEnd = false) {
  const { ctx, page, cdp } = await openStudio(browser);
  try {
    // Room on both sides so no move is clamped: selection 3–6 s of the clip.
    await setTrim(page, 3, nearEnd ? 8 : 6);
    const axis = Number(await page.getByTestId('timeline-track').getAttribute('data-axis'));
    const track = await page.getByTestId('timeline-track').boundingBox();
    const sBox = await page.getByTestId('trim-start').boundingBox();
    const eBox = await page.getByTestId('trim-end').boundingBox();
    const ruler = await page.getByTestId('ruler').boundingBox();
    const pxPerSec = track.width / axis;
    let x0, y0, sel, edge;
    if (which === 'both') [x0, y0, sel, edge] = [(sBox.x + sBox.width + eBox.x) / 2, sBox.y + sBox.height / 2, '[data-testid=trim-start]', 'right'];
    else if (which === 'start') [x0, y0, sel, edge] = [sBox.x + sBox.width / 2, sBox.y + sBox.height / 2, '[data-testid=trim-start]', 'right'];
    else if (which === 'end') [x0, y0, sel, edge] = [eBox.x + eBox.width / 2, eBox.y + eBox.height / 2, '[data-testid=trim-end]', 'left'];
    else [x0, y0, sel, edge] = [sBox.x + sBox.width + pxPerSec * 1.0, ruler.y + ruler.height / 2, '[data-testid=playhead]', 'left'];

    if (nearEnd) {
      // Start playing at 4.9 of the 5 s selection, like the recording.
      await page.evaluate(() => window.__raddaPlayer.seek(4.9));
      await sleep(300);
    }
    if (playing) {
      await page.getByTestId('play-toggle').click();
      // Near the end the clip may finish before a poll sees it playing: just give it a moment.
      if (nearEnd) await sleep(60);
      else {
        await page.waitForFunction(() => window.__raddaPlayer.playing);
        await sleep(400);
      }
    }
    const overlay0 = await page.evaluate(([s, e]) => {
      const r = document.querySelector(s).getBoundingClientRect();
      return e === 'right' ? r.right : r.left;
    }, [sel, edge]);
    const t0 = await page.evaluate(() => window.__raddaPlayer.t);
    const start0 = await page.evaluate(() => window.__raddaPlayer.trimStart);
    const dur0 = await page.evaluate(() => window.__raddaPlayer.duration);

    // Path: rapid back-and-forth, one move per 16.7 ms (60 Hz input), ±A px.
    const A = Math.round(pxPerSec * (which === 'seek' ? 0.9 : 1.2));
    const path = [];
    const seg = (a, b, n) => {
      for (let i = 1; i <= n; i++) path.push(a + ((b - a) * i) / n);
    };
    if (nearEnd) seg(0, A, 30);
    else {
      seg(0, A, 24);
      seg(A, -A, 40);
      seg(-A, A, 30);
      seg(A, 0, 16);
    }
    const mouse = (type, x) => cdp.send('Input.dispatchMouseEvent', { type, x, y: y0, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x0, y: y0, button: 'none', buttons: 0 });
    await mouse('mousePressed', x0);
    await sleep(50);
    await page.evaluate(([s, e]) => {
      Object.assign(window.__m, { rec: true, track: { sel: s, edge: e }, moves: [], frames: [], sets: [], seeked: [], starts: [], rvfc: [], longtasks: [] });
    }, [sel, edge]);
    if (profile) {
      await cdp.send('Profiler.enable');
      await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
      await cdp.send('Profiler.start');
    }
    const tStart = Date.now();
    const sent = [];
    for (let i = 0; i < path.length; i++) {
      const due = tStart + i * 16.7;
      const wait = due - Date.now();
      if (wait > 0) await sleep(wait);
      sent.push(mouse('mouseMoved', x0 + path[i]));
    }
    await Promise.all(sent);
    const releaseX = x0 + path[path.length - 1];
    const tRelease = await page.evaluate(() => performance.now());
    await mouse('mouseReleased', releaseX);
    // Let the preview settle (accurate frame, resumed playback).
    await sleep(1500);
    if (profile) {
      const { profile: prof } = await cdp.send('Profiler.stop');
      writeFileSync(`${profile}-${name}.cpuprofile`, JSON.stringify(prof));
    }
    const m = await page.evaluate(() => {
      const M = window.__m;
      M.rec = false;
      const p = window.__raddaPlayer;
      return { ...M, final: { trimStart: p.trimStart, duration: p.duration, t: p.t, playing: p.playing, ct: p.source.video.currentTime, seeking: p.source.video.seeking } };
    });
    const frameIdx = barcoded && !m.final.playing ? await readFrameIndex(page) : null;
    if (process.env.TRACE_SETS) console.log('sets after release', JSON.stringify(m.sets.filter((x) => x.t >= tRelease).map((x) => [Math.round(x.t - tRelease), +(+x.v).toFixed(3)])), 'final', JSON.stringify(m.final));

    // Expected overlay position for a move, and the preview times it may legitimately show.
    const sec = (dx) => dx / pxPerSec;
    // Where the overlay settles relative to the finger after release: 0 when the grabbed point stays
    // under the finger; non-zero when the handle jumps on grab. Latency is measured net of that offset.
    const late = m.frames.filter((f) => f.t > tRelease + 600);
    const grabOffset = late.length ? late[late.length - 1].x - (overlay0 + (releaseX - x0)) : 0;
    const targetX = (x) => overlay0 + (x - x0) + grabOffset;
    const previewTargets = (x) => {
      const d = sec(x - x0);
      if (which === 'both') return [start0 + d + t0, start0 + d];
      if (which === 'start') return [start0 + d, start0 + d + t0];
      if (which === 'end') return [start0 + dur0 + d - 1 / 30, start0 + dur0 + d, start0 + t0];
      return [start0 + (x - (sBox.x + sBox.width)) / pxPerSec];
    };
    const moves = m.moves;
    // Overlay latency: first painted frame that reflects move i (or a later one).
    const reflected = m.frames.map((f) => {
      for (let k = moves.length - 1; k >= 0; k--) if (moves[k].t <= f.t + 0.5 && Math.abs(f.x - targetX(moves[k].x)) <= 1.5) return k;
      return -1;
    });
    const lat = [];
    let never = 0;
    moves.forEach((mv, i) => {
      const f = m.frames.find((fr, j) => fr.t >= mv.t - 0.5 && reflected[j] >= i);
      if (f) lat.push(Math.max(0, f.t - mv.t));
      else never++;
    });
    // Preview lag: a seeked frame showing the target of move i (or a later one).
    const seekHit = m.seeked.map((s) => {
      for (let k = moves.length - 1; k >= 0; k--) if (moves[k].t <= s.t && previewTargets(moves[k].x).some((tt) => Math.abs(tt - s.ct) <= 1 / 30 + 0.002)) return k;
      return -1;
    });
    const lag = [];
    moves.forEach((mv, i) => {
      const s = m.seeked.find((sk, j) => sk.t >= mv.t && seekHit[j] >= i);
      if (s) lag.push(s.t - mv.t);
    });
    const afterRelease = m.seeked.filter((s) => s.t >= tRelease);
    const settle = afterRelease.length ? afterRelease[afterRelease.length - 1].t - tRelease : null;
    const during = (t) => t < tRelease;
    const expectStart = which === 'both' || which === 'start' ? start0 + sec(releaseX - x0) : start0;
    const expectDur = which === 'end' ? dur0 + sec(releaseX - x0) : which === 'start' ? dur0 - sec(releaseX - x0) : dur0;
    const res = {
      label,
      name,
      throttle,
      moves: moves.length,
      grabJumpPx: +grabOffset.toFixed(1),
      overlayLatencyMs: { p50: pct(lat, 0.5), p95: pct(lat, 0.95), max: pct(lat, 1), neverShown: never },
      previewLagMs: { p50: pct(lag, 0.5), p95: pct(lag, 0.95), framesShown: m.seeked.filter((s) => during(s.t)).length },
      seeks: { duringDrag: m.sets.filter((s) => during(s.t)).length, overlapped: m.sets.filter((s) => during(s.t) && s.overlapped).length },
      rvfcFallbacks: m.rvfc.filter((r) => r.done === null || r.done - r.t > 119).length + '/' + m.rvfc.length,
      playbackStartsDuringDrag: m.starts.filter(during).length,
      playbackStartsAfterRelease: m.starts.filter((t) => !during(t)).length,
      longTasksMs: Math.round(m.longtasks.reduce((a, b) => a + b, 0)),
      settleAfterReleaseMs: settle === null ? null : Math.round(settle),
      final: {
        trimStartErr: +(m.final.trimStart - expectStart).toFixed(3),
        durationErr: +(m.final.duration - expectDur).toFixed(3),
        playing: m.final.playing,
        wasPlaying: playing,
        previewErr: +(m.final.ct - (m.final.trimStart + m.final.t)).toFixed(3),
        frameErr: frameIdx === null ? null : +(frameIdx / 30 - Math.min(m.final.trimStart + m.final.t, 12 - 1 / 30)).toFixed(3),
        t: +m.final.t.toFixed(3),
      },
    };
    return res;
  } finally {
    await ctx.close();
  }
}

const browser = await chromium.launch();
const plan = [
  ['range-paused', 'both', false],
  ['range-playing', 'both', true],
  ['start-paused', 'start', false],
  ['start-playing', 'start', true],
  ['end-paused', 'end', false],
  ['end-playing', 'end', true],
  ['playhead-paused', 'seek', false],
  ['range-near-end-playing', 'both', true, true],
];
const results = [];
for (const p of plan) {
  if (only && !p[0].includes(only)) continue;
  const r = await scenario(browser, ...p);
  results.push(r);
  console.log(JSON.stringify(r));
}
await browser.close();
if (out) {
  mkdirSync(resolve(out, '..'), { recursive: true });
  writeFileSync(out, JSON.stringify(results, null, 2));
}
