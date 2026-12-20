/// <reference lib="webworker" />
import { processSamples } from '../lib/audioMix';
import type { AudioSettings } from '../lib/types';

// Heavy sound processing (noise reduction, pitch/speed, voice effects, EQ) off the main thread,
// so moving a slider while the sound plays never freezes the page. Same code as the mixer.

interface Req {
  id: number;
  slice: Float32Array;
  pcmRate: number;
  settings: AudioSettings;
  sampleRate: number;
}

self.onmessage = (ev: MessageEvent<Req>) => {
  const { id, slice, pcmRate, settings, sampleRate } = ev.data;
  try {
    const res = processSamples(slice, pcmRate, settings, sampleRate);
    (self as DedicatedWorkerGlobalScope).postMessage({ id, data: res.data, period: res.period }, [res.data.buffer]);
  } catch (e) {
    (self as DedicatedWorkerGlobalScope).postMessage({ id, error: String(e) });
  }
};
