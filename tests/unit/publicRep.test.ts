// What a publication may lift off the picture as editable text (everything else stays flattened).
import { describe, expect, it } from 'vitest';
import { editableTexts, fromPublicCaption, toPublicCaption } from '../../src/lib/publicRep';
import { defaultEdit, type Caption } from '../../src/lib/types';

const cap = (p: Partial<Caption>): Caption => ({ id: Math.random().toString(36).slice(2), text: 'ضحكتني', x: 0.5, y: 0.2, size: 0.1, color: '#ffffff', strokeColor: '#000000', stroke: 0.2, ...p });
const withCaps = (captions: Caption[]) => ({ ...defaultEdit(), captions });

describe('editable text', () => {
  it('offers plain, full-length text layers', () => {
    expect(editableTexts(withCaps([cap({}), cap({ text: 'LOL 123' })]), 3)?.length).toBe(2);
  });
  it('is not offered when there is no visible text', () => {
    expect(editableTexts(withCaps([]), 3)).toBeNull();
    expect(editableTexts(withCaps([cap({ hidden: true })]), 3)).toBeNull();
  });
  it('keeps cover-up text flattened so nothing under it is revealed', () => {
    for (const text of ['█████', '■■■ ■■', '●●●●', '😀😀😀', '*****'])
      expect(editableTexts(withCaps([cap({ text })]), 3), text).toBeNull();
    // One such layer makes the whole sticker flattened.
    expect(editableTexts(withCaps([cap({}), cap({ text: '████' })]), 3)).toBeNull();
  });
  it('keeps timed, boxed, faded or imported-font text flattened', () => {
    expect(editableTexts(withCaps([cap({ start: 1 })]), 3)).toBeNull();
    expect(editableTexts(withCaps([cap({ end: 2 })]), 3)).toBeNull();
    expect(editableTexts(withCaps([cap({ bg: { color: '#000', opacity: 1, pad: 0.1, radius: 0 } as unknown as Caption['bg'] })]), 3)).toBeNull();
    expect(editableTexts(withCaps([cap({ opacity: 0.5 })]), 3)).toBeNull();
    expect(editableTexts(withCaps([cap({ font: 'user-123' })]), 3)).toBeNull();
  });
  it('round-trips through plain values and rejects bad ones', () => {
    const back = fromPublicCaption(toPublicCaption(cap({ text: 'ردّة', font: 'cairo', rotation: 12 })));
    expect(back).toMatchObject({ text: 'ردّة', font: 'cairo', rotation: 12, kind: 'text' });
    const bad = fromPublicCaption({ text: 'x', x: 9, y: -3, size: 99, color: 'red;}', strokeColor: 'url(x)', stroke: 5, rotation: 999, font: '../evil', bold: true, animIn: 'explode' as never });
    expect(bad).toMatchObject({ x: 1, y: 0, size: 0.5, color: '#ffffff', strokeColor: '#000000', stroke: 0.5, rotation: 180, font: 'tajawal', animIn: null });
  });
});
