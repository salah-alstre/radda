import type { Caption, EditState, UserFont } from './types';
import { AppError } from './errors';

/**
 * Bundled fonts: all free (SIL OFL 1.1, Permanent Marker Apache-2.0) and served with the app
 * (Fontsource packages). Each face downloads only when text actually uses it (unicode-range).
 */
export interface FontDef {
  id: string;
  family: string;
  label: string;
  /** Scripts the font has glyphs for. */
  scripts: ('ar' | 'en')[];
  /** Real weights available; bold/regular map to the nearest one (no synthetic bold). */
  weights: number[];
  italic?: boolean;
}

export const FONTS: FontDef[] = [
  { id: 'tajawal', family: 'Tajawal', label: 'Tajawal · تجوال', scripts: ['ar', 'en'], weights: [400, 800] },
  { id: 'cairo', family: 'Cairo', label: 'Cairo · القاهرة', scripts: ['ar', 'en'], weights: [400, 800] },
  { id: 'changa', family: 'Changa', label: 'Changa · تشانغا', scripts: ['ar', 'en'], weights: [400, 800] },
  { id: 'lalezar', family: 'Lalezar', label: 'Lalezar · لاله‌زار', scripts: ['ar', 'en'], weights: [400] },
  { id: 'reem-kufi', family: 'Reem Kufi', label: 'Reem Kufi · ريم كوفي', scripts: ['ar', 'en'], weights: [400, 700] },
  { id: 'amiri', family: 'Amiri', label: 'Amiri · أميري', scripts: ['ar', 'en'], weights: [400, 700], italic: true },
  { id: 'bangers', family: 'Bangers', label: 'Bangers', scripts: ['en'], weights: [400] },
  { id: 'anton', family: 'Anton', label: 'Anton', scripts: ['en'], weights: [400] },
  { id: 'permanent-marker', family: 'Permanent Marker', label: 'Permanent Marker', scripts: ['en'], weights: [400] },
];

const FALLBACK = '"Tajawal", "Segoe UI", Tahoma, sans-serif';
export const MAX_FONT_BYTES = 15 * 1024 * 1024;

const userFamily = (id: string) => `RaddaUser-${id.replace(/[^\w-]/g, '')}`;

/** CSS font shorthand for a text layer at `px` pixels. */
export function captionFont(c: Pick<Caption, 'font' | 'bold' | 'italic'>, px: number, userFonts?: UserFont[]): string {
  const bold = c.bold ?? true;
  const def = FONTS.find((f) => f.id === (c.font ?? 'tajawal'));
  let family: string;
  let weight: number;
  if (def) {
    family = `"${def.family}"`;
    const want = bold ? 800 : 400;
    weight = def.weights.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a));
  } else if (c.font && userFonts?.some((f) => f.id === c.font)) {
    family = `"${userFamily(c.font)}"`;
    // A user font has one face; bold asks the browser to embolden it, like any app would.
    weight = bold ? 700 : 400;
  } else {
    family = '"Tajawal"';
    weight = bold ? 800 : 400;
  }
  return `${c.italic ? 'italic ' : ''}${weight} ${Math.round(px * 100) / 100}px ${family}, ${FALLBACK}`;
}

const registered = new Map<string, Promise<void>>();

/** Register a user font with the document (once per id). Rejects for files that are not fonts. */
export function registerUserFont(f: UserFont): Promise<void> {
  let p = registered.get(f.id);
  if (!p) {
    p = (async () => {
      if (typeof FontFace === 'undefined') throw new AppError('font-invalid', 'FontFace unsupported');
      const face = new FontFace(userFamily(f.id), await f.data.arrayBuffer());
      await face.load();
      document.fonts.add(face);
    })().catch((e) => {
      registered.delete(f.id);
      throw e instanceof AppError ? e : new AppError('font-invalid', String(e));
    });
    registered.set(f.id, p);
  }
  return p;
}

/** Check a picked file and turn it into a project font. */
export async function importFontFile(file: File, id: string): Promise<UserFont> {
  if (file.size > MAX_FONT_BYTES) throw new AppError('too-large');
  if (!/\.(ttf|otf|woff2?)$/i.test(file.name) && !/font/.test(file.type)) throw new AppError('font-invalid', file.type || file.name);
  const f: UserFont = { id, name: file.name.replace(/\.(ttf|otf|woff2?)$/i, '').slice(0, 40) || 'Font', data: file };
  await registerUserFont(f);
  return f;
}

const loaded = new Set<string>();
/** Load every face the layers use, with their text, before drawing into a file. */
export async function prepareFonts(edit: Pick<EditState, 'captions' | 'fonts'>): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  await Promise.all((edit.fonts ?? []).filter((f) => edit.captions.some((c) => c.font === f.id)).map((f) => registerUserFont(f).catch(() => undefined)));
  const jobs: Promise<unknown>[] = [];
  for (const c of edit.captions) {
    if ((c.kind ?? 'text') !== 'text' || c.hidden) continue;
    const font = captionFont(c, 48, edit.fonts);
    const key = `${font}|${c.text}`;
    if (loaded.has(key)) continue;
    jobs.push(
      document.fonts
        .load(font, c.text || 'A')
        .then(() => loaded.add(key))
        .catch(() => undefined),
    );
  }
  await Promise.all(jobs);
}
