import type { Background, Caption, Crop, EditState, UserFont } from './types';
import { captionFont, prepareFonts } from './fonts';
import { kashida, layerState } from './motion';
import { selectionDuration } from './timeline';
import { applyAdjust, isNeutral } from './adjust';
import { LINE_SHAPES, SHAPE_ASPECT, traceShape } from './shapes';

// One renderer for preview and export. Nothing UI-only (speaker icon, guides,
// checkerboard) is ever drawn here, so it can never be burned into a file.

export const CAPTION_FONT = 'Tajawal';
const ARABIC = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
export const hasArabic = (s: string) => ARABIC.test(s);

export interface Scratch {
  masked: HTMLCanvasElement | OffscreenCanvas;
  layer: HTMLCanvasElement | OffscreenCanvas;
  silhouette: HTMLCanvasElement | OffscreenCanvas;
  /** Tiny canvas for the blurred-picture background. */
  tiny: HTMLCanvasElement | OffscreenCanvas;
  /** Picture + outline, the source of shadows and glow. */
  comp: HTMLCanvasElement | OffscreenCanvas;
}

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function makeCanvas(w: number, h: number): HTMLCanvasElement | OffscreenCanvas {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export function createScratch(): Scratch {
  const layer = makeCanvas(1, 1);
  // Adjustments read the layer back every frame: keep it CPU-side.
  layer.getContext('2d', { willReadFrequently: true });
  return { masked: makeCanvas(1, 1), layer, silhouette: makeCanvas(1, 1), tiny: makeCanvas(1, 1), comp: makeCanvas(1, 1) };
}

/** Decoded background images, keyed by the stored Blob. */
const bgBitmaps = new WeakMap<Blob, ImageBitmap>();
const bgPending = new WeakMap<Blob, Promise<void>>();

/** Decode the background image (if any) so drawing can stay synchronous. Await before exporting. */
export function prepareBackground(bg: Background | undefined): Promise<void> {
  const blob = bg?.kind === 'image' ? bg.image : null;
  if (!blob || bgBitmaps.has(blob)) return Promise.resolve();
  let p = bgPending.get(blob);
  if (!p) {
    p = createImageBitmap(blob).then(
      (b) => void bgBitmaps.set(blob, b),
      () => undefined,
    );
    bgPending.set(blob, p);
  }
  return p;
}

/** Source rectangle in source pixels after the crop. */
export function cropRect(crop: Crop | null | undefined, srcW: number, srcH: number) {
  if (!crop) return { x: 0, y: 0, w: srcW, h: srcH };
  return { x: crop.x * srcW, y: crop.y * srcH, w: Math.max(1, crop.w * srcW), h: Math.max(1, crop.h * srcH) };
}

function ctx2d(c: HTMLCanvasElement | OffscreenCanvas): Ctx2D {
  const ctx = c.getContext('2d') as Ctx2D | null;
  if (!ctx) throw new Error('canvas-2d-unavailable');
  return ctx;
}

function ensureSize(c: HTMLCanvasElement | OffscreenCanvas, w: number, h: number) {
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
}

/** Matrix that maps source pixels (logical size srcW x srcH) to output pixels. */
export function sourceMatrix(edit: EditState, size: number, srcW: number, srcH: number): DOMMatrix {
  const cr = cropRect(edit.crop, srcW, srcH);
  const base = edit.fit === 'fill' ? Math.max(size / cr.w, size / cr.h) : Math.min(size / cr.w, size / cr.h);
  const t = edit.transform;
  const s = base * t.scale;
  return new DOMMatrix()
    .translateSelf(size / 2 + t.x * size, size / 2 + t.y * size)
    .rotateSelf(t.rotation)
    .scaleSelf(s * (t.flipH ? -1 : 1), s * (t.flipV ? -1 : 1))
    .translateSelf(-(cr.x + cr.w / 2), -(cr.y + cr.h / 2));
}

export function baseScale(edit: EditState, size: number, srcW: number, srcH: number) {
  const cr = cropRect(edit.crop, srcW, srcH);
  const base = edit.fit === 'fill' ? Math.max(size / cr.w, size / cr.h) : Math.min(size / cr.w, size / cr.h);
  return base * edit.transform.scale;
}

function drawBackground(ctx: Ctx2D, size: number, bg: Background, src: CanvasImageSource | null, srcW: number, srcH: number, scratch: Scratch) {
  if (bg.kind === 'solid') {
    ctx.fillStyle = bg.color;
    ctx.fillRect(0, 0, size, size);
  } else if (bg.kind === 'gradient') {
    const a = ((bg.angle - 90) * Math.PI) / 180;
    const r = size / 2;
    const g = ctx.createLinearGradient(r - Math.cos(a) * r, r - Math.sin(a) * r, r + Math.cos(a) * r, r + Math.sin(a) * r);
    g.addColorStop(0, bg.color);
    g.addColorStop(1, bg.color2);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  } else if (bg.kind === 'blur' && src && srcW > 0 && srcH > 0) {
    // The picture itself, covering the square, softened by down- then up-scaling (same in every browser).
    const t = 24;
    ensureSize(scratch.tiny, t, t);
    const tc = ctx2d(scratch.tiny);
    const k = Math.max(t / srcW, t / srcH);
    tc.imageSmoothingEnabled = true;
    tc.imageSmoothingQuality = 'high';
    tc.clearRect(0, 0, t, t);
    tc.drawImage(src, (t - srcW * k) / 2, (t - srcH * k) / 2, srcW * k, srcH * k);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(scratch.tiny, -size * 0.05, -size * 0.05, size * 1.1, size * 1.1);
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.fillRect(0, 0, size, size);
    ctx.restore();
  } else if (bg.kind === 'image' && bg.image) {
    const bmp = bgBitmaps.get(bg.image);
    if (bmp) {
      const k = Math.max(size / bmp.width, size / bmp.height);
      ctx.drawImage(bmp, (size - bmp.width * k) / 2, (size - bmp.height * k) / 2, bmp.width * k, bmp.height * k);
    }
  }
}

/** Layout of a drawn caption in output pixels: centre, unrotated size, rotation (degrees). */
export interface CaptionBox {
  id: string;
  cx: number;
  cy: number;
  w: number;
  h: number;
  rot: number;
}

/** Point in output pixels → caption-local coordinates (origin at the centre, unrotated). */
export function toCaptionLocal(b: CaptionBox, x: number, y: number) {
  const a = (-b.rot * Math.PI) / 180;
  const dx = x - b.cx;
  const dy = y - b.cy;
  return { x: dx * Math.cos(a) - dy * Math.sin(a), y: dx * Math.sin(a) + dy * Math.cos(a) };
}

/** Hit test with an optional minimum size (for fingers): `minSide` in output pixels. */
export function hitCaption(b: CaptionBox, x: number, y: number, minSide = 0) {
  const l = toCaptionLocal(b, x, y);
  return Math.abs(l.x) <= Math.max(b.w, minSide) / 2 && Math.abs(l.y) <= Math.max(b.h, minSide) / 2;
}

/** Axis-aligned extent of a rotated caption box (for alignment). */
export function captionExtent(b: CaptionBox) {
  const a = (b.rot * Math.PI) / 180;
  const c = Math.abs(Math.cos(a));
  const s = Math.abs(Math.sin(a));
  return { w: b.w * c + b.h * s, h: b.w * s + b.h * c };
}

export interface DrawOptions {
  /** Fill colour behind the sticker (MP4 matte). null keeps transparency. */
  background: string | null;
  mask: HTMLCanvasElement | OffscreenCanvas | null;
  scratch: Scratch;
  /** Receives caption hit boxes in output pixels (preview only uses them). */
  boxes?: CaptionBox[];
  /** Seconds from the sticker start for timed/animated layers; undefined = every layer at rest. */
  time?: number;
  /** Layer drawn at rest whatever the time (being edited while paused). */
  rest?: string | null;
}

/**
 * Draw one composed frame.
 * @param src current source frame (image, video element or frame canvas)
 * @param srcW,srcH logical source size (the mask has the same size)
 */
export function drawComposition(
  ctx: Ctx2D,
  size: number,
  src: CanvasImageSource | null,
  srcW: number,
  srcH: number,
  edit: EditState,
  opts: DrawOptions,
) {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, size, size);
  if (opts.background) {
    ctx.fillStyle = opts.background;
    ctx.fillRect(0, 0, size, size);
  }
  if (edit.background && edit.background.kind !== 'none') drawBackground(ctx, size, edit.background, src, srcW, srcH, opts.scratch);

  if (src && srcW > 0 && srcH > 0) {
    const { scratch } = opts;
    let drawable: CanvasImageSource = src;
    if (opts.mask) {
      ensureSize(scratch.masked, srcW, srcH);
      const m = ctx2d(scratch.masked);
      m.globalCompositeOperation = 'copy';
      m.drawImage(src, 0, 0, srcW, srcH);
      m.globalCompositeOperation = 'destination-in';
      m.drawImage(opts.mask, 0, 0, srcW, srcH);
      m.globalCompositeOperation = 'source-over';
      drawable = scratch.masked;
    }

    ensureSize(scratch.layer, size, size);
    const l = ctx2d(scratch.layer);
    l.setTransform(1, 0, 0, 1, 0, 0);
    l.clearRect(0, 0, size, size);
    l.imageSmoothingQuality = 'high';
    l.setTransform(sourceMatrix(edit, size, srcW, srcH));
    if (edit.crop) {
      const cr = cropRect(edit.crop, srcW, srcH);
      l.save();
      l.beginPath();
      l.rect(cr.x, cr.y, cr.w, cr.h);
      l.clip();
      l.drawImage(drawable, 0, 0, srcW, srcH);
      l.restore();
    } else l.drawImage(drawable, 0, 0, srcW, srcH);
    l.setTransform(1, 0, 0, 1, 0, 0);
    if (edit.adjust && !isNeutral(edit.adjust)) {
      const img = l.getImageData(0, 0, size, size);
      applyAdjust(img.data, size, size, edit.adjust, size / 512);
      l.putImageData(img, 0, 0);
    }
    const fx = edit.effects;
    const glow = !!fx?.glow.enabled && fx.glow.size > 0;
    const shadow = !!fx?.shadow.enabled;
    const outline = edit.outline.enabled && edit.outline.width > 0;
    // The picture as it will look: outline ring + picture, in one layer.
    let pic: HTMLCanvasElement | OffscreenCanvas = scratch.layer;
    if (outline) {
      ensureSize(scratch.silhouette, size, size);
      const sil = ctx2d(scratch.silhouette);
      sil.globalCompositeOperation = 'copy';
      sil.drawImage(scratch.layer, 0, 0);
      sil.globalCompositeOperation = 'source-in';
      sil.fillStyle = edit.outline.color;
      sil.fillRect(0, 0, size, size);
      sil.globalCompositeOperation = 'source-over';
      ensureSize(scratch.comp, size, size);
      const cc = ctx2d(scratch.comp);
      cc.setTransform(1, 0, 0, 1, 0, 0);
      cc.clearRect(0, 0, size, size);
      const r = (edit.outline.width * size) / 512;
      const steps = Math.max(12, Math.min(32, Math.round(r * 3)));
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        cc.drawImage(scratch.silhouette, Math.cos(a) * r, Math.sin(a) * r);
      }
      // Fill any pinholes in the ring for thick outlines.
      if (r > 6) {
        for (let i = 0; i < steps; i++) {
          const a = ((i + 0.5) / steps) * Math.PI * 2;
          cc.drawImage(scratch.silhouette, Math.cos(a) * r * 0.6, Math.sin(a) * r * 0.6);
        }
      }
      cc.drawImage(scratch.layer, 0, 0);
      pic = scratch.comp;
    }
    ctx.globalAlpha = Math.max(0, Math.min(1, edit.opacity ?? 1));
    // Glow and drop shadow: the shadow of the picture drawn far off-canvas, so only the shadow lands.
    const shadowPass = (color: string, blur: number, dx: number, dy: number, times: number) => {
      const off = size * 4;
      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = blur;
      ctx.shadowOffsetX = dx + off;
      ctx.shadowOffsetY = dy;
      for (let i = 0; i < times; i++) ctx.drawImage(pic, -off, 0);
      ctx.restore();
    };
    const k = size / 512;
    if (glow) shadowPass(fx!.glow.color, fx!.glow.size * k, 0, 0, Math.max(1, Math.round(fx!.glow.strength)));
    if (shadow) shadowPass(hexToRgba(fx!.shadow.color, fx!.shadow.opacity), fx!.shadow.blur * k, fx!.shadow.x * k, fx!.shadow.y * k, 1);
    ctx.drawImage(pic, 0, 0);
    ctx.globalAlpha = 1;
  }

  if (opts.boxes) opts.boxes.length = 0;
  const lo = { boxes: opts.boxes, fonts: edit.fonts, time: opts.time, duration: selectionDuration(edit), rest: opts.rest };
  for (const c of edit.captions) drawCaption(ctx, size, c, lo);
  ctx.restore();
}

