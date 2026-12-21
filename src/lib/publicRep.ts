// The public representation of a sticker (what a publication uploads), version 1:
//   sticker  the final MP4 exactly as exported (rendered composition: no source file, no pixels
//            outside the crop, no hidden layers or erased areas, only the trimmed mix; the
//            encoder writes no location or camera metadata)
//   poster   one frame of that MP4, ≤ 256 px, re-encoded from pixels (no metadata)
//   base     optional: the same render without the text layers the publisher chose to keep
//            editable, plus those layers as plain values (captions)
// Never uploaded: the project, its history, source files, names, paths, fonts files or ids.
import { FONTS } from './fonts';
import type { Caption, EditState } from './types';
import type { PublicCaption } from './communityTypes';
import { LIMITS } from './communityTypes';
import { newId as uid } from './id';

const BUILT_IN = new Set(FONTS.map((f) => f.id));

/** A text layer that can be shared as plain values without changing how it looks. */
function simpleText(c: Caption, duration: number) {
  if (c.kind && c.kind !== 'text') return false;
  if (!c.text.trim() || c.text.length > LIMITS.captionTextMax) return false;
  // Text drawn to cover something (█, ■, ●, emoji…) stays flattened: lifting it off the base
  // would reveal what it hides. Editable text must be mostly letters and digits.
  const chars = [...c.text.replace(/\s+/g, '')];
  if (chars.filter((ch) => /[\p{L}\p{N}]/u.test(ch)).length < chars.length * 0.6) return false;
  if (c.font && !BUILT_IN.has(c.font)) return false;
  if ((c.start ?? 0) > 0.01 || (c.end !== undefined && c.end < duration - 0.01)) return false;
  if (c.animOut || c.animLoop || c.color2 || c.shadow || c.glow || c.bg || c.italic) return false;
  if ((c.opacity ?? 1) < 1 || (c.spacing ?? 0) !== 0 || (c.lineHeight !== undefined && c.lineHeight !== 1.18)) return false;
  if (c.align && c.align !== 'center') return false;
  return true;
}

/**
 * The text layers that could stay editable, or null when this sticker cannot offer it (no visible
 * text, too many layers, or any visible text that uses timing, effects or an imported font — in
 * that case everything is posted flattened, as rendered).
 */
export function editableTexts(edit: EditState, duration: number): Caption[] | null {
  const texts = edit.captions.filter((c) => !c.hidden && (!c.kind || c.kind === 'text'));
  if (!texts.length || texts.length > LIMITS.captionsMax) return null;
  return texts.every((c) => simpleText(c, duration)) ? texts : null;
}

export function toPublicCaption(c: Caption): PublicCaption {
  const r = (v: number, d = 4) => Math.round(v * 10 ** d) / 10 ** d;
  return {
    text: c.text,
    x: r(c.x),
    y: r(c.y),
    size: r(c.size),
    color: c.color,
    strokeColor: c.strokeColor,
    stroke: r(c.stroke),
    rotation: r(c.rotation ?? 0, 2),
    font: c.font ?? 'tajawal',
    bold: c.bold !== false,
    animIn: c.animIn ?? null,
  };
}

const ANIMS = new Set(['fade', 'pop', 'slide', 'zoom', 'bounce']);
const HEX = /^#[0-9a-fA-F]{6}$/;
const clamp = (v: number, lo: number, hi: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo);

/** Back to an editor layer (values from the network are re-checked). */
export function fromPublicCaption(p: PublicCaption): Caption {
  return {
    id: uid(),
    kind: 'text',
    text: String(p.text).slice(0, LIMITS.captionTextMax),
    x: clamp(p.x, 0, 1),
    y: clamp(p.y, 0, 1),
    size: clamp(p.size, 0.03, 0.5),
    color: HEX.test(p.color) ? p.color : '#ffffff',
    strokeColor: HEX.test(p.strokeColor) ? p.strokeColor : '#000000',
    stroke: clamp(p.stroke, 0, 0.5),
    rotation: clamp(p.rotation, -180, 180),
    font: BUILT_IN.has(p.font) ? p.font : 'tajawal',
    bold: p.bold !== false,
    animIn: ANIMS.has(p.animIn ?? '') ? (p.animIn as Caption['animIn']) : null,
  };
}

const withTimeout = <T,>(p: Promise<T>, ms: number, signal?: AbortSignal) =>
  new Promise<T>((res, rej) => {
    const id = setTimeout(() => rej(new Error('poster-timeout')), ms);
    const abort = () => rej(new DOMException('aborted', 'AbortError'));
    signal?.addEventListener('abort', abort, { once: true });
    p.then(res, rej).finally(() => {
      clearTimeout(id);
      signal?.removeEventListener('abort', abort);
    });
  });

async function canvasToPoster(c: HTMLCanvasElement): Promise<Blob> {
  const blob = (type: string, q: number) => new Promise<Blob | null>((res) => c.toBlob(res, type, q));
  const webp = await blob('image/webp', 0.82);
  if (webp && webp.type === 'image/webp') return webp;
  // No WebP encoder (older Safari): PNG keeps transparency, JPEG would not.
  const png = await blob('image/png', 1);
  if (!png) throw new Error('poster');
  return png;
}

/** Poster frame of the exported MP4: drawn to a canvas and re-encoded (no metadata). Bounded in time. */
async function mp4Poster(mp4: Blob, size: number, signal?: AbortSignal): Promise<Blob> {
  const url = URL.createObjectURL(mp4);
  const v = document.createElement('video');
  try {
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.src = url;
    await withTimeout(
      new Promise<void>((res, rej) => {
        v.onloadeddata = () => res();
        v.onerror = () => rej(new Error('poster'));
      }),
      8000,
      signal,
    );
    const at = Math.min(0.4, (v.duration || 1) / 3);
    await withTimeout(
      new Promise<void>((res) => {
        v.onseeked = () => res();
        v.currentTime = at;
      }),
      5000,
      signal,
    );
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    c.getContext('2d')!.drawImage(v, 0, 0, size, size);
    return await canvasToPoster(c);
  } finally {
    v.removeAttribute('src');
    v.load();
    URL.revokeObjectURL(url);
  }
}

/** Poster of a transparent sticker: its first frame, alpha kept (WebP, or PNG without a WebP encoder). */
async function alphaPoster(webp: Blob, size: number, signal?: AbortSignal): Promise<Blob> {
  const bmp = await withTimeout(createImageBitmap(webp), 5000, signal);
  try {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    c.getContext('2d')!.drawImage(bmp, 0, 0, size, size);
    return await canvasToPoster(c);
  } finally {
    bmp.close();
  }
}

// One poster per exported file: picking "Public" prepares it ahead of the publish tap, and a retry
// reuses it.
const posters = new WeakMap<Blob, Promise<Blob>>();

/** The poster of an exported sticker (MP4 or transparent WebP), cached by file identity. */
export function makePoster(file: Blob, signal?: AbortSignal, size = 256): Promise<Blob> {
  let p = posters.get(file);
  if (!p) {
    p = file.type === 'image/webp' ? alphaPoster(file, size, signal) : mp4Poster(file, size, signal);
    p.catch(() => posters.delete(file));
    posters.set(file, p);
  }
  return p;
}
