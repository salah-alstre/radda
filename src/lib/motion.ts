import type { AnimIn, AnimLoop, Caption, EditState } from './types';

export const ANIM_IN: AnimIn[] = ['fade', 'pop', 'slide', 'zoom', 'bounce'];
export const ANIM_LOOP: AnimLoop[] = ['shake', 'pulse'];

/** How a layer looks at one instant: offsets as fractions of the canvas side, rotation in degrees. */
export interface LayerState {
  alpha: number;
  scale: number;
  dx: number;
  dy: number;
  rot: number;
}
export const REST: LayerState = Object.freeze({ alpha: 1, scale: 1, dx: 0, dy: 0, rot: 0 });

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeOutCubic = (p: number) => 1 - (1 - p) ** 3;
const easeOutBack = (p: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (p - 1) ** 3 + c1 * (p - 1) ** 2;
};
const easeOutBounce = (p: number) => {
  const n1 = 7.5625;
  const d1 = 2.75;
  if (p < 1 / d1) return n1 * p * p;
  if (p < 2 / d1) return n1 * (p -= 1.5 / d1) * p + 0.75;
  if (p < 2.5 / d1) return n1 * (p -= 2.25 / d1) * p + 0.9375;
  return n1 * (p -= 2.625 / d1) * p + 0.984375;
};

/** Visible window of a layer inside a sticker of duration D. */
export function layerWindow(c: Pick<Caption, 'start' | 'end'>, D: number): [number, number] {
  const s = Math.max(0, Math.min(D, c.start ?? 0));
  const e = Math.max(s, Math.min(D, c.end ?? D));
  return [s, e];
}

/** Entrance length: short, and never more than half the layer's window. */
export const animLength = (s: number, e: number) => Math.min(0.45, (e - s) / 2);

function entrance(kind: AnimIn, p: number, st: LayerState) {
  p = clamp01(p);
  switch (kind) {
    case 'fade':
      st.alpha *= p;
      break;
    case 'pop':
      st.scale *= Math.max(0, easeOutBack(p));
      st.alpha *= clamp01(p * 3);
      break;
    case 'slide':
      st.dy += (1 - easeOutCubic(p)) * 0.35;
      st.alpha *= p;
      break;
    case 'zoom':
      st.scale *= 0.3 + 0.7 * easeOutCubic(p);
      st.alpha *= p;
      break;
    case 'bounce':
      st.dy -= (1 - easeOutBounce(p)) * 0.3;
      st.alpha *= clamp01(p * 4);
      break;
  }
}

/**
 * State of a layer at time t (seconds from the sticker start), or null when it is not shown.
 * `t === undefined` means "at rest": a still render (thumbnail, PNG) shows every layer plainly.
 */
export function layerState(c: Caption, t: number | undefined, D: number): LayerState | null {
  if (t === undefined) return { ...REST };
  const [s, e] = layerWindow(c, D);
  if (e <= s) return null;
  // The window is [s, e); the very end of the sticker still shows layers that run to the end.
  if (t < s || t > e || (t === e && e < D)) return null;
  const st = { ...REST };
  const local = t - s;
  const len = animLength(s, e);
  if (c.animIn && len > 0) {
    if (local < len) entrance(c.animIn, local / len, st);
    if (c.animOut && e - t < len) entrance(c.animIn, (e - t) / len, st);
  }
  if (c.animLoop === 'shake') {
    st.rot += Math.sin(local * Math.PI * 2 * 5) * 5;
    st.dx += Math.sin(local * Math.PI * 2 * 7) * 0.006;
  } else if (c.animLoop === 'pulse') {
    st.scale *= 1 + 0.09 * Math.sin(local * Math.PI * 2 * 2);
  }
  return st;
}

/** True when any visible layer changes over time, so a still picture must be rendered per frame. */
export function hasMotion(edit: Pick<EditState, 'captions'>, D: number): boolean {
  return edit.captions.some((c) => {
    if (c.hidden) return false;
    const [s, e] = layerWindow(c, D);
    return !!c.animIn || !!c.animLoop || s > 0 || e < D;
  });
}

// ── Arabic letter spacing with kashida (U+0640) ──
// Spacing Arabic like Latin would cut the joins between letters. Instead, joins are stretched.

const TATWEEL = '\u0640';
/** Letters that do not join to the following letter. */
const RIGHT_ONLY = new Set('\u0621\u0622\u0623\u0624\u0625\u0627\u0629\u062F\u0630\u0631\u0632\u0648\u0671\u0698\u0688\u0691\u06C0\u06C3\u06C4\u06C5\u06C6\u06C7\u06C8\u06C9\u06CA\u06CB\u06CD\u06D2\u06D3');
const ALEFS = new Set('\u0622\u0623\u0625\u0627\u0671');
const isArabicLetter = (ch: string) => /[\u0620-\u064A\u066E-\u06D3\u06D5\u06FA-\u06FC\u06FF]/.test(ch);
const isMark = (ch: string) => /[\u064B-\u065F\u0670\u06D6-\u06ED]/.test(ch);

/** Insert `n` kashidas at each join between two Arabic letters (keeping the lam-alef ligature). */
export function kashida(text: string, n: number): string {
  if (n <= 0) return text;
  const chars = Array.from(text);
  let out = '';
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    out += ch;
    if (!isArabicLetter(ch) || RIGHT_ONLY.has(ch) || ch === TATWEEL) continue;
    // Keep any vowel marks attached to this letter before stretching.
    let j = i + 1;
    while (j < chars.length && isMark(chars[j])) out += chars[j++];
    i = j - 1;
    const next = chars[j];
    if (!next || !isArabicLetter(next) || next === '\u0621') continue;
    if (ch === '\u0644' && ALEFS.has(next)) continue; // لا stays one ligature
    out += TATWEEL.repeat(n);
  }
  return out;
}
