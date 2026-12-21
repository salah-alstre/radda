// Plays a transparent sticker (WebP with real alpha, still or animated) together with its sound,
// which is a separate file: WebP cannot carry sound. The picture follows the sound's own clock, so
// the two stay in step. Frames are decoded with ImageDecoder where the browser has it; elsewhere the
// animated image is restarted when the sound starts. Nothing is drawn behind the sticker except the
// chosen preview backdrop (never part of any file).
import { useEffect, useRef, useState } from 'react';
import { inspectWebp } from '../lib/inspect';
import { cx } from './ui';

export type Backdrop = 'checker' | 'dark' | 'light';

type Decoder = {
  decode(o: { frameIndex: number }): Promise<{ image: VideoFrame }>;
  tracks: { ready: Promise<void> };
  close(): void;
};

async function bytesOf(src: Blob | string, signal: AbortSignal) {
  const blob = typeof src === 'string' ? await (await fetch(src, { signal, credentials: 'same-origin' })).blob() : src;
  return new Uint8Array(await blob.arrayBuffer());
}

const BACKDROP: Record<Backdrop, string> = { checker: 'checker', dark: 'bg-[#101413]', light: 'bg-[#f4f6f5]' };

/**
 * Controlled player: `playing` starts the sound and the picture from the beginning; `onEnded` fires
 * when the sticker has played once. Paused, it shows the first frame.
 */
export function AlphaPlayer({ visual, sound, playing, onEnded, backdrop = 'checker', className, testid = 'alpha-player' }: { visual: Blob | string; sound: Blob | string | null; playing: boolean; onEnded?: () => void; backdrop?: Backdrop; className?: string; testid?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const [mode, setMode] = useState<'loading' | 'decoder' | 'img' | 'static' | 'error'>('loading');
  const [imgUrl, setImgUrl] = useState<string | null>(null);
  const [soundUrl, setSoundUrl] = useState<string | null>(null);
  const [run, setRun] = useState(0);
  const st = useRef<{ dec: Decoder | null; starts: number[]; total: number; shown: number; busy: boolean; bmp: ImageBitmap | null }>({ dec: null, starts: [0], total: 0, shown: -1, busy: false, bmp: null });
  const endedRef = useRef(onEnded);
  endedRef.current = onEnded;

  // Object URLs for local files; plain URLs for published media.
  useEffect(() => {
    const u = typeof visual === 'string' ? visual : URL.createObjectURL(visual);
    setImgUrl(u);
    return () => void (typeof visual !== 'string' && URL.revokeObjectURL(u));
  }, [visual]);
  useEffect(() => {
    if (!sound) return setSoundUrl(null);
    const u = typeof sound === 'string' ? sound : URL.createObjectURL(sound);
    setSoundUrl(u);
    return () => void (typeof sound !== 'string' && URL.revokeObjectURL(u));
  }, [sound]);

  const draw = (img: CanvasImageSource) => {
    const c = canvas.current;
    if (!c) return;
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
  };

  const showFrame = async (i: number) => {
    const s = st.current;
    if (!s.dec || s.busy || s.shown === i) return;
    s.busy = true;
    try {
      const { image } = await s.dec.decode({ frameIndex: i });
      draw(image);
      image.close();
      s.shown = i;
      // Which frame is on screen, for tests and diagnostics (no re-render).
      box.current?.setAttribute('data-frame', String(i));
    } catch {
      /* decoder closed while switching sources */
    } finally {
      s.busy = false;
    }
  };

  // Read the file once: frame timing from the bytes, then the decoder (or the image fallback).
  useEffect(() => {
    const ac = new AbortController();
    const s = st.current;
    setMode('loading');
    void (async () => {
      try {
        const b = await bytesOf(visual, ac.signal);
        if (ac.signal.aborted) return;
        const info = inspectWebp(b);
        const starts = [0];
        for (const d of info.durations) starts.push(starts[starts.length - 1] + d);
        s.starts = starts;
        s.total = starts[starts.length - 1];
        s.shown = -1;
        const ID = (globalThis as unknown as { ImageDecoder?: new (o: { data: Uint8Array; type: string }) => Decoder }).ImageDecoder;
        if (!info.animated) {
          const bmp = await createImageBitmap(new Blob([b as BlobPart], { type: 'image/webp' }));
          if (ac.signal.aborted) return bmp.close();
          s.bmp?.close();
          s.bmp = bmp;
          draw(bmp);
          setMode('static');
        } else if (ID) {
          const dec = new ID({ data: b, type: 'image/webp' });
          await dec.tracks.ready;
          if (ac.signal.aborted) return dec.close();
          s.dec = dec;
          setMode('decoder');
          await showFrame(0);
        } else setMode('img');
      } catch {
        if (!ac.signal.aborted) setMode('error');
      }
    })();
    return () => {
      ac.abort();
      s.dec?.close();
      s.dec = null;
      s.bmp?.close();
      s.bmp = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visual]);

  // Playback: the sound's clock drives the picture; without sound, the page clock does.
  useEffect(() => {
    if (!playing || mode === 'loading' || mode === 'error') return;
    const s = st.current;
    const a = audio.current;
    let raf = 0;
    let done = false;
    const t0 = performance.now();
    if (mode === 'img') setRun((n) => n + 1); // restarts the animated image with the sound
    if (a && soundUrl) {
      a.currentTime = 0;
      void a.play().catch(() => undefined);
    }
    const end = () => {
      if (done) return;
      done = true;
      endedRef.current?.();
    };
    const tick = () => {
      const soundOn = a && soundUrl && !a.paused;
      const ms = soundOn ? a.currentTime * 1000 : performance.now() - t0;
      const total = s.total || 0;
      box.current?.setAttribute('data-clock', String(Math.round(ms)));
      if (mode === 'decoder' && total > 0) {
        const at = ms % total;
        let i = 0;
        while (i + 1 < s.starts.length - 1 && s.starts[i + 1] <= at) i++;
        void showFrame(i);
      }
      const soundEnded = a && soundUrl ? a.ended || (a.paused && ms > 200) : false;
      if (soundEnded || (!soundUrl && total > 0 && ms >= total) || (!soundUrl && !total && ms >= 3000)) return end();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      a?.pause();
      if (mode === 'decoder') {
        s.shown = -1;
        void showFrame(0);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, mode, soundUrl]);

  return (
    <div ref={box} className={cx('relative aspect-square overflow-hidden', BACKDROP[backdrop], className)} data-testid={testid} data-mode={mode} data-playing={playing ? '1' : '0'}>
      {mode === 'img' && imgUrl ? <img key={run} src={imgUrl} alt="" className="absolute inset-0 h-full w-full object-contain" draggable={false} /> : <canvas ref={canvas} width={512} height={512} className="absolute inset-0 h-full w-full" />}
      {soundUrl && <audio ref={audio} src={soundUrl} preload="auto" className="hidden" onEnded={() => undefined} />}
    </div>
  );
}
