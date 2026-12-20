// Validates community media on the server, from the bytes themselves (never the declared type).
// Work is bounded: size caps first, then container parsing and a packet count with a hard stop.
import { BufferSource, EncodedPacketSink, Input, MP4 } from 'mediabunny';
import { LIMITS, type MediaKind } from '../src/lib/communityTypes.ts';

export class MediaError extends Error {
  reason: string;
  constructor(reason: string) {
    super(reason);
    this.reason = reason;
  }
}

const MAX_FRAMES = 10 * 60 + 30;

const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));

/** Top-level MP4 boxes (size + type), bounded to the buffer. */
function topBoxes(b: Uint8Array): string[] {
  const out: string[] = [];
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let at = 0; at + 8 <= b.length && out.length < 64; ) {
    let size = dv.getUint32(at);
    const type = ascii(b, at + 4, 4);
    if (size === 1 && at + 16 <= b.length) size = Number(dv.getBigUint64(at + 8));
    if (size < 8 || at + size > b.length) throw new MediaError('mp4-structure');
    out.push(type);
    at += size;
  }
  return out;
}

function contains(b: Uint8Array, needle: string) {
  const n = [...needle].map((c) => c.charCodeAt(0));
  outer: for (let i = 0; i <= b.length - n.length; i++) {
    for (let j = 0; j < n.length; j++) if (b[i + j] !== n[j]) continue outer;
    return true;
  }
  return false;
}

export interface VideoInfo {
  durationMs: number;
  width: number;
  height: number;
  frames: number;
  hasSound: boolean;
}

/** Square H.264 (+ optional AAC) MP4, 64–1024 px, ≤ 10.5 s, ≤ 630 frames, no location metadata. */
export async function validateMp4(bytes: Uint8Array): Promise<VideoInfo> {
  if (bytes.length < 64 || bytes.length > LIMITS.stickerBytes) throw new MediaError('size');
  if (ascii(bytes, 4, 4) !== 'ftyp') throw new MediaError('not-mp4');
  const boxes = topBoxes(bytes);
  const allowed = new Set(['ftyp', 'moov', 'mdat', 'free', 'skip', 'wide', 'moof', 'mfra', 'sidx', 'styp']);
  if (!boxes.includes('moov') || boxes.some((t) => !allowed.has(t))) throw new MediaError('mp4-boxes');
  // GPS / user metadata atoms are refused (Radda's encoder never writes them).
  if (contains(bytes, '\u00A9xyz') || contains(bytes, 'loci')) throw new MediaError('metadata');

  const input = new Input({ source: new BufferSource(bytes), formats: [MP4] });
  try {
    const tracks = await input.getTracks();
    const video = tracks.filter((t) => t.isVideoTrack());
    const audio = tracks.filter((t) => t.isAudioTrack());
    if (video.length !== 1 || audio.length > 1 || tracks.length !== video.length + audio.length) throw new MediaError('tracks');
    const v = video[0];
    if (!v.isVideoTrack()) throw new MediaError('tracks');
    if (v.codec !== 'avc') throw new MediaError('video-codec');
    const w = v.displayWidth;
    const h = v.displayHeight;
    if (w !== h || w < 64 || w > 1024) throw new MediaError('dimensions');
    if (audio[0]) {
      const a = audio[0];
      if (!a.isAudioTrack() || a.codec !== 'aac' || a.numberOfChannels > 2 || a.sampleRate > 48000) throw new MediaError('audio-codec');
    }
    const duration = await input.computeDuration();
    if (!(duration > 0.1) || duration * 1000 > LIMITS.durationMs) throw new MediaError('duration');
    let frames = 0;
    const sink = new EncodedPacketSink(v);
    for await (const _p of sink.packets(undefined, undefined, { metadataOnly: true })) {
      void _p;
      if (++frames > MAX_FRAMES) throw new MediaError('frames');
    }
    if (!frames) throw new MediaError('frames');
    return { durationMs: Math.round(duration * 1000), width: w, height: h, frames, hasSound: !!audio[0] };
  } catch (e) {
    if (e instanceof MediaError) throw e;
    throw new MediaError('malformed');
  } finally {
    input.dispose?.();
  }
}

/** Poster image: PNG, JPEG or WebP, ≤ 512 px each side, ≤ 200 KB. Returns the real type. */
export function validateImage(b: Uint8Array): { type: string; width: number; height: number } {
  if (b.length < 32 || b.length > LIMITS.posterBytes) throw new MediaError('size');
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let type = '';
  let width = 0;
  let height = 0;
  if (b[0] === 0x89 && ascii(b, 1, 3) === 'PNG' && ascii(b, 12, 4) === 'IHDR') {
    type = 'image/png';
    width = dv.getUint32(16);
    height = dv.getUint32(20);
  } else if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') {
    type = 'image/webp';
    const chunk = ascii(b, 12, 4);
    if (chunk === 'VP8X') {
      width = 1 + (b[24] | (b[25] << 8) | (b[26] << 16));
      height = 1 + (b[27] | (b[28] << 8) | (b[29] << 16));
    } else if (chunk === 'VP8L') {
      const bits = dv.getUint32(21, true);
      width = (bits & 0x3fff) + 1;
      height = ((bits >> 14) & 0x3fff) + 1;
    } else if (chunk === 'VP8 ') {
      width = dv.getUint16(26, true) & 0x3fff;
      height = dv.getUint16(28, true) & 0x3fff;
    }
  } else if (b[0] === 0xff && b[1] === 0xd8) {
    type = 'image/jpeg';
    for (let at = 2; at + 9 < b.length; ) {
      if (b[at] !== 0xff) break;
      const marker = b[at + 1];
      const len = dv.getUint16(at + 2);
      if (marker >= 0xc0 && marker <= 0xc3) {
        height = dv.getUint16(at + 5);
        width = dv.getUint16(at + 7);
        break;
      }
      // EXIF/XMP (APP1) would carry camera or location data: refused.
      if (marker === 0xe1) throw new MediaError('metadata');
      at += 2 + len;
    }
  }
  if (!type) throw new MediaError('image-type');
  if (!width || !height || width > 512 || height > 512) throw new MediaError('dimensions');
  return { type, width, height };
}

export const EXT: Record<string, string> = { 'video/mp4': 'mp4', 'image/png': 'png', 'image/webp': 'webp', 'image/jpeg': 'jpg' };

export async function validate(kind: MediaKind, bytes: Uint8Array): Promise<{ type: string; info?: VideoInfo }> {
  if (kind === 'poster') return { type: validateImage(bytes).type };
  return { type: 'video/mp4', info: await validateMp4(bytes) };
}
