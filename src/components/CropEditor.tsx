import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, RotateCcw, X } from 'lucide-react';
import { useEditor } from '../state/editor';
import { useI18n } from '../i18n';
import type { Crop } from '../lib/types';
import { Button, Segmented } from './ui';

type Aspect = 'free' | 'square' | 'original';
const MIN = 0.05;
const FULL: Crop = { x: 0, y: 0, w: 1, h: 1 };

/** Largest centred crop of the given pixel aspect (w/h) inside the source. */
export function centredCrop(aspectPx: number, srcW: number, srcH: number): Crop {
  const rn = (aspectPx * srcH) / srcW; // aspect in normalised units
  const w = rn >= 1 ? 1 : rn;
  const h = rn >= 1 ? 1 / rn : 1;
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
}

/** Resize from a corner: the opposite corner stays put; `rn` locks the normalised aspect. */
export function resizeFromCorner(start: Crop, corner: 'nw' | 'ne' | 'sw' | 'se', px: number, py: number, rn: number | null): Crop {
  const ax = corner.endsWith('w') ? start.x + start.w : start.x;
  const ay = corner.startsWith('n') ? start.y + start.h : start.y;
  const sx = corner.endsWith('w') ? -1 : 1;
  const sy = corner.startsWith('n') ? -1 : 1;
  const maxW = sx > 0 ? 1 - ax : ax;
  const maxH = sy > 0 ? 1 - ay : ay;
  let w = Math.min(maxW, Math.max(MIN, (px - ax) * sx));
  let h = Math.min(maxH, Math.max(MIN, (py - ay) * sy));
  if (rn) {
    if (w / h > rn) w = h * rn;
    else h = w / rn;
    if (w > maxW) {
      w = maxW;
      h = w / rn;
    }
    if (h > maxH) {
      h = maxH;
      w = h * rn;
    }
  }
  return { x: sx > 0 ? ax : ax - w, y: sy > 0 ? ay : ay - h, w, h };
}

export function CropEditor({ onDone }: { onDone: () => void }) {
  const ed = useEditor();
  const { t } = useI18n();
  const { source, player } = ed;
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [area, setArea] = useState({ w: 0, h: 0 });
  const [rect, setRect] = useState<Crop>(ed.edit.crop ?? FULL);
  const [aspect, setAspect] = useState<Aspect>('free');
  const drag = useRef<{ kind: 'move' | 'nw' | 'ne' | 'sw' | 'se'; id: number; px: number; py: number; start: Crop } | null>(null);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setArea({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const srcW = source?.width ?? 1;
  const srcH = source?.height ?? 1;
  const k = Math.min((area.w - 24) / srcW, (area.h - 24) / srcH);
  const dispW = Math.max(1, Math.floor(srcW * k));
  const dispH = Math.max(1, Math.floor(srcH * k));
  const rn = aspect === 'square' ? srcH / srcW : aspect === 'original' ? 1 : null;

  const draw = useCallback(() => {
    const c = canvasRef.current;
    const f = player.currentFrame();
    if (!c || !f) return;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(f, 0, 0, c.width, c.height);
  }, [player]);
  useEffect(() => player.subscribe(draw), [player, draw]);
  useEffect(() => draw(), [draw, dispW, dispH]);

  const setAspectMode = (a: Aspect) => {
    setAspect(a);
    if (a === 'square') setRect(centredCrop(1, srcW, srcH));
    else if (a === 'original') setRect(FULL);
  };

  const down = (kind: 'move' | 'nw' | 'ne' | 'sw' | 'se') => (e: React.PointerEvent) => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    drag.current = { kind, id: e.pointerId, px: e.clientX, py: e.clientY, start: rect };
  };
  const apply = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = (e.clientX - d.px) / dispW;
    const dy = (e.clientY - d.py) / dispH;
    const s = d.start;
    if (d.kind === 'move') setRect({ ...s, x: Math.min(1 - s.w, Math.max(0, s.x + dx)), y: Math.min(1 - s.h, Math.max(0, s.y + dy)) });
    else {
      const cx = d.kind.endsWith('w') ? s.x : s.x + s.w;
      const cy = d.kind.startsWith('n') ? s.y : s.y + s.h;
      setRect(resizeFromCorner(s, d.kind, cx + dx, cy + dy, rn));
    }
  };
  const up = (e: React.PointerEvent) => {
    apply(e);
    drag.current = null;
  };

  const commit = () => {
    const full = rect.x < 0.002 && rect.y < 0.002 && rect.w > 0.996 && rect.h > 0.996;
    ed.setEdit((e) => ({ ...e, crop: full ? null : rect, transform: { ...e.transform, x: 0, y: 0 } }));
    onDone();
  };

  const pct = (v: number) => `${v * 100}%`;
  return (
    <div className="flex h-full min-h-0 flex-col gap-3" data-testid="crop-editor">
      <div ref={boxRef} className="relative min-h-0 flex-1">
        {area.w > 0 && (
          <div className="ltr absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-lg checker" style={{ width: dispW, height: dispH }}>
            <canvas ref={canvasRef} width={dispW} height={dispH} className="block h-full w-full" />
            <div
              className="absolute cursor-move touch-none border-2 border-mint shadow-[0_0_0_9999px_rgba(0,0,0,0.6)]"
              style={{ left: pct(rect.x), top: pct(rect.y), width: pct(rect.w), height: pct(rect.h) }}
              onPointerDown={down('move')}
              onPointerMove={apply}
              onPointerUp={up}
              onPointerCancel={up}
              data-testid="crop-rect"
            >
              <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                {Array.from({ length: 9 }, (_, i) => (
                  <span key={i} className="border border-white/20" />
                ))}
              </div>
              {(['nw', 'ne', 'sw', 'se'] as const).map((c) => (
                <span
                  key={c}
                  role="presentation"
                  data-testid={`crop-${c}`}
                  onPointerDown={down(c)}
                  onPointerMove={apply}
                  onPointerUp={up}
                  onPointerCancel={up}
                  className="absolute flex h-10 w-10 touch-none items-center justify-center"
                  style={{ left: c.endsWith('w') ? 0 : '100%', top: c.startsWith('n') ? 0 : '100%', transform: 'translate(-50%, -50%)', cursor: c === 'nw' || c === 'se' ? 'nwse-resize' : 'nesw-resize' }}
                >
                  <span className="h-4 w-4 rounded-sm border-2 border-mint bg-white" />
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
      <p className="text-center text-xs text-white/60">{t.cropHint}</p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <div className="w-64">
          <Segmented
            label={t.crop}
            value={aspect}
            onChange={setAspectMode}
            options={[
              { value: 'free', label: t.cropFree },
              { value: 'square', label: t.cropSquare },
              { value: 'original', label: t.cropOriginal },
            ]}
          />
        </div>
        <Button size="sm" variant="dark" onClick={() => setRect(FULL)}>
          <RotateCcw size={16} /> {t.cropReset}
        </Button>
        <Button size="sm" variant="dark" onClick={onDone} data-testid="crop-cancel">
          <X size={16} /> {t.cropCancel}
        </Button>
        <Button size="sm" variant="primary" onClick={commit} data-testid="crop-apply">
          <Check size={16} /> {t.cropApply}
        </Button>
      </div>
    </div>
  );
}
