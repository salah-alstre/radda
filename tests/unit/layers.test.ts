import { describe, expect, it } from 'vitest';
import { alignCentre, clampSize, duplicateCaption, reorder, snapCentre, snapRotation } from '../../src/lib/layers';
import { captionExtent, hitCaption, toCaptionLocal, type CaptionBox } from '../../src/lib/compose';
import type { Caption } from '../../src/lib/types';

const cap = (id: string, x = 0.5, y = 0.5): Caption => ({ id, text: id, x, y, size: 0.1, color: '#fff', strokeColor: '#000', stroke: 0.2 });
const box = (over: Partial<CaptionBox> = {}): CaptionBox => ({ id: 'a', cx: 256, cy: 256, w: 200, h: 40, rot: 0, ...over });

describe('rotated hit testing', () => {
  it('hits inside an unrotated box and misses outside', () => {
    expect(hitCaption(box(), 350, 270)).toBe(true);
    expect(hitCaption(box(), 256, 290)).toBe(false);
  });
  it('follows the rotation', () => {
    const b = box({ rot: 90 });
    expect(hitCaption(b, 256, 350)).toBe(true); // along the rotated long side
    expect(hitCaption(b, 350, 256)).toBe(false);
    const l = toCaptionLocal(b, 256, 356);
    expect(l.x).toBeCloseTo(100);
    expect(l.y).toBeCloseTo(0);
  });
  it('enlarges small targets for fingers', () => {
    const b = box({ w: 20, h: 10 });
    expect(hitCaption(b, 256, 275)).toBe(false);
    expect(hitCaption(b, 256, 275, 60)).toBe(true);
  });
  it('reports the rotated extent', () => {
    const e = captionExtent(box({ rot: 90 }));
    expect(e.w).toBeCloseTo(40);
    expect(e.h).toBeCloseTo(200);
  });
});

describe('snapping', () => {
  it('snaps to the canvas centre and reports guides', () => {
    const r = snapCentre(250, 100, 512, []);
    expect(r.x).toBe(256);
    expect(r.y).toBe(100);
    expect(r.guides).toEqual({ v: 256 });
  });
  it('snaps to other layers and can be disabled', () => {
    expect(snapCentre(100, 403, 512, [box({ cx: 300, cy: 400 })]).y).toBe(400);
    expect(snapCentre(250, 100, 512, [], true).x).toBe(250);
  });
  it('rotation snaps near 45° multiples, normalises, and steps with Shift', () => {
    expect(snapRotation(88)).toBe(90);
    expect(snapRotation(80)).toBe(80);
    expect(snapRotation(370)).toBe(10);
    expect(snapRotation(-183)).toBe(180);
    expect(snapRotation(22, 15)).toBe(15);
  });
  it('clamps text size', () => {
    expect(clampSize(0)).toBe(0.03);
    expect(clampSize(2)).toBe(0.5);
  });
});

describe('layer order, duplicate, align', () => {
  const list = [cap('a'), cap('b'), cap('c')];
  it('moves layers forward/backward/top/bottom', () => {
    expect(reorder(list, 'a', 1).map((c) => c.id)).toEqual(['b', 'a', 'c']);
    expect(reorder(list, 'c', 1).map((c) => c.id)).toEqual(['a', 'b', 'c']);
    expect(reorder(list, 'c', -1).map((c) => c.id)).toEqual(['a', 'c', 'b']);
    expect(reorder(list, 'a', 'top').map((c) => c.id)).toEqual(['b', 'c', 'a']);
    expect(reorder(list, 'c', 'bottom').map((c) => c.id)).toEqual(['c', 'a', 'b']);
  });
  it('duplicates above the original, offset, unlocked and visible', () => {
    const d = duplicateCaption([{ ...cap('a'), locked: true, hidden: true }], 'a', 'z');
    expect(d.map((c) => c.id)).toEqual(['a', 'z']);
    expect(d[1]).toMatchObject({ x: 0.54, y: 0.54, locked: false, hidden: false, text: 'a' });
  });
  it('aligns using the rotated extent and a margin', () => {
    const c = cap('a', 0.3, 0.3);
    expect(alignCentre(box(), c, 'left', 512).x).toBeCloseTo(0.04 + 100 / 512);
    expect(alignCentre(box(), c, 'bottom', 512).y).toBeCloseTo(1 - 0.04 - 20 / 512);
    expect(alignCentre(box({ rot: 90 }), c, 'left', 512).x).toBeCloseTo(0.04 + 20 / 512);
    expect(alignCentre(box(), c, 'hcenter', 512)).toEqual({ x: 0.5, y: 0.3 });
  });
});
