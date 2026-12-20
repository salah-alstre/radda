import type { Caption } from './types';
import { captionExtent, type CaptionBox } from './compose';

/** Snap distance in output pixels (512 canvas). */
export const SNAP_PX = 8;
/** Rotation snaps to multiples of 45° within this many degrees. */
export const SNAP_DEG = 4;
/** Margin kept by edge alignment, as a fraction of the canvas. */
export const ALIGN_MARGIN = 0.04;

export interface Guides {
  /** Vertical guide x (output px). */
  v?: number;
  /** Horizontal guide y (output px). */
  h?: number;
}

/**
 * Snap a dragged layer centre (output px) to the canvas centre and to other layers' centres.
 * Returns the snapped centre and the guides to draw.
 */
export function snapCentre(x: number, y: number, size: number, others: CaptionBox[], disabled = false): { x: number; y: number; guides: Guides } {
  if (disabled) return { x, y, guides: {} };
  const xs = [size / 2, ...others.map((b) => b.cx)];
  const ys = [size / 2, ...others.map((b) => b.cy)];
  const guides: Guides = {};
  let bx = SNAP_PX + 1;
  for (const c of xs) {
    const d = Math.abs(c - x);
    if (d <= SNAP_PX && d < bx) {
      bx = d;
      guides.v = c;
    }
  }
  let by = SNAP_PX + 1;
  for (const c of ys) {
    const d = Math.abs(c - y);
    if (d <= SNAP_PX && d < by) {
      by = d;
      guides.h = c;
    }
  }
  return { x: guides.v ?? x, y: guides.h ?? y, guides };
}

/** Normalise to (-180, 180] and snap near multiples of 45°. `step` forces coarse steps (e.g. Shift = 15°). */
export function snapRotation(deg: number, step = 0): number {
  let d = ((((deg + 180) % 360) + 360) % 360) - 180;
  if (d === -180) d = 180;
  if (step > 0) return Math.round(d / step) * step;
  const near = Math.round(d / 45) * 45;
  return Math.abs(near - d) <= SNAP_DEG ? (near === -180 ? 180 : near) : Math.round(d * 10) / 10;
}

export const MIN_TEXT = 0.03;
export const MAX_TEXT = 0.5;
export const clampSize = (s: number) => Math.min(MAX_TEXT, Math.max(MIN_TEXT, s));

/** Move a layer one step up (towards the viewer) or down; array order is drawing order. */
export function reorder(captions: Caption[], id: string, dir: 1 | -1 | 'top' | 'bottom'): Caption[] {
  const i = captions.findIndex((c) => c.id === id);
  if (i < 0) return captions;
  const list = captions.slice();
  const [c] = list.splice(i, 1);
  const j = dir === 'top' ? list.length : dir === 'bottom' ? 0 : Math.max(0, Math.min(list.length, i + dir));
  list.splice(j, 0, c);
  return list;
}

export function duplicateCaption(captions: Caption[], id: string, newId: string): Caption[] {
  const i = captions.findIndex((c) => c.id === id);
  if (i < 0) return captions;
  const src = captions[i];
  // Offset so the copy is visible; keep it on the canvas.
  const copy: Caption = { ...src, id: newId, locked: false, hidden: false, x: Math.min(0.95, src.x + 0.04), y: Math.min(0.95, src.y + 0.04) };
  const list = captions.slice();
  list.splice(i + 1, 0, copy);
  return list;
}

export type Align = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom';

/** New centre (fractions) for aligning a layer to the canvas, using its rotated extent. */
export function alignCentre(box: CaptionBox | undefined, c: Caption, how: Align, size: number): { x: number; y: number } {
  const ext = box ? captionExtent(box) : { w: 0, h: 0 };
  const hw = ext.w / 2 / size;
  const hh = ext.h / 2 / size;
  const m = ALIGN_MARGIN;
  switch (how) {
    case 'left':
      return { x: Math.min(0.5, m + hw), y: c.y };
    case 'right':
      return { x: Math.max(0.5, 1 - m - hw), y: c.y };
    case 'hcenter':
      return { x: 0.5, y: c.y };
    case 'top':
      return { x: c.x, y: Math.min(0.5, m + hh) };
    case 'bottom':
      return { x: c.x, y: Math.max(0.5, 1 - m - hh) };
    case 'vcenter':
      return { x: c.x, y: 0.5 };
  }
}

/** Latest measured caption boxes (output px), shared by the stage (writer) and panels (readers). */
export const captionLayout = new Map<string, CaptionBox>();
