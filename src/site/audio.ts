import { SAMPLE_RATE } from '../lib/types';

// One shared audio context for the whole page; a new play stops the previous one.
let ac: AudioContext | null = null;
let current: { src: AudioBufferSourceNode | null; stop: () => void } | null = null;

type AC = typeof AudioContext;
const AudioCtx: AC | undefined = typeof window === 'undefined' ? undefined : (window.AudioContext ?? (window as unknown as { webkitAudioContext?: AC }).webkitAudioContext);

/** Play a mixed sound; without Web Audio the sticker still animates for the same length. */
export function playSound(data: Float32Array, onEnd: () => void): { stop: () => void; startedAt: number } {
  current?.stop();
  if (!AudioCtx) {
    let done = false;
    const stop = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (current?.stop === stop) current = null;
      onEnd();
    };
    const timer = setTimeout(stop, (data.length / SAMPLE_RATE) * 1000);
    current = { src: null, stop };
    return { stop, startedAt: performance.now() };
  }
  ac ??= new AudioCtx();
  void ac.resume();
  const buf = ac.createBuffer(1, data.length, SAMPLE_RATE);
  buf.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
  const src = ac.createBufferSource();
  src.buffer = buf;
  src.connect(ac.destination);
  let done = false;
  const stop = () => {
    if (done) return;
    done = true;
    try {
      src.stop();
    } catch {
      /* already stopped */
    }
    src.disconnect();
    if (current?.src === src) current = null;
    onEnd();
  };
  src.onended = stop;
  src.start();
  current = { src, stop };
  return { stop, startedAt: performance.now() };
}


/** Play one of the studio's built-in effects (loaded on first use). */
export async function playEffect(id: string, onEnd: () => void) {
  const { effectPcm } = await import('../lib/effects');
  const pcm = effectPcm(id, SAMPLE_RATE);
  return pcm ? playSound(pcm.data, onEnd) : null;
}
