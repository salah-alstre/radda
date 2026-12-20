import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Lock, RotateCw } from 'lucide-react';
import { useEditor } from '../state/editor';
import { useI18n } from '../i18n';
import { baseScale, createScratch, drawComposition, hitCaption, prepareAssets, sourceMatrix, waitForFonts, type CaptionBox } from '../lib/compose';
import { OUTPUT_SIZE } from '../lib/types';
import { clamp } from '../lib/timeline';
import { captionLayout, clampSize, duplicateCaption, snapCentre, snapRotation, type Guides } from '../lib/layers';
import { newId } from '../lib/storage';
import { AudioDiagnosticsPanel, SoundStatus } from './SoundStatus';

export type Tool = 'move' | 'erase' | 'restore';
export type Backdrop = 'checker' | 'dark' | 'light';
const BACKDROP: Record<Backdrop, string> = { checker: 'checker', dark: 'bg-[#0b0e0d]', light: 'bg-[#f4f6f5]' };

interface Props {
  tool: Tool;
  brush: number;
  /** 0..1 soft..hard brush edge. */
  hardness?: number;
  selectedCaption: string | null;
  onSelectCaption: (id: string | null) => void;
  /** Double-click / Enter on a text layer: edit its text. */
  onEditCaption?: (id: string) => void;
  /** What shows through transparent pixels in the preview (never exported). */
  backdrop?: Backdrop;
  /** Optional mirror target (chat preview) that receives every drawn frame. */
  mirrorRef?: React.RefObject<HTMLCanvasElement | null>;
}

type Pt = { x: number; y: number };
type Drag =
  | { kind: 'pan'; id: number; sx: number; sy: number; tx: number; ty: number }
  | { kind: 'caption'; id: number; capId: string; sx: number; sy: number; cx: number; cy: number; moved: boolean }
  | { kind: 'brush'; id: number; last: Pt }
  | { kind: 'pinch'; d0: number; s0: number; mx: number; my: number; tx: number; ty: number }
  | { kind: 'cap-pinch'; capId: string; d0: number; a0: number; size0: number; rot0: number };

type HandleDrag = { kind: 'resize' | 'rotate'; id: number; capId: string; d0: number; a0: number; size0: number; rot0: number };

/** Minimum finger target in CSS pixels; small text stays grabbable on phones. */
const MIN_TARGET_CSS = 44;

const sameBox = (a: CaptionBox | null, b: CaptionBox | null) =>
  a === b || (!!a && !!b && a.id === b.id && Math.abs(a.cx - b.cx) < 0.01 && Math.abs(a.cy - b.cy) < 0.01 && Math.abs(a.w - b.w) < 0.01 && Math.abs(a.h - b.h) < 0.01 && a.rot === b.rot);