export function hexToRgba(hex: string, a: number) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  const n = m ? parseInt(m[1], 16) : 0;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a))})`;
}

export const EMOJI_FONT = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", "Twemoji Mozilla", sans-serif';

export interface LayerDrawOptions {
  boxes?: CaptionBox[];
  fonts?: UserFont[];
  /** Seconds from the sticker start; undefined draws every layer at rest. */
  time?: number;
  /** Sticker duration (needed with `time`). */
  duration?: number;
  /** A layer drawn at rest whatever the time (the one being edited); faded when outside its window. */
  rest?: string | null;
}

const graphemes = (s: string): string[] => {
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: object) => { segment(s: string): Iterable<{ segment: string }> } }).Segmenter;
  return Seg ? Array.from(new Seg(undefined, { granularity: 'grapheme' }).segment(s), (x) => x.segment) : Array.from(s);
};

interface LineLayout {
  text: string;
  width: number;
  /** Per-grapheme advances when Latin letter spacing is drawn by hand. */
  glyphs?: { g: string; w: number }[];
}

/** Draw one layer (text, shape or emoji) and record its box. Preview and every export use this. */
export function drawCaption(ctx: Ctx2D, size: number, c: Caption, o: LayerDrawOptions = {}) {
  if (c.hidden) return;
  const kind = c.kind ?? 'text';
  const text = kind === 'text' ? c.text.replace(/\s+$/, '').replace(/^\n+/, '') : c.text.trim();
  if (kind !== 'shape' && !text.trim()) return;
  const D = o.duration ?? 0;
  let st = layerState(c, o.time, D);
  let ghost = false;
  if (o.rest && o.rest === c.id) {
    ghost = !st;
    st = layerState(c, undefined, D);
  }
  if (!st || st.alpha <= 0.001 || st.scale <= 0.001) return;

  const cx = (c.x + st.dx) * size;
  const cy = (c.y + st.dy) * size;
  const rot = (c.rotation ?? 0) + st.rot;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, c.opacity ?? 1)) * st.alpha * (ghost ? 0.35 : 1);
  // Same transform for preview and export: translate to the centre, rotate, scale, draw around (0,0).
  ctx.translate(cx, cy);
  if (rot) ctx.rotate((rot * Math.PI) / 180);
  if (st.scale !== 1) ctx.scale(st.scale, st.scale);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const push = (w: number, h: number) => o.boxes?.push({ id: c.id, cx, cy, w: w * st.scale, h: h * st.scale, rot });

  if (kind === 'shape' && c.shape) {
    const h = Math.max(6, c.size * size);
    const w = h * SHAPE_ASPECT[c.shape];
    const lineOnly = LINE_SHAPES.includes(c.shape);
    traceShape(ctx, c.shape, w, h);
    if (!lineOnly) {
      ctx.fillStyle = c.color;
      ctx.fill();
    }
    const lw = lineOnly ? Math.max(2, h * 0.09 * (0.5 + c.stroke * 2)) : c.stroke * h * 0.25;
    if (lw > 0) {
      ctx.lineWidth = lw;
      ctx.strokeStyle = lineOnly ? c.color : c.strokeColor;
      ctx.stroke();
    }
    const pad = lw / 2 + 2;
    push(w + pad * 2, h + pad * 2);
    ctx.restore();
    return;
  }

  const px = Math.max(6, c.size * size);
  if (kind === 'emoji') {
    ctx.font = `${px}px ${EMOJI_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = c.color;
    ctx.fillText(text, 0, 0);
    const w = ctx.measureText(text).width;
    push(w + 8, px * 1.18 + 8);
    ctx.restore();
    return;
  }

  ctx.font = captionFont(c, px, o.fonts);
  ctx.textBaseline = 'middle';
  // Canvas shapes Arabic itself; direction only decides bidi ordering of mixed runs.
  ctx.direction = hasArabic(text) ? 'rtl' : 'ltr';
  ctx.miterLimit = 2;
  const spacing = Math.max(-0.2, Math.min(1, c.spacing ?? 0)) * px;
  const tatweel = spacing > 0.5 ? ctx.measureText('\u0640').width : 0;
  const lines: LineLayout[] = text.split('\n').map((raw) => {
    if (Math.abs(spacing) < 0.5 || !raw) return { text: raw, width: ctx.measureText(raw).width };
    if (hasArabic(raw)) {
      // Stretch the joins (kashida) instead of cutting letters apart; negative spacing is ignored for Arabic.
      const s = spacing > 0 && tatweel > 0 ? kashida(raw, Math.round(spacing / tatweel)) : raw;
      return { text: s, width: ctx.measureText(s).width };
    }
    const glyphs = graphemes(raw).map((g) => ({ g, w: ctx.measureText(g).width }));
    const width = glyphs.reduce((a, g) => a + g.w, 0) + spacing * Math.max(0, glyphs.length - 1);
    return { text: raw, width, glyphs };
  });
  const lh = px * Math.max(0.6, Math.min(3, c.lineHeight ?? 1.18));
  const maxW = Math.max(1, ...lines.map((l) => l.width));
  const blockH = lines.length * lh;
  const align = c.align ?? 'center';
  const strokeW = c.stroke * px;

  // Text box behind the words.
  let boxW = maxW + strokeW;
  let boxH = blockH + strokeW * 0.5;
  if (c.bg && c.bg.opacity > 0) {
    const pad = Math.max(0, c.bg.pad) * px;
    boxW = maxW + pad * 2;
    boxH = blockH + pad * 1.2;
    const r = Math.max(0, Math.min(1, c.bg.radius)) * Math.min(boxW, boxH) * 0.5;
    ctx.save();
    ctx.globalAlpha *= Math.max(0, Math.min(1, c.bg.opacity));
    ctx.fillStyle = c.bg.color;
    ctx.beginPath();
    ctx.roundRect(-boxW / 2, -boxH / 2, boxW, boxH, r);
    ctx.fill();
    ctx.restore();
  }

  // Fill: solid or a gradient across the text block.
  let fill: string | CanvasGradient = c.color;
  if (c.color2) {
    const a = ((c.gradAngle ?? 90) * Math.PI) / 180;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const L = Math.abs(dx) * (maxW / 2) + Math.abs(dy) * (blockH / 2) || 1;
    const g = ctx.createLinearGradient(-dx * L, -dy * L, dx * L, dy * L);
    g.addColorStop(0, c.color);
    g.addColorStop(1, c.color2);
    fill = g;
  }

  const lineX = (l: LineLayout) => (align === 'left' ? -maxW / 2 : align === 'right' ? maxW / 2 - l.width : -l.width / 2);
  const drawLines = (withStroke: boolean, withFill: boolean) => {
    lines.forEach((l, i) => {
      if (!l.text) return;
      const y = (i - (lines.length - 1) / 2) * lh;
      const x0 = lineX(l);
      const draw = (s: string, x: number) => {
        if (withStroke && strokeW > 0) ctx.strokeText(s, x, y);
        if (withFill) ctx.fillText(s, x, y);
      };
      if (l.glyphs) {
        ctx.textAlign = 'left';
        let x = x0;
        // Hand-spaced Latin: strokes first so a thick outline never covers the next letter's fill.
        if (withStroke && strokeW > 0) {
          for (const g of l.glyphs) {
            ctx.strokeText(g.g, x, y);
            x += g.w + spacing;
          }
          x = x0;
        }
        if (withFill)
          for (const g of l.glyphs) {
            ctx.fillText(g.g, x, y);
            x += g.w + spacing;
          }
      } else {
        ctx.textAlign = 'left';
        // Left-aligned drawing from the measured start keeps alignment exact in both directions.
        ctx.direction = 'ltr';
        if (hasArabic(l.text)) ctx.direction = 'rtl';
        if (ctx.direction === 'rtl') {
          ctx.textAlign = 'right';
          draw(l.text, x0 + l.width);
        } else draw(l.text, x0);
      }
    });
  };
  ctx.lineWidth = strokeW;
  ctx.strokeStyle = c.strokeColor;
  ctx.fillStyle = fill;

  // Glow and shadow are drawn as the shadow of the letters (shadow units do not follow the transform).
  const k = st.scale;
  if (c.glow && c.glow.size > 0) {
    ctx.save();
    ctx.shadowColor = c.glow.color;
    ctx.shadowBlur = c.glow.size * px * k;
    ctx.fillStyle = c.glow.color;
    ctx.strokeStyle = c.glow.color;
    drawLines(true, true);
    drawLines(true, true);
    ctx.restore();
  }
  if (c.shadow) {
    ctx.save();
    ctx.shadowColor = c.shadow.color;
    ctx.shadowBlur = Math.max(0, c.shadow.blur) * px * k;
    ctx.shadowOffsetX = c.shadow.x * px * k;
    ctx.shadowOffsetY = c.shadow.y * px * k;
    drawLines(true, true);
    ctx.restore();
  }
  drawLines(true, false);
  drawLines(false, true);
  const pad = 4;
  push(Math.max(boxW, maxW + strokeW) + pad * 2, Math.max(boxH, blockH + strokeW * 0.5) + pad * 2);
  ctx.restore();
}

let fontsReady: Promise<void> | null = null;
/** Wait for the bundled Arabic font before any drawing that ends up in a file. */
export function waitForFonts(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return Promise.resolve();
  fontsReady ??= Promise.all([
    document.fonts.load(`800 48px ${CAPTION_FONT}`, 'ردّة Radda'),
    document.fonts.load(`500 16px ${CAPTION_FONT}`, 'ردّة'),
  ]).then(() => document.fonts.ready.then(() => undefined));
  return fontsReady;
}

/** Everything a file render needs loaded first: the fonts the layers use and any background image. */
export function prepareAssets(edit: EditState): Promise<void> {
  return Promise.all([waitForFonts().then(() => prepareFonts(edit)), prepareBackground(edit.background)]).then(() => undefined);
}
