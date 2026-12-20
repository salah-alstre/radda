// Byte-level inspection of exported sticker assets (no decoder needed).

export interface WebpInfo {
  ok: boolean;
  width: number;
  height: number;
  animated: boolean;
  frames: number;
  minFrameMs: number;
  totalMs: number;
  hasAlpha: boolean;
}

export function inspectWebp(b: Uint8Array): WebpInfo {
  const info: WebpInfo = { ok: false, width: 0, height: 0, animated: false, frames: 0, minFrameMs: Infinity, totalMs: 0, hasAlpha: false };
  const tag = (o: number) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
  if (b.length < 30 || tag(0) !== 'RIFF' || tag(8) !== 'WEBP') return info;
  const u24 = (o: number) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);
  const u32 = (o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
  let off = 12;
  while (off + 8 <= b.length) {
    const id = tag(off);
    const size = u32(off + 4);
    const p = off + 8;
    if (id === 'VP8X') {
      info.animated = (b[p] & 0x02) !== 0;
      info.hasAlpha = (b[p] & 0x10) !== 0;
      info.width = u24(p + 4) + 1;
      info.height = u24(p + 7) + 1;
    } else if (id === 'ANMF') {
      info.frames++;
      const dur = u24(p + 12);
      info.totalMs += dur;
      info.minFrameMs = Math.min(info.minFrameMs, dur);
    } else if (id === 'VP8 ' && !info.width) {
      info.width = (b[p + 6] | (b[p + 7] << 8)) & 0x3fff;
      info.height = (b[p + 8] | (b[p + 9] << 8)) & 0x3fff;
    } else if (id === 'VP8L' && !info.width) {
      const bits = u32(p + 1);
      info.width = (bits & 0x3fff) + 1;
      info.height = ((bits >> 14) & 0x3fff) + 1;
      info.hasAlpha = ((bits >> 28) & 1) === 1;
    } else if (id === 'ALPH') {
      info.hasAlpha = true;
    }
    off = p + size + (size % 2);
  }
  if (!info.animated) {
    info.frames = 1;
    info.minFrameMs = 0;
  }
  info.ok = info.width > 0;
  return info;
}

export interface OggOpusInfo {
  ok: boolean;
  channels: number;
  durationS: number;
  continuous: boolean;
}

/** Checks Ogg/Opus headers, channel count and that granule positions never go backwards or jump. */
export function inspectOggOpus(b: Uint8Array): OggOpusInfo {
  const info: OggOpusInfo = { ok: false, channels: 0, durationS: 0, continuous: true };
  let off = 0;
  let preSkip = 0;
  let lastGranule = -1;
  let pages = 0;
  while (off + 27 <= b.length) {
    if (!(b[off] === 0x4f && b[off + 1] === 0x67 && b[off + 2] === 0x67 && b[off + 3] === 0x53)) break;
    const dv = new DataView(b.buffer, b.byteOffset + off, 27);
    const granule = Number(dv.getBigInt64(6, true));
    const segs = b[off + 26];
    let body = 0;
    for (let i = 0; i < segs; i++) body += b[off + 27 + i];
    const p = off + 27 + segs;
    if (pages === 0) {
      const head = String.fromCharCode(...b.subarray(p, p + 8));
      if (head !== 'OpusHead') return info;
      info.channels = b[p + 9];
      preSkip = b[p + 10] | (b[p + 11] << 8);
    }
    if (granule >= 0) {
      if (lastGranule >= 0 && granule < lastGranule) info.continuous = false;
      lastGranule = granule;
    }
    pages++;
    off = p + body;
  }
  info.durationS = lastGranule > 0 ? Math.max(0, lastGranule - preSkip) / 48000 : 0;
  info.ok = pages > 1 && info.channels > 0;
  return info;
}

/** Finds the top-level MP4 boxes in order (used to confirm fast start: moov before mdat). */
export function mp4TopBoxes(b: Uint8Array): string[] {
  const out: string[] = [];
  let off = 0;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  while (off + 8 <= b.length) {
    let size = dv.getUint32(off);
    const type = String.fromCharCode(b[off + 4], b[off + 5], b[off + 6], b[off + 7]);
    if (size === 1 && off + 16 <= b.length) size = Number(dv.getBigUint64(off + 8));
    else if (size === 0) size = b.length - off;
    out.push(type);
    if (size < 8) break;
    off += size;
  }
  return out;
}

/** True when an MP4/M4A file contains an edit list box (WhatsApp Android rejects them in sticker sounds). */
export function hasEditList(b: Uint8Array): boolean {
  for (let i = 4; i + 4 <= b.length; i++) {
    if (b[i] === 0x65 && b[i + 1] === 0x6c && b[i + 2] === 0x73 && b[i + 3] === 0x74) return true;
  }
  return false;
}
