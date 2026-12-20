// Loaded on demand by the site's sticker previews (never in the first paint). It uses the
// studio's own template art, caption renderer and audio mixer, so what visitors see and hear
// here is exactly what opens in the studio.
import { TEMPLATES, templateCanvas, templateEdit, type Template, type TemplateId } from '../lib/templates';
import { drawCaption, waitForFonts } from '../lib/compose';
import { prepareFonts } from '../lib/fonts';
import { renderProjectMix } from '../lib/audioMix';
import { defaultEdit, SAMPLE_RATE, type Caption } from '../lib/types';
import type { Lang } from './routes';

export const STICKER_SECONDS = 3;

export interface StickerAssets {
  tpl: Template;
  art: HTMLCanvasElement;
  captions: Caption[];
  /** Mixed sound (mono, SAMPLE_RATE), made on first play. */
  sound: () => Float32Array;
}

const cache = new Map<string, Promise<StickerAssets>>();

export function loadSticker(id: TemplateId, lang: Lang): Promise<StickerAssets> {
  const key = `${id}|${lang}`;
  let p = cache.get(key);
  if (!p) {
    p = (async () => {
      const tpl = TEMPLATES.find((t) => t.id === id)!;
      const { edit, clips } = templateEdit(tpl, lang, defaultEdit());
      await waitForFonts();
      await prepareFonts(edit);
      let mix: Float32Array | null = null;
      return {
        tpl,
        art: templateCanvas(tpl),
        captions: edit.captions,
        sound: () => (mix ??= renderProjectMix(clips, edit, STICKER_SECONDS, SAMPLE_RATE)),
      };
    })();
    cache.set(key, p);
  }
  return p;
}

/** Draw the sticker at time t (seconds; undefined = at rest) into a square canvas. */
export function drawSticker(ctx: CanvasRenderingContext2D, a: StickerAssets, t: number | undefined) {
  const n = ctx.canvas.width;
  ctx.clearRect(0, 0, n, n);
  ctx.drawImage(a.art, 0, 0, n, n);
  for (const c of a.captions) drawCaption(ctx, n, c, t === undefined ? { time: 2.6, duration: STICKER_SECONDS } : { time: t, duration: STICKER_SECONDS });
}

export { playSound } from './audio';

