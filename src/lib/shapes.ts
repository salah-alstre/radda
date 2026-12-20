import type { ShapeKind } from './types';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export const SHAPES: ShapeKind[] = ['rect', 'circle', 'star', 'heart', 'arrow', 'bubble', 'burst', 'sparkle', 'marks'];

/** Width / height of each shape's box. */
export const SHAPE_ASPECT: Record<ShapeKind, number> = {
  rect: 1.4,
  circle: 1,
  star: 1.05,
  heart: 1.1,
  arrow: 1.8,
  bubble: 1.35,
  burst: 1.15,
  sparkle: 1,
  marks: 1,
};

/** Shapes drawn as lines only (no fill). */
export const LINE_SHAPES: ShapeKind[] = ['marks'];

function polygon(ctx: Ctx, pts: [number, number][]) {
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
}

function starPts(n: number, ro: number, ri: number, rx: number, ry: number, phase = -Math.PI / 2): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 ? ri : ro;
    const a = phase + (i * Math.PI) / n;
    pts.push([Math.cos(a) * r * rx, Math.sin(a) * r * ry]);
  }
  return pts;
}

/**
 * Trace a shape centred on (0,0) inside a w×h box. Original geometry, no external artwork.
 * The caller fills and/or strokes the path.
 */
export function traceShape(ctx: Ctx, kind: ShapeKind, w: number, h: number) {
  const hw = w / 2;
  const hh = h / 2;
  ctx.beginPath();
  switch (kind) {
    case 'rect': {
      const r = Math.min(w, h) * 0.18;
      ctx.moveTo(-hw + r, -hh);
      ctx.arcTo(hw, -hh, hw, hh, r);
      ctx.arcTo(hw, hh, -hw, hh, r);
      ctx.arcTo(-hw, hh, -hw, -hh, r);
      ctx.arcTo(-hw, -hh, hw, -hh, r);
      ctx.closePath();
      break;
    }
    case 'circle':
      ctx.ellipse(0, 0, hw, hh, 0, 0, Math.PI * 2);
      break;
    case 'star':
      polygon(ctx, starPts(5, 1, 0.45, hw, hh * 1.05).map(([x, y]) => [x, y + hh * 0.06] as [number, number]));
      break;
    case 'heart': {
      ctx.moveTo(0, hh);
      ctx.bezierCurveTo(-hw * 0.2, hh * 0.72, -hw, hh * 0.25, -hw, -hh * 0.3);
      ctx.bezierCurveTo(-hw, -hh * 0.85, -hw * 0.45, -hh, 0, -hh * 0.55);
      ctx.bezierCurveTo(hw * 0.45, -hh, hw, -hh * 0.85, hw, -hh * 0.3);
      ctx.bezierCurveTo(hw, hh * 0.25, hw * 0.2, hh * 0.72, 0, hh);
      ctx.closePath();
      break;
    }
    case 'arrow': {
      const t = hh * 0.42; // shaft half-thickness
      const head = w * 0.38;
      polygon(ctx, [
        [-hw, -t],
        [hw - head, -t],
        [hw - head, -hh],
        [hw, 0],
        [hw - head, hh],
        [hw - head, t],
        [-hw, t],
      ]);
      break;
    }
    case 'bubble': {
      const bh = h * 0.78; // body height; the tail uses the rest
      const top = -hh;
      const bottom = top + bh;
      const r = bh * 0.42;
      ctx.moveTo(-hw + r, top);
      ctx.arcTo(hw, top, hw, bottom, r);
      ctx.arcTo(hw, bottom, -hw, bottom, r);
      ctx.lineTo(-hw * 0.2, bottom);
      ctx.lineTo(-hw * 0.55, hh);
      ctx.lineTo(-hw * 0.5, bottom);
      ctx.arcTo(-hw, bottom, -hw, top, r);
      ctx.arcTo(-hw, top, hw, top, r);
      ctx.closePath();
      break;
    }
    case 'burst': {
      const pts = starPts(12, 1, 0.68, hw, hh, -Math.PI / 2 + 0.13);
      // Slightly irregular, comic-style.
      polygon(
        ctx,
        pts.map(([x, y], i) => {
          const k = i % 2 ? 1 : 1 - (i % 4 === 0 ? 0.1 : 0);
          return [x * k, y * k] as [number, number];
        }),
      );
      break;
    }
    case 'sparkle': {
      const n = 4;
      ctx.moveTo(0, -hh);
      for (let i = 0; i < n; i++) {
        const a1 = -Math.PI / 2 + (i * Math.PI * 2) / n;
        const a2 = a1 + (Math.PI * 2) / n;
        const p2: [number, number] = [Math.cos(a2) * hw, Math.sin(a2) * hh];
        ctx.quadraticCurveTo(0, 0, p2[0], p2[1]);
      }
      ctx.closePath();
      break;
    }
    case 'marks': {
      // Three emphasis strokes fanning out (drawn with the outline colour).
      for (const [a, len] of [
        [-0.55, 0.85],
        [0, 1],
        [0.55, 0.85],
      ] as const) {
        const ang = -Math.PI / 2 + a;
        ctx.moveTo(Math.cos(ang) * hw * 0.2, hh * 0.9 + Math.sin(ang) * hh * 0.2);
        ctx.lineTo(Math.cos(ang) * hw * len, hh * 0.9 + Math.sin(ang) * hh * 1.75 * len);
      }
      break;
    }
  }
}
