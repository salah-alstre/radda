import type { LoadedSource } from './media';

/**
 * Sequential frame access for export. Seeking a <video> element once per output frame is the
 * slowest part of an export (each seek waits for a decode + paint). For videos WebCodecs can decode,
 * mediabunny decodes the selected interval once, in order, and hands out frames at the exact
 * output timestamps. Anything else (GIF, stills, codecs WebCodecs cannot decode) uses seekFrame.
 */
export interface FrameReader {
  /** Frame for output timestamps given in increasing order (source seconds). */
  at(t: number): Promise<CanvasImageSource | null>;
  readonly method: 'webcodecs' | 'seek';
  dispose(): void;
}

export async function openFrameReader(source: LoadedSource, times: number[]): Promise<FrameReader> {
  const seekReader: FrameReader = { at: (t) => source.seekFrame(t), method: 'seek', dispose: () => undefined };
  if (source.kind !== 'video' || times.length < 2 || typeof VideoDecoder === 'undefined') return seekReader;
  // ?frames=seek reproduces the v1 path (used for before/after measurements).
  if (new URLSearchParams(location.search).get('frames') === 'seek') return seekReader;
  let input: import('mediabunny').Input | null = null;
  try {
    const mb = await import('mediabunny');
    input = new mb.Input({ source: new mb.BlobSource(source.file), formats: mb.ALL_FORMATS });
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error('not decodable');
    const sink = new mb.CanvasSink(track, { width: source.width, height: source.height, fit: 'fill', poolSize: 3 });
    const it = sink.canvasesAtTimestamps(times)[Symbol.asyncIterator]();
    const inp = input;
    let k = 0;
    return {
      method: 'webcodecs',
      async at(t) {
        // Timestamps are consumed in order; a mismatch means the caller changed plans: fall back.
        if (Math.abs((times[k] ?? -1) - t) > 1e-6) return source.seekFrame(t);
        k++;
        const r = await it.next();
        if (r.done || !r.value) return source.seekFrame(t);
        return r.value.canvas as CanvasImageSource;
      },
      dispose() {
        void it.return?.(undefined);
        inp.dispose();
      },
    };
  } catch {
    input?.dispose();
    return seekReader;
  }
}