export function Stage({ tool, brush, hardness = 1, selectedCaption, onSelectCaption, onEditCaption, mirrorRef, backdrop = 'checker' }: Props) {
  const ed = useEditor();
  const { t } = useI18n();
  const { source, edit, player, maskRef } = ed;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scratch = useMemo(() => createScratch(), []);
  const boxes = useRef<CaptionBox[]>([]);
  const pointers = useRef(new Map<number, Pt>());
  const drag = useRef<Drag | null>(null);
  const handleDrag = useRef<HandleDrag | null>(null);
  const [cursor, setCursor] = useState<Pt | null>(null);
  const [fontsOk, setFontsOk] = useState(false);
  const [selBox, setSelBox] = useState<CaptionBox | null>(null);
  const [guides, setGuides] = useState<Guides>({});
  const editRef = useRef(edit);
  editRef.current = edit;
  const selRef = useRef(selectedCaption);
  selRef.current = selectedCaption;

  useEffect(() => {
    void waitForFonts().then(() => setFontsOk(true));
  }, []);

  const draw = useCallback(() => {
    const c = canvasRef.current;
    if (!c || !source) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    drawComposition(ctx, OUTPUT_SIZE, player.currentFrame(), source.width, source.height, editRef.current, {
      background: null,
      mask: maskRef.current,
      scratch,
      boxes: boxes.current,
      time: player.time,
      // While paused, the layer being edited is shown at rest (faded when outside its time window).
      rest: player.playing ? null : selRef.current,
    });
    captionLayout.clear();
    for (const b of boxes.current) captionLayout.set(b.id, b);
    const sel = boxes.current.find((b) => b.id === selRef.current) ?? null;
    setSelBox((prev) => (sameBox(prev, sel) ? prev : sel ? { ...sel } : null));
    const m = mirrorRef?.current;
    if (m) {
      const mc = m.getContext('2d');
      mc?.clearRect(0, 0, m.width, m.height);
      mc?.drawImage(c, 0, 0, m.width, m.height);
    }
  }, [source, player, maskRef, scratch, mirrorRef]);

  // Player updates redraw only when the picture can differ: every tick while playing, otherwise
  // when the shown frame or the playhead moved (timeline readouts update on their own).
  useEffect(() => {
    let last = '';
    return player.subscribe(() => {
      const key = player.playing ? '' : `${player.frameSeq}|${player.t}`;
      if (key && key === last) return;
      last = key;
      draw();
    });
  }, [player, draw]);
  // A newly chosen background image is decoded once, then drawn.
  // …and fonts the text layers use (a bundled face or an imported file) load before they are drawn.
  const fontKey = edit.captions.map((c) => `${c.font ?? ''}|${c.bold ?? ''}|${c.italic ?? ''}|${c.text}`).join('\n') + (edit.fonts ?? []).map((f) => f.id).join();
  useEffect(() => {
    let live = true;
    void prepareAssets(editRef.current).then(() => live && draw());
    return () => {
      live = false;
    };
  }, [edit.background, fontKey, draw]);
  useEffect(() => {
    draw();
  }, [draw, edit, fontsOk, selectedCaption]);

  /**
   * Client point → output pixels (independent of CSS size, DPR, page zoom and text direction).
   * During a gesture the canvas rectangle captured at its start is used, so a layout change mid-drag
   * (mobile keyboard closing, panels collapsing) cannot make the layer jump.
   */
  const gestureRect = useRef<DOMRect | null>(null);
  const toCanvas = (e: { clientX: number; clientY: number }): Pt => {
    const r = gestureRect.current ?? canvasRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * OUTPUT_SIZE, y: ((e.clientY - r.top) / r.height) * OUTPUT_SIZE };
  };
  const minSide = () => {
    const r = canvasRef.current?.getBoundingClientRect();
    return r && r.width > 0 ? (MIN_TARGET_CSS * OUTPUT_SIZE) / r.width : 0;
  };

  const toSource = (p: Pt) => {
    if (!source) return p;
    const m = sourceMatrix(editRef.current, OUTPUT_SIZE, source.width, source.height).inverse();
    const q = m.transformPoint(new DOMPoint(p.x, p.y));
    return { x: q.x, y: q.y };
  };
  const brushSourceRadius = () => (source ? brush / baseScale(editRef.current, OUTPUT_SIZE, source.width, source.height) : brush);

  /** Topmost caption under the point: exact hit first, then the enlarged finger target. */
  const captionAt = (p: Pt): CaptionBox | undefined => {
    const list = [...boxes.current].reverse();
    return list.find((b) => hitCaption(b, p.x, p.y)) ?? list.find((b) => hitCaption(b, p.x, p.y, minSide()));
  };
  const capById = (id: string) => editRef.current.captions.find((c) => c.id === id);
  const patchCaption = (id: string, p: Partial<{ x: number; y: number; size: number; rotation: number }>, key: string) =>
    ed.setEdit((e) => ({ ...e, captions: e.captions.map((c) => (c.id === id ? { ...c, ...p } : c)) }), key + id);

  const onPointerDown = (e: React.PointerEvent) => {
    if (!source) return;
    try {
      (e.target as Element).setPointerCapture?.(e.pointerId);
    } catch {
      /* synthetic pointer */
    }
    if (pointers.current.size === 0) gestureRect.current = canvasRef.current!.getBoundingClientRect();
    const p = toCanvas(e);
    pointers.current.set(e.pointerId, p);
    const tr = editRef.current.transform;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      if (drag.current?.kind === 'brush') ed.endStroke();
      const d = drag.current;
      // Two fingers on a text layer scale and rotate the text; elsewhere they zoom the picture.
      if (d?.kind === 'caption' && !capById(d.capId)?.locked) {
        const c = capById(d.capId)!;
        drag.current = { kind: 'cap-pinch', capId: d.capId, d0: Math.hypot(a.x - b.x, a.y - b.y), a0: Math.atan2(b.y - a.y, b.x - a.x), size0: c.size, rot0: c.rotation ?? 0 };
      } else {
        drag.current = { kind: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), s0: tr.scale, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, tx: tr.x, ty: tr.y };
      }
      return;
    }
    if (tool === 'move') {
      const hit = captionAt(p);
      if (hit) {
        const c = capById(hit.id)!;
        onSelectCaption(hit.id);
        // Keyboard focus for mouse/pen only: on touch it would close the on-screen keyboard and
        // resize the layout under the finger.
        if (e.pointerType !== 'touch') canvasRef.current?.focus({ preventScroll: true });
        drag.current = c.locked ? null : { kind: 'caption', id: e.pointerId, capId: hit.id, sx: p.x, sy: p.y, cx: c.x, cy: c.y, moved: false };
      } else {
        if (selRef.current) onSelectCaption(null);
        drag.current = { kind: 'pan', id: e.pointerId, sx: p.x, sy: p.y, tx: tr.x, ty: tr.y };
      }
    } else {
      ed.beginStroke();
      const sp = toSource(p);
      ed.paint(sp, sp, brushSourceRadius(), tool, hardness);
      drag.current = { kind: 'brush', id: e.pointerId, last: sp };
      draw();
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const p = toCanvas(e);
    if (tool !== 'move') setCursor(p);
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, p);
    const d = drag.current;
    if (!d) return;
    if (d.kind === 'pinch' && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      ed.setEdit(
        (ed2) => ({
          ...ed2,
          transform: { ...ed2.transform, scale: clamp((d.s0 * dist) / Math.max(1, d.d0), 0.1, 8), x: d.tx + (mx - d.mx) / OUTPUT_SIZE, y: d.ty + (my - d.my) / OUTPUT_SIZE },
        }),
        'pinch',
      );
    } else if (d.kind === 'cap-pinch' && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      patchCaption(d.capId, { size: clampSize((d.size0 * dist) / Math.max(1, d.d0)), rotation: snapRotation(d.rot0 + ((ang - d.a0) * 180) / Math.PI) }, 'cap-pinch-');
    } else if (d.kind === 'pan' && d.id === e.pointerId) {
      ed.setEdit((ed2) => ({ ...ed2, transform: { ...ed2.transform, x: d.tx + (p.x - d.sx) / OUTPUT_SIZE, y: d.ty + (p.y - d.sy) / OUTPUT_SIZE } }), 'pan');
    } else if (d.kind === 'caption' && d.id === e.pointerId) {
      // A few pixels of slop so a tap (or the first half of a double-click) never nudges the text.
      if (!d.moved && Math.hypot(p.x - d.sx, p.y - d.sy) < 3) return;
      d.moved = true;
      const rawX = clamp(d.cx * OUTPUT_SIZE + (p.x - d.sx), 0, OUTPUT_SIZE);
      const rawY = clamp(d.cy * OUTPUT_SIZE + (p.y - d.sy), 0, OUTPUT_SIZE);
      const snap = snapCentre(rawX, rawY, OUTPUT_SIZE, boxes.current.filter((b) => b.id !== d.capId), e.altKey);
      setGuides(snap.guides);
      patchCaption(d.capId, { x: snap.x / OUTPUT_SIZE, y: snap.y / OUTPUT_SIZE }, 'cap-drag-');
    } else if (d.kind === 'brush' && d.id === e.pointerId) {
      const sp = toSource(p);
      ed.paint(d.last, sp, brushSourceRadius(), tool === 'restore' ? 'restore' : 'erase', hardness);
      d.last = sp;
      draw();
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    // Browsers may coalesce the last moves into the release: land exactly where the pointer was let go.
    if (e.type === 'pointerup' && pointers.current.has(e.pointerId)) onPointerMove(e);
    pointers.current.delete(e.pointerId);
    const d = drag.current;
    if (d?.kind === 'brush') ed.endStroke();
    if (pointers.current.size === 0) {
      drag.current = null;
      gestureRect.current = null;
    } else if (d?.kind === 'pinch' || d?.kind === 'cap-pinch') drag.current = null;
    setGuides({});
  };

  // Corner (resize) and rotate handles of the selected text layer.
  const onHandleDown = (kind: HandleDrag['kind']) => (e: React.PointerEvent) => {
    const b = selBox;
    const c = b && capById(b.id);
    if (!b || !c || c.locked) return;
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    gestureRect.current = canvasRef.current!.getBoundingClientRect();
    const p = toCanvas(e);
    handleDrag.current = { kind, id: e.pointerId, capId: b.id, d0: Math.max(1, Math.hypot(p.x - b.cx, p.y - b.cy)), a0: Math.atan2(p.y - b.cy, p.x - b.cx), size0: c.size, rot0: c.rotation ?? 0 };
  };
  const onHandleMove = (e: React.PointerEvent) => {
    const h = handleDrag.current;
    const b = selBox;
    if (!h || h.id !== e.pointerId || !b) return;
    e.stopPropagation();
    const p = toCanvas(e);
    if (h.kind === 'resize') {
      patchCaption(h.capId, { size: clampSize((h.size0 * Math.hypot(p.x - b.cx, p.y - b.cy)) / h.d0) }, 'cap-resize-');
    } else {
      const deg = h.rot0 + ((Math.atan2(p.y - b.cy, p.x - b.cx) - h.a0) * 180) / Math.PI;
      patchCaption(h.capId, { rotation: snapRotation(deg, e.shiftKey ? 15 : 0) }, 'cap-rotate-');
    }
  };
  const onHandleUp = (e: React.PointerEvent) => {
    if (e.type === 'pointerup') onHandleMove(e);
    if (handleDrag.current?.id === e.pointerId) {
      handleDrag.current = null;
      gestureRect.current = null;
    }
  };

  const onWheel = (e: React.WheelEvent) => {
    if (!source) return;
    const f = Math.exp(-e.deltaY * 0.0015);
    const sel = selRef.current && capById(selRef.current);
    // With a text layer selected the wheel resizes it (Ctrl/Cmd+wheel still zooms the picture).
    if (sel && !sel.locked && !(e.ctrlKey || e.metaKey)) patchCaption(sel.id, { size: clampSize(sel.size * f) }, 'cap-wheel-');
    else ed.setEdit((ed2) => ({ ...ed2, transform: { ...ed2.transform, scale: clamp(ed2.transform.scale * f, 0.1, 8) } }), 'wheel');
  };

  // Native non-passive wheel listener so the page does not scroll while zooming.
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const h = (ev: WheelEvent) => ev.preventDefault();
    c.addEventListener('wheel', h, { passive: false });
    return () => c.removeEventListener('wheel', h);
  }, [source]);

  const onDoubleClick = (e: React.MouseEvent) => {
    const hit = captionAt(toCanvas(e));
    if (hit) {
      onSelectCaption(hit.id);
      onEditCaption?.(hit.id);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const sel = selRef.current ? capById(selRef.current) : undefined;
    if (sel) {
      // Arrow keys nudge the selected layer by 1 px (10 px with Shift) in output pixels.
      const px = (e.shiftKey ? 10 : 1) / OUTPUT_SIZE;
      const moves: Record<string, [number, number]> = { ArrowLeft: [-px, 0], ArrowRight: [px, 0], ArrowUp: [0, -px], ArrowDown: [0, px] };
      const mv = moves[e.key];
      if (mv) {
        e.preventDefault();
        if (!sel.locked) patchCaption(sel.id, { x: clamp(sel.x + mv[0], 0, 1), y: clamp(sel.y + mv[1], 0, 1) }, 'cap-key-');
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        if (!sel.locked) {
          ed.setEdit((s) => ({ ...s, captions: s.captions.filter((c) => c.id !== sel.id) }));
          onSelectCaption(null);
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        const id = newId();
        ed.setEdit((s) => ({ ...s, captions: duplicateCaption(s.captions, sel.id, id) }));
        onSelectCaption(id);
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        onEditCaption?.(sel.id);
        return;
      }
      if (e.key === 'Escape') {
        onSelectCaption(null);
        return;
      }
    }
    const step = e.shiftKey ? 0.05 : 0.01;
    const map: Record<string, [number, number, number]> = {
      ArrowLeft: [-step, 0, 1],
      ArrowRight: [step, 0, 1],
      ArrowUp: [0, -step, 1],
      ArrowDown: [0, step, 1],
      '+': [0, 0, 1.06],
      '=': [0, 0, 1.06],
      '-': [0, 0, 1 / 1.06],
    };
    const m = map[e.key];
    if (m) {
      e.preventDefault();
      ed.setEdit((s) => ({ ...s, transform: { ...s.transform, x: s.transform.x + m[0], y: s.transform.y + m[1], scale: clamp(s.transform.scale * m[2], 0.1, 8) } }), 'key');
    } else if (e.key === ' ') {
      e.preventDefault();
      player.toggle();
    }
  };

  const r = canvasRef.current?.getBoundingClientRect();
  const cssBrush = r ? (brush * 2 * r.width) / OUTPUT_SIZE : 0;
  const pct = (v: number) => `${(v / OUTPUT_SIZE) * 100}%`;
  const selCap = selBox ? edit.captions.find((c) => c.id === selBox.id) : undefined;
  const showSel = tool === 'move' && selBox && selCap;
  // Small layers: corner handles go outside the box so they never cover the text a finger wants to drag.
  const smallSel = !!selBox && !!r && Math.min(selBox.w, selBox.h) * (r.width / OUTPUT_SIZE) < 64;

  return (
    <div className="relative flex h-full w-full items-center justify-center">
      <div className="relative aspect-square h-full max-h-full max-w-full" dir="ltr">
        <div className={`absolute inset-0 overflow-hidden rounded-[22px] shadow-[0_20px_60px_-20px_rgba(0,0,0,0.7)] ring-1 ring-white/5 ${BACKDROP[backdrop]}`} data-backdrop={backdrop}>
        <canvas
          ref={canvasRef}
          width={OUTPUT_SIZE}
          height={OUTPUT_SIZE}
          tabIndex={0}
          role="img"
          aria-label={source?.name ?? ''}
          data-testid="stage-canvas"
          className="block h-full w-full touch-none select-none"
          style={{ cursor: tool === 'move' ? 'grab' : 'none' }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onPointerLeave={() => setCursor(null)}
          onWheel={onWheel}
          onDoubleClick={onDoubleClick}
          onKeyDown={onKeyDown}
        />
        </div>
        {guides.v !== undefined && <div aria-hidden className="pointer-events-none absolute inset-y-0 w-px bg-mint" style={{ left: pct(guides.v) }} data-testid="guide-v" />}
        {guides.h !== undefined && <div aria-hidden className="pointer-events-none absolute inset-x-0 h-px bg-mint" style={{ top: pct(guides.h) }} data-testid="guide-h" />}
        {showSel && (
          <div
            className="pointer-events-none absolute"
            data-testid="selection-box"
            data-rot={selBox.rot}
            style={{ left: pct(selBox.cx), top: pct(selBox.cy), width: pct(selBox.w), height: pct(selBox.h), transform: `translate(-50%, -50%) rotate(${selBox.rot}deg)` }}
          >
            <div className={selCap.locked ? 'absolute inset-0 rounded-md border-2 border-dashed border-white/70' : 'absolute inset-0 rounded-md border-2 border-mint shadow-[0_0_0_1px_rgba(0,0,0,0.4)]'} />
            {selCap.locked ? (
              <span className="absolute -top-3 -right-3 flex h-6 w-6 items-center justify-center rounded-full bg-ink text-white" aria-label={t.locked}>
                <Lock size={13} />
              </span>
            ) : (
              <>
                {(['nw', 'ne', 'sw', 'se'] as const).map((k) => (
                  <span
                    key={k}
                    role="presentation"
                    data-testid={`handle-${k}`}
                    onPointerDown={onHandleDown('resize')}
                    onPointerMove={onHandleMove}
                    onPointerUp={onHandleUp}
                    onPointerCancel={onHandleUp}
                    className="pointer-events-auto absolute flex h-8 w-8 touch-none items-center justify-center"
                    style={{ left: k.endsWith('w') ? 0 : '100%', top: k.startsWith('n') ? 0 : '100%', transform: smallSel ? `translate(${k.endsWith('w') ? '-100%' : '0'}, ${k.startsWith('n') ? '-100%' : '0'})` : 'translate(-50%, -50%)', cursor: k === 'nw' || k === 'se' ? 'nwse-resize' : 'nesw-resize' }}
                  >
                    <span className="h-3.5 w-3.5 rounded-full border-2 border-mint bg-white shadow" />
                  </span>
                ))}
                <span
                  role="presentation"
                  data-testid="handle-rotate"
                  onPointerDown={onHandleDown('rotate')}
                  onPointerMove={onHandleMove}
                  onPointerUp={onHandleUp}
                  onPointerCancel={onHandleUp}
                  className="pointer-events-auto absolute flex h-9 w-9 touch-none items-center justify-center"
                  style={{ left: '50%', top: 0, transform: 'translate(-50%, calc(-100% - 6px))', cursor: 'grab' }}
                  title={t.rotate}
                >
                  <span className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-mint bg-white text-ink shadow">
                    <RotateCw size={13} />
                  </span>
                </span>
              </>
            )}
          </div>
        )}
        {cursor && tool !== 'move' && r && (
          <div
            aria-hidden
            className="pointer-events-none absolute rounded-full border-2 border-white mix-blend-difference"
            style={{ width: cssBrush, height: cssBrush, left: (cursor.x / OUTPUT_SIZE) * r.width - cssBrush / 2, top: (cursor.y / OUTPUT_SIZE) * r.height - cssBrush / 2 }}
          />
        )}
        <SoundStatus />
      </div>
      <AudioDiagnosticsPanel />
      <span className="sr-only">{t.dragHint}</span>
    </div>
  );
}
